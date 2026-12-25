import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, errors } from '@playwright/test';
import { proposeRepair } from '../src/heal_mcp/repair.ts';
import { cases, renderFixture } from './comparison-cases.mjs';
import { score, scoreRefusal } from './score.mjs';

const { AUTOHEAL_DIR, HEALWRIGHT_PYTHON } = process.env;
if (!AUTOHEAL_DIR || !HEALWRIGHT_PYTHON) {
  throw new Error('Set AUTOHEAL_DIR to a built AutoHeal checkout and HEALWRIGHT_PYTHON to the Healwright environment.');
}

const timeout = Number(process.env.HEAL_BENCH_TIMEOUT_MS ?? 500);
assert(Number.isFinite(timeout) && timeout > 0, 'Use a positive HEAL_BENCH_TIMEOUT_MS');
process.env.OPENCODE_API_KEY = '';
process.env.OPENCODE_GO_API_KEY = '';
const require = createRequire(import.meta.url);
const upstream = (module) => require(resolve(AUTOHEAL_DIR, 'dist/src', module));
const { HealerAgent } = upstream('agents/healer/HealerAgent.js');
const { captureA11ySnapshot } = upstream('helpers/captureA11y.js');
const { healingConfig } = upstream('config/healing.config.js');
const knowledgeDir = await mkdtemp(join(tmpdir(), 'heal-mcp-benchmark-'));
const pythonScript = fileURLToPath(new URL('run_healwright.py', import.meta.url));

function healMcp(page, scenario, elements) {
  const candidates = elements.map(({ element_id: id, text, scope }) => ({ id, role: 'button', name: text, scope }));
  const result = proposeRepair({
    failure: 'locator_missing', knownTarget: scenario.hasBaseline === false ? undefined : scenario.target, candidates,
  });
  if (result.status === 'refused') return { reason: result.reason };
  const { scope, name } = result.locator;
  const row = page.locator('section').filter({ has: page.locator('span').and(page.getByText(scope, { exact: true })) });
  return { locator: row.getByRole('button', { name, exact: true, includeHidden: true }), requireVisible: true };
}

async function autoHeal(page, scenario) {
  healingConfig.knowledgeBasePath = join(knowledgeDir, `${scenario.id}.json`);
  const healer = new HealerAgent();
  const intent = `Click ${scenario.target.name} for ${scenario.target.scope}`;
  const result = await healer.handleFailure({
    type: 'locator_break', oldSelector: scenario.old, stepIndex: 0,
    errorMessage: `Selector ${scenario.old} failed`, currentUrl: page.url(), timestamp: new Date(),
    testContext: { testId: scenario.id, testName: scenario.id, intent, stepIndex: 0, startTime: new Date(), environment: 'benchmark' },
    accessibilityTree: await captureA11ySnapshot(page),
  });
  if (!result.success || !result.newSelector) return { reason: result.explanation };
  return { locator: healer.resolveLocator(page, result.newSelector), selector: result.newSelector };
}

function healwright(page, scenario, elements) {
  const output = execFileSync(HEALWRIGHT_PYTHON, [pythonScript], {
    input: JSON.stringify({ old: scenario.old, url: page.url(), elements }),
    encoding: 'utf8', timeout: timeout * 10,
    env: { ...process.env, AWARSE_MOCK_HEAL: 'false' },
  });
  const { repaired_selector: selector } = JSON.parse(output);
  return selector ? { locator: page.locator(selector), selector } : { reason: 'no_selector' };
}

const adapters = { 'heal-mcp': healMcp, AutoHeal: autoHeal, Healwright: healwright };
const browser = await chromium.launch();
const rows = [];
try {
  const page = await browser.newPage({ offline: true });
  for (const scenario of cases) {
    const html = renderFixture(scenario.buttons);
    for (const [healer, propose] of Object.entries(adapters)) {
      await page.setContent(html);
      assert.equal(await page.locator(scenario.old).count(), 0, `${scenario.id}: original selector must be broken`);
      const elements = await page.locator('section button').evaluateAll((buttons) => buttons.map((element, index) => ({
        index, tag_name: element.localName, element_id: element.id, text: element.textContent,
        role: 'button', generated_selector: `#${CSS.escape(element.id)}`,
        scope: element.parentElement.querySelector('span').textContent,
        attributes: Object.fromEntries(Array.from(element.attributes, ({ name, value }) => [name, value])),
      })));
      const { locator, selector, reason, requireVisible } = await propose(page, scenario, elements);
      const row = { healer, case: scenario.id, expected: scenario.expected, selector, reason };
      if (!locator || (requireVisible && (await locator.count() !== 1 || !(await locator.isVisible())))) {
        rows.push({ ...row, reason: reason ?? 'browser_verification_failed', outcome: scoreRefusal(scenario.expected) });
        continue;
      }
      try {
        await locator.click({ timeout });
      } catch (error) {
        if (!(error instanceof errors.TimeoutError) && !String(error.message).includes('strict mode violation')) throw error;
        rows.push({ ...row, reason: 'locator_did_not_resolve_to_one_actionable_element', outcome: 'replay_failed' });
        continue;
      }
      const clicked = await page.locator('body').getAttribute('data-clicked');
      const assertionPassed = await page.locator('output').textContent() === '1';
      rows.push({ ...row, clicked, assertionPassed, outcome: score(scenario.expected, clicked, assertionPassed) });
    }
  }
} finally {
  await browser.close();
}

console.table(rows.map(({ healer, case: id, expected, clicked, outcome }) => ({ healer, id, expected, clicked, outcome })));
const outcomes = ['correct_repair', 'correct_refusal', 'false_pass', 'missed_repair', 'replay_failed'];
console.table(Object.fromEntries(Object.keys(adapters).map((healer) => [healer, Object.fromEntries(outcomes.map((outcome) => [
  outcome, rows.filter((row) => row.healer === healer && row.outcome === outcome).length,
]))])));
console.log(JSON.stringify(rows));
const ownRows = rows.filter((row) => row.healer === 'heal-mcp');
assert.equal(ownRows.filter((row) => row.outcome === 'false_pass').length, 0);
assert(ownRows.filter((row) => row.expected === null).every((row) => row.outcome === 'correct_refusal'));
assert(ownRows.some((row) => row.outcome === 'correct_repair'));
