import { test } from '../src/playwright';
import { expect } from '@playwright/test';
import { writeFileSync, readFileSync, readdirSync } from 'node:fs';

test('live scan and review inbox never execute actions or persist the old selector', async ({page, heal}, info) => {
  const previous = process.env.HEAL_MCP_CONFIG;
  const proposalInbox = info.outputPath('inbox');
  const reviewMemory = info.outputPath('reviews');
  process.env.HEAL_MCP_CONFIG = info.outputPath('project.json');
  try {
    writeFileSync(process.env.HEAL_MCP_CONFIG, JSON.stringify({proposalInbox, reviewMemory}));
    await page.setContent('<section><h2>Profile</h2><button id="new" onclick="this.remove()">Save</button></section>');
    const target = { role:'button', name:'Save', scope:'Profile' };
    const options = { target, scopeSelector:'section', scopeLabelSelector:'h2', originalSelector:'#secret', timeout:60 };
    const result = await heal.scan([{...options, originalSelector:'#new'}, options]);
    expect(result.checks[0].report).toBeNull();
    expect(result.checks[1].report?.verification.tier).toBe('action_ready');
    expect(JSON.stringify(result)).not.toContain('#secret');
    await expect(heal.scan([{ ...options, verifyEffect: async () => true }])).rejects.toThrow();
    await heal.checkLocator(options);
    const stored = readFileSync(proposalInbox + '/' + readdirSync(proposalInbox)[0], 'utf8');
    expect(JSON.parse(stored).status).toBe('pending');
    expect(stored).not.toContain('#secret');
    writeFileSync(reviewMemory, JSON.stringify({locator:target, verdict:'rejected'}));
    expect((await heal.checkLocator(options))?.repair.status).toBe('refused');
    expect(await page.locator('button').count()).toBe(1);
  } finally {
    if (previous) process.env.HEAL_MCP_CONFIG = previous;
    else delete process.env.HEAL_MCP_CONFIG;
  }
});
