#!/usr/bin/env bash
set -euo pipefail

root=${1:?Expected backup deployment directory}
if [[ ${BACKUP_RUN_FILE:-} =~ ^\.pd05\.[[:alnum:]]{8}/snapshot\.encrypted$ ]]; then
  exec docker run --rm --pull never --network fluentduo_data \
    --read-only --cap-drop ALL --security-opt no-new-privileges \
    --tmpfs /tmp --tmpfs /app/.data:mode=0700 \
    --mount "type=bind,src=$root/tools/infra,dst=/app/tools/infra,readonly" \
    --mount "type=bind,src=$BACKUP_STORE,dst=/backups" \
    --mount "type=bind,src=$BACKUP_SECRETS_DIR/db-migrator-url,dst=/run/secrets/db_migrator_url,readonly" \
    --mount "type=bind,src=$BACKUP_SECRETS_DIR/backup-key,dst=/run/secrets/backup_key,readonly" \
    -e BACKUP_DATABASE_URL_FILE=/run/secrets/db_migrator_url \
    -e BACKUP_ENCRYPTION_KEY_FILE=/run/secrets/backup_key \
    -e "BACKUP_FILE=/backups/$BACKUP_RUN_FILE" -e "BACKUP_MAX_BYTES=$BACKUP_MAX_BYTES" \
    "$BACKUP_OPS_IMAGE" backup
fi

volume=$(docker volume inspect --format '{{.Mountpoint}}' fluentduo_backups)
[[ "$volume" == /* && -d "$volume" && ! -L "$volume" ]]
export BACKUP_STORE="$volume/scheduled"
[[ ! -L "$BACKUP_STORE" ]]
install -d -m 0700 "$BACKUP_STORE"
exec bash "$root/scheduled-backup.sh" "$BACKUP_STORE" bash "$root/backup-service.sh" "$root"
