# Syllabus Quest

**2025CSET202 · Engineering Reports and Research Publishing**

[Syllabus Quest](https://syllabus-quest-two.vercel.app/) turns 41 research and publishing topics into short lessons and practice rounds. Study one topic at a time, take on four module challenges, then try a 40-question mock exam. Review missed answers with explanations and use the progress dashboard to decide what to revisit. Progress is saved in your browser and synchronized to your account when signed in; you can export a backup.

[Open the study app](https://syllabus-quest-two.vercel.app/) · [Browse the course map](#course-map) · [Run locally](#run-locally) · [Privacy and backups](PRIVACY.md) · [Contribute](CONTRIBUTING.md)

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

## Stack

HTML, CSS and JavaScript frontend, Vercel serverless API and Neon PostgreSQL. 

## Run locally

Run `npm run build` to generate the public site, then `python -m http.server 8000 --directory dist` and visit http://localhost:8000. Cloud account features require a separately configured development environment. Run `npm test` for the regression checks.

## Deployment

Production deploys from the protected `main` branch on Vercel. The build publishes only explicitly approved frontend files; API functions are built separately. Use a pull request and wait for the required verification check before merging.

## Accounts, privacy and security

Guests can register and retain their progress. Registered users can synchronize across devices, change their password, and sign out all devices. Administrators have account moderation and optional two-factor authentication. The public leaderboard is a study-progress feature, not a certified examination or anti-cheat system.

Read the [privacy notice](PRIVACY.md) and [security reporting policy](SECURITY.md). Detailed engineering, operational and security records are maintained separately with restricted access. Do not publish credentials, private student records, vulnerability details or backups.

## Content and licensing

AI-generated practice is not official exam material. No open-source licence is granted by this repository; ask the owner before redistributing the application or study content.
