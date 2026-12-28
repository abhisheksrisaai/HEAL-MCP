import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { proposeRepair } from '../src/heal_mcp/repair.ts';
import { cases as priorCases } from './comparison-cases.mjs';
import { score, scoreRefusal } from './score.mjs';

const extraCases = [
  {
    id: 'counted-label', old: '#old-add', target: { role: 'button', name: 'Add to cart', scope: 'Backpack' },
    expected: 'counted', buttons: [{ id: 'bike', scope: 'Bike light', name: 'Add to cart' }, { id: 'counted', scope: 'Backpack', name: 'Add to cart (2)' }],
  },
  {
    id: 'unicode-whitespace', old: '#old-add', target: { role: 'button', name: 'Add to cart', scope: 'Backpack' },
    expected: 'unicode', buttons: [{ id: 'unicode', scope: '  BACKPACK  ', name: 'Ａｄｄ　ｔｏ　ｃａｒｔ' }],
  },
  {
    id: 'testid-only', old: '#old-add', target: { testId: 'bag-action' },
    expected: 'bag', buttons: [{ id: 'bike', scope: 'Bike light', name: 'Add', testId: 'bike-action' }, { id: 'bag', scope: 'Backpack', name: 'Add', testId: 'bag-action' }],
  },
  {
    id: 'testid-survives-label-scope', old: '#old-enter',
    target: { role: 'button', name: 'Sign in', scope: 'Account', testId: 'account-action' },
    expected: 'member', buttons: [{ id: 'demo', scope: 'Demo', name: 'Enter', testId: 'demo-action' }, { id: 'member', scope: 'Member area', name: 'Enter', testId: 'account-action' }],
  },
  {
    id: 'shadow-dom', old: '#old-add', target: { role: 'button', name: 'Add to cart', scope: 'Backpack' },
    expected: 'shadow-bag', kind: 'shadow', buttons: [{ id: 'shadow-bike', scope: 'Bike light', name: 'Add to cart' }, { id: 'shadow-bag', scope: 'Backpack', name: 'Add to cart' }],
  },
  {
    id: 'iframe-root', old: '#old-enter', target: { role: 'button', name: 'Sign in', scope: 'Account' },
    expected: 'frame-account', kind: 'iframe', buttons: [{ id: 'frame-demo', scope: 'Demo', name: 'Sign in' }, { id: 'frame-account', scope: 'Account', name: 'Sign in' }],
  },
];

function render(buttons) {
  const rows = buttons.map(({ id, scope, name, hidden, testId }) =>
    `<section><span>${scope}</span><button id="${id}" ${testId ? `data-testid="${testId}"` : ''} ${hidden ? 'hidden' : ''}>${name}</button></section>`).join('');
  return `<output>0</output>${rows}<script>
    for (const button of document.querySelectorAll('button')) button.addEventListener('click', () => {
      document.querySelector('output').textContent = '1';
      document.body.dataset.clicked = button.id;
    });
  </script>`;
}

const browser = await chromium.launch();
const rows = [];
try {
  const page = await browser.newPage({ offline: true });
  for (const scenario of [...priorCases, ...extraCases]) {
    let root = page;
    const html = render(scenario.buttons);
    if (scenario.kind === 'iframe') {
      await page.setContent('<iframe></iframe>');
      root = page.frames().find((frame) => frame !== page.mainFrame());
      assert(root);
      await root.setContent(html);
    } else if (scenario.kind === 'shadow') {
      await page.setContent('<div id="host"></div>');
      await page.locator('#host').evaluate((host, markup) => {
        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = markup;
        for (const button of shadow.querySelectorAll('button')) button.addEventListener('click', () => {
          const output = shadow.querySelector('output');
          output.textContent = '1';
          shadow.host.dataset.clicked = button.id;
        });
      }, html.replace(/<script>[\s\S]*?<\/script>/, ''));
    } else {
      await page.setContent(html);
    }
    assert.equal(await root.locator(scenario.old).count(), 0, scenario.id);
    const candidates = await root.locator('section button').evaluateAll((buttons) => buttons.map((button) => ({
      id: button.id, role: 'button', name: button.textContent.trim(),
      scope: button.parentElement.querySelector('span').textContent.trim(),
      testId: button.getAttribute('data-testid') ?? undefined,
    })));
    const result = proposeRepair({
      failure: 'locator_missing',
      knownTarget: scenario.hasBaseline === false ? undefined : scenario.target,
      candidates,
    });
    let outcome;
    let clicked;
    if (result.status === 'refused') {
      outcome = scoreRefusal(scenario.expected);
    } else {
      const index = candidates.findIndex((candidate) => candidate.id === result.candidateId);
      const element = root.locator('section button').nth(index);
      if (await element.count() !== 1 || !(await element.isVisible())) {
        outcome = scoreRefusal(scenario.expected);
      } else {
        await element.click();
        clicked = scenario.kind === 'shadow'
          ? await page.locator('#host').getAttribute('data-clicked')
          : await root.locator('body').getAttribute('data-clicked');
        const assertionPassed = await root.locator('output').textContent() === '1';
        outcome = score(scenario.expected, clicked, assertionPassed);
      }
    }
    rows.push({ case: scenario.id, expected: scenario.expected, clicked, outcome, reason: result.status === 'refused' ? result.reason : undefined });
  }
} finally {
  await browser.close();
}
console.table(rows.map(({ case: name, expected, clicked, outcome }) => ({ case: name, expected, clicked, outcome })));
const counts = Object.fromEntries(['correct_repair', 'correct_refusal', 'false_pass', 'missed_repair', 'replay_failed']
  .map((key) => [key, rows.filter((row) => row.outcome === key).length]));
console.log(JSON.stringify({ counts, rows }));
assert.equal(counts.false_pass, 0, 'A wrong click or required refusal became a false pass');
