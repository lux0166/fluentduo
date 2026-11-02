#!/usr/bin/env bash
set -euo pipefail

release_sha="${1:-}"
if [[ ! "$release_sha" =~ ^[a-f0-9]{40}$ ]]; then
  printf '%s\n' 'A verified forty-character source SHA is required.' >&2
  exit 1
fi
if [[ "$(uname -s)" != Linux ]]; then
  printf '%s\n' 'This build requires a local Linux Docker engine.' >&2
  exit 1
fi
endpoint="${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}"
if [[ "$endpoint" != unix://* ]]; then
  printf '%s\n' 'Remote Docker engines are refused.' >&2
  exit 1
fi
read -r engine_os docker_root < <(docker info --format '{{.OSType}} {{.DockerRootDir}}')
if [[ "$engine_os" != linux || "$docker_root" != /* || ! -d "$docker_root" ]]; then
  printf '%s\n' 'Local Docker storage must be measurable.' >&2
  exit 1
fi

# Deployment policy for the existing 8 GiB EC2; values are bytes, not a future DB capacity claim.
readonly MAX_BUILD_GROWTH_BYTES=$((3 * 1024 * 1024 * 1024))
readonly MIN_FREE_BYTES=$((512 * 1024 * 1024))
readonly MIN_RUNTIME_HEADROOM_BYTES=$((1024 * 1024 * 1024))
free_bytes() { df -PB1 "$docker_root" | awk 'NR==2 {print $4}'; }
start_free="$(free_bytes)"
if [[ ! "$start_free" =~ ^[0-9]+$ ]] || (( start_free < MAX_BUILD_GROWTH_BYTES + MIN_FREE_BYTES )); then
  printf '%s\n' 'Build refused: at least 3.5 GiB must be free before building.' >&2
  exit 1
fi
min_free="$start_free"
builder="fd-release-${release_sha:0:12}-$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')"
created=false
build_pid=''
cleanup() {
  if [[ -n "$build_pid" ]] && kill -0 "$build_pid" 2>/dev/null; then
    kill -TERM "$build_pid" 2>/dev/null || true
    wait "$build_pid" 2>/dev/null || true
  fi
  if [[ "$created" == true ]]; then
    if ! docker buildx rm --force "$builder"; then
      printf '%s\n' 'The dedicated release builder needs cleanup; no global prune was attempted.' >&2
      return 1
    fi
    created=false
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

sample_disk() {
  local available
  available="$(free_bytes)"
  [[ "$available" =~ ^[0-9]+$ ]] || return 1
  if (( available < min_free )); then min_free="$available"; fi
  if (( available < MIN_FREE_BYTES || start_free - available > MAX_BUILD_GROWTH_BYTES )); then
    printf '%s\n' 'Build stopped: release disk budget or free-space reserve exceeded.' >&2
    return 1
  fi
}
run_monitored() {
  "$@" &
  build_pid=$!
  while kill -0 "$build_pid" 2>/dev/null; do
    sample_disk
    sleep 0.2
  done
  wait "$build_pid"
  build_pid=''
  sample_disk
}

if docker buildx inspect "$builder" >/dev/null 2>&1; then
  printf '%s\n' 'Refusing to reuse an existing builder.' >&2
  exit 1
fi
if [[ -n "$(docker volume ls --quiet --filter "name=$builder")" ]]; then
  printf '%s\n' 'Refusing an existing release-builder volume.' >&2
  exit 1
fi
docker buildx create --name "$builder" --driver docker-container --driver-opt restart-policy=no
created=true
run_monitored docker pull postgres:17.11-bookworm
for service in ops api web; do
  case "$service" in
    ops) dockerfile=infra/production/Dockerfile ;;
    api) dockerfile=apps/api/Dockerfile ;;
    web) dockerfile=apps/web/Dockerfile ;;
  esac
  run_monitored docker buildx build --builder "$builder" --load \
    --tag "fluentduo-$service:$release_sha" --file "$dockerfile" .
  # Only this newly created builder's cache is removed; loaded release images are retained.
  docker buildx prune --builder "$builder" --all --force
  sample_disk
done
cleanup
if docker buildx inspect "$builder" >/dev/null 2>&1 ||
   [[ -n "$(docker volume ls --quiet --filter "name=$builder")" ]]; then
  printf '%s\n' 'Dedicated release builder cleanup is incomplete.' >&2
  exit 1
fi
finish_free="$(free_bytes)"
if (( finish_free < MIN_RUNTIME_HEADROOM_BYTES )); then
  printf '%s\n' 'Images built, but at least 1 GiB runtime headroom is required before launch.' >&2
  exit 1
fi
peak_growth=$((start_free - min_free))
retained_growth=$((start_free - finish_free))
if (( retained_growth < 0 )); then retained_growth=0; fi
printf '{"operation":"production_images_built","source_sha":"%s","peak_growth_bytes":%s,"retained_growth_bytes":%s,"peak_budget_bytes":%s,"minimum_free_bytes":%s,"remaining_free_bytes":%s,"builder_removed":true}\n' \
  "$release_sha" "$peak_growth" "$retained_growth" "$MAX_BUILD_GROWTH_BYTES" "$min_free" "$finish_free"
