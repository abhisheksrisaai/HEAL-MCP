import type { Frame, Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { digest } from './heal_mcp/capture';
import type { Candidate } from './heal_mcp/repair';

export type CaptureRoot = Frame | Page;
export const interactive = 'button,input,select,textarea,a[href],[role="button"],[role="link"],[role="textbox"],[role="checkbox"],[role="radio"],[role="combobox"],[role="switch"],[role="menuitem"],[role="slider"],[role="spinbutton"],[contenteditable="true"]';
export type CaptureOptions = {
  testIdAttribute: string; includeHidden: boolean;
  scopeSelector: string; scopeLabelSelector: string;
  virtualizedSelector?: string; scrollSteps: number; scrollTimeoutMs: number;
};

export async function contextOf(element: Locator, scopeLabelSelector: string) {
  return element.evaluate((node, selector) => {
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
}

export async function enumerate(root: CaptureRoot, options: CaptureOptions, tier: 1 | 2) {
  const entries: { candidate: Candidate; locator: Locator }[] = [];
  const findings: { type: string; candidateId: string }[] = [];
  const names = new Map<string,string>();
  const limitations = [{ type: 'closed_shadow_unobservable', detail: 'Closed shadow roots cannot be inspected or excluded by this capture.' }];
  const seen = new Set<string>();
  const scrollContainers = options.virtualizedSelector ? await root.locator(options.virtualizedSelector).all() : [];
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
          const scopeName = labels.length === 1 ? labels[0].trim() : context.ancestors;
          const identity = { role, name, scope: scopeName, testId: testId ?? undefined };
          // Physical duplicates remain separate; only repeat observations of the same DOM node are deduplicated.
          const nodeKey = await element.evaluate((node, identifier) => {
            const key = Symbol.for('heal-mcp-capture-id');
            const item = node as unknown as Element & { [key: symbol]: string };
            item[key] ??= identifier;
            return item[key];
          }, randomUUID());
          const observationKey = nodeKey + digest(JSON.stringify(identity));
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
          entries.push({ locator: element, candidate: {
            ...identity, id: String(entries.length + 1), captureTier: tier,
            observedAbsent: testId === null ? ['testId'] : [],
            context: { ...context, container: ['frame:' + digest(root.url()), ...context.container] },
          } });
        }
      }
      if (pass === passes - 1 || Date.now() >= deadline) break;
      for (const container of scrollContainers) await container.evaluate((node) => {
        node.scrollTop += node.clientHeight;
        node.dispatchEvent(new Event('scroll'));
      });
      await new Promise((done) => setTimeout(done, 16));
    }
  } finally {
    for (let index = 0; index < scrollContainers.length; index++) {
      await scrollContainers[index].evaluate((node, top) => {
        node.scrollTop = top; node.dispatchEvent(new Event('scroll'));
      }, positions[index]);
    }
  }
  return { entries, findings, limitations, traversal: { bounded: true, maxPasses: passes, deadlineReached: Date.now() >= deadline } };
}
