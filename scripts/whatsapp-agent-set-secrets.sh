#!/bin/bash
# Sets the Supabase secrets of the WhatsApp agent Edge Functions.
# Asks for each Meta value without echoing it, generates the verify token and
# the worker secret, keeps the worker secret in the macOS Keychain
# (service roogo-whatsapp-worker-secret) and prints only the verify token,
# which Meta's webhook form needs. Run it in your own terminal, never paste
# the values into a chat.
set -euo pipefail

REF="${1:-txbxvpyftgpebgnuazaf}"

ask() { # ask <label> <var> [hidden]. Asks again on an empty answer.
  local v=""
  while [ -z "$v" ]; do
    if [ "${3:-}" = hidden ]; then
      read -r -s -p "$1 (paste with Cmd+V, nothing shows, then Enter): " v; echo
    else
      read -r -p "$1: " v
    fi
    v="$(printf '%s' "$v" | tr -d '[:space:]')"
    [ -n "$v" ] || echo "  Nothing received. Paste the value again, then press Enter."
  done
  [ "${3:-}" = hidden ] && echo "  Received ${#v} characters."
  printf -v "$2" '%s' "$v"
}

ask "App secret (App settings > Basic)" APP_SECRET hidden
ask "WhatsApp Business Account ID (API Setup)" WABA_ID
ask "Phone number ID of the TEST number (API Setup)" PHONE_ID
read -r -p "Phone number IDs of Roogo's existing numbers, comma-separated (Enter if none): " EXCLUDED
ask "Access token (API Setup temporary token, or System User token)" TOKEN hidden
read -r -p "Graph API version shown in the app dashboard [v27.0]: " VERSION
VERSION="${VERSION:-v27.0}"

VT=$(openssl rand -hex 24)
WS=$(openssl rand -hex 32)
security add-generic-password -U -a "$USER" -s roogo-whatsapp-worker-secret -w "$WS"

supabase secrets set --project-ref "$REF" \
  WHATSAPP_VERIFY_TOKEN="$VT" \
  WHATSAPP_WORKER_SECRET="$WS" \
  WHATSAPP_APP_SECRET="$APP_SECRET" \
  WHATSAPP_WABA_ID="$WABA_ID" \
  WHATSAPP_PHONE_NUMBER_ID="$PHONE_ID" \
  WHATSAPP_EXCLUDED_PHONE_NUMBER_IDS="$EXCLUDED" \
  WHATSAPP_ACCESS_TOKEN="$TOKEN" \
  WHATSAPP_GRAPH_API_VERSION="$VERSION" \
  WHATSAPP_MEDIA_RETENTION_HOURS=168

echo
echo "Secrets set on $REF. Worker secret saved in the Keychain (roogo-whatsapp-worker-secret)."
echo "Verify token for Meta's webhook form: $VT"
