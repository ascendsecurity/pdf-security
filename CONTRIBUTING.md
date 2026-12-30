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
- Public source: the release zip on ascendsecurity.co and the
  matching GitHub repo at github.com/ascendsecurity/pdf-security.
  Send patches, bug reports, and questions by email to
  contact@ascendsecurity.co (a diff against the current release
  version is perfect).
- Contributions are accepted under the same MIT licence as the project
  (inbound = outbound). Our code is MIT; bundled libraries keep
  their own licences (see NOTICE), and the Ascend Security name and
  logo are not licensed for reuse.
- Keep the UI to one obvious action per screen. If a first-time user
  needs instructions, the UI is wrong, not the user.
