#!/usr/bin/env bash
set -euo pipefail
umask 077

store=${1:?Expected backup volume directory}
shift
(( $# > 0 )) || { echo 'Expected a backup command' >&2; exit 2; }
[[ -d "$store" && ! -L "$store" ]] || { echo 'Invalid backup directory' >&2; exit 2; }

readonly keep=7
readonly reserve_kib=1048576
readonly staging_headroom_kib=65536
lock="$store/.pd05-lock"
mkdir -- "$lock" || { echo 'Backup already running or lock requires inspection' >&2; exit 1; }
stage=
cleanup() {
  if [[ -n "$stage" ]]; then
    rm -f -- "$stage/snapshot.encrypted"
    rmdir -- "$stage"
  fi
  rmdir -- "$lock"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

free_kib() {
  local free
  free=$(df -Pk -- "$store" | awk 'NR == 2 {print $4}')
  [[ "$free" =~ ^[0-9]+$ ]] || { echo 'Cannot read available disk space' >&2; return 1; }
  printf '%s\n' "$free"
}
free=$(free_kib)
if (( free < reserve_kib + staging_headroom_kib )); then
  echo 'Backup skipped: insufficient disk headroom' >&2
  exit 1
fi

stage=$(mktemp -d "$store/.pd05.XXXXXXXX")
stage_name=${stage##*/}
stamp=$(date -u +%Y%m%dT%H%M%SZ)
archive="scheduled-$stamp-${stage_name##*.}.encrypted"
BACKUP_RUN_FILE="$stage_name/snapshot.encrypted" BACKUP_MAX_BYTES=$((staging_headroom_kib * 1024)) "$@"
[[ -f "$stage/snapshot.encrypted" && ! -L "$stage/snapshot.encrypted" && -s "$stage/snapshot.encrypted" ]] ||
  { echo 'Backup command did not produce an archive' >&2; exit 1; }
free=$(free_kib)
if (( free < reserve_kib )); then
  echo 'Backup discarded: disk reserve would be breached' >&2
  exit 1
fi
[[ ! -e "$store/$archive" && ! -L "$store/$archive" ]] ||
  { echo 'Backup filename collision' >&2; exit 1; }
mv -- "$stage/snapshot.encrypted" "$store/$archive"

mapfile -t names < <(find "$store" -maxdepth 1 -type f -printf '%f\n' | LC_ALL=C sort -r)
kept=1
for name in "${names[@]}"; do
  [[ "$name" =~ ^scheduled-[0-9]{8}T[0-9]{6}Z-[[:alnum:]]{8}\.encrypted$ && "$name" != "$archive" ]] || continue
  if (( kept < keep )); then
    kept=$((kept + 1))
  else
    rm -- "$store/$name"
  fi
done
printf 'backup_archive=%s free_kib=%s retained=%s\n' "$archive" "$free" "$kept"
