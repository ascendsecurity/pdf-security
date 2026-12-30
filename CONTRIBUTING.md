# Contributing

Small, plain, auditable. That is the whole style guide.

- One job: check a PDF before you send it. Features that do not serve
  that job do not belong here, however nice they are.
- No build step, no framework, no new dependencies without a very good
  reason. The vendored libraries are already the bulk of the bytes.
- No network calls, no storage, no tracking. Ever. A change that sends
  user data anywhere will be rejected.
- Accuracy over reassurance: failed checks say "unknown", never "clean".
  A safe verdict must be earned by re-scanning the rebuilt file.
- Test the exact build in a real browser, desktop and mobile, including
  empty and wrong-type inputs, before calling anything done:
  `npm install` (dev only), then `CHROME=/path/to/chrome npm test`
  and `npm run test:gestures`. Evidence lands in `tests/evidence/`.
- Issues and pull requests welcome. For a suspected false-safe bug,
  email contact@ascendsecurity.co instead of opening a public issue.
- Contributions are MIT, same as the project (see LICENSE/NOTICE).
- Keep one obvious action per screen.
