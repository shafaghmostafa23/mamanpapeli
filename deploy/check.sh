#!/usr/bin/env bash
# Read-only diagnostics. Prints no secrets.   Usage: bash deploy/check.sh
REPO=${REPO:-/root/mamanpapeli}
ENVF=${ENVF:-/etc/mamanpapeli.env}
IP=${IP:-178.239.151.138}
DOMAIN=${DOMAIN:-mamanpapeli.ir}
h() { printf '\n== %s\n' "$1"; }

h "system"
echo "host=$(hostname)  os=$(. /etc/os-release; echo "$PRETTY_NAME")  kernel=$(uname -r)  arch=$(uname -m)"
echo "node=$(node -v 2>&1) at $(command -v node)  pnpm=$(pnpm -v 2>&1)"
echo "RAM: $(free -h | awk '/Mem:/{print $2" total, "$7" available"}')   disk: $(df -h "$REPO" | awk 'NR==2{print $4" free"}')"
echo "CPU: $(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2 | xargs)  cores=$(nproc)"
for f in sse4_2 avx avx2; do grep -qw $f /proc/cpuinfo && echo -n "$f:yes " || echo -n "$f:NO "; done; echo

h "env file ($ENVF) — names only"
if [ -f "$ENVF" ]; then
  stat -c 'perm=%a owner=%U' "$ENVF"
  grep -oE '^[A-Z_]+=' "$ENVF" | tr -d = | tr '\n' ' '; echo
  for k in NODE_ENV HOST PORT DB_FILE UPLOADS_DIR CORS_ORIGINS PUBLIC_URL SEED SQLITE_DRIVER PDF_EXTRACTOR; do
    v=$(grep -E "^$k=" "$ENVF" | tail -1 | cut -d= -f2-); echo "  $k=${v:-<unset>}"; done
  n=$(grep -E '^JWT_SECRET=' "$ENVF" | tail -1 | cut -d= -f2- | tr -d '"' | wc -c)
  [ "$n" -gt 32 ] && echo "  JWT_SECRET: set ($((n-1)) chars)" || echo "  JWT_SECRET: MISSING or too short"
  grep -qE '^FARAZIN_API_KEY=.+' "$ENVF" && echo "  FARAZIN_API_KEY: set (value not shown)" || echo "  FARAZIN_API_KEY: <unset> (fine when the key is set in the admin panel)"
else echo "missing"; fi

h "OCR (poppler-utils, Farazin reachability)"
command -v pdftoppm >/dev/null && echo "poppler: $(pdftoppm -v 2>&1 | head -1)" || echo "poppler: MISSING  ->  apt-get install -y poppler-utils"
command -v tesseract >/dev/null && echo "tesseract: $(tesseract --version 2>&1 | head -1) · langs: $(tesseract --list-langs 2>/dev/null | tail -n +2 | tr '\n' ' ')" || echo "tesseract: MISSING  ->  apt-get install -y tesseract-ocr tesseract-ocr-fas"
echo "api.mistral.ai: $(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://api.mistral.ai/v1/models || echo unreachable)  (401 = reachable)"
echo "farazinapi.ir -> HTTP $(curl -s -o /dev/null -m 10 -w '%{http_code}' https://farazinapi.ir/)  (any code = reachable; 000 = blocked/unreachable)"

h "DNS"
for d in "$DOMAIN" "www.$DOMAIN"; do
  a=$(dig +short A "$d" @1.1.1.1 2>/dev/null | tr '\n' ' '); [ -z "$a" ] && a=$(getent ahostsv4 "$d" | awk '{print $1}' | sort -u | tr '\n' ' ')
  [[ " $a " == *" $IP "* ]] && s=OK || s="WRONG (want $IP)"; echo "$d -> ${a:-<none>}  $s"
  aaaa=$(dig +short AAAA "$d" @1.1.1.1 2>/dev/null | tr '\n' ' '); [ -n "$aaaa" ] && echo "  AAAA present: $aaaa (remove it unless this server has that IPv6)"
done

h "SQLite drivers (each in its own process)"
cd "$REPO/apps/api" 2>/dev/null || exit 1
node -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(':memory:');for(let i=0;i<20000;i++)d.prepare('select ?+1 a').get(i);d.close();console.log('node:sqlite OK')" 2>&1 | grep -v ExperimentalWarning | grep -v trace-warnings
node -e "const D=require('better-sqlite3');const d=new D(':memory:');for(let i=0;i<20000;i++)d.prepare('select ?+1 a').get(i);d.close();console.log('better-sqlite3 OK')"; rc=$?
[ $rc -ne 0 ] && echo "better-sqlite3 FAILED (exit $rc; 139 = segfault). Use SQLITE_DRIVER=node (default)."
dmesg 2>/dev/null | grep -iE 'segfault|general protection' | tail -3

h "fastify / multipart (installed)"
for p in fastify @fastify/multipart fastify-plugin better-sqlite3; do echo "$p $(node -p "require('$p/package.json').version" 2>&1)"; done
echo "fastify copies: $(find "$REPO/node_modules" -path '*/node_modules/fastify/package.json' 2>/dev/null | wc -l)"

h "database"
if [ -f "$ENVF" ]; then (set -a; . "$ENVF"; set +a; node --import tsx src/cli.ts status 2>&1 | grep -v Experimental); fi

h "service"
systemctl is-enabled mamanpapeli-api 2>&1; systemctl is-active mamanpapeli-api 2>&1
grep -E '^(ExecStart|WorkingDirectory|EnvironmentFile)=' /etc/systemd/system/mamanpapeli-api.service 2>/dev/null
journalctl -u mamanpapeli-api -n 8 --no-pager -o cat 2>/dev/null | cut -c1-220
echo "listening on :4000 -> $(ss -ltnH 'sport = :4000' | awk '{print $4}' | tr '\n' ' ')"

h "nginx / tls"
nginx -t 2>&1 | tail -1
ls /etc/nginx/sites-enabled/ 2>/dev/null | tr '\n' ' '; echo
ls /etc/letsencrypt/live/ 2>/dev/null | grep -v README || echo "no certificates yet"
for u in "http://127.0.0.1:4000/api/v1/health" "https://$DOMAIN/api/v1/health" "https://$DOMAIN/" "https://$DOMAIN/admin/"; do
  echo "$u -> $(curl -s -o /dev/null -m 8 -w '%{http_code}' "$u")"; done
