import { audit } from './audit';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { errors, test as base, type Frame, type Locator, type Page } from '@playwright/test';
import { normalize, proposeRepair, type Candidate, type Identity, type RepairRequest } from './heal_mcp/repair';
import { fingerprintHistory, anchorStatus, preferredLocator, alignTrees, classify, digest, failureHistory, loadFingerprint, matchesPattern, saveFingerprint, type TemporalSample } from './heal_mcp/capture';
import { scopeText, uniqueIdHash, contextOf, enumerate, responsiveTwin, scrollList, virtualPosition } from './browser-capture';

type ClickPosition = { x: number; y: number };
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
  record?: boolean;
  trustStableId?: boolean;
  fingerprintDirectory?: string;
  healMode?: 'conservative' | 'balanced' | 'aggressive';
  stepKind?: 'action' | 'verify' | 'wait';
  allowObservationHealing?: boolean;
  testName?: string;
  stepName?: string;
  tier2?: boolean;
  virtualizedSelector?: string;
  screenshot?: boolean;
  verifyEffect?: (locator: Locator, position?: ClickPosition) => Promise<boolean>;
};
type BrowserVerification =
  | { status: 'not_proposed'; tier: 'proposed' }
  | { status: 'unverified'; tier: 'proposed'; reason: 'scope_not_unique' | 'locator_not_unique' | 'locator_hidden' }
  | { status: 'matched_in_browser'; tier: 'matched_in_browser'; reason: 'disabled' | 'unstable' | 'obscured' }
  | { status: 'action_ready'; tier: 'action_ready'; position?: ClickPosition };
type EffectVerification = BrowserVerification | { status: 'effect_verified'; tier: 'effect_verified'; position?: ClickPosition };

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
    testIdAttribute: raw.testIdAttribute ?? 'data-testid',
    fingerprintDirectory: raw.fingerprintDirectory ?? '.heal/fingerprints',
    healMode: raw.healMode ?? 'balanced',
    noHealSelectors: raw.noHealSelectors ?? [],
    noHealTests: raw.noHealTests ?? [], noHealSteps: raw.noHealSteps ?? [],
    tier2Threshold: raw.tier2Threshold ?? 0.98, tier2Margin: raw.tier2Margin ?? 0.25,
    scrollSteps: raw.scrollSteps ?? 5, scrollTimeoutMs: raw.scrollTimeoutMs ?? 500,
    auditLog: process.env.HEAL_MCP_AUDIT_LOG ?? raw.auditLog,
    reviewMemory: raw.reviewMemory ?? '.heal/reviews.jsonl',
    proposalInbox: raw.proposalInbox ?? 'heal-proposals',
  };
  for (const field of ['threshold', 'margin', 'tier2Threshold', 'tier2Margin'] as const) {
    if (typeof config[field] !== 'number' || !Number.isFinite(config[field]) || config[field] < 0 || config[field] > 1) {
      throw new RangeError(`Invalid HEAL-MCP config field: ${field}.`);
    }
  }
  for (const field of ['scrollSteps', 'scrollTimeoutMs'] as const) {
    if (!Number.isInteger(config[field]) || config[field] < 1) throw new TypeError(`Invalid HEAL-MCP config field: ${field}.`);
  }
  for (const field of ['noHealTests', 'noHealSteps'] as const) {
    if (!Array.isArray(config[field]) || !config[field].every((item: unknown) => typeof item === 'string')) {
      throw new TypeError(`Invalid HEAL-MCP config field: ${field}.`);
    }
  }
  if (typeof config.includeHidden !== 'boolean') throw new TypeError('Invalid HEAL-MCP config field: includeHidden.');
  if (typeof config.testIdAttribute !== 'string' || !/^[a-zA-Z_][\w-]*$/.test(config.testIdAttribute)) {
    throw new TypeError('Invalid HEAL-MCP config field: testIdAttribute.');
  }
  if (!['conservative', 'balanced', 'aggressive'].includes(config.healMode)) throw new TypeError('Invalid HEAL-MCP config field: healMode.');
  if (!Array.isArray(config.noHealSelectors) || !config.noHealSelectors.every((item: unknown) => typeof item === 'string')) {
    throw new TypeError('Invalid HEAL-MCP config field: noHealSelectors.');
  }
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

// Playwright click positions are relative to the padding box, not the viewport.
async function clickPoint(element: Locator) {
  return element.evaluate(node => {
    const rect = node.getBoundingClientRect();
    function hitsTarget(x: number, y: number): boolean {
      let hit = document.elementFromPoint(x, y);
      while (hit?.shadowRoot && hit !== node) {
        const nested = hit.shadowRoot.elementFromPoint(x, y);
        if (!nested || nested === hit) break;
        hit = nested;
      }
      return hit === node || (hit !== null && node.contains(hit));
    }
    if (hitsTarget(rect.left + rect.width / 2, rect.top + rect.height / 2)) return 'center' as const;
    const fractions = [0.5, 0.25, 0.75, 0.1, 0.9];
    for (const fy of fractions) for (const fx of fractions) {
      const x = Math.floor(node.clientWidth * fx);
      const y = Math.floor(node.clientHeight * fy);
      if (x > 0 && y > 0 && hitsTarget(rect.left + node.clientLeft + x, rect.top + node.clientTop + y)) {
        return {x, y};
      }
    }
    return null;
  });
}

// A selector can keep resolving yet point at a different control after a refactor.
// Compare the live identity against the latest recording; any drift is reported,
// never silently treated as a pass. Detection failures must not break a passing locator.
async function detectRetarget(root: Root, original: Locator, baseline: { identity: Identity; trustedIdHash?: string; context?: { ancestors?: string[] } }, options: LocatorCheck, scopeLabelSelector: string) {
  const config = fixtureConfig();
  const accessible = accessibleIdentity(await original.ariaSnapshot());
  const context = await contextOf(original, scopeLabelSelector);
  const observed: Identity = { role: accessible.role, name: accessible.name };
  if (context.ancestors.length) observed.scope = context.ancestors;
  const testId = await original.getAttribute(config.testIdAttribute);
  if (testId) observed.testId = testId;
  const recorded: Identity = baseline.identity;
  const fields: string[] = [];
  const same = (a?: string, b?: string) => normalize(a ?? '') === normalize(b ?? '');
  if (!same(recorded.role, observed.role)) fields.push('role');
  if (!same(recorded.name, observed.name)) fields.push('name');
  const scopes = (value: Identity['scope']) => [value ?? []].flat().map((entry) => normalize(entry));
  // A recorded scope that fell back to the caller-provided target (no DOM-derived
  // ancestors at record time) is not comparable against a live empty scope.
  const recordedScopeDerived = !baseline.context || (baseline.context.ancestors?.length ?? 0) > 0;
  if (recordedScopeDerived && scopes(recorded.scope).length && JSON.stringify(scopes(recorded.scope)) !== JSON.stringify(scopes(observed.scope))) fields.push('scope');
  if (recorded.testId && recorded.testId !== observed.testId) fields.push('testId');
  let stableId: 'match' | 'mismatch' | undefined;
  if (options.trustStableId && baseline.trustedIdHash) {
    stableId = (await uniqueIdHash(root, original)) === baseline.trustedIdHash ? 'match' : 'mismatch';
    if (stableId === 'mismatch') fields.push('stableId');
  }
  if (!fields.length) return null;
  return { fields, recorded, observed, ...(stableId ? { stableId } : {}) };
}

async function inspectFailure(root: Root, options: LocatorCheck, scanning = false) {
  const { scopeSelector, scopeLabelSelector, originalSelector } = options;
  const config = fixtureConfig();
  const fingerprintDirectory = options.fingerprintDirectory ?? config.fingerprintDirectory;
  const recordings = options.record ? [] : fingerprintHistory(fingerprintDirectory, originalSelector);
  const baseline = recordings.at(-1);
  const {anchor, anchorReason, hashes: stableIdHistory} = anchorStatus(recordings, options.trustStableId === true);
  const mode = options.healMode ?? config.healMode;
  const target = baseline?.identity ?? options.target;
  const timeout = options.timeout ?? config.locatorTimeoutMs;
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new RangeError('Locator check timeout must be a positive number of milliseconds.');
  }
  const original = root.locator(originalSelector);
  if (config.noHealSelectors.some((pattern: string) => matchesPattern(originalSelector, pattern)) ||
    config.noHealTests.some((pattern: string) => matchesPattern(options.testName ?? '', pattern)) ||
    config.noHealSteps.some((pattern: string) => matchesPattern(options.stepName ?? '', pattern)) ||
    ((options.stepKind === 'verify' || options.stepKind === 'wait') && !options.allowObservationHealing)) {
    return {
      originalSelector, evidenceVersion: 1, healMode: mode, anchor: 'absent' as const, anchorReason: 'excluded',
      evidence: { failure: 'unknown', knownTarget: target, candidates: [], evidenceVersion: 1 } as RepairRequest,
      repair: proposeRepair({ failure: 'unknown', candidates: [] }),
      verification: { status: 'not_proposed', tier: 'proposed' } as BrowserVerification,
      classification: 'unsupported', retryRecommended: false, excluded: true,
      temporal: [] as TemporalSample[], limitations: [] as { type: string; detail: string }[],
      traversal: { bounded: true, maxPasses: 0, deadlineReached: false }, captureTier: 1,
    };
  }
  const temporal: TemporalSample[] = [];
  const history = failureHistory(config.auditLog, originalSelector);
  const logOutcome = (outcome: 'passed' | 'failed') => {
    if (!config.auditLog) return;
    mkdirSync(dirname(config.auditLog), { recursive: true });
    audit(config.auditLog, {
      event: 'locator_check', locatorHash: digest(originalSelector), outcome, durationMs: Date.now() - started,
    });
  };
  const sample = async () => {
    const count = await original.count();
    temporal.push({
      elapsedMs: Date.now() - started, count,
      visible: count === 1 && await original.isVisible(),
      enabled: count === 1 && await original.isEnabled(),
    });
  };
  const started = Date.now();
  await sample();
  let failure: RepairRequest['failure'];
  if (await original.count() > 1) {
    failure = 'unknown';
  } else {
    try {
      try {
        await original.waitFor({ state: 'attached', timeout: timeout / 2 });
      } catch (error) {
        if (!(error instanceof errors.TimeoutError)) throw error;
        await sample();
        await original.waitFor({ state: 'attached', timeout: Math.max(1, timeout - (Date.now() - started)) });
      }
      if (options.record) {
        const accessible = accessibleIdentity(await original.ariaSnapshot());
        const context = await contextOf(original, scopeLabelSelector);
        const fallback = options.target.scope;
        const testId = await original.getAttribute(config.testIdAttribute);
        const bounds = await original.boundingBox();
        const viewport = await original.evaluate(() => ({ width: innerWidth, height: innerHeight }));
        const attributes = await original.evaluate((node) => ({
          elementId: node.id, tag: node.localName,
          inputType: node.getAttribute('type') ?? '', placeholder: node.getAttribute('placeholder') ?? '',
          ariaLabel: node.getAttribute('aria-label') ?? '', visibleText: node.textContent ?? '',
        }));
        saveFingerprint(fingerprintDirectory, originalSelector, {
          evidenceVersion: 1, identity: {
            role: accessible.role, name: accessible.name,
            scope: context.ancestors.length ? context.ancestors
              : Array.isArray(fallback) ? fallback.map(scopeText) : fallback && scopeText(fallback),
            ...(testId ? { testId } : {}),
          },
          ...(options.trustStableId ? {trustedIdHash: await uniqueIdHash(root, original)} : {}),
          recordedAt: new Date().toISOString(), visible: await original.isVisible(),
          enabled: await original.isEnabled(),
          siblingIndex: await original.evaluate((node) => [...node.parentElement!.children].indexOf(node)),
          visualRegion: bounds ? (bounds.x < viewport.width / 2 ? 'left' : 'right') + (bounds.y < viewport.height / 2 ? '-top' : '-bottom') : 'unknown',
          attributeHashes: Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, digest(value)])),
          context,
        });
      }
      if (!options.record && baseline) {
        try {
          const retargeted = await detectRetarget(root, original, baseline, options, scopeLabelSelector);
          if (retargeted) {
            logOutcome('failed');
            return {
              originalSelector, evidenceVersion: 1, healMode: mode, anchor, anchorReason,
              evidence: { failure: 'unknown', knownTarget: target, candidates: [], evidenceVersion: 1, temporal, stableIdHistory } as RepairRequest,
              repair: proposeRepair({ failure: 'unknown', candidates: [] }),
              verification: { status: 'not_proposed', tier: 'proposed' } as BrowserVerification,
              classification: 'selector_retargeted', retryRecommended: false,
              temporal, limitations: [] as { type: string; detail: string }[],
              traversal: { bounded: true, maxPasses: 0, deadlineReached: false },
              captureTier: 1, retargeted,
            };
          }
        } catch { /* Retarget detection must never break a passing locator. */ }
      }
      logOutcome('passed');
      return null;
    } catch (error) {
      if (String(error).includes('strict mode violation')) failure = 'unknown';
      else if (error instanceof errors.TimeoutError) {
        failure = await original.count() === 0 ? 'locator_missing' : 'timing';
      } else throw error;
    }
  }
  await sample();
  logOutcome('failed');
  let candidates: Candidate[] = [];
  let captured: Awaited<ReturnType<typeof enumerate>> = { entries: [], findings: [], limitations: [], traversal: { bounded: true, maxPasses: 0, deadlineReached: false } };
  const scopes = root.locator(scopeSelector);
  if (failure === 'locator_missing') {
    const captureOptions = { ...config, ...options, testIdAttribute: config.testIdAttribute,
      includeHidden: options.includeHidden ?? config.includeHidden };
    captured = await enumerate(root, captureOptions, 1);
    candidates = captured.entries.map((entry) => entry.candidate);
    if (options.tier2 && proposeRepair({ failure, knownTarget: target, candidates, stableIdHistory }).status === 'refused') {
      captured = await enumerate(root, captureOptions, 2);
      candidates = captured.entries.map((entry) => entry.candidate);
    }
  }
  const classification = classify(failure, temporal, history);
  if (classification.classification === 'timing' || classification.classification === 'flaky_suspect') failure = 'timing';
  const evidence: RepairRequest = { failure, knownTarget: target, candidates, evidenceVersion: 1, temporal, failureHistory: history, stableIdHistory };
  const presets = { conservative: { threshold: 0.98, margin: 0.25 }, balanced: { threshold: config.threshold, margin: config.margin }, aggressive: { threshold: 0.85, margin: 0.1 } };
  const request = {
    ...evidence, matchingConfig: candidates.some((item) => item.captureTier === 2)
      ? { threshold: Math.max(config.tier2Threshold, presets[mode as keyof typeof presets].threshold),
          margin: Math.max(config.tier2Margin, presets[mode as keyof typeof presets].margin) }
      : presets[mode as keyof typeof presets],
  };
  let repair = proposeRepair(request);
  let visibleOnly = false;
  if (repair.status === 'refused' && repair.reason === 'ambiguous_target' &&
      !options.virtualizedSelector && repair.confidence === 1 && !target.testId) {
    // A CSS-hidden twin may have a different ID. Re-score the visible subset
    // with the same recorded anchor so the visible control must still own it.
    const tied = repair.evidence.filter(item => stableIdHistory
      ? item.matches.includes('role') && item.matches.includes('name') && item.matches.includes('scope')
      : item.score === 1).map(item => item.candidateId);
    const twin = await responsiveTwin(captured.entries, tied);
    if (twin) {
      const eligible = candidates.filter(c => !tied.includes(c.id) || c.id === twin.candidate.id);
      const retry = proposeRepair({...request, candidates: eligible});
      if (retry.status === 'proposed' && retry.candidateId === twin.candidate.id) {
        visibleOnly = true;
        repair = {...retry, evidence: repair.evidence};
      }
    }
  }
  if (repair.status === 'proposed' && existsSync(config.reviewMemory)) {
    const id = repair.candidateId;
    const chosen = candidates.find(item => item.id === id)!;
    const key = ({ role, name, scope, testId }: Identity) => JSON.stringify({ role, name, scope, testId });
    const latest = readFileSync(config.reviewMemory, 'utf8').split('\n').filter(Boolean)
      .map(line => JSON.parse(line)).reverse().find(item => key(item.locator) === key(chosen));
    if (latest?.verdict === 'rejected') {
      repair = { status: 'refused', reason: 'no_matching_target', tier: 'proposed',
        confidence: repair.confidence, evidenceVersion: 1, evidence: repair.evidence };
    }
  }
  const preference = baseline ? preferredLocator(recordings) : undefined;
  let visualRegion: string | undefined;
  const selectedId = repair.status === 'proposed' ? repair.candidateId : undefined;
  const selected = captured.entries.find(item => item.candidate.id === selectedId);
  const list = options.virtualizedSelector && selected?.position && options.verifyEffect
    ? root.locator(options.virtualizedSelector) : undefined;
  let verification: EffectVerification;
  if (list && await list.count() !== 1) {
    verification = {status:'unverified', tier:'proposed', reason:'scope_not_unique'};
  } else if (list && selected?.position) {
    const initial = await list.evaluate(node => node.scrollTop);
    try {
      await scrollList(list, selected.position.top);
      verification = await verifyInBrowser();
    } finally {
      if (await list.count() === 1) await scrollList(list, initial);
    }
  } else {
    verification = await verifyInBrowser();
  }
  return { originalSelector, healMode: mode, matchingConfig: request.matchingConfig,
    anchor, anchorReason, visibleOnly, ...(list ? { requiresRemount: true } : {}),
    visualRegion, findings: captured.findings, preference, scopeSelector,
    evidenceVersion: 1, evidence, repair, verification, temporal, ...classification,
    captureTier: candidates.some((item) => item.captureTier === 2) ? 2 : 1,
    limitations: captured.limitations, traversal: captured.traversal };

  async function stillSelected(element: Locator) {
    if (stableIdHistory) {
      if (await uniqueIdHash(root, element) !== stableIdHistory[0] || !selected) return false;
      const {role, name} = selected.candidate;
      if (!role || !name || await element.and(root.getByRole(role as Role, {name, exact:true})).count() !== 1) return false;
    }
    if (visibleOnly) {
      return selected && await element.count() === 1 && await element.evaluate((node, key) =>
        Reflect.get(node, Symbol.for('heal-mcp-capture-id')) === key, selected.nodeKey);
    }
    if (list && selected?.position && options.virtualizedSelector) {
      const current = await virtualPosition(element, options.virtualizedSelector);
      if (current?.key !== selected.position.key || await element.and(selected.locator).count() !== 1) return false;
      const { role, name } = selected.candidate;
      if (role && name) {
        const semantic = list.getByRole(role as Role, { name, exact: true });
        return await element.and(semantic).count() === 1;
      }
    }
    return true;
  }

  async function verifyInBrowser(): Promise<EffectVerification> {
    if (repair.status !== 'proposed') return { status: 'not_proposed', tier: 'proposed' };
    const chosen = candidates.find((candidate) => candidate.id === repair.candidateId);
    if (!chosen) return { status: 'unverified', tier: 'proposed', reason: 'locator_not_unique' };
    const testIdMatched = repair.evidence.some((item) =>
      item.candidateId === repair.candidateId && item.matches.includes('testId'));
    const expectedScopes = (testIdMatched || stableIdHistory) && chosen.scope ? [chosen.scope].flat()
      : Array.isArray(target.scope) ? target.scope
        : target.scope ? [target.scope] : chosen.scope ? [chosen.scope].flat() : [];
    const matchingScopes: Locator[] = [];
    for (const scope of await scopes.all()) {
      const labels = await scope.locator(scopeLabelSelector).allTextContents();
      if (labels.length === 1 && expectedScopes.some((label) => normalize(label) === normalize(labels[0]))) {
        matchingScopes.push(scope);
      }
    }
    // Nested matching scopes (a wrapper element and the section inside it) are one
    // logical region. The label may sit in an inner title section while the control
    // lives in the outer one, so keep the outermost match; element uniqueness is
    // still enforced by the resolution count below. Sibling scopes with the same
    // label remain ambiguous and still refuse.
    let uniqueScopes = matchingScopes;
    if (matchingScopes.length > 1) {
      const handles = await Promise.all(matchingScopes.map((scope) => scope.elementHandle()));
      uniqueScopes = [];
      for (const [index, scope] of matchingScopes.entries()) {
        const handle = handles[index];
        const contained = handle
          ? await Promise.all(handles.map(async (other, otherIndex) => otherIndex !== index && !!other
            && await other.evaluate((el, containedEl) => el !== containedEl && el.contains(containedEl), handle)))
          : [];
        if (!contained.some(Boolean)) uniqueScopes.push(scope);
      }
    }
    if (!visibleOnly && chosen.captureTier !== 2 && uniqueScopes.length !== 1) {
      return { status: 'unverified', tier: 'proposed', reason: 'scope_not_unique' };
    }
    // Re-resolve across all matching rows at action time. Never pin a responsive
    // choice to the nth row, which could silently change during a layout shift.
    const scope = visibleOnly
      ? scopes.filter({ has: root.locator(scopeLabelSelector).and(root.getByText(chosen.scope as string, {exact:true})) })
      : chosen.captureTier === 2 ? root.locator('body') : uniqueScopes[0];
    const byTestId = (base: Root | Locator, value: string) =>
      base.locator('[' + config.testIdAttribute + '=' + JSON.stringify(value) + ']');
    const resolved = chosen.testId
      ? byTestId(scope, chosen.testId)
      : chosen.role && chosen.name !== undefined
        ? scope.getByRole(chosen.role as Role, { name: chosen.name, exact: true, includeHidden: true })
        : null;
    let element = visibleOnly ? resolved?.filter({visible:true}) : resolved;
    if (chosen.testId && await byTestId(root, chosen.testId).count() !== 1) {
      return { status: 'unverified', tier: 'proposed', reason: 'locator_not_unique' };
    }
    if (!element || await element.count() !== 1 || !await stillSelected(element)) {
      return { status: 'unverified', tier: 'proposed', reason: 'locator_not_unique' };
    }
    if (stableIdHistory && chosen.role && chosen.name) {
      // Keep the exact key and role on the callback locator even if the UI rerenders.
      const css = await element.evaluate(node => 'css=#' + CSS.escape(node.id));
      element = element.and(root.locator(css)).and(root.getByRole(chosen.role as Role, {name:chosen.name, exact:true}));
    }
    if (!(await element.isVisible())) return { status: 'unverified', tier: 'proposed', reason: 'locator_hidden' };
    visualRegion = await element.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return (rect.x < innerWidth / 2 ? 'left' : 'right') + (rect.y < innerHeight / 2 ? '-top' : '-bottom');
    });
    if (!(await element.isEnabled())) return { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'disabled' };
    const childFrame = 'parentFrame' in root && root.parentFrame();
    const offscreen = !scanning && !list && await element.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.bottom <= 0 || rect.right <= 0 || rect.top >= innerHeight || rect.left >= innerWidth;
    });
    if (offscreen || (options.verifyEffect && (list || childFrame))) {
      try {
        await element.scrollIntoViewIfNeeded({timeout:config.scrollTimeoutMs});
      } catch (error) {
        if (!(error instanceof errors.TimeoutError)) throw error;
        return {status:'matched_in_browser', tier:'matched_in_browser', reason:'unstable'};
      }
    }
    const first = await element.boundingBox();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = await element.boundingBox();
    if (!first || !second || Object.keys(first).some((key) => first[key as keyof typeof first] !== second[key as keyof typeof second])) {
      return { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'unstable' };
    }
    const point = await clickPoint(element);
    if (!point) return { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'obscured' };
    const position = point === 'center' ? undefined : point;
    // Validate alternate offsets and parent-frame overlays without dispatching a click.
    if (position || childFrame) {
      try {
        await element.click({ trial: true, position, timeout: config.scrollTimeoutMs });
      } catch (error) {
        if (!(error instanceof errors.TimeoutError)) throw error;
        return { status: 'matched_in_browser', tier: 'matched_in_browser', reason: 'obscured' };
      }
    }
    if (!await stillSelected(element)) {
      return { status: 'unverified', tier: 'proposed', reason: 'locator_not_unique' };
    }
    // The opt-in callback owns the action and its effect assertion. HEAL-MCP never clicks.
    const offset = position ? {position} : {};
    if (options.verifyEffect && await options.verifyEffect(element, position)) {
      return { status: 'effect_verified', tier: 'effect_verified', ...offset };
    }
    return { status: 'action_ready', tier: 'action_ready', ...offset };
  }
}

export type LocatorFailureReport = NonNullable<Awaited<ReturnType<typeof inspectFailure>>>;
function safeReport(report: LocatorFailureReport) {
  const identity = ({role, name, testId, scope}: Identity) => ({role, name, testId, scope});
  return { ...report, originalSelectorHash: digest(report.originalSelector), originalSelector: undefined,
    evidence: { ...report.evidence, knownTarget: identity(report.evidence.knownTarget ?? {}) },
    repair: report.repair.status === 'proposed' ? { ...report.repair, locator: identity(report.repair.locator) } : report.repair };
}

export const test = base.extend<{
  heal: {
    checkLocator: (options: LocatorCheck) => Promise<LocatorFailureReport | null>;
    checkPage: (options: LocatorCheck[]) => Promise<ReturnType<typeof alignTrees>>;
    scan: (options: LocatorCheck[]) => Promise<{ source: 'live_capture'; checks: { locatorId: string; report: ReturnType<typeof safeReport> | null }[] }>;
  };
}>({
  heal: async ({ page }, use, testInfo) => {
    await use({
      async scan(options) {
        if (options.some((item) => item.verifyEffect)) throw new Error('Scan cannot execute effect probes.');
        const checks = [];
        for (const item of options) {
          const report = await inspectFailure(item.root ?? page, { ...item, testName: item.testName ?? testInfo.titlePath.join(' / '), record: false }, true);
          checks.push({ locatorId: digest(item.originalSelector), report: report && safeReport(report) });
        }
        return { source: 'live_capture', checks };
      },
      async checkPage(options) {
        if (!options.length) return alignTrees([], []);
        const first = options[0];
        const config = fixtureConfig();
        const root = first.root ?? page;
        if (options.some((item) => (item.root ?? page) !== root)) throw new Error('checkPage requires one root.');
        const captured = await enumerate(root, { ...config, ...first,
          testIdAttribute: config.testIdAttribute, includeHidden: first.includeHidden ?? config.includeHidden }, 1);
        const baselines = options.map((item) => {
          const fingerprint = loadFingerprint(item.fingerprintDirectory ?? config.fingerprintDirectory, item.originalSelector);
          if (!fingerprint) throw new Error('Missing recorded page fingerprint.');
          return { locatorId: digest(item.originalSelector), fingerprint };
        });
        return alignTrees(baselines, captured.entries.map((entry) => entry.candidate));
      },
      async checkLocator(options) {
        const report = await inspectFailure(options.root ?? page, {
          ...options, testName: options.testName ?? testInfo.titlePath.join(' / '),
        });
        if (report) {
          if (options.screenshot && !('excluded' in report && report.excluded)) {
            const root = options.root ?? page;
            const candidate = report.repair.status === 'proposed' ? report.repair.candidateId : undefined;
            const scope = report.evidence.candidates.find(c => c.id === candidate)?.scope;
            const sections = root.locator(options.scopeSelector);
            const region = typeof scope === 'string'
              ? sections.filter({has:root.getByText(scope, {exact:true})}) : sections;
            if (await region.count() === 1 && await region.isVisible()) {
              const body = await region.screenshot({timeout:2000, animations:'disabled',
                style:'* { color:transparent!important; text-shadow:none!important; background-image:none!important; -webkit-text-fill-color:transparent!important } img,svg,canvas,video,iframe,object {visibility:hidden!important}'});
              await testInfo.attach('heal-scope', {body, contentType:'image/png'});
            }
          }
          const persisted = safeReport(report);
          await testInfo.attach('heal-mcp-locator-evidence', {
            body: JSON.stringify(persisted), contentType: 'application/json',
          });
          if (report.repair.status === 'proposed') {
            const config = fixtureConfig();
            const id = digest(JSON.stringify(persisted));
            mkdirSync(config.proposalInbox, { recursive: true });
            const path = resolve(config.proposalInbox, id + '.json');
            if (!existsSync(path)) writeFileSync(path, JSON.stringify({ id, status: 'pending', report: persisted }, null, 2) + '\n', { mode: 0o600 });
          }
        }
        return report;
      },
    });
  },
});
