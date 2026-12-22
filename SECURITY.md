# Security Policy

## Supported version

Security fixes are applied to the current version on the `main` branch.

## Reporting a vulnerability

Please do not publish exploitable details in a public issue.

If GitHub private vulnerability reporting is available for this repository, use **Security → Report a vulnerability**. Otherwise, contact the repository owner privately through GitHub and include:

- A concise description and potential impact.
- The affected file or feature and the commit/version.
- Reproduction steps or a minimal proof of concept.
- Any suggested mitigation.

Do not include real student records, private examination papers, progress-backup files, credentials or other personal data in a report.

## Security design

Syllabus Quest is a static, browser-side application. It has no backend, account system, server-side database, API keys or required environment variables. Study data is stored in browser `localStorage`. Uploaded paper files are not transmitted: the current paper workflow records metadata and supports manual question tagging only.

The repository uses a restrictive Content Security Policy and additional browser security headers through `vercel.json`. The GitHub Actions quality workflow has read-only repository permissions and uses actions pinned to full commit SHAs. Dependabot checks GitHub Actions references weekly.

These measures reduce attack surface but do not guarantee that the application is free of vulnerabilities. Please report suspected issues responsibly.

Cloud backend: DATABASE_URL is sensitive and production-only; no client-side credentials. Authentication uses scrypt salted hashes, randomly generated session tokens stored as hashes, secure HttpOnly same-site cookies, same-origin checks, request limits, parameterized queries and server-side role checks. Leaderboard completion is learner-reported; answers remain public in the existing study bank. Do not interpret rankings as verified competitive exam results. Full penetration testing is separate from implementation checks.
