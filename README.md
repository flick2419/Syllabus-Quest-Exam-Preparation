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
- Dedicated Question Bank with all questions, topic/module/level/format filters, search, answer reveals, pagination and practice controls.
- 40-question mocks contain 10 unique questions per module, prioritizing unseen mock questions while they are available. Replays intentionally repeat a paper; old duplicate sets are repaired when replayed.
- Practice Arena, Battle History, Mistake Review and Progress Analytics.
- Question Paper Analysis with manual question entry and topic tagging.
- Local progress storage and JSON export/import.

## Stack and structure

Dependency-free HTML, CSS and JavaScript. No build step, package manager, API key, backend or environment variable is required.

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

Study data is stored in browser `localStorage`, not synced between devices. Export a backup before clearing browser data. The paper picker records metadata only; it does not upload PDFs/images or perform OCR. Do not commit exam papers, personal notes, progress backups, credentials or `.env` files.

## Security

The app has no secrets or environment variables. `.gitignore` excludes env files, private keys, Vercel state, dependencies, build output, logs and local backups. `vercel.json` configures CSP and browser security headers. Scripts are served as same-origin files. Imported progress is validated before use. GitHub Actions checks use read-only permissions and full-SHA-pinned actions; Dependabot checks workflow actions weekly.

See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md). Security controls reduce risk but cannot guarantee vulnerability-free software.

## Content and licensing

AI-generated practice is not official exam material. No open-source licence is granted by this repository; ask the owner before redistributing the application or study content.
