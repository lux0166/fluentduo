#!/usr/bin/env bash
set -euo pipefail

# Benchmarks llama.cpp on Intel Xeon Gold 6248 (2 vCPU split across NUMA node 0 & 1)
# to measure real prompt-processing (pp) and token-generation (tg) tok/s.

INSTALL_ROOT="${INSTALL_ROOT:-/opt/fluentduo-ai}"
BENCH_BIN="${INSTALL_ROOT}/llama.cpp/build/bin/llama-bench"
MODEL_PATH="${1:-$(ls -1 "${INSTALL_ROOT}/models/"*.gguf 2>/dev/null | head -n 1 || true)}"

if [[ ! -x "${BENCH_BIN}" ]]; then
  echo "llama-bench not found at ${BENCH_BIN}. Run setup-vps.sh first." >&2
  exit 1
fi
if [[ -z "${MODEL_PATH}" || ! -f "${MODEL_PATH}" ]]; then
  echo "No GGUF model found. Pass model path as argument 1." >&2
  exit 1
fi

echo "=== CPU & Memory Check ==="
lscpu | grep -E "Model name|CPU\(s\)|NUMA" || true
free -h

echo ""
echo "=== Benchmark 1: threads 1 vs 2 (default memory policy) ==="
"${BENCH_BIN}" -m "${MODEL_PATH}" -t 1,2 -p 256 -n 128 -r 2

echo ""
echo "=== Benchmark 2: numactl --interleave=all with threads 2 ==="
if command -v numactl >/dev/null 2>&1; then
  numactl --interleave=all "${BENCH_BIN}" -m "${MODEL_PATH}" -t 2 -p 256 -n 128 -r 2 || true
fi

echo ""
echo "Pick the fastest thread setting and update LLAMA_THREADS in ${INSTALL_ROOT}/.env."
