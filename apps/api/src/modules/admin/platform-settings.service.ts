import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requirePermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { AppError, checkVersion } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import type { SchedulingPolicyConfig } from '../scheduling/scheduling.policy';
import {
  PLATFORM_SETTING_KEYS,
  vietqrBankConfigSchema,
  type PlatformSettingItemOutput,
  type PlatformSettingKey,
  type UpdatePlatformSettingsInput,
  type VietQrBankConfig,
} from './platform-settings.contract';

const CACHE_TTL_MS = 5_000;
const HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

interface PlatformSettingDbRow {
  key: PlatformSettingKey;
  value_json: unknown;
  description: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  version: number;
  updated_at: string;
}

export interface ResolvedPlatformSettings {
  min_advance_booking_hours: number;
  max_booking_days: number;
  refund_notice_hours: number;
  reschedule_notice_hours: number;
  max_student_reschedules: number;
  noshow_grace_minutes: number;
  overdue_reminder_hours: number;
  overdue_escalation_hours: number;
  allowed_meeting_hosts: string[];
  vietqr_bank_config: VietQrBankConfig;
}

export const DEFAULT_PLATFORM_SETTINGS: ResolvedPlatformSettings = {
  min_advance_booking_hours: 2,
  max_booking_days: 30,
  refund_notice_hours: 12,
  reschedule_notice_hours: 12,
  max_student_reschedules: 2,
  noshow_grace_minutes: 15,
  overdue_reminder_hours: 2,
  overdue_escalation_hours: 24,
  allowed_meeting_hosts: ['meet.google.com', 'zoom.us'],
  vietqr_bank_config: {},
};

const INT_BOUNDS: Record<
  Exclude<PlatformSettingKey, 'allowed_meeting_hosts' | 'vietqr_bank_config'>,
  { min: number; max: number }
> = {
  min_advance_booking_hours: { min: 0, max: 168 },
  max_booking_days: { min: 1, max: 365 },
  refund_notice_hours: { min: 0, max: 168 },
  reschedule_notice_hours: { min: 0, max: 168 },
  max_student_reschedules: { min: 0, max: 20 },
  noshow_grace_minutes: { min: 0, max: 120 },
  overdue_reminder_hours: { min: 1, max: 168 },
  overdue_escalation_hours: { min: 1, max: 336 },
};

const SELECT_COLUMNS = `
  s.key,
  s.value_json,
  s.description,
  s.updated_by,
  u.display_name AS updated_by_name,
  s.version,
  to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
`;

export function validatePlatformSettingValue(
  key: PlatformSettingKey,
  rawValue: unknown,
): number | string[] | VietQrBankConfig {
  if (key === 'allowed_meeting_hosts') {
    if (!Array.isArray(rawValue) || rawValue.length === 0 || rawValue.length > 20) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['items', key], code: 'INVALID_VALUE' },
      ]);
    }
    const normalized: string[] = [];
    const seen = new Set<string>();
    for (const item of rawValue) {
      if (typeof item !== 'string') {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
          { path: ['items', key], code: 'INVALID_TYPE' },
        ]);
      }
      const host = item.trim().toLowerCase();
      if (!HOSTNAME_RE.test(host)) {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
          { path: ['items', key], code: 'INVALID_FORMAT' },
        ]);
      }
      if (!seen.has(host)) {
        seen.add(host);
        normalized.push(host);
      }
    }
    return normalized;
  }

  if (key === 'vietqr_bank_config') {
    const parsed = vietqrBankConfigSchema.safeParse(rawValue);
    if (!parsed.success) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['items', key], code: 'INVALID_VALUE' },
      ]);
    }
    const cleaned: VietQrBankConfig = {};
    if (parsed.data.bank_bin) cleaned.bank_bin = parsed.data.bank_bin;
    if (parsed.data.bank_account) cleaned.bank_account = parsed.data.bank_account;
    if (parsed.data.bank_account_name) cleaned.bank_account_name = parsed.data.bank_account_name;
    return cleaned;
  }

  const bounds = INT_BOUNDS[key];
  if (
    typeof rawValue !== 'number' ||
    !Number.isInteger(rawValue) ||
    rawValue < bounds.min ||
    rawValue > bounds.max
  ) {
    throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
      { path: ['items', key], code: 'INVALID_VALUE' },
    ]);
  }
  return rawValue;
}

@Injectable()
export class PlatformSettingsService {
  private cached: ResolvedPlatformSettings | null = null;
  private cacheExpiresAt = 0;
  private cacheGeneration = 0;
  private inflight: Promise<ResolvedPlatformSettings> | null = null;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
  ) {}

  invalidateCache(): void {
    this.cacheGeneration += 1;
    this.cached = null;
    this.cacheExpiresAt = 0;
  }

  private resolveRows(rows: readonly PlatformSettingDbRow[]): ResolvedPlatformSettings {
    const resolved: ResolvedPlatformSettings = {
      ...DEFAULT_PLATFORM_SETTINGS,
      allowed_meeting_hosts: [...DEFAULT_PLATFORM_SETTINGS.allowed_meeting_hosts],
      vietqr_bank_config: { ...DEFAULT_PLATFORM_SETTINGS.vietqr_bank_config },
    };

    for (const row of rows) {
      switch (row.key) {
        case 'min_advance_booking_hours':
        case 'max_booking_days':
        case 'refund_notice_hours':
        case 'reschedule_notice_hours':
        case 'max_student_reschedules':
        case 'noshow_grace_minutes':
        case 'overdue_reminder_hours':
        case 'overdue_escalation_hours':
          if (typeof row.value_json === 'number' && Number.isInteger(row.value_json)) {
            resolved[row.key] = row.value_json;
          }
          break;
        case 'allowed_meeting_hosts':
          if (Array.isArray(row.value_json) && row.value_json.length > 0) {
            if (row.updated_by === null && this.config?.env.MEETING_HOSTS) {
              const envHosts = this.config.env.MEETING_HOSTS.split(',')
                .map((host) => host.trim().toLowerCase())
                .filter(Boolean);
              if (envHosts.length > 0) {
                resolved.allowed_meeting_hosts = envHosts;
                break;
              }
            }
            resolved.allowed_meeting_hosts = row.value_json
              .filter((v): v is string => typeof v === 'string')
              .map((v) => v.trim().toLowerCase())
              .filter(Boolean);
          }
          break;
        case 'vietqr_bank_config':
          if (
            row.value_json &&
            typeof row.value_json === 'object' &&
            !Array.isArray(row.value_json)
          ) {
            const parsed = vietqrBankConfigSchema.safeParse(row.value_json);
            if (parsed.success) {
              resolved.vietqr_bank_config = parsed.data;
            }
          }
          break;
      }
    }

    return resolved;
  }

  private async fetchAllRows(sql: SqlClient, forUpdate = false): Promise<PlatformSettingDbRow[]> {
    const lockClause = forUpdate ? ' FOR UPDATE OF s' : '';
    const res = await sql.query<PlatformSettingDbRow>(
      `SELECT ${SELECT_COLUMNS}
       FROM platform_settings s
       LEFT JOIN users u ON u.id = s.updated_by
       ORDER BY s.key ASC${lockClause}`,
    );
    return res.rows;
  }

  async getEffective(forceRefresh = false): Promise<ResolvedPlatformSettings> {
    if (!forceRefresh && this.cached && Date.now() < this.cacheExpiresAt) {
      return this.cached;
    }
    if (!forceRefresh && this.inflight) {
      return this.inflight;
    }

    const generation = ++this.cacheGeneration;
    const task = (async (): Promise<ResolvedPlatformSettings> => {
      const rows = await this.fetchAllRows(this.db, false);
      const resolved = this.resolveRows(rows);
      if (this.cacheGeneration === generation) {
        this.cached = resolved;
        this.cacheExpiresAt = Date.now() + CACHE_TTL_MS;
        return resolved;
      }
      return this.cached ?? resolved;
    })();

    this.inflight = task;
    try {
      return await task;
    } finally {
      if (this.inflight === task) {
        this.inflight = null;
      }
    }
  }

  async getSchedulingPolicy(): Promise<SchedulingPolicyConfig> {
    const cfg = await this.getEffective();
    return {
      minAdvanceBookingHours: cfg.min_advance_booking_hours,
      maxBookingDays: cfg.max_booking_days,
      refundNoticeHours: cfg.refund_notice_hours,
      rescheduleNoticeHours: cfg.reschedule_notice_hours,
      maxStudentReschedules: cfg.max_student_reschedules,
      noshowGraceMinutes: cfg.noshow_grace_minutes,
    };
  }

  async getOverduePolicy(): Promise<{ reminderHours: number; escalationHours: number }> {
    const cfg = await this.getEffective();
    return {
      reminderHours: cfg.overdue_reminder_hours,
      escalationHours: cfg.overdue_escalation_hours,
    };
  }

  async getAllowedMeetingHostsCsv(): Promise<string> {
    const cfg = await this.getEffective();
    if (cfg.allowed_meeting_hosts.length > 0) {
      return cfg.allowed_meeting_hosts.join(',');
    }
    return (
      this.config?.env.MEETING_HOSTS ?? DEFAULT_PLATFORM_SETTINGS.allowed_meeting_hosts.join(',')
    );
  }

  async getVietQrBankConfig(): Promise<VietQrBankConfig> {
    const cfg = await this.getEffective();
    return cfg.vietqr_bank_config;
  }

  private toItemOutput(row: PlatformSettingDbRow): PlatformSettingItemOutput {
    return {
      key: row.key,
      value_json: row.value_json as PlatformSettingItemOutput['value_json'],
      description: row.description,
      updated_by: row.updated_by,
      updated_by_name: row.updated_by_name,
      version: row.version,
      updated_at: row.updated_at,
    };
  }

  async listAdmin(actor: Actor): Promise<{ items: PlatformSettingItemOutput[] }> {
    requirePermission(actor, 'settings.manage');
    const rows = await this.fetchAllRows(this.db, false);
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const ordered = PLATFORM_SETTING_KEYS.map((key) => byKey.get(key)).filter(
      (row): row is PlatformSettingDbRow => row !== undefined,
    );
    return {
      items: ordered.map((row) => this.toItemOutput(row)),
    };
  }

  async updateAdmin(
    actor: Actor,
    input: UpdatePlatformSettingsInput,
  ): Promise<{ items: PlatformSettingItemOutput[] }> {
    requirePermission(actor, 'settings.manage');

    const seenKeys = new Set<PlatformSettingKey>();
    const validatedUpdates = input.items.map((item) => {
      if (seenKeys.has(item.key)) {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
          { path: ['items', item.key], code: 'INVALID_VALUE' },
        ]);
      }
      seenKeys.add(item.key);
      return {
        key: item.key,
        value: validatePlatformSettingValue(item.key, item.value_json),
        version: item.version,
      };
    });

    const now = this.clock.now();
    const updatedRows = await this.db.transaction(async (tx) => {
      const existingRows = await this.fetchAllRows(tx, true);
      const byKey = new Map(existingRows.map((row) => [row.key, row]));

      const changes: Array<{
        key: PlatformSettingKey;
        previous_version: number;
        version: number;
      }> = [];

      for (const update of validatedUpdates) {
        const current = byKey.get(update.key);
        if (!current) {
          throw new AppError(404, 'NOT_FOUND');
        }
        checkVersion(current.version, update.version);
        await tx.query(
          `UPDATE platform_settings
           SET value_json = $2::jsonb,
               updated_by = $3,
               version = version + 1,
               updated_at = $4
           WHERE key = $1`,
          [update.key, JSON.stringify(update.value), actor.id, now],
        );
        changes.push({
          key: update.key,
          previous_version: current.version,
          version: current.version + 1,
        });
      }

      await appendAudit(tx, actor, 'platform_settings.updated', 'platform_settings', null, {
        updated_keys: changes.map((c) => c.key).join(','),
        updated_count: changes.length,
      });

      return this.fetchAllRows(tx, false);
    });

    this.invalidateCache();
    this.cached = this.resolveRows(updatedRows);
    this.cacheExpiresAt = Date.now() + CACHE_TTL_MS;

    const byKey = new Map(updatedRows.map((row) => [row.key, row]));
    const ordered = PLATFORM_SETTING_KEYS.map((key) => byKey.get(key)).filter(
      (row): row is PlatformSettingDbRow => row !== undefined,
    );
    return {
      items: ordered.map((row) => this.toItemOutput(row)),
    };
  }
}
