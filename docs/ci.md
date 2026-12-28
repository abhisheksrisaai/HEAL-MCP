# Collecting HEAL-MCP evidence in GitHub Actions

Run your Playwright suite with the HEAL-MCP fixture imported in relevant specs. On a locator failure, `heal.checkLocator` attaches `heal-mcp-locator-evidence` as JSON to the Playwright test result. Upload the test result directory even if the test job fails:

```yaml
- run: npx playwright test
- if: always()
  uses: actions/upload-artifact@v4
  with:
    name: heal-evidence
    path: test-results/
    retention-days: 7
```

Review the JSON evidence and browser verification tier before changing a test. This workflow only collects artifacts; it does not open pull requests, edit locators, or click on behalf of the test.

For a direct CLI check in a CI script, run `heal-mcp propose --evidence failure.json`. A refusal is structured JSON, not a shell failure. The script should inspect `status`, `reason`, and `tier`.
