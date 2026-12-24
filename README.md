# Syllabus Quest

**2025CSET202 · Engineering Reports and Research Publishing**

[Syllabus Quest](https://syllabus-quest-two.vercel.app/) turns 41 research and publishing topics into short lessons and practice rounds. Study one topic at a time, take on four module challenges, then try a 40-question mock exam. Review missed answers with explanations and use the progress dashboard to decide what to revisit. Progress stays in your browser and you can export a backup.

[Open the study app](https://syllabus-quest-two.vercel.app/) · [Browse the course map](#course-map) · [Run locally](#run-locally) · [Privacy and backups](#privacy) · [Contribute](CONTRIBUTING.md)

## Course map

| Module | Title | Hours | Topics |
|---|---|---:|---:|
| I | Fundamentals of Research | 32 | 9 |
| II | Research Problem and Literature Review | 36 | 12 |
| III | Scientific Reports and Presentation | 36 | 10 |
| IV | Publication Ethics | 31 | 10 |
| **Total** | | **135** | **41** |

The current question bank contains 282 distinct active questions, including 45 from the uploaded notes' practice material and 237 AI-generated practice questions. Duplicate and closely paraphrased variants are archived for old result history and excluded from new practice. Generated questions are not official or confirmed examination questions. No previous-year paper frequency is fabricated.

## Features

- Slide-based topic lessons with previous/next navigation and quick revision.
- Topic Battles, module Boss Battles and a 40-mark final mock.
- Single-answer and multiple-select questions, answer navigator and flag-for-review.
- Results with explanations, source labels, replay and best-score preservation.
- Dedicated Question Bank with all questions, topic/module/level/format filters, search, answer reveals, pagination and a continuous 282-question run.
- 40-question mocks contain 10 unique questions per module, prioritizing unseen mock questions while they are available. Replays intentionally repeat a paper; old duplicate sets are repaired when replayed.
- Dedicated Notes Questions tab with all 45 original notes questions and a separate run; Battle History, prominent Mistake Review and Progress Analytics.
- Question Paper Analysis with manual question entry and topic tagging.
- Local progress storage and JSON export/import.

## Stack and structure

HTML, CSS and JavaScript frontend with a Vercel Node.js API and Neon PostgreSQL. The backend uses the pinned node-postgres driver. DATABASE_URL is a sensitive server-only Vercel environment variable. Never include it in public assets.

```text
index.html
assets/styles.css
assets/data.js
assets/question-selection.js
assets/app.js
vercel.json
.github/workflows/quality.yml
.github/dependabot.yml
scripts/check-site.mjs
SECURITY.md
CONTRIBUTING.md
```

DM Sans is used for body copy and Manrope for headings, with system fallbacks. Google Fonts are optional; the app remains usable if the font service is unavailable.

## Run locally

Open `index.html` directly, or run `python -m http.server 8000` and visit http://localhost:8000.

## Deploy on Vercel

Connect this GitHub repository, set production branch to `main`, Framework Preset to **Other**, and leave build/install commands empty. Set the output directory to `.` (repository root). Pushes to `main` should create production deployments; branches and pull requests can create previews. See [Vercel Git deployments](https://vercel.com/docs/git).

## Privacy

Study progress is stored in account-scoped browser localStorage and synced to Neon for authenticated guest and registered sessions. Existing local data is imported only with explicit permission. Passwords are hashed using scrypt; sessions use secure HttpOnly cookies. Paper tags and active unfinished battles stay local. Admin access is restricted to server-assigned roles and logged. Public leaderboard names are opt-in; rank is by first server receipt of 41 completed lessons. Imported progress is marked, and the board is learner-reported, not an anti-cheat system. Export a backup before clearing browser data. The paper picker records metadata only; it does not upload PDFs/images or perform OCR. Do not commit exam papers, personal notes, progress backups, credentials or `.env` files.

## Security

The app has no secrets in browser assets or GitHub. DATABASE_URL is server-only and the runtime DB role is not a database administrator. `.gitignore` excludes env files, private keys, Vercel state, dependencies, build output, logs and local backups. `vercel.json` configures CSP and browser security headers. Scripts are served as same-origin files. Imported progress is validated before use. GitHub Actions checks use read-only permissions and full-SHA-pinned actions; Dependabot checks workflow actions weekly.

See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md). Security controls reduce risk but cannot guarantee vulnerability-free software.

## Content and licensing

AI-generated practice is not official exam material. No open-source licence is granted by this repository; ask the owner before redistributing the application or study content.

## Cloud accounts and administration

- On startup, the app checks its secure session before showing a welcome popup. Valid guest and registered sessions resume automatically without a popup; new or signed-out users can enter a guest name, register, or sign in. Account options remain available via the account button. A failed session check offers retry or explicit offline mode, rather than assuming the user is signed out.
- Guests can upgrade the same account without losing progress; named users can sign in on other devices.
- The public Leaderboards tab orders all finishers by the first server-recorded 41/41 lesson completion. It does not verify learning or exam integrity.
- Existing browser study records are imported only when the learner explicitly chooses to transfer them. Paper records and in-progress battles remain local.
- Admin access is assigned out of band to a confirmed registered account via Neon SQL by the owner. No default admin credentials, no public self-promotion endpoint. Admin pages never display password hashes or session tokens. Admins can view usernames and last observed IP, reset a learner’s synced progress, delete non-admin accounts, and ban/unban IPs from cloud API access. IP bans may affect shared networks; static/offline study content cannot be securely IP-blocked by the API alone.
- Password recovery is not available without a verified recovery mechanism. Keep passwords safe. Guest access depends on browser cookies; use a registered account for recovery on another device. A browser is linked to the first account created there; subsequent registration reuses it while authenticated, or requires the original credentials after logout. Clearing cookies or using a different browser defeats device linking; IPs are not used to authenticate users.
- `db/001_cloud_accounts.sql` defines the original database schema; apply `db/002_account_controls.sql` as the schema owner on test and production prior to deploying the update; `api/sq.js` is the server API. Local static preview cannot perform cloud operations. Production credentials are scoped to production; use an isolated Neon branch and separate credentials for development.

Development test infrastructure uses a separate Neon branch, with a branch-scoped preview database connection. Production progress is not used for testing.


## Release 2.1 — Authentication and account security

- Change passwords and sign out all devices under **Settings & backup → Account security**. New passwords require 15+ characters; existing passwords retain compatibility. Scrypt hashes use OWASP-listed N=32768, r=8, p=3.
- Administrators may enroll an authenticator (TOTP) from Administration or Settings. Enrollment is optional until the administrator verifies the new authenticator; ten one-time recovery codes are shown once. Password and second-factor verification are required for sensitive moderation when 2FA is enabled.
- Existing sessions resume without a popup while valid. Students/guests have a 30-day absolute limit and 7-day inactivity limit; new administrator sessions have a 12-hour absolute limit and 30-minute inactivity limit. Password changes and sign-out-all revoke prior sessions. Temporary network failures do not establish sign-out.
- Password recovery is not offered because the product has no verified email or phone recovery mechanism. Recovery codes recover the authenticator, not a forgotten password.
- Production and preview must use separate DB credentials and independent 32-byte MFA encryption keys. Never put either in browser assets, CI logs, Git, or a public backup.

See [authentication architecture](docs/authentication.md), [administrator guide](docs/administrator-security.md), [database schema and rollout](docs/database.md), [API contract](docs/api.md), [security findings](docs/security-audit-2.1.md), [recovery playbook](docs/backup-recovery.md), and [privacy](docs/privacy.md). Competitive progress/exam verification is planned for 2.2; the current board remains learner-reported.
