# Security Policy

## Supported versions

Shortcut Sage is in alpha. Only the latest tagged release on `master`
receives fixes. Older tags are not patched.

| Version | Supported |
|---------|-----------|
| Latest `0.x` release | Yes |
| Older releases | No — please upgrade |

## Reporting a vulnerability

**Please do not file a public issue for security reports.**

Email **ruinanxu@outlook.com** with:

- a short description of the issue,
- steps to reproduce (or a proof-of-concept),
- the affected version (run `shortcut-sage --version` or check Settings),
- your OS and how the app was installed.

You should get a first reply within **7 days**. Confirmed issues will be
acknowledged in the release notes; let us know if you'd prefer to stay
anonymous.

## Scope

In scope:

- The desktop app and its bundled SQLite database.
- Build / release pipeline (`.github/workflows/`).
- Anything that could exfiltrate local data, escalate privileges on the
  host, or execute arbitrary code via crafted shortcut JSON.

Out of scope:

- Issues that require the attacker to already have local code-execution
  on the user's machine.
- Reports about the absence of code-signing on installers — this is a
  known, documented limitation of the alpha.
- Vulnerabilities in third-party dependencies that have no exploitable
  path through Shortcut Sage. Please report those upstream first.
