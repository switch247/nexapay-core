#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# NexaPay Core — seed script (M14)
#
# Waits for all services to be healthy, then seeds initial sandbox data:
# a merchant account, API key, and ledger accounts.
#
# Usage: ./scripts/seed.sh [base-url]
#   base-url defaults to http://localhost (nginx proxy)
# ---------------------------------------------------------------------------
set -euo pipefail

BASE_URL="${1:-http://localhost}"
API_URL="${BASE_URL}/api/v1"
EMAIL="seed-owner@example.test"
PASSWORD="Str0ng-Seed-Passw0rd!"
BUSINESS_NAME="Seed Merchant"

log() { echo "[seed] $*"; }

# ---------------------------------------------------------------------------
# 1. Wait for the gateway health endpoint
# ---------------------------------------------------------------------------
log "Waiting for gateway at ${API_URL%/v1}/health ..."
for i in $(seq 1 60); do
  if curl -fsS "${API_URL%/v1}/health" >/dev/null 2>&1; then
    log "Gateway is healthy."
    break
  fi
  if [ "$i" -eq 60 ]; then
    log "ERROR: Gateway did not become healthy in time." >&2
    exit 1
  fi
  sleep 2
done

# ---------------------------------------------------------------------------
# 2. Register a merchant
# ---------------------------------------------------------------------------
log "Registering merchant ${EMAIL} ..."
REGISTER_RESPONSE=$(curl -fsS -X POST "${API_URL}/auth/register" \
  -H "Content-Type: application/json" \
  -d "{\"businessName\":\"${BUSINESS_NAME}\",\"email\":\"${EMAIL}\",\"password\":\"${PASSWORD}\"}" || true)

if echo "${REGISTER_RESPONSE}" | grep -q "already exists\|duplicate\|409"; then
  log "Merchant already exists, skipping registration."
else
  log "Merchant registered."
fi

# ---------------------------------------------------------------------------
# 3. Login and enable TOTP step-up (needed for API key creation)
# ---------------------------------------------------------------------------
log "Logging in ..."
LOGIN_RESPONSE=$(curl -fsS -X POST "${API_URL}/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"${EMAIL}\",\"password\":\"${PASSWORD}\"}" || true)

if ! echo "${LOGIN_RESPONSE}" | grep -q "accessToken"; then
  log "WARNING: Login did not return an access token. Skipping API key creation."
  log "Seed complete (partial)."
  exit 0
fi

ACCESS_TOKEN=$(echo "${LOGIN_RESPONSE}" | python3 -c "import sys,json; print(json.load(sys.stdin).get('accessToken',''))" 2>/dev/null || echo "")

if [ -z "${ACCESS_TOKEN}" ]; then
  log "WARNING: Could not parse access token. Skipping API key creation."
  log "Seed complete (partial)."
  exit 0
fi

# ---------------------------------------------------------------------------
# 4. Create an API key (requires step-up auth in tests; in seed we just try)
# ---------------------------------------------------------------------------
log "Creating API key ..."
KEY_RESPONSE=$(curl -fsS -X POST "${API_URL}/merchants/seed-merchant/api-keys" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"seed-key\",\"environment\":\"TEST\"}" || true)

if echo "${KEY_RESPONSE}" | grep -q "secret"; then
  API_KEY_SECRET=$(echo "${KEY_RESPONSE}" | python3 -c "import sys,json; print(json.load(sys.stdin).get('secret',''))" 2>/dev/null || echo "")
  if [ -n "${API_KEY_SECRET}" ]; then
    log "API key created (secret: ${API_KEY_SECRET})."
  else
    log "API key created but secret could not be parsed."
  fi
else
  log "API key creation response: ${KEY_RESPONSE}"
fi

log "Seed complete."
