#!/usr/bin/env bash
# Creates three starter accounts on the live site: a main admin, a warehouse owner and a visitor.
# It signs in with the main admin from ~/Documents/warehouse-admin-credentials.txt and asks you for
# the password the three new accounts should share (or takes it as the first argument). Change them later under Account.
set -euo pipefail
API="${API:-https://warehouse-api-ez9z.onrender.com/api/v1}"
CREDS="${CREDS:-$HOME/Documents/warehouse-admin-credentials.txt}"
ADMIN_USERNAME=$(grep '^ADMIN_USERNAME=' "$CREDS" | cut -d= -f2-)
ADMIN_PASSWORD=$(grep '^ADMIN_PASSWORD=' "$CREDS" | cut -d= -f2-)

# The password comes as the first argument, or is asked for when run in a terminal.
PW="${1:-}"
if [ -z "$PW" ] && [ -t 0 ]; then read -r -s -p "Password for the 3 new accounts (at least 10 characters): " PW; echo; fi
[ -n "$PW" ] || { echo "Give the password for the 3 accounts: bash $0 'your-password'"; exit 1; }
[ ${#PW} -ge 10 ] || { echo "The password must be at least 10 characters."; exit 1; }

json() { python3 -c 'import json,sys; print(json.dumps(dict(zip(sys.argv[1::2], sys.argv[2::2]))))' "$@"; }
field() { python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get(sys.argv[1]) or d.get("error",""))' "$1"; }
post() { curl -s -X POST "$API$1" -H 'Content-Type: application/json' ${TOKEN:+-H "Authorization: Bearer $TOKEN"} -d "$2"; }

echo "Waking the server (up to a minute)..."
curl -s -m 90 -o /dev/null "$API/../health" || true
TOKEN=$(post /auth/login "$(json email "$ADMIN_USERNAME" password "$ADMIN_PASSWORD")" | field token)
[ -n "$TOKEN" ] && [ ${#TOKEN} -gt 40 ] || { echo "Main admin sign-in failed: $TOKEN"; exit 1; }
WID=$(curl -s "$API/platform/warehouses" -H "Authorization: Bearer $TOKEN" | python3 -c 'import json,sys; l=json.load(sys.stdin); print(l[0]["id"] if l else "")')
[ -n "$WID" ] || { echo "No warehouse yet: create one under Admin, Platform first."; exit 1; }

r1=$(post /platform/staff "$(json email admin@test.com name 'Admin' password "$PW" role superadmin)" | field email)
r2=$(post /platform/staff "$(json email owner@test.com name 'Owner' password "$PW" role owner warehouse_id "$WID")" | field email)
r3=$(TOKEN='' post /auth/register "$(json email user@test.com name 'User' password "$PW")" | python3 -c 'import json,sys; d=json.load(sys.stdin); print((d.get("user") or {}).get("email") or d.get("error",""))')

printf '\n%-12s %-18s %s\n' "Role" "Email" "Result"
printf '%-12s %-18s %s\n' "Main admin" "admin@test.com" "$r1" "Owner" "owner@test.com" "$r2" "Visitor" "user@test.com" "$r3"
echo "All three use the password you just typed. Sign in at https://warehouse-frontend-r05z.onrender.com/#/login"
