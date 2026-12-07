#!/usr/bin/env bash
set -euo pipefail

# Minimal native container setup for FluentDuo local LLM backend:
#   1) llama-server (compiled natively for Xeon Gold 6248 AVX-512 VNNI)
#   2) cloudflared (public HTTPS tunnel directly to 127.0.0.1:8081)
# Managed by supervisord (no Docker, no systemd PID 1, no Node/Python required on VPS).

INSTALL_ROOT="${INSTALL_ROOT:-/opt/fluentduo-ai}"
MODEL_TIER="${MODEL_TIER:-fast}" # fast (Qwen2.5-1.5B Q4_K_M ~1.04GB, recommended for free VPS) | balanced (Qwen2.5-3B Q4_K_M ~1.95GB)
LLAMA_THREADS="${LLAMA_THREADS:-2}"
LLAMA_CTX_SIZE="${LLAMA_CTX_SIZE:-4096}"
LLAMA_NUMA_MODE="${LLAMA_NUMA_MODE:-disabled}"

echo "[1/5] Checking root environment..."
if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run as root inside the VPS container." >&2
  exit 1
fi
mkdir -p "${INSTALL_ROOT}" "${INSTALL_ROOT}/models" "${INSTALL_ROOT}/logs"

echo "[2/5] Installing minimal Ubuntu packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  build-essential cmake git curl ca-certificates supervisor numactl openssl

echo "[3/5] Building llama.cpp natively with AVX-512 / AVX-512 VNNI (-DGGML_NATIVE=ON)..."
LLAMA_DIR="${INSTALL_ROOT}/llama.cpp"
if [[ ! -d "${LLAMA_DIR}/.git" ]]; then
  git clone --depth 1 https://github.com/ggml-org/llama.cpp.git "${LLAMA_DIR}"
else
  git -C "${LLAMA_DIR}" pull --ff-only || true
fi

cmake -S "${LLAMA_DIR}" -B "${LLAMA_DIR}/build" \
  -DCMAKE_BUILD_TYPE=Release \
  -DGGML_NATIVE=ON \
  -DLLAMA_CURL=OFF \
  -DLLAMA_BUILD_TESTS=OFF \
  -DLLAMA_BUILD_EXAMPLES=OFF
cmake --build "${LLAMA_DIR}/build" --target llama-server llama-bench -j2

echo "[4/5] Downloading GGUF model (tier=${MODEL_TIER})..."
if [[ "${MODEL_TIER}" == "fast" ]]; then
  MODEL_FILE="qwen2.5-1.5b-instruct-q4_k_m.gguf"
  MODEL_URL="${MODEL_URL:-https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf}"
  MODEL_ALIAS="qwen2.5-1.5b-instruct"
else
  MODEL_FILE="qwen2.5-3b-instruct-q4_k_m.gguf"
  MODEL_URL="${MODEL_URL:-https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf}"
  MODEL_ALIAS="qwen2.5-3b-instruct"
fi

MODEL_PATH="${INSTALL_ROOT}/models/${MODEL_FILE}"
if [[ ! -f "${MODEL_PATH}" ]]; then
  curl -fL --retry 3 --retry-delay 3 -o "${MODEL_PATH}.part" "${MODEL_URL}"
  mv "${MODEL_PATH}.part" "${MODEL_PATH}"
else
  echo "Model already present: ${MODEL_PATH}"
fi

echo "[5/5] Installing ngrok & cloudflared binaries and writing supervisor config..."
if ! command -v ngrok >/dev/null 2>&1; then
  curl -fsSL -o /tmp/ngrok.tgz https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz
  tar -xzf /tmp/ngrok.tgz -C /usr/local/bin ngrok
  chmod +x /usr/local/bin/ngrok
  rm -f /tmp/ngrok.tgz
fi
ngrok version

if ! command -v cloudflared >/dev/null 2>&1; then
  curl -fsSL -o /usr/local/bin/cloudflared \
    https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
  chmod +x /usr/local/bin/cloudflared
fi
cloudflared --version

if [[ ! -f "${INSTALL_ROOT}/.env" ]]; then
  if [[ -f "${INSTALL_ROOT}/infra/.env.vps.example" ]]; then
    cp "${INSTALL_ROOT}/infra/.env.vps.example" "${INSTALL_ROOT}/.env"
  else
    cat > "${INSTALL_ROOT}/.env" <<ENVEOF
LLAMA_API_KEY=REPLACE_WITH_AT_LEAST_32_CHAR_RANDOM_SECRET
LLAMA_MODEL_ALIAS=${MODEL_ALIAS}
LLAMA_CTX_SIZE=${LLAMA_CTX_SIZE}
LLAMA_THREADS=${LLAMA_THREADS}
LLAMA_NUMA_MODE=${LLAMA_NUMA_MODE}
CLOUDFLARE_TUNNEL_TOKEN=
ENVEOF
  fi
  GENERATED_KEY="$(openssl rand -hex 32)"
  sed -i "s|REPLACE_WITH_AT_LEAST_32_CHAR_RANDOM_SECRET|${GENERATED_KEY}|g" "${INSTALL_ROOT}/.env"
  sed -i "s|LLAMA_MODEL_ALIAS=.*|LLAMA_MODEL_ALIAS=${MODEL_ALIAS}|g" "${INSTALL_ROOT}/.env"
  sed -i "s|LLAMA_MODEL_FILE=.*|LLAMA_MODEL_FILE=${MODEL_FILE}|g" "${INSTALL_ROOT}/.env"
  chmod 600 "${INSTALL_ROOT}/.env"
  echo "Generated ${INSTALL_ROOT}/.env with a new LLAMA_API_KEY."
fi

cat > "${INSTALL_ROOT}/run-llama.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
set -a
source "${INSTALL_ROOT}/.env"
set +a

LLAMA_BIN="${LLAMA_DIR}/build/bin/llama-server"
EXTRA_ARGS=()
HELP_OUT="\$("\${LLAMA_BIN}" --help 2>&1 || true)"

# Quantize KV cache to q8_0 (saves RAM at ctx=8192); enable flash-attn when V-cache is quantized.
if grep -q -- '--flash-attn' <<<"\${HELP_OUT}"; then
  if grep -qE -- '--flash-attn[[:space:]]+\\[' <<<"\${HELP_OUT}"; then
    EXTRA_ARGS+=(--flash-attn on --cache-type-k q8_0 --cache-type-v q8_0)
  else
    EXTRA_ARGS+=(--flash-attn --cache-type-k q8_0 --cache-type-v q8_0)
  fi
else
  EXTRA_ARGS+=(--cache-type-k q8_0)
fi

if [[ "\${LLAMA_NUMA_MODE:-disabled}" != "disabled" ]]; then
  EXTRA_ARGS+=(--numa "\${LLAMA_NUMA_MODE}")
fi

exec "\${LLAMA_BIN}" \\
  --model "${INSTALL_ROOT}/models/\${LLAMA_MODEL_FILE:-${MODEL_FILE}}" \\
  --alias "\${LLAMA_MODEL_ALIAS:-${MODEL_ALIAS}}" \\
  --host 127.0.0.1 \\
  --port 8081 \\
  --api-key "\${LLAMA_API_KEY}" \\
  --ctx-size "\${LLAMA_CTX_SIZE:-${LLAMA_CTX_SIZE}}" \\
  --parallel 1 \\
  --threads "\${LLAMA_THREADS:-${LLAMA_THREADS}}" \\
  --threads-batch "\${LLAMA_THREADS:-${LLAMA_THREADS}}" \\
  --poll 0 \\
  "\${EXTRA_ARGS[@]}"
EOF
chmod +x "${INSTALL_ROOT}/run-llama.sh"

cat > "${INSTALL_ROOT}/run-tunnel.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
set -a
source "${INSTALL_ROOT}/.env"
set +a
if [[ -n "\${NGROK_AUTHTOKEN:-}" && -n "\${NGROK_DOMAIN:-}" ]]; then
  exec ngrok http --url="https://\${NGROK_DOMAIN}" --authtoken="\${NGROK_AUTHTOKEN}" --log=stdout http://127.0.0.1:8081
elif [[ -n "\${CLOUDFLARE_TUNNEL_TOKEN:-}" ]]; then
  exec cloudflared tunnel --no-autoupdate run --token "\${CLOUDFLARE_TUNNEL_TOKEN}"
else
  exec cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8081
fi
EOF
chmod +x "${INSTALL_ROOT}/run-tunnel.sh"

cat > /etc/supervisor/conf.d/fluentduo-ai.conf <<EOF
[program:llama-server]
command=${INSTALL_ROOT}/run-llama.sh
autostart=true
autorestart=true
startsecs=8
stopasgroup=true
killasgroup=true
stdout_logfile=${INSTALL_ROOT}/logs/llama-server.log
stdout_logfile_maxbytes=10MB
stdout_logfile_backups=3
redirect_stderr=true

[program:ai-tunnel]
command=${INSTALL_ROOT}/run-tunnel.sh
autostart=true
autorestart=true
startsecs=5
stopasgroup=true
killasgroup=true
stdout_logfile=${INSTALL_ROOT}/logs/tunnel.log
stdout_logfile_maxbytes=5MB
stdout_logfile_backups=2
redirect_stderr=true
EOF

echo ""
echo "Setup complete."
echo "Next steps:"
echo "  1) Benchmark thread/NUMA speed: bash ${INSTALL_ROOT}/infra/benchmark-vps.sh ${MODEL_PATH}"
echo "  2) Optional: put CLOUDFLARE_TUNNEL_TOKEN in ${INSTALL_ROOT}/.env for a permanent custom domain."
echo "  3) Start services & verify OpenAI JSON output: bash ${INSTALL_ROOT}/infra/start-services.sh"
