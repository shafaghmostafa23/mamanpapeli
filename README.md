# مامان پاپلی · Mama Papli

Konkur practice product, Persian and RTL throughout. The repo is a pnpm monorepo with four parts:

| Path | What | Stack |
|---|---|---|
| `apps/student` | Student mobile app (design: Student App v3) | Expo SDK 58 · React Native 0.88 · TypeScript |
| `apps/admin` | Admin panel (design: Admin v4) | React 19 · Vite · TypeScript |
| `apps/api` | REST API under `/api/v1` | Fastify 5 · SQLite (better-sqlite3) · JWT |
| `packages/shared` | Tokens, Persian formatting, points engine, question formatting, API types | TypeScript (consumed as source) |

## Quick start

```bash
pnpm install
pnpm seed                          # creates apps/api/data/mamanpapli.db with demo data
pnpm dev                           # API :4000 + admin :5173 + student app (web) :8081, all at once

# or one at a time:
pnpm dev:api                       # http://localhost:4000
pnpm dev:admin                     # http://localhost:5173 (proxies /api and /uploads)
EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:4000 pnpm dev:student   # Expo; press w for web
```

**Test accounts** (clean, no history; password `test1234`):

| Where | Phone | Password |
|---|---|---|
| Student app (http://localhost:8081) | `09100000001` | `test1234` |
| Admin panel (http://localhost:5173), Owner | `09100000002` | `test1234` |

**Demo accounts** (all use the password `12345678`. Change these before any real deployment):

| Who | Phone | Notes |
|---|---|---|
| Student «نازنین رحیمی» | `09123456789` | Has exam history, a mentor, chat and notifications |
| Owner «مریم صالحی» | `09121234567` | Full access |
| Admin «سارا کیانی» | `09122223344` | Team area: view only |
| Member «لیلا امیری» | `09353334455` | Mentor; sees only assigned students; no bank access |
| Invited member | `09194445566` | Use «ثبت‌نام در پنل» on the admin login (`/#/join`) |

## Configuration (API)

| Env | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | |
| `DB_FILE` | `data/mamanpapli.db` | SQLite file |
| `UPLOADS_DIR` | `uploads` | Avatars, figures, assets, PDFs (served at `/uploads`) |
| `JWT_SECRET` | dev value | **Required** when `NODE_ENV=production` |
| `CORS_ORIGINS` | all | Comma-separated list |
| `PDF_EXTRACTOR` | `none` | Default OCR engine until one is picked in the admin: `none` (text PDFs only), `tesseract`, `mistral`, `farazin`, `sample` (demo). See «PDF import» below. |
| `FARAZIN_API_KEY` | — | Optional fallback for the Farazin key. Prefer the admin panel, which stores it encrypted. |
| `MISTRAL_API_KEY` | — | Optional fallback for the Mistral OCR key (foreign engine). Prefer the admin panel. |
| `SEED` | on in dev | Seeds an **empty** DB on start. Dev: on unless `SEED=0`. Production: only with `SEED=1` (demo data has default passwords). |
| `SQLITE_DRIVER` | `node` | `node` = Node's built-in `node:sqlite` (no native addon). `better` = better-sqlite3. |
| `HOST` | `0.0.0.0` | Use `127.0.0.1` in production behind Nginx |

## Deploy (single server, Nginx + systemd)

Files in `deploy/`: `mamanpapeli-api.service` (systemd), `nginx-mamanpapeli.conf`, `deploy.sh` (pull → install → test → build → publish → backup DB → restart), `check.sh` (read-only diagnostics, prints no secrets).

Layout: student web app at `/`, admin at `/admin/`, API at `/api/v1`, files at `/uploads/`. Static files are copied to `/var/www/mamanpapeli`.

Account maintenance (never prints passwords): `pnpm --filter @mp/api cli status | set-password <phone> | lock-defaults | reset-accounts | backup <file>` (load the env file first: `set -a; . /etc/mamanpapeli.env; set +a`). `reset-accounts` backs up the DB, deletes all staff and the demo/test students, and creates Owner `09100000002` and student `09100000001` with the password read from stdin.

Schema upgrades run automatically when the API starts (idempotent `migrate()` in `apps/api/src/db.ts`), so a deploy only needs `deploy/deploy.sh`.

## How the design rules are implemented

- **RTL.** On native, `I18nManager.forceRTL` plus the `expo-localization` plugin (`supportsRTL`/`forcesRTL`). Left/right style props are kept physical (`swapLeftAndRightInRTL(false)`) so values match the CSS of the design. The web build and the admin use `dir="rtl"`.
- **Persian digits.** Everything shown goes through `fa()` / `nf()` / `pct()` in `packages/shared/src/fa.ts`. Signs come after the number (`۲۰+`, `۱۲−٪`, overtime `۰۱:۲۰+`).
- **Options.** Options are labelled الف/ب/ج/د. The layout is 4 / 2 / 1 columns for ≤6 / ≤24 / longer text (`optionColumns`). Options typed as `۲/۲۰` are stored and rendered as stacked fractions.
- **Stems.** Negative words (نادرست، نمی‌توان…) are underlined and bold. Latin/math runs are isolated LTR and never wrapped (`stemParts`).
- **Icons.** The admin loads Material Symbols Rounded from Google Fonts. The app ships static, subset instances, because React Native can't drive variable axes. Regenerate them with `scripts/build-icon-font.py` after adding an icon.
- **Long single-line text.** It shows an ellipsis, then slowly scrolls horizontally and returns (`Marquee` in `apps/student/src/ui/kit.tsx`). Review options are always stacked and wrap fully.

### Points engine (`packages/shared/src/points.ts`, authoritative on the server)

| | |
|---|---|
| Accuracy | Σ over correct answers: lesson accuracy points × difficulty weight |
| Speed | Σ over correct answers: lesson speed points × `clamp(2 × (1 − time / standardTime), 0, 1)` |
| Standard time | Σ per-question seconds of each question's lesson |
| Total | accuracy + speed |
| Score | `(c − w/3) / n` (every 3 wrong answers cancel one correct) |

Per-lesson seconds and points, difficulty weights and mixed-exam grade weights are edited in the admin under «بانک سؤال → زمان، امتیاز و وزن». Both apps read them from the API, so admin edits reach the student app. Grade weights always sum to 100: changing one rebalances the others proportionally.

### Exam kinds

- **تستی (mcq)**: four options, negative marking (3 wrong cancel 1 right).
- **تشریحی (desc)**: the admin writes a model answer and a solve time. In the app the student solves on paper, taps «نمایش پاسخ», then grades themself (درست/غلط). No negative marking; the exam's standard time is the sum of the questions' solve times.

### Admin-managed content

- **Fields and grades** (Bank → Structure): the fields (رشته) and active grades offered at sign-up; each lesson can be limited to fields (none ticked = every field). Students only see their field's lessons.
- **Texts** (App Experience → متن‌ها): every text of the student app, page by page, with a live phone preview (the real app in an iframe, `/?preview=1`, receiving edits via `postMessage`). Empty = the original text. In code, visible texts are written as `tr('…')` (`apps/student/src/i18n.ts`, the text is its own key) or `tx('key')` for the few with placeholders (`packages/shared/src/texts.ts`). After adding or changing app texts run `pnpm texts` to regenerate `packages/shared/src/appTexts.ts` (`pnpm typecheck` fails while it's stale); `scripts/extract-app-texts.mjs` wraps new literal texts automatically.
- **Difficulty** has three levels: ساده، متوسط، سخت (older five-level labels are migrated).

### Exam builder

The student first picks تستی or تشریحی, then name and goal, then one or more grades and lessons (in order), then for **each lesson** its own chapter, topic and levels. Optional filters are source, design year and difficulty. Questions are drawn randomly, split by the grade weights; lessons share each grade's quota equally, and questions the student hasn't seen are preferred. The builder shows live counts per grade and per filter value from `/builder/availability`, and blocks with «سؤال کافی … نیست» when the bank is short.

## API overview

Student (`/api/v1`): `GET /config`, `POST /auth/signup|login`, `GET /me`, `POST /me/avatar|password`, `POST /builder/availability`, `POST /exams`, `POST /exams/:id/retake`, `GET /exams/:id/session`, `PUT /exams/:id/progress`, `POST /exams/:id/submit`, `GET /exams`, `GET|DELETE /exams/:id`, `GET /competition`, `GET|POST /chat`, `POST /chat/read`, `GET /notifications`, `POST /notifications/read`, `GET|POST|DELETE /profile-request`.

Admin (`/api/v1/admin`): `POST /auth/login`, `POST /auth/join/check`, `POST /auth/join`, `GET|PATCH /me`, `POST /me/photo`, `GET /dashboard`, `GET /requests`, `POST /requests/:id/approve|reject`, `GET /students`, `GET /mentees`, `GET /students/:id`, `PUT /students/:id/mentor|password`, `GET|POST /students/:id/chat`, `GET /team`, `GET /mentors`, `POST /team/invite`, `PUT|DELETE /team/:id`, `GET|POST|PUT|DELETE /questions…`, `POST /figures`, `GET /structure`, `POST /structure/chapters|topics`, `GET|PUT /settings/scoring`, `POST /simulate`, `POST /import/:kind/validate|commit`, `POST /pdf-imports`, `GET /pdf-imports/:id`, `POST /pdf-imports/:id/key|commit`, `GET|PUT /settings/ocr`, `PUT|DELETE /settings/ocr/key`, `POST /settings/ocr/test`, `GET /assets`, `POST /assets/:slot`, `PUT /assets/:slot/live`, `DELETE /assets/:slot/:id`, `PUT /support`.

Permissions:

- Owner and Super Admin have full access.
- Other roles have per-area `none | view | full` access for bank, app and team.
- Student scope is `all | assigned`. Members only see students assigned to them.
- Changing a password invalidates that account's other sessions.

## Tests

```bash
pnpm --filter @mp/shared test     # formatting, jalali, stem/option layout, points engine, weights
pnpm --filter @mp/api test        # end-to-end API flows on an in-memory DB; OCR against a local Farazin mock (needs poppler-utils)
pnpm typecheck
```

## PDF import (PDF → questions)

«بانک سؤال ← ورود از PDF». Each page is read the most exact way available:

1. **The PDF's own text layer** (on by default, «اول متن داخل خود PDF»). PDFs exported from an exam editor carry real text. Words and their boxes come from `pdftotext -bbox-layout`, embedded pictures from `pdftohtml -xml` (`src/ocr/textlayer.ts`). Visual-order Persian is put back in reading order, the broken «لا» ligature («اختالف») and split ZWNJ words are repaired, and stray LaTeX (`$۳\times {{۱۰}^{-۲}}$`) becomes readable text (`latex.ts`). Nothing leaves the server and nothing is paid for.
2. **OCR**, only for pages without text (scanned). The engine is picked in «تیم و تنظیمات ← هوش مصنوعی و OCR»:
   - `tesseract`: **self-hosted** Tesseract 5 with the Persian model (`apt-get install -y tesseract-ocr tesseract-ocr-fas`; `deploy.sh` installs it). Free, offline, word boxes.
   - `mistral`: **foreign** Mistral OCR (`POST {endpoint}` with `{ model, document: { type: 'image_url', image_url } }`, `Authorization: Bearer`). Reads formulas as LaTeX. The endpoint is configurable, so a gateway with the same API (e.g. AvalAI `/v1/ocr`) works when `api.mistral.ai` isn't reachable from Iran. Key: panel or `MISTRAL_API_KEY`.
   - `farazin`: Farazin's Persian OCR (Iran). Its `persian-ocr` service currently answers 404 «سرویس هنوز پیاده‌سازی نشده».
   - `none`: text PDFs only. `sample`: demo questions.

**Booklets** laid out as a «ردیف | سوال» table (`booklet.ts`): the number column gives each question's area; lesson headings («زیست شناسی ۳», «فیزیک ۱ دهم تجربی») set lesson and grade (book ۱/۲/۳ = دهم/یازدهم/دوازدهم); options ۱)–۴) are found by position (one column, 2×2 or a row); الف/ب/ج statements become statements, while آ/ب/پ/ت items stay in the text because options refer to them. Embedded pictures become the figure, or an option's picture when they sit inside an option. Typeset formulas (stacked fractions, exponents, isotope indices) are **cropped from the page** and stored in the text as `[[img:<path>|<w>|<h>]]`; stacked number options become fractions. Other layouts go through the line parser (`parse.ts`).

**Review.** The admin sees the counts (questions, with picture/chart, with formula, with both), filters by them, compares each question with its crop from the PDF, edits text/options/figure, and sets lesson, chapter, topic and difficulty (chapter/topic are suggested from similar questions already in the bank; bulk setting per filter). The answer key comes from Excel/CSV (`شماره سؤال, پاسخ, پاسخ تشریحی`; a sample with this file's numbers can be downloaded) or by hand. **Approval is blocked** while a selected question has no answer, is incomplete, has no valid lesson, or is a duplicate (normalised text + options, against the bank and within the file); the server checks the same rules.

`[[img:…]]` tokens are rendered by the student app (`ui/Question.tsx`), the admin preview and the student-detail view; `plainText()` shows them as «[فرمول]» in lists.

**Testing for real.** In the panel, «تست زنده» OCRs one image or PDF page and compares it with the PDF's own text layer (character error rate, word recall, numbers, Latin/formula tokens), with the raw JSON for inspection. From a shell, without printing the key:

```bash
read -rs FARAZIN_API_KEY && export FARAZIN_API_KEY
pnpm --filter @mp/api ocr-test /path/konkur.pdf --pages 21,31 --out /tmp/ocr-21-31 [--engine tesseract|mistral|farazin]
```

This writes the page images, OCR text, text layer, raw responses, parsed `questions.json` and `report.md`. Pass `--ref a.txt,b.txt` (hand-typed pages) for a fair score when the PDF's text layer is broken. Without `FARAZIN_API_KEY` it uses the key saved in the panel (`DB_FILE` and the same `JWT_SECRET` needed).

Admin endpoints: `GET|PUT /settings/ocr`, `PUT|DELETE /settings/ocr/key` (write-only), `POST /settings/ocr/test`, `GET /pdf-imports/:id`.

## Not in this phase
- **SMS.** There is no SMS. Invites are recorded and the invitee signs up with the same phone in the panel. Password resets done by staff need to be passed on to the student manually.
- **Lottie.** Lottie JSON uploaded for the loading and celebration slots is stored and served, but the app plays GIF/PNG only. A JSON animation falls back to the bundled mascot until a Lottie player is added.
- **Competition groups.** Groups are seeded and stored (`comp_groups`). There is no admin screen for editing them yet, and students without a group are ranked within their grade and field.
- **Production database.** SQLite is fine for a single server. Move to Postgres before scaling horizontally.
