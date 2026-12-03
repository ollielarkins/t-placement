#!/usr/bin/env bash
# Writes the local settings files from the local Supabase stack, so nobody has to copy keys
# around by hand:
#   .env.local  for `npm run dev` and `npm run start`      (site at http://localhost:3000,
#               or another port if you set SITE_PORT)
#   .dev.vars   for the Cloudflare preview, `cf:preview`   (site at http://localhost:8787)
# Run `npx supabase start` first. Files that already exist are left alone unless you pass --force.
set -euo pipefail
cd "$(dirname "$0")/.."

force="${1:-}"
status="$(npx supabase status -o env 2>/dev/null || true)"
value() { printf '%s\n' "$status" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p"; }
api_url="$(value API_URL)"
key="$(value PUBLISHABLE_KEY)"
if [ -z "$api_url" ] || [ -z "$key" ]; then
  echo "Could not read the local Supabase details. Start it first: npx supabase start" >&2
  exit 1
fi

write() {
  local file="$1" site="$2"
  if [ -e "$file" ] && [ "$force" != "--force" ]; then
    echo "Left $file as it is (pass --force to replace it)"
    return
  fi
  (umask 077; printf 'SITE_URL=%s\nSUPABASE_URL=%s\nSUPABASE_PUBLISHABLE_KEY=%s\n' "$site" "$api_url" "$key" > "$file")
  echo "Wrote $file"
}

write .env.local "http://localhost:${SITE_PORT:-3000}"
write .dev.vars http://localhost:8787
