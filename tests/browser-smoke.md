# Browser smoke tests

On Windows, install Python 3.12, Node.js 24, pnpm 11.25.0 and Microsoft Edge. From the repository root run

```powershell
python -m pip install -r requirements.txt
Push-Location frontend
pnpm install --frozen-lockfile --ignore-scripts
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run build
Pop-Location
node tests/react_ui_smoke.mjs
```

If Edge is installed elsewhere, set `CINK_TEST_EDGE` to its executable path. Set `CINK_TEST_PYTHON` to the Python executable if needed. Run from the repository root after building the frontend.

The smoke test starts its own loopback server with a temporary database, credential key, mount, backup location and browser profile. It exercises sign-in, password changes, MFA, routing, responsive layouts, error fallbacks, a disposable analysis and file upload UI. It prints `React and legacy smoke checks passed` and the temporary screenshot directory on success. A failure exits nonzero. Temporary files remain for inspection and may be removed after the process exits.

The browser workflow runs on Windows for pull requests and gates release publishing. Hosted execution must be checked in GitHub Actions.
