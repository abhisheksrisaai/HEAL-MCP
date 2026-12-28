# Preflight, foreign captures and shadow evaluation

Keep a separate fingerprintDirectory per app and page. Record with checkLocator({ ...options, record:true }) on known-good pages. On the next build, save JSON.stringify(await heal.scan(checks)) as current.json before executing actions. Run `heal-mcp impact --baseline .heal/fingerprints --current current.json`. The atlas counts observations and distinguishes missing checks from broken selectors. A still-attached selector could point to a different control. Inspect the replacement tier before manual use.

A failure report includes findings for unnamed controls, duplicate names within scope, and differing aria-label and visible text. These are review signals, not an accessibility audit. Set screenshot:true on sanitized test data only. A unique visible scope produces a separate PNG attachment with text and common media suppressed. CSS masking cannot guarantee privacy on arbitrary pages. Region is supporting evidence only.

## Other drivers

The following small adapters assume a button-only form with one h2 per section and plain text or aria-label names. Use the driver's accessibility API for richer pages. Capture all competing buttons, including hidden duplicates. Do not send page source, form values or credentials. Save the result of this shared browser function as JSON.

```js
function capture(doc, knownTarget) {
  const candidates = Array.from(doc.querySelectorAll('section button'), (button, index) => ({
    id: String(index), role: button.getAttribute('role') || 'button',
    name: button.getAttribute('aria-label') || button.textContent.trim(),
    scope: button.closest('section').querySelector('h2')?.textContent.trim(),
    testId: button.getAttribute('data-testid') || undefined
  }))
  return { evidenceVersion:1, failure:'locator_missing', knownTarget, candidates }
}
const target = {role:'button', name:'Save', scope:'Profile'}
// Cypress
cy.document().then(doc => cy.writeFile('capture.json', capture(doc,target)))
// Puppeteer
const puppeteerData = await page.evaluate(`(${capture})(document, ${JSON.stringify(target)})`)
// WebdriverIO
const webdriverData = await browser.execute('return (' + capture + ')(document, arguments[0])', target)
// Selenium JS
const seleniumData = await driver.executeScript('return (' + capture + ')(document, arguments[0])', target)
```

Run `heal-mcp validate --evidence capture.json` then `heal-mcp propose --evidence capture.json`. Validation checks structure only. A proposal has no browser verification. Sample payloads are exercised in tests/test_adapters.py. No live cross-driver run is claimed.

## Propose-only field evaluation

Set HEAL_MCP_AUDIT_LOG to a private per-worker JSONL path. On real locator failures, pass the attachment's evidence object to propose without invoking actions or verifyEffect. Preserve original CI failures. Compare each requestId against the eventual human fix and run `heal-mcp feedback --log events.jsonl --request-id ID --verdict accepted` for a correct proposal, rejected for a wrong proposal, or missed for a fixable refusal. Leave unreviewed cases unlabeled. Disable knowledgeBase during evaluation. Generate the report and anonymized pairs as described in [platform.md](platform.md). Report reviewed coverage alongside precision. See [synthetic replay](../benchmarks/shadow-example.md).
