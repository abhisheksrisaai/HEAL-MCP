import { errors, test as base, type Frame, type Page } from '@playwright/test';
import { proposeRepair, type RepairRequest } from './heal_mcp/repair';

type Root = Page | Frame;
type Role = Parameters<Page['getByRole']>[0];

type LocatorCheck = {
  root?: Root;
  originalSelector: string;
  target: { role: Role; name: string; scope: string };
  scopeSelector: string;
  scopeLabelSelector: string;
  timeout: number;
};

type BrowserVerification =
  | { status: 'not_proposed' }
  | { status: 'unverified'; reason: 'scope_not_unique' | 'locator_not_unique' | 'locator_hidden' }
  | { status: 'matched_in_browser' };

async function inspectFailure(root: Root, options: LocatorCheck) {
  const { target, scopeSelector, scopeLabelSelector, originalSelector, timeout } = options;
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new RangeError('Locator check timeout must be a positive number of milliseconds.');
  }
  const original = root.locator(originalSelector);
  try {
    await original.waitFor({ state: 'attached', timeout });
    return null;
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
  }

  const candidates: Array<RepairRequest['candidates'][number]> = [];
  const scopes = root.locator(scopeSelector);
  const candidateOptions = { name: target.name, exact: true, includeHidden: true };
  const failure = await original.count() === 0 ? 'locator_missing' : 'timing';
  if (failure === 'locator_missing') {
    for (const scope of await scopes.all()) {
      const labels = await scope.locator(scopeLabelSelector).allTextContents();
      const scopeName = labels.length === 1 ? labels[0].trim() : undefined;
      const count = await scope.getByRole(target.role, candidateOptions).count();
      for (let index = 0; index < count; index++) {
        candidates.push({
          id: String(candidates.length + 1), role: target.role, name: target.name, scope: scopeName,
        });
      }
    }
  }

  const evidence: RepairRequest = { failure, knownTarget: target, candidates };
  const repair = proposeRepair(evidence);
  const verification: BrowserVerification = await verifyInBrowser();
  return { originalSelector, documentUrl: root.url(), evidence, repair, verification };

  async function verifyInBrowser(): Promise<BrowserVerification> {
    if (repair.status !== 'proposed') return { status: 'not_proposed' };
    const { locator } = repair;
    const label = root.locator(scopeLabelSelector).and(root.getByText(locator.scope, { exact: true }));
    const scope = scopes.filter({ has: label });
    if (await scope.count() !== 1 || await scope.locator(scopeLabelSelector).count() !== 1) {
      return { status: 'unverified', reason: 'scope_not_unique' };
    }
    const element = scope.getByRole(target.role, { name: locator.name, exact: true, includeHidden: true });
    if (await element.count() !== 1) return { status: 'unverified', reason: 'locator_not_unique' };
    if (!(await element.isVisible())) return { status: 'unverified', reason: 'locator_hidden' };
    return { status: 'matched_in_browser' };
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
