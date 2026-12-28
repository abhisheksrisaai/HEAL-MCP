import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { errors, test as base, type Frame, type Locator, type Page } from '@playwright/test';
import { normalize, proposeRepair, type Candidate, type Identity, type RepairRequest } from './heal_mcp/repair';

type Root = Page | Frame;
type Role = Parameters<Page['getByRole']>[0];
type LocatorCheck = {
  root?: Root;
  originalSelector: string;
  target: Identity;
  scopeSelector: string;
  scopeLabelSelector: string;
  timeout?: number;
  includeHidden?: boolean;
};
type BrowserVerification =
  | { status: 'not_proposed'; tier: 'proposed' }
  | { status: 'unverified'; tier: 'proposed'; reason: 'scope_not_unique' | 'locator_not_unique' | 'locator_hidden' }
  | { status: 'matched_in_browser'; tier: 'matched_in_browser'; reason: 'disabled' | 'unstable' | 'obscured' }
  | { status: 'action_ready'; tier: 'action_ready' };

const interactive = 'button,input,select,textarea,a[href],[role="button"],[role="link"],[role="textbox"],[role="checkbox"],[role="radio"],[role="combobox"],[role="switch"]';

function fixtureConfig() {
  const path = resolve(process.env.HEAL_MCP_CONFIG ?? '.healmcp.json');
  let raw;
  try {
    raw = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  } catch {
    throw new TypeError('Invalid HEAL-MCP config field: config.');
  }
  const config = {
    threshold: raw.threshold ?? 0.85, margin: raw.margin ?? 0.15,
    includeHidden: raw.includeHidden ?? true, locatorTimeoutMs: raw.locatorTimeoutMs ?? 2000,
  };
  for (const field of ['threshold', 'margin'] as const) {
    if (typeof config[field] !== 'number' || !Number.isFinite(config[field]) || config[field] < 0 || config[field] > 1) {
      throw new RangeError(`Invalid HEAL-MCP config field: ${field}.`);
    }
  }
  if (typeof config.includeHidden !== 'boolean') throw new TypeError('Invalid HEAL-MCP config field: includeHidden.');
  if (typeof config.locatorTimeoutMs !== 'number' || !Number.isFinite(config.locatorTimeoutMs) || config.locatorTimeoutMs <= 0) {
    throw new RangeError('Invalid HEAL-MCP config field: locatorTimeoutMs.');
  }
  return config;
}

function accessibleIdentity(snapshot: string): { role?: string; name?: string } {
  const first = snapshot.split('\n').find((line) => line.trim().startsWith('- '))?.trim();
  const match = first?.match(/^- ([\w-]+)(?: "([^"]*)")?/);
  return { role: match?.[1], name: match?.[2] };
}

async function inspectFailure(root: Root, options: LocatorCheck) {
  const { target, scopeSelector, scopeLabelSelector, originalSelector } = options;
  const config = fixtureConfig();
  const timeout = options.timeout ?? config.locatorTimeoutMs;
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new RangeError('Locator check timeout must be a positive number of milliseconds.');
  }
  const original = root.locator(originalSelector);
  let failure: RepairRequest['failure'];
  if (await original.count() > 1) {
    failure = 'unknown';
  } else {
    try {
      await original.waitFor({ state: 'attached', timeout });
      return null;
    } catch (error) {
      if (String(error).includes('strict mode violation')) failure = 'unknown';
      else if (error instanceof errors.TimeoutError) {
        failure = await original.count() === 0 ? 'locator_missing' : 'timing';
      } else throw error;
    }
  }
  const candidates: Candidate[] = [];
  const scopes = root.locator(scopeSelector);
  if (failure === 'locator_missing') {
    for (const scope of await scopes.all()) {
      const labels = await scope.locator(scopeLabelSelector).allTextContents();
      const scopeName = labels.length === 1 ? labels[0].trim() : undefined;
      for (const element of await scope.locator(interactive).all()) {
        if ((options.includeHidden ?? config.includeHidden) === false && !(await element.isVisible())) continue;
        const identity = accessibleIdentity(await element.ariaSnapshot());
        identity.name ??= (await element.getAttribute('aria-label')) ?? (await element.textContent())?.trim() ?? undefined;
        identity.role ??= await element.evaluate((node) => node.localName === 'button' ? 'button' : node.getAttribute('role') ?? undefined);
        const testId = await element.getAttribute('data-testid');
        candidates.push({
          id: String(candidates.length + 1), scope: scopeName, ...identity,
          testId: testId ?? undefined,
          observedAbsent: testId === null ? ['testId'] : [],
          elementId: (await element.getAttribute('id')) ?? undefined,
          tag: await element.evaluate((node) => node.localName),
          inputType: (await element.getAttribute('type')) ?? undefined,
          placeholder: (await element.getAttribute('placeholder')) ?? undefined,
        });
      }
    }
  }
  const evidence: RepairRequest = { failure, knownTarget: target, candidates, evidenceVersion: 1 };
  const repair = proposeRepair({
    ...evidence, matchingConfig: { threshold: config.threshold, margin: config.margin },
  });
  const verification = await verifyInBrowser();
  return { originalSelector, documentUrl: root.url(), evidenceVersion: 1, evidence, repair, verification };

  async function verifyInBrowser(): Promise<BrowserVerification> {
    if (repair.status !== 'proposed') return { status: 'not_proposed', tier: 'proposed' };
    const chosen = candidates.find((candidate) => candidate.id === repair.candidateId);
    if (!chosen) return { status: 'unverified', tier: 'proposed', reason: 'locator_not_unique' };
    const testIdMatched = repair.evidence.some((item) =>
      item.candidateId === repair.candidateId && item.matches.includes('testId'));
    const expectedScopes = testIdMatched && chosen.scope ? [chosen.scope].flat()
      : Array.isArray(target.scope) ? target.scope
        : target.scope ? [target.scope] : chosen.scope ? [chosen.scope].flat() : [];
    const matchingScopes: Locator[] = [];
    for (const scope of await scopes.all()) {
      const labels = await scope.locator(scopeLabelSelector).allTextContents();
      if (labels.length === 1 && expectedScopes.some((label) => normalize(label) === normalize(labels[0]))) {
        matchingScopes.push(scope);
      }
    }
    if (matchingScopes.length !== 1) return { status: 'unverified', tier: 'proposed', reason: 'scope_not_unique' };
    const scope = matchingScopes[0];
    const element = chosen.testId
      ? scope.getByTestId(chosen.testId)
      : chosen.role && chosen.name !== undefined
        ? scope.getByRole(chosen.role as Role, { name: chosen.name, exact: true, includeHidden: true })
        : null;
    if (chosen.testId && await root.getByTestId(chosen.testId).count() !== 1) {
      return { status: 'unverified', tier: 'proposed', reason: 'locator_not_unique' };
    }
    if (!element || await element.count() !== 1) {
      return { status: 'unverified', tier: 'proposed', reason: 'locator_not_unique' };
    }
    if (!(await element.isVisible())) return { status: 'unverified', tier: 'proposed', reason: 'locator_hidden' };
    if (!(await element.isEnabled())) return { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'disabled' };
    const first = await element.boundingBox();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = await element.boundingBox();
    if (!first || !second || Object.keys(first).some((key) => first[key as keyof typeof first] !== second[key as keyof typeof second])) {
      return { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'unstable' };
    }
    const unobscured = await element.evaluate((node) => {
      const bounds = node.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      return hit === node || (hit !== null && node.contains(hit));
    });
    if (!unobscured) return { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'obscured' };
    return { status: 'action_ready', tier: 'action_ready' };
  }
}

export type LocatorFailureReport = NonNullable<Awaited<ReturnType<typeof inspectFailure>>>;
export const test = base.extend<{
  heal: { checkLocator: (options: LocatorCheck) => Promise<LocatorFailureReport | null> };
}>({
  heal: async ({ page }, use, testInfo) => {
    await use({
      async checkLocator(options) {
        const report = await inspectFailure(options.root ?? page, options);
        if (report) {
          await testInfo.attach('heal-mcp-locator-evidence', {
            body: JSON.stringify(report), contentType: 'application/json',
          });
        }
        return report;
      },
    });
  },
});
