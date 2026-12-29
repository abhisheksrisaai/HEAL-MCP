import type { Frame, Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { digest } from './heal_mcp/capture';
import type { Candidate } from './heal_mcp/repair';

export type CaptureRoot = Frame | Page;
export const interactive = 'button,input,select,textarea,a[href],[role="button"],[role="link"],[role="textbox"],[role="checkbox"],[role="radio"],[role="combobox"],[role="switch"],[role="menuitem"],[role="slider"],[role="spinbutton"],[contenteditable="true"]';
export type CaptureOptions = {
  trustStableId?: boolean; testIdAttribute: string; includeHidden: boolean;
  scopeSelector: string; scopeLabelSelector: string;
  virtualizedSelector?: string; scrollSteps: number; scrollTimeoutMs: number;
};

/** No raw DOM ID leaves the live capture. A duplicate anywhere in this frame invalidates the key. */
async function inspectId(root: CaptureRoot, element: Locator) {
  const { id, selector } = await element.evaluate(node => ({id:node.id, selector:'#' + CSS.escape(node.id)}));
  if (!id.trim()) return {status: 'absent'} as const;
  const byId = root.locator('css=' + selector);
  if (await byId.count() !== 1 || await element.and(byId).count() !== 1) return {status: 'uncertain'} as const;
  return {status: 'unique', hash: digest(id)} as const;
}

export async function uniqueIdHash(root: CaptureRoot, element: Locator) {
  return (await inspectId(root, element)).hash;
}

export function scopeText(label: string) {
  return label.replace(/\s+/gu, ' ').trim();
}

export async function contextOf(element: Locator, scopeLabelSelector: string) {
  const context = await element.evaluate((node, selector) => {
    const ancestors: string[] = [];
    const container: string[] = [];
    let parent: Element | null = node.parentElement;
    while (parent) {
      const label = parent.getAttribute('aria-label') ||
        parent.querySelector(':scope > ' + selector)?.textContent?.trim();
      if (label) ancestors.unshift(label);
      parent = parent.parentElement;
    }
    let tree = node.getRootNode();
    while (tree instanceof ShadowRoot) {
      container.unshift('shadow:' + tree.host.localName);
      tree = tree.host.getRootNode();
    }
    const siblings = Array.from(node.parentElement?.querySelectorAll('button,input,a[href],[role]') ?? []);
    const index = siblings.indexOf(node);
    const name = (item: Element | undefined) => item?.getAttribute('aria-label') || item?.textContent?.trim();
    return { ancestors, container, siblingIndex: index,
      previous: name(siblings[index - 1]), next: name(siblings[index + 1]) };
  }, scopeLabelSelector);
  context.ancestors = context.ancestors.map(scopeText).filter(Boolean);
  return context;
}

// This key only links repeated observations. It never contributes to identity scoring.
// Keep the DOM id out of persisted reports.
export async function virtualPosition(element: Locator, selector: string) {
  return element.evaluate((node, selector) => {
    const list = node.closest(selector);
    if (!list || !node.id || document.querySelectorAll('#' + CSS.escape(node.id)).length !== 1) return;
    const rect = node.getBoundingClientRect();
    const outer = list.getBoundingClientRect();
    return { id: node.id, top: list.scrollTop,
      x: rect.x - outer.x + list.scrollLeft, y: rect.y - outer.y + list.scrollTop };
  }, selector).then(position => {
    if (!position) return;
    const {top, ...key} = position;
    return {top, key: digest(JSON.stringify(key))};
  });
}

type Entry = {
  candidate: Candidate;
  locator: Locator;
  nodeKey: string;
  position?: {top: number; key: string};
};

export async function scrollList(list: Locator, top: number) {
  await list.evaluate(async (node, top) => {
    node.scrollTop = top;
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, top);
}

export async function enumerate(root: CaptureRoot, options: CaptureOptions, tier: 1 | 2) {
  const entries: Entry[] = [];
  const findings: { type: string; candidateId: string }[] = [];
  const names = new Map<string,string>();
  const limitations = [{ type: 'closed_shadow_unobservable', detail: 'Closed shadow roots cannot be inspected or excluded by this capture.' }];
  const seen = new Set<string>();
  const scrollContainers = options.virtualizedSelector ? await root.locator(options.virtualizedSelector).all() : [];
  const lastSeen = new Map<string, number>();
  const positions = await Promise.all(scrollContainers.map((container) => container.evaluate((node) => node.scrollTop)));
  const deadline = Date.now() + options.scrollTimeoutMs;
  const passes = scrollContainers.length ? options.scrollSteps + 1 : 1;
  try {
    for (let pass = 0; pass < passes; pass++) {
      const scopes = tier === 1 ? await root.locator(options.scopeSelector).all() : [root.locator('body')];
      for (const scope of scopes) {
        const labels = tier === 1 ? await scope.locator(options.scopeLabelSelector).allTextContents() : [];
        for (const element of await scope.locator(interactive).all()) {
          if (!options.includeHidden && !(await element.isVisible())) continue;
          const snapshot = await element.ariaSnapshot();
          const match = snapshot.trim().match(/^- ([\w-]+)(?: "((?:[^"\\]|\\.)*)")?/);
          const name = match?.[2] !== undefined ? JSON.parse('"' + match[2] + '"')
            : await element.getAttribute('aria-label') ?? (await element.textContent())?.trim() ?? '';
          const role = match?.[1] ?? await element.getAttribute('role') ?? await element.evaluate((node) => node.localName === 'button' ? 'button' : undefined);
          const testId = await element.getAttribute(options.testIdAttribute);
          const context = await contextOf(element, options.scopeLabelSelector);
          const scopeName = labels.length === 1 ? scopeText(labels[0]) : context.ancestors;
          const domId = options.trustStableId ? await inspectId(root, element) : undefined;
          const observedAbsent: NonNullable<Candidate['observedAbsent']> = [];
          if (testId === null) observedAbsent.push('testId');
          if (domId?.status === 'absent') observedAbsent.push('domIdHash');
          const identity = { role, name, scope: scopeName, testId: testId ?? undefined, domIdHash: domId?.hash };
          // Track physical nodes independently of semantic identity, including lookalikes.
          const nodeKey = await element.evaluate((node, identifier) => {
            const key = Symbol.for('heal-mcp-capture-id');
            const item = node as unknown as Element & { [key: symbol]: string };
            item[key] ??= identifier;
            return item[key];
          }, randomUUID());
          const position = options.virtualizedSelector && scrollContainers.length === 1
            ? await virtualPosition(element, options.virtualizedSelector) : undefined;
          const identityKey = digest(JSON.stringify(identity));
          if (position) {
            const key = position.key + identityKey;
            const previous = lastSeen.get(key);
            lastSeen.set(key, pass);
            if (previous === pass - 1) continue;
          }
          const observationKey = (position?.key ?? '') + nodeKey + identityKey;
          if (seen.has(observationKey)) continue;
          seen.add(observationKey);
          const candidateId = String(entries.length + 1);
          const key = JSON.stringify([scopeName, role, name]);
          if (!name) findings.push({type:'unnamed_control', candidateId});
          else if (names.has(key)) findings.push({type:'duplicate_accessible_name', candidateId});
          names.set(key, candidateId);
          if (await element.evaluate(node => {
            const label = node.getAttribute('aria-label')?.trim();
            const text = node.textContent?.trim();
            return Boolean(label && text && label !== text);
          })) findings.push({type:'label_divergence', candidateId});
          entries.push({ locator: element, nodeKey, position, candidate: {
            ...identity, id: String(entries.length + 1), captureTier: tier,
            observedAbsent,
            context: { ...context, container: ['frame:' + digest(root.url()), ...context.container] },
          } });
        }
      }
      if (pass === passes - 1 || Date.now() >= deadline) break;
      let moved = false;
      for (const container of scrollContainers) {
        const next = await container.evaluate(node => Math.min(node.scrollTop + node.clientHeight,
          node.scrollHeight - node.clientHeight));
        if (next <= await container.evaluate(node => node.scrollTop)) continue;
        await scrollList(container, next);
        moved = true;
      }
      if (!moved) break;
    }
  } finally {
    for (const [index, container] of scrollContainers.entries()) await scrollList(container, positions[index]);
  }
  return { entries, findings, limitations, traversal: { bounded: true, maxPasses: passes, deadlineReached: Date.now() >= deadline } };
}

// Only exact semantic twins can be separated by display state. A disabled,
// covered, transparent or merely offscreen rival is still a competitor.
export async function responsiveTwin(entries: Entry[], ids: string[]) {
  const tied = entries.filter(entry => ids.includes(entry.candidate.id));
  const first = tied[0]?.candidate;
  if (tied.length < 2 || !first?.role || !first.name || typeof first.scope !== 'string' || !first.scope ||
      tied.some(({candidate: c}) => c.testId || c.captureTier !== 1 ||
        c.role !== first.role || c.name !== first.name || c.scope !== first.scope)) return;
  const visible: Entry[] = [];
  for (const entry of tied) {
    if (await entry.locator.isVisible()) visible.push(entry);
    else if (!await entry.locator.evaluate(node =>
      !node.hasAttribute('hidden') && getComputedStyle(node).display === 'none')) return;
  }
  if (visible.length === 1) return visible[0];
}
