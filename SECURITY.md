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

Syllabus Quest uses a browser-side study interface and a Vercel API backed by Neon. Study data is cached in browser `localStorage` and account progress is synced to the cloud. Uploaded paper files are not transmitted: the current paper workflow records metadata and supports manual question tagging only.

The repository uses a restrictive Content Security Policy and additional browser security headers through `vercel.json`. The GitHub Actions quality workflow has read-only repository permissions and uses actions pinned to full commit SHAs. Dependabot checks GitHub Actions references weekly.

These measures reduce attack surface but do not guarantee that the application is free of vulnerabilities. Please report suspected issues responsibly.

Cloud backend: DATABASE_URL is sensitive and production-only; no client-side credentials. Authentication uses scrypt salted hashes, randomly generated session tokens stored as hashes, secure HttpOnly same-site cookies, same-origin checks, request limits, parameterized queries and server-side role checks. Leaderboard completion is learner-reported; answers remain public in the existing study bank. Do not interpret rankings as verified competitive exam results. Full penetration testing is separate from implementation checks.

Browser-account links use a random HttpOnly cookie stored as a hash in the database; the cookie alone never authenticates a registered account. Admin moderation is role-checked, audited and confirmed in the UI; administrator accounts are protected. Progress reset increments a generation counter to invalidate stale cached progress. IP bans apply to cloud requests using Vercel’s trusted client IP header; IPs may be shared or change, and public static assets remain accessible.
