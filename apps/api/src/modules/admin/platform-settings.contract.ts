import { z } from 'zod';
import { id, version } from '../../bootstrap/input';

export const PLATFORM_SETTING_KEYS = [
  'min_advance_booking_hours',
  'max_booking_days',
  'refund_notice_hours',
  'reschedule_notice_hours',
  'max_student_reschedules',
  'noshow_grace_minutes',
  'overdue_reminder_hours',
  'overdue_escalation_hours',
  'allowed_meeting_hosts',
  'vietqr_bank_config',
] as const;

export type PlatformSettingKey = (typeof PLATFORM_SETTING_KEYS)[number];

export const platformSettingKeySchema = z.enum(PLATFORM_SETTING_KEYS);

export const vietqrBankConfigSchema = z
  .object({
    bank_bin: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    bank_account: z
      .string()
      .regex(/^[A-Z0-9]{6,24}$/)
      .optional(),
    bank_account_name: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type VietQrBankConfig = z.infer<typeof vietqrBankConfigSchema>;

export const platformSettingValueSchema = z.union([
  z.number().int(),
  z.array(z.string()),
  vietqrBankConfigSchema,
]);

export const platformSettingItemOutput = z
  .object({
    key: platformSettingKeySchema,
    value_json: platformSettingValueSchema,
    description: z.string().nullable(),
    updated_by: id.nullable(),
    updated_by_name: z.string().nullable(),
    version,
    updated_at: z.string(),
  })
  .strict();

export const platformSettingsListOutput = z
  .object({
    items: z.array(platformSettingItemOutput),
  })
  .strict();

export const updatePlatformSettingItemInput = z
  .object({
    key: platformSettingKeySchema,
    value_json: platformSettingValueSchema,
    version,
  })
  .strict();

export const updatePlatformSettingsInput = z
  .object({
    items: z.array(updatePlatformSettingItemInput).min(1).max(PLATFORM_SETTING_KEYS.length),
  })
  .strict();

export type PlatformSettingItemOutput = z.infer<typeof platformSettingItemOutput>;
export type UpdatePlatformSettingsInput = z.infer<typeof updatePlatformSettingsInput>;
