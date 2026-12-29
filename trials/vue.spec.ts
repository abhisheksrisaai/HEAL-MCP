import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect } from '@playwright/test';
import { test } from '../src/playwright';

// Build copies of the upstream Vue app. No edits to the user's checkout.
function build(app: string, folder: string, variant: string) {
  mkdirSync(folder, { recursive: true });
  for (const entry of ['index.html', 'src', 'public', 'vite.config.js', 'package.json']) {
    cpSync(join(app, entry), join(folder, entry), { recursive: true });
  }
  symlinkSync(join(app, 'node_modules'), join(folder, 'node_modules'), 'junction');
  for (const file of ['TodoHeader.vue', 'TodoFooter.vue']) {
    const path = join(folder, 'src/components', file);
    let source = readFileSync(path, 'utf8');
    if (!source.includes('id="new-todo-input"')) {
      source = source.replace('class="new-todo"', 'class="new-todo" id="new-todo-input"');
    }
    if (!source.includes('id="clear-completed-btn"')) {
      source = source.replace('class="clear-completed"', 'class="clear-completed" id="clear-completed-btn"');
    }
    if (variant === 'C1') source = source.replace('class="new-todo"', 'class="todo-input"');
    if (variant === 'C2' || variant === 'C3') source = source.replace('>Clear completed<', '>Clear finished<');
    if (variant === 'C3') source = source.replace('>All<', '>Everything<').replace('>Completed<', '>Done<');
    if (variant === 'C4') source = source.split('\n').filter(line => !line.includes('clear-completed')).join('\n');
    writeFileSync(path, source);
  }
  execFileSync('npm', ['run', 'build'], {cwd: folder, stdio:'pipe'});
  return join(folder, 'dist');
}

test('TodoMVC Vue: capture, mutate, repair and verify real effects', async ({page,heal}, info) => {
  if (!process.env.TODOMVC_VUE_DIR) throw new Error('Set TODOMVC_VUE_DIR to the installed examples/vue checkout.');
  const app = resolve(process.env.TODOMVC_VUE_DIR);
  const cases = ['C1','C2','C3','C4'];
  const paths = new Map(['baseline', ...cases].map(id => [id, build(app,info.outputPath(id),id)]));
  let variant = 'baseline';
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://todo.test') return route.abort();
    const asset = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (asset !== 'index.html' && !/^assets\/[\w.-]+\.(js|css)$/.test(asset)) return route.abort();
    await route.fulfill({path:join(paths.get(variant)!, asset)});
  });
  const items = page.locator('.todo-list > li');
  const input = page.getByPlaceholder('What needs to be done?');
  const prepare = async (header: boolean) => {
    await page.goto('http://todo.test/');
    await input.waitFor();
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(input).toBeVisible();
    if (!header) {
      for (const task of ['Completed task','Active task']) {
        await input.fill(task);
        await input.press('Enter');
      }
      await items.first().locator('input.toggle').check();
      await expect(items).toHaveCount(2);
    }
  };
  const options = (header: boolean) => ({
    originalSelector:header ? '.new-todo' : 'button:has-text("Clear completed")',
    target: header ? {role:'textbox',name:'What needs to be done?',scope:'todos'}
      : {role:'button',name:'Clear completed',scope:'AllActiveCompleted'},
    scopeSelector: header ? 'header' : 'footer', scopeLabelSelector: header ? 'h1' : 'ul.filters',
    fingerprintDirectory:info.outputPath('fingerprints'),timeout:300,
  });
  for (const header of [true,false]) for (let i=0; i<2; i++) {
    await prepare(header);
    expect(await heal.checkLocator({...options(header),record:true,trustStableId:true})).toBeNull();
  }
  for (variant of cases) for (const trustStableId of [false,true]) {
    const header = variant === 'C1';
    const check = options(header);
    await prepare(header);
    expect(await page.locator(check.originalSelector).count()).toBe(0);
    let acted = false;
    const report = await heal.checkLocator({...check,trustStableId,verifyEffect:async locator => {
      acted = true;
      if (header) {
        await locator.fill('Added task');
        await locator.press('Enter');
        await expect(items).toHaveText(['Added task']);
      } else {
        await locator.click();
        await expect(items).toHaveText(['Active task']);
      }
      return true;
    }});
    expect(report).toBeTruthy();
    const result = report!.repair;
    expect(report!.anchor).toBe(trustStableId ? 'engaged' : 'absent');
    expect(report!.healMode).toBe('balanced');
    if (trustStableId) {
      const candidates = report!.evidence.candidates;
      expect(candidates.some(c => c.observedAbsent?.includes('domIdHash'))).toBe(true);
      expect(candidates.filter(c => c.domIdHash)).toHaveLength(variant === 'C4' ? 0 : 1);
    }
    console.log('VUE', variant, trustStableId, result.status, result.confidence,
      result.status === 'refused' ? result.reason : report!.verification.tier, report!.anchorReason);
    const shouldAct = header || (variant === 'C2' && trustStableId);
    expect.soft(acted).toBe(shouldAct);
    expect.soft(report!.verification.tier).toBe(shouldAct ? 'effect_verified' : 'proposed');
    if (!shouldAct) expect.soft(result.status).toBe('refused');
  }
});
