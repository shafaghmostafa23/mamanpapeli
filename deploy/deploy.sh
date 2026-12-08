#!/usr/bin/env bash
# Build and publish. Safe to re-run; the database and uploads are never touched (a backup is taken first).
#   Usage: bash deploy/deploy.sh
set -euo pipefail
REPO=${REPO:-/root/mamanpapeli}
ENVF=${ENVF:-/etc/mamanpapeli.env}
WWW=${WWW:-/var/www/mamanpapeli}
API_URL=${API_URL:-https://mamanpapeli.ir/api/v1}
cd "$REPO"

if [ -z "${MP_DEPLOY_PULLED:-}" ]; then
  echo "== 1/6 code"
  git pull --ff-only
  # run the freshly pulled version of this script (bash reads a script while running it)
  MP_DEPLOY_PULLED=1 exec bash "$REPO/deploy/deploy.sh" "$@"
fi

echo "== 2/6 dependencies"
pnpm install --frozen-lockfile
# PDF OCR renders pages with poppler-utils (pdfinfo / pdftoppm / pdftotext)
command -v pdftoppm >/dev/null || apt-get install -y poppler-utils >/dev/null || echo "WARNING: poppler-utils missing; PDF import will not work"
# self-hosted OCR for scanned pages (Tesseract + Persian model)
(command -v tesseract >/dev/null && tesseract --list-langs 2>/dev/null | grep -qx fas) || apt-get install -y tesseract-ocr tesseract-ocr-fas >/dev/null || echo "WARNING: tesseract-ocr-fas missing; the self-hosted OCR engine will not work"

echo "== 3/6 typecheck + API tests"
pnpm --filter @mp/api typecheck
pnpm --filter @mp/api test 2>&1 | grep -E '^# (pass|fail)'

echo "== 4/6 build admin (/admin/) and student web (API: $API_URL)"
pnpm --filter @mp/admin build
(cd apps/student && EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_API_URL="$API_URL" npx expo export --platform web --output-dir dist --clear >/dev/null)

echo "== 5/6 publish static files to $WWW"
install -d -m 755 "$WWW/admin" "$WWW/student"
rsync -a --delete apps/admin/dist/ "$WWW/admin/"
rsync -a --delete apps/student/dist/ "$WWW/student/"
# Android app (a WebView of the site) at /mamanpapeli.apk, signed with the key in ~/.mamanpapeli
# (made on the first run; back up android.keystore + android.keystore.pass: updates need the same key)
(command -v aapt2 && command -v zipalign && command -v apksigner && command -v zip) >/dev/null 2>&1 \
  || apt-get install -y aapt zipalign apksigner zip >/dev/null 2>&1 || true
APP=student SITE_URL="${API_URL%/api/v1}/" bash apps/android/build.sh "$WWW/student/mamanpapeli.apk" 2>&1 | grep -E '^(built|new signing key|missing|WARNING)' \
  || echo "WARNING: student Android app not built; the site works, but /mamanpapeli.apk is missing"
APP=admin SITE_URL="${API_URL%/api/v1}/admin/" bash apps/android/build.sh "$WWW/student/mamanpapeli-admin.apk" 2>&1 | grep -E '^(built|missing|WARNING)' \
  || echo "WARNING: admin Android app not built; /mamanpapeli-admin.apk is missing"
# the newest Android app build: an older app installed on a phone shows «نسخه‌ی جدید»
# (only when the app itself changed, not on every deploy)
APP_CODE=$(git rev-list --count "$(git log -1 --format=%H -- apps/android)")
printf '{"code":%s}\n' "$APP_CODE" > "$WWW/student/app-version.json"
chmod -R a+rX "$WWW"

echo "== 6/6 backup DB, restart API"
if [ -f "$ENVF" ]; then
  set -a; . "$ENVF"; set +a
  if [ -f "${DB_FILE:-}" ]; then
    install -d -m 700 /var/backups/mamanpapeli
    (cd apps/api && node --import tsx src/cli.ts backup "/var/backups/mamanpapeli/pre-deploy-$(date +%Y%m%d-%H%M%S).db" 2>&1 | grep -v Experimental)
  fi
fi
systemctl restart mamanpapeli-api
# the API needs a few seconds to start (TypeScript + the formula renderer): wait up to 60 s
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:4000/api/v1/health >/dev/null 2>&1; then break; fi
  sleep 2
done
systemctl is-active mamanpapeli-api
if curl -fsS http://127.0.0.1:4000/api/v1/health; then echo; echo "done"; else
  echo "API did not answer; last log lines:"; journalctl -u mamanpapeli-api -n 30 --no-pager; exit 1
fi
