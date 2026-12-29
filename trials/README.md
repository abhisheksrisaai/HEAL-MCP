# Vue TodoMVC regression

Install the pinned app in a separate directory. Run the following from the HEAL-MCP checkout with Playwright and Chromium installed.

```sh
trial=$(mktemp -d)
git clone https://github.com/tastejs/todomvc.git "$trial/todomvc"
git -C "$trial/todomvc" checkout ff43b02e59dfa604386bb382034b2cd07c2bcd8a
export TODOMVC_VUE_DIR="$trial/todomvc/examples/vue"
(cd "$TODOMVC_VUE_DIR" && npm ci --ignore-scripts)
npm run trial:vue -- --trace on
```

The test builds isolated copies, adds persistent IDs to two controls, records twice and checks four source changes with trust disabled and enabled. Both arms run HEAL. Chromium uses locally intercepted requests. Each positive result must create exactly one task or clear only the completed task. Refusals must leave the action callback untouched.

| Source change | Trust off | Trust on before fix | Trust on after fix |
|---|---|---|---|
| Input class | Verified | Refused | Verified 1.00 |
| Clear button label | Refused | Refused | Verified 0.95 |
| Label and scope | Refused | Refused | Refused |
| Removed button | Refused | Refused | Refused |

The ID-less links used to receive hypothetical credit for having the recorded ID. Only a confirmed absence removes that credit. An unknown ID still gets the benefit of the doubt. A rival carrying the original role, name and scope still blocks selection.

These are controlled changes on an instrumented upstream application. The results say nothing about ID stability across production releases.

With the clean wheel environment active and the same absolute `TODOMVC_VUE_DIR`, run `sh trials/check-wheel.sh`. This generates an isolated project with `heal-mcp init`, uses its bundled fixture, then compares all eight browser decisions against trace replay and a real stdio client. The temporary project contains traces. Delete it after inspection.
