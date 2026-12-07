#!/usr/bin/env bash
set -euo pipefail

# Starts or reloads supervisord safely inside a container without systemd PID 1,
# then verifies llama-server /health and OpenAI-compatible json_schema completion.

INSTALL_ROOT="${INSTALL_ROOT:-/opt/fluentduo-ai}"
set -a
source "${INSTALL_ROOT}/.env"
set +a

if pgrep -x supervisord >/dev/null 2>&1; then
  supervisorctl reread
  supervisorctl update
  supervisorctl restart llama-server ai-tunnel
else
  supervisord -c /etc/supervisor/supervisord.conf
  sleep 2
fi

echo "=== Supervisor Status ==="
supervisorctl status

echo ""
echo "=== Waiting for llama-server /health (up to 40s) ==="
READY=0
for _ in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:8081/health 2>/dev/null | grep -q '"ok"'; then
    curl -fsS http://127.0.0.1:8081/health
    echo ""
    READY=1
    break
  fi
  sleep 2
done

if [[ "${READY}" -ne 1 ]]; then
  echo "llama-server did not become ready in time. Recent logs:" >&2
  tail -n 30 "${INSTALL_ROOT}/logs/llama-server.log" >&2 || true
  exit 1
fi

echo ""
echo "=== OpenAI json_schema Smoke Test (FluentDuo compatibility check) ==="
curl -fsS http://127.0.0.1:8081/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ${LLAMA_API_KEY}" \
  -d "{
    \"model\": \"${LLAMA_MODEL_ALIAS}\",
    \"temperature\": 0.1,
    \"max_tokens\": 64,
    \"response_format\": {
      \"type\": \"json_schema\",
      \"json_schema\": {
        \"name\": \"ping_check\",
        \"strict\": true,
        \"schema\": {
          \"type\": \"object\",
          \"properties\": { \"ok\": { \"type\": \"boolean\" }, \"note\": { \"type\": \"string\" } },
          \"required\": [\"ok\", \"note\"],
          \"additionalProperties\": false
        }
      }
    },
    \"messages\": [
      { \"role\": \"system\", \"content\": \"Return JSON only.\" },
      { \"role\": \"user\", \"content\": \"Reply ok=true and note='ready'.\" }
    ]
  }"
echo ""

TUNNEL_URL=""
if [[ -n "${NGROK_AUTHTOKEN:-}" && -n "${NGROK_DOMAIN:-}" ]]; then
  TUNNEL_URL="https://${NGROK_DOMAIN}"
elif [[ -z "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]]; then
  for _ in $(seq 1 10); do
    TUNNEL_URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "${INSTALL_ROOT}/logs/tunnel.log" 2>/dev/null | tail -n 1 || true)"
    if [[ -n "${TUNNEL_URL}" ]]; then
      break
    fi
    sleep 1
  done
fi

echo ""
echo "=== FluentDuo API Configuration ==="
echo "AI_EXECUTION_MODE=live"
echo "AI_PROVIDER=openai_compatible"
if [[ -n "${TUNNEL_URL}" ]]; then
  echo "AI_API_URL=${TUNNEL_URL}/v1/chat/completions"
else
  echo "AI_API_URL=https://<your-cloudflare-tunnel-hostname>/v1/chat/completions"
fi
echo "AI_API_KEY=${LLAMA_API_KEY}"
echo "AI_MODEL=${LLAMA_MODEL_ALIAS}"
echo "AI_TIMEOUT_MS=120000"
