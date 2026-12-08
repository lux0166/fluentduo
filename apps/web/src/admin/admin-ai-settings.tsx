import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconEye,
  IconEyeOff,
  IconPlugConnected,
  IconRefresh,
  IconRotate,
  IconTrash,
} from '@tabler/icons-react';
import { toast } from 'sonner';
import { ApiError, request, safeHttpsUrl, useLoad } from '../api';
import type { Input, Output } from '../api';
import { errorCode, errorMessage } from '../copy';
import { calendarDate, timeLabel } from '../dates';
import { LoadState } from '../ui';
import { AdminAiSubnav } from '../admin-ai-jobs';
import { AdminSelect } from '@/admin/admin-select';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import { Checkbox } from '@/admin/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/admin/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Separator } from '@/admin/ui/separator';
import { cn } from '@/lib/utils';

type AiSettings = Output<'/api/v1/admin/ai-settings'>;
type UpdateAiSettingsBody = Input<'/api/v1/admin/ai-settings', 'put'>;
type ResetAiSettingsBody = Input<'/api/v1/admin/ai-settings/reset'>;
type TestAiSettingsBody = Input<'/api/v1/admin/ai-settings/test'>;
type TestAiSettingsResult = Output<'/api/v1/admin/ai-settings/test', 'post'>;

type AiProvider = AiSettings['provider'];
type AiReasoningEffort = AiSettings['reasoning_effort'];
type AiAudioProvider = AiSettings['audio_provider'];
type ExecutionMode = AiSettings['execution_mode'];
type AudioMode = AiSettings['audio_mode'];
type ConsentDefault = AiSettings['consent_default'];

type FormState = {
  ai_enabled: boolean;
  execution_mode: ExecutionMode;
  provider: AiProvider;
  model: string;
  fallback_model: string;
  reasoning_effort: AiReasoningEffort;
  api_url: string;
  timeout_ms: string;
  daily_user_limit: string;
  learner_daily_limit: string;
  max_input_chars: string;
  max_audio_bytes: string;
  audio_mode: AudioMode;
  audio_provider: AiAudioProvider;
  audio_api_url: string;
  audio_model: string;
  audio_tts_model: string;
  consent_default: ConsentDefault;
  tts_model: string;
  tts_voice: string;
  tts_api_url: string;
};

type FieldErrors = Partial<
  Record<keyof FormState | 'api_key' | 'audio_api_key', string | undefined>
>;

const PROVIDER_LABELS: Record<AiProvider, string> = {
  gemini_rest: 'Google Gemini (REST)',
  openai_compatible: 'OpenAI-compatible',
  deterministic_fixture: 'Mô phỏng kiểm thử',
};

const REASONING_EFFORT_LABELS: Record<AiReasoningEffort, string> = {
  minimal: 'Tối thiểu (minimal)',
  low: 'Thấp (low)',
  medium: 'Trung bình (medium)',
  high: 'Cao (high)',
};

const AUDIO_PROVIDER_LABELS: Record<AiAudioProvider, string> = {
  disabled: 'Tắt',
  openai_compatible: 'OpenAI-compatible',
  gemini_rest: 'Google Gemini (REST)',
};

const EXECUTION_MODE_LABELS: Record<ExecutionMode, string> = {
  live: 'Trực tiếp',
  fixture: 'Mô phỏng kiểm thử',
  disabled: 'Đang tắt',
};

const AUDIO_MODE_LABELS: Record<AudioMode, string> = {
  browser_only: 'Trình duyệt (Browser only)',
  provider_audio: 'Âm thanh nhà cung cấp',
};

const CONSENT_DEFAULT_LABELS: Record<ConsentDefault, string> = {
  allowed: 'Mặc định cho phép',
  required: 'Bắt buộc xác nhận',
};

const PROVIDER_PRESET_MODELS: Record<AiProvider, readonly string[]> = {
  gemini_rest: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  openai_compatible: [
    'gpt-4o-mini',
    'gpt-4.1-mini',
    'qwen2.5-1.5b-instruct',
    'qwen2.5-3b-instruct',
    'qwen2.5-0.5b-instruct',
    'recursive/flint-v1.1:free',
  ],
  deterministic_fixture: ['fluentduo-fixture-v1'],
};

const ALL_PRESET_MODELS = new Set<string>(Object.values(PROVIDER_PRESET_MODELS).flat());

const ADVANCED_ERROR_KEYS: ReadonlyArray<keyof FormState> = [
  'api_url',
  'timeout_ms',
  'daily_user_limit',
  'learner_daily_limit',
  'max_input_chars',
  'max_audio_bytes',
  'audio_mode',
  'consent_default',
  'tts_model',
  'tts_voice',
  'tts_api_url',
];

function settingsToForm(settings: AiSettings): FormState {
  return {
    ai_enabled: settings.ai_enabled,
    execution_mode: settings.execution_mode,
    provider: settings.provider,
    model: settings.model,
    fallback_model: settings.fallback_model ?? '',
    reasoning_effort: settings.reasoning_effort ?? 'low',
    api_url: settings.api_url ?? '',
    timeout_ms: String(settings.timeout_ms),
    daily_user_limit: String(settings.daily_user_limit),
    learner_daily_limit: String(settings.learner_daily_limit),
    max_input_chars: String(settings.max_input_chars),
    max_audio_bytes: String(settings.max_audio_bytes),
    audio_mode: settings.audio_mode,
    audio_provider: settings.audio_provider ?? 'disabled',
    audio_api_url: settings.audio_api_url ?? '',
    audio_model: settings.audio_model ?? '',
    audio_tts_model: settings.audio_tts_model ?? '',
    consent_default: settings.consent_default,
    tts_model: settings.tts_model ?? '',
    tts_voice: settings.tts_voice ?? '',
    tts_api_url: settings.tts_api_url ?? '',
  };
}

function parseBoundedInt(raw: string, min: number, max: number, label: string): number | string {
  const trimmed = raw.trim();
  if (!trimmed) return `Nhập ${label.toLowerCase()}.`;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return `${label} phải là số nguyên từ ${min.toLocaleString('vi-VN')} đến ${max.toLocaleString('vi-VN')}.`;
  }
  return parsed;
}

function validateApiKey(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length < 8 || trimmed.length > 512) {
    return 'Khóa API cần từ 8 đến 512 ký tự.';
  }
  if (trimmed.startsWith('REPLACE_')) {
    return 'Vui lòng thay thế khóa API mẫu bằng khóa thật.';
  }
  return undefined;
}

function validateOptionalHttpsUrl(raw: string, label: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 500) return `${label} tối đa 500 ký tự.`;
  if (!safeHttpsUrl(trimmed)) return `${label} phải là đường dẫn HTTPS hợp lệ.`;
  return undefined;
}

function formatUpdatedTimestamp(value: string | null): string {
  if (!value) return 'Chưa từng tùy chỉnh';
  return `${calendarDate(value)}, ${timeLabel(value)}`;
}

function ApiKeyStatusBadge({
  source,
  hint,
  unreadable,
  clearing = false,
}: {
  source: 'database' | 'env' | 'none';
  hint: string | null;
  unreadable: boolean;
  clearing?: boolean;
}) {
  if (unreadable) return <Badge variant="warning">Cần nhập lại khóa</Badge>;
  if (clearing) return <Badge variant="warning">Sẽ xóa khóa khi lưu</Badge>;
  if (source === 'database') {
    return <Badge variant="success">{hint ? `Đã lưu · ${hint}` : 'Đã lưu'}</Badge>;
  }
  if (source === 'env') {
    return <Badge variant="info">{hint ? `Từ .env (${hint})` : 'Từ .env'}</Badge>;
  }
  return <Badge variant="secondary">Chưa có</Badge>;
}

function formatMbHint(rawBytes: string): string {
  const parsed = Number(rawBytes);
  if (!Number.isFinite(parsed) || parsed <= 0) return '—';
  return (parsed / 1_048_576).toFixed(1).replace('.', ',');
}

function defaultProviderEndpoint(provider: AiProvider): string {
  if (provider === 'gemini_rest') return 'https://generativelanguage.googleapis.com';
  if (provider === 'openai_compatible') return 'https://api.openai.com/v1/chat/completions';
  return '';
}

function normalizeEndpointForComparison(provider: AiProvider, rawUrl: string | null): string {
  const candidate = (rawUrl?.trim() || defaultProviderEndpoint(provider)).trim();
  if (!candidate) return '';
  try {
    return new URL(candidate).href;
  } catch {
    return candidate;
  }
}

function normalizeTtsEndpointForComparison(
  provider: AiProvider,
  apiUrl: string | null,
  ttsApiUrl: string | null,
): string {
  const trimmedTts = ttsApiUrl?.trim();
  if (trimmedTts) {
    try {
      return new URL(trimmedTts).href;
    } catch {
      return trimmedTts;
    }
  }
  if (provider === 'openai_compatible') {
    const trimmedApi = apiUrl?.trim();
    if (!trimmedApi) return 'https://api.openai.com/v1/audio/speech';
    try {
      return new URL('/v1/audio/speech', new URL(trimmedApi).origin).href;
    } catch {
      return trimmedApi;
    }
  }
  if (provider === 'gemini_rest') {
    return normalizeEndpointForComparison('gemini_rest', apiUrl);
  }
  return '';
}

function resolveAiActionError(error: unknown): string {
  const code = errorCode(error);
  if (code === 'RATE_LIMITED') {
    return 'Bạn đã kiểm tra kết nối quá nhiều lần. Vui lòng đợi 1 phút rồi thử lại.';
  }
  if (code === 'API_KEY_REQUIRED_FOR_URL_CHANGE') {
    return 'Khi đổi nhà cung cấp, Endpoint API hoặc Endpoint TTS, vui lòng nhập khóa API mới (hoặc chọn xóa khóa đang lưu nếu không dùng khóa .env).';
  }
  return errorMessage(error);
}

/** Admin AI Runtime Configuration page (/admin/tac-vu-ai/cau-hinh). */
export function AdminAiSettingsPage() {
  const { result, reload } = useLoad('admin-ai-settings', (signal) =>
    request<AiSettings>('/admin/ai-settings', { signal }),
  );

  const [overrideSettings, setOverrideSettings] = useState<AiSettings | null>(null);
  const loadedData = result.state === 'ready' ? result.data : null;
  const settings = overrideSettings ?? loadedData;

  const syncedSourceRef = useRef<AiSettings | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [audioApiKeyInput, setAudioApiKeyInput] = useState('');
  const [showAudioKey, setShowAudioKey] = useState(false);
  const [clearAudioApiKey, setClearAudioApiKey] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [versionConflict, setVersionConflict] = useState(false);

  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState('');
  const [probeResult, setProbeResult] = useState<TestAiSettingsResult | null>(null);

  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');

  const saveIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const probeGenRef = useRef(0);
  const probeAbortRef = useRef<AbortController | null>(null);
  const lastProbeFingerprintRef = useRef('');

  const invalidateProbe = useCallback(() => {
    probeGenRef.current += 1;
    probeAbortRef.current?.abort();
    probeAbortRef.current = null;
    setProbing(false);
    setProbeResult(null);
    setProbeError('');
  }, []);

  const probeFingerprint = form
    ? JSON.stringify([
        form.execution_mode,
        form.provider,
        form.api_url.trim(),
        form.model.trim(),
        form.reasoning_effort,
        form.timeout_ms.trim(),
        apiKeyInput.trim(),
        clearApiKey,
      ])
    : '';

  useEffect(() => {
    if (lastProbeFingerprintRef.current !== probeFingerprint) {
      lastProbeFingerprintRef.current = probeFingerprint;
      invalidateProbe();
    }
  }, [probeFingerprint, invalidateProbe]);

  useEffect(
    () => () => {
      probeAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (!loadedData) return;
    if (syncedSourceRef.current !== loadedData) {
      syncedSourceRef.current = loadedData;
      setOverrideSettings(null);
      setForm(settingsToForm(loadedData));
      setApiKeyInput('');
      setClearApiKey(false);
      setAudioApiKeyInput('');
      setClearAudioApiKey(false);
      setFieldErrors({});
      setSaveError('');
      setVersionConflict(false);
      invalidateProbe();
    }
  }, [loadedData, invalidateProbe]);

  function applyServerSettings(next: AiSettings) {
    setOverrideSettings(next);
    setForm(settingsToForm(next));
    setApiKeyInput('');
    setClearApiKey(false);
    setAudioApiKeyInput('');
    setClearAudioApiKey(false);
    setFieldErrors({});
    setSaveError('');
    setVersionConflict(false);
    invalidateProbe();
  }

  function handleReloadLatest() {
    syncedSourceRef.current = null;
    setOverrideSettings(null);
    setVersionConflict(false);
    setSaveError('');
    invalidateProbe();
    reload();
  }

  function handleProviderChange(nextProvider: AiProvider) {
    setForm((prev) => {
      if (!prev) return prev;
      const shouldResetModel = ALL_PRESET_MODELS.has(prev.model.trim());
      return {
        ...prev,
        provider: nextProvider,
        model: shouldResetModel
          ? (PROVIDER_PRESET_MODELS[nextProvider][0] ?? prev.model)
          : prev.model,
      };
    });
    setFieldErrors((prev) => ({ ...prev, provider: undefined, model: undefined }));
  }

  function validateForm(current: FormState): {
    errors: FieldErrors;
    parsed?: {
      timeout_ms: number;
      daily_user_limit: number;
      learner_daily_limit: number;
      max_input_chars: number;
      max_audio_bytes: number;
    };
  } {
    const errors: FieldErrors = {};
    const trimmedModel = current.model.trim();
    if (!trimmedModel || trimmedModel.length > 120) {
      errors.model = 'Tên mô hình cần từ 1 đến 120 ký tự.';
    }
    if (
      current.ai_enabled &&
      current.execution_mode === 'live' &&
      current.provider === 'deterministic_fixture'
    ) {
      errors.provider = 'Chế độ Trực tiếp không dùng được nhà cung cấp Mô phỏng kiểm thử.';
    }

    const keyError = validateApiKey(apiKeyInput);
    if (keyError) errors.api_key = keyError;

    const currentProvider = settings?.provider;
    const effectiveApiUrl = current.api_url.trim() ? current.api_url.trim() : null;
    const effectiveTtsUrl = current.tts_api_url.trim() ? current.tts_api_url.trim() : null;
    const endpointChanged =
      settings !== null &&
      currentProvider !== undefined &&
      (current.provider !== currentProvider ||
        normalizeEndpointForComparison(current.provider, effectiveApiUrl) !==
          normalizeEndpointForComparison(currentProvider, settings.api_url) ||
        normalizeTtsEndpointForComparison(current.provider, effectiveApiUrl, effectiveTtsUrl) !==
          normalizeTtsEndpointForComparison(
            currentProvider,
            settings.api_url,
            settings.tts_api_url,
          ));
    const hasRetainedSecretKey =
      settings !== null &&
      current.provider !== 'deterministic_fixture' &&
      !apiKeyInput.trim() &&
      ((settings.api_key_source === 'database' && !clearApiKey) ||
        settings.api_key_source === 'env');
    if (!errors.api_key && endpointChanged && hasRetainedSecretKey) {
      errors.api_key =
        settings.api_key_source === 'database' && !clearApiKey
          ? 'Khi đổi nhà cung cấp, Endpoint API hoặc Endpoint TTS, nhập khóa API mới hoặc chọn xóa khóa cũ.'
          : 'Hệ thống đang dùng khóa API từ .env. Khi đổi nhà cung cấp, Endpoint API hoặc Endpoint TTS, vui lòng nhập khóa API mới.';
    }

    if (current.fallback_model.trim().length > 120) {
      errors.fallback_model = 'Mô hình dự phòng tối đa 120 ký tự.';
    }
    const audioApiUrlError = validateOptionalHttpsUrl(
      current.audio_api_url,
      'Endpoint kênh âm thanh',
    );
    if (audioApiUrlError) errors.audio_api_url = audioApiUrlError;
    if (current.audio_model.trim().length > 120) {
      errors.audio_model = 'Mô hình chấm nói tối đa 120 ký tự.';
    }
    if (current.audio_tts_model.trim().length > 120) {
      errors.audio_tts_model = 'Mô hình TTS kênh âm thanh tối đa 120 ký tự.';
    }
    const audioKeyError = validateApiKey(audioApiKeyInput);
    if (audioKeyError) errors.audio_api_key = audioKeyError;

    const apiUrlError = validateOptionalHttpsUrl(current.api_url, 'Endpoint API');
    if (apiUrlError) errors.api_url = apiUrlError;

    const ttsUrlError = validateOptionalHttpsUrl(current.tts_api_url, 'Endpoint TTS');
    if (ttsUrlError) errors.tts_api_url = ttsUrlError;

    if (current.tts_model.trim().length > 120) {
      errors.tts_model = 'Mô hình TTS tối đa 120 ký tự.';
    }
    if (current.tts_voice.trim().length > 60) {
      errors.tts_voice = 'Giọng đọc TTS tối đa 60 ký tự.';
    }

    const timeoutMs = parseBoundedInt(current.timeout_ms, 1000, 120000, 'Thời gian chờ');
    if (typeof timeoutMs === 'string') errors.timeout_ms = timeoutMs;

    const dailyUserLimit = parseBoundedInt(current.daily_user_limit, 1, 1000, 'Hạn mức giáo viên');
    if (typeof dailyUserLimit === 'string') errors.daily_user_limit = dailyUserLimit;

    const learnerDailyLimit = parseBoundedInt(
      current.learner_daily_limit,
      1,
      500,
      'Hạn mức học viên',
    );
    if (typeof learnerDailyLimit === 'string') errors.learner_daily_limit = learnerDailyLimit;

    const maxInputChars = parseBoundedInt(current.max_input_chars, 500, 50000, 'Số ký tự tối đa');
    if (typeof maxInputChars === 'string') errors.max_input_chars = maxInputChars;

    const maxAudioBytes = parseBoundedInt(
      current.max_audio_bytes,
      102400,
      20971520,
      'Dung lượng âm thanh tối đa',
    );
    if (typeof maxAudioBytes === 'string') errors.max_audio_bytes = maxAudioBytes;

    if (
      Object.keys(errors).length > 0 ||
      typeof timeoutMs === 'string' ||
      typeof dailyUserLimit === 'string' ||
      typeof learnerDailyLimit === 'string' ||
      typeof maxInputChars === 'string' ||
      typeof maxAudioBytes === 'string'
    ) {
      return { errors };
    }

    return {
      errors: {},
      parsed: {
        timeout_ms: timeoutMs,
        daily_user_limit: dailyUserLimit,
        learner_daily_limit: learnerDailyLimit,
        max_input_chars: maxInputChars,
        max_audio_bytes: maxAudioBytes,
      },
    };
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!form || !settings || saving) return;

    setSaveError('');
    setVersionConflict(false);

    const validation = validateForm(form);
    if (!validation.parsed) {
      setFieldErrors(validation.errors);
      if (ADVANCED_ERROR_KEYS.some((key) => Boolean(validation.errors[key]))) {
        setAdvancedOpen(true);
      }
      return;
    }
    setFieldErrors({});

    const trimmedKey = apiKeyInput.trim();
    const trimmedAudioKey = audioApiKeyInput.trim();
    const body: UpdateAiSettingsBody = {
      version: settings.version,
      ai_enabled: form.ai_enabled,
      execution_mode: form.execution_mode,
      provider: form.provider,
      api_url: form.api_url.trim() ? form.api_url.trim() : null,
      ...(trimmedKey ? { api_key: trimmedKey } : {}),
      ...(clearApiKey && !trimmedKey ? { clear_api_key: true } : {}),
      model: form.model.trim(),
      fallback_model: form.fallback_model.trim() ? form.fallback_model.trim() : null,
      reasoning_effort: form.reasoning_effort,
      daily_user_limit: validation.parsed.daily_user_limit,
      learner_daily_limit: validation.parsed.learner_daily_limit,
      max_input_chars: validation.parsed.max_input_chars,
      max_audio_bytes: validation.parsed.max_audio_bytes,
      audio_mode: form.audio_mode,
      audio_provider: form.audio_provider,
      audio_api_url: form.audio_api_url.trim() ? form.audio_api_url.trim() : null,
      audio_model: form.audio_model.trim() ? form.audio_model.trim() : null,
      audio_tts_model: form.audio_tts_model.trim() ? form.audio_tts_model.trim() : null,
      ...(trimmedAudioKey ? { audio_api_key: trimmedAudioKey } : {}),
      ...(clearAudioApiKey && !trimmedAudioKey ? { clear_audio_api_key: true } : {}),
      consent_default: form.consent_default,
      tts_model: form.tts_model.trim() ? form.tts_model.trim() : null,
      tts_voice: form.tts_voice.trim() ? form.tts_voice.trim() : null,
      tts_api_url: form.tts_api_url.trim() ? form.tts_api_url.trim() : null,
      timeout_ms: validation.parsed.timeout_ms,
    };

    const fingerprint = JSON.stringify(body);
    const idempotencyKey =
      saveIdempotencyRef.current?.fingerprint === fingerprint
        ? saveIdempotencyRef.current.key
        : crypto.randomUUID();
    saveIdempotencyRef.current = { fingerprint, key: idempotencyKey };

    setSaving(true);
    try {
      const updated = await request<AiSettings>('/admin/ai-settings', {
        method: 'PUT',
        body,
        key: idempotencyKey,
      });
      saveIdempotencyRef.current = null;
      applyServerSettings(updated);
      toast.success('Đã lưu cấu hình AI.');
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        (caught.status === 409 || caught.code === 'VERSION_CONFLICT')
      ) {
        saveIdempotencyRef.current = null;
        setVersionConflict(true);
      } else {
        setSaveError(resolveAiActionError(caught));
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    if (!form || probing) return;
    setProbeError('');

    const errors: FieldErrors = {};
    const trimmedModel = form.model.trim();
    if (!trimmedModel || trimmedModel.length > 120) {
      errors.model = 'Tên mô hình cần từ 1 đến 120 ký tự.';
    }
    const keyError = validateApiKey(apiKeyInput);
    if (keyError) errors.api_key = keyError;
    const urlError = validateOptionalHttpsUrl(form.api_url, 'Endpoint API');
    if (urlError) errors.api_url = urlError;
    const timeoutMs = parseBoundedInt(form.timeout_ms, 1000, 120000, 'Thời gian chờ');
    if (typeof timeoutMs === 'string') errors.timeout_ms = timeoutMs;

    if (Object.keys(errors).length > 0 || typeof timeoutMs === 'string') {
      setFieldErrors((prev) => ({ ...prev, ...errors }));
      if (errors.api_url || errors.timeout_ms) setAdvancedOpen(true);
      return;
    }

    const trimmedKey = apiKeyInput.trim();
    const body: TestAiSettingsBody = {
      execution_mode: form.execution_mode,
      provider: form.provider,
      api_url: form.api_url.trim() ? form.api_url.trim() : null,
      model: trimmedModel,
      reasoning_effort: form.reasoning_effort,
      timeout_ms: timeoutMs,
      ...(trimmedKey ? { api_key: trimmedKey } : {}),
    };

    const gen = ++probeGenRef.current;
    probeAbortRef.current?.abort();
    const controller = new AbortController();
    probeAbortRef.current = controller;

    setProbing(true);
    setProbeResult(null);
    try {
      const probe = await request<TestAiSettingsResult>('/admin/ai-settings/test', {
        method: 'POST',
        body,
        timeoutMs: 25_000,
        signal: controller.signal,
      });
      if (probeGenRef.current !== gen) return;
      setProbeResult(probe);
    } catch (caught) {
      if (probeGenRef.current !== gen) return;
      setProbeResult(null);
      setProbeError(resolveAiActionError(caught));
    } finally {
      if (probeGenRef.current === gen) {
        if (probeAbortRef.current === controller) {
          probeAbortRef.current = null;
        }
        setProbing(false);
      }
    }
  }

  async function handleResetDefaults() {
    if (!settings || resetting) return;
    setResetError('');
    setResetting(true);
    const body: ResetAiSettingsBody = { version: settings.version };
    try {
      const updated = await request<AiSettings>('/admin/ai-settings/reset', {
        method: 'POST',
        body,
        key: crypto.randomUUID(),
      });
      applyServerSettings(updated);
      setProbeResult(null);
      setProbeError('');
      setResetDialogOpen(false);
      toast.success('Đã khôi phục cấu hình AI mặc định.');
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        (caught.status === 409 || caught.code === 'VERSION_CONFLICT')
      ) {
        setResetDialogOpen(false);
        setVersionConflict(true);
      } else {
        setResetError(resolveAiActionError(caught));
      }
    } finally {
      setResetting(false);
    }
  }

  const presetModels = form ? PROVIDER_PRESET_MODELS[form.provider] : [];
  const showProviderOverrideNote =
    settings !== null &&
    form !== null &&
    form.provider !== settings.provider &&
    (form.api_url.trim() !== '' || form.tts_model.trim() !== '');

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Cấu hình AI</h1>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!form || probing || saving || resetting}
            onClick={handleTestConnection}
          >
            <IconPlugConnected data-icon="inline-start" />
            <span>{probing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}</span>
          </Button>
          <Button
            type="submit"
            form="admin-ai-settings-form"
            variant="default"
            disabled={!form || saving || resetting}
          >
            <IconCheck data-icon="inline-start" />
            <span>{saving ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
          </Button>
        </div>
      </div>

      <AdminAiSubnav />

      {!settings || !form ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {versionConflict && (
            <Alert variant="destructive">
              <IconAlertTriangle />
              <AlertTitle>Cấu hình đã thay đổi ở phiên khác</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>Dữ liệu trên máy chủ mới hơn phiên bản bạn đang chỉnh sửa.</span>
                <Button type="button" variant="outline" size="sm" onClick={handleReloadLatest}>
                  <IconRefresh data-icon="inline-start" />
                  <span>Tải lại cấu hình mới nhất</span>
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {saveError && (
            <Alert variant="destructive">
              <IconAlertTriangle />
              <AlertTitle>Không thể lưu cấu hình</AlertTitle>
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          )}

          <Card
            className="gap-0 overflow-hidden py-0"
            aria-label="Kiến trúc AI ưu tiên nội bộ và mô hình local"
          >
            <CardHeader className="border-b px-5 py-3.5">
              <CardTitle className="text-sm font-semibold">
                Kiến trúc xử lý AI — Ưu tiên nội bộ &amp; mô hình Local tự host
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/25 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    1. Thuật toán nội bộ
                  </span>
                  <Badge variant="success" className="text-[10px]">
                    0 ₫ API
                  </Badge>
                </div>
                <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                  Chấm bài đầu vào CEFR, đề xuất giáo trình &amp; bài bắt đầu và lịch ôn tập FSRS-6
                  chạy trực tiếp trên máy chủ, không tốn phí API ngoài.
                </p>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/25 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    2. Mô hình Local tự host
                  </span>
                  <Badge variant="info" className="text-[10px]">
                    llama.cpp / Qwen2.5
                  </Badge>
                </div>
                <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                  Hội thoại Alex AI và tác vụ ngắn ưu tiên chạy kênh local tự host (
                  <code>AI_FAST_API_URL</code> / <code>infra/vps-ai</code>) với mạch bảo vệ tự động.
                </p>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/25 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">3. Cloud dự phòng</span>
                  <Badge variant="secondary" className="text-[10px]">
                    Fallback
                  </Badge>
                </div>
                <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                  Chỉ dùng cấu hình bên dưới khi cần tác vụ ngữ cảnh dài, xử lý âm thanh hoặc khi
                  máy chủ model local tạm ngoại tuyến.
                </p>
              </div>
            </CardContent>
          </Card>

          <form
            id="admin-ai-settings-form"
            noValidate
            onSubmit={handleSave}
            className="grid min-w-0 gap-4 lg:grid-cols-12 lg:items-start"
          >
            <fieldset disabled={saving || resetting} className="contents">
              <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
                <Card className="gap-0 overflow-hidden py-0">
                  <CardHeader className="border-b px-5 py-4">
                    <CardTitle className="text-base font-semibold">Kết nối &amp; Mô hình</CardTitle>
                  </CardHeader>

                  <CardContent className="p-5">
                    <FieldGroup className="gap-4">
                      <label
                        htmlFor="ai-enabled"
                        className="flex min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 transition-colors hover:bg-muted/50"
                      >
                        <span className="text-sm font-medium text-foreground">Bật trợ lý AI</span>
                        <Checkbox
                          id="ai-enabled"
                          checked={form.ai_enabled}
                          onCheckedChange={(checked) =>
                            setForm((prev) =>
                              prev ? { ...prev, ai_enabled: checked === true } : prev,
                            )
                          }
                        />
                      </label>

                      <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                        <Field data-invalid={Boolean(fieldErrors.execution_mode)}>
                          <FieldLabel htmlFor="ai-execution-mode">Chế độ thực thi</FieldLabel>
                          <AdminSelect
                            id="ai-execution-mode"
                            value={form.execution_mode}
                            aria-invalid={Boolean(fieldErrors.execution_mode)}
                            onChange={(event) => {
                              const nextMode = event.target.value as ExecutionMode;
                              setForm((prev) =>
                                prev ? { ...prev, execution_mode: nextMode } : prev,
                              );
                              setFieldErrors((prev) => ({
                                ...prev,
                                execution_mode: undefined,
                                provider: undefined,
                              }));
                            }}
                          >
                            {(Object.keys(EXECUTION_MODE_LABELS) as ExecutionMode[]).map((mode) => (
                              <option key={mode} value={mode}>
                                {EXECUTION_MODE_LABELS[mode]}
                              </option>
                            ))}
                          </AdminSelect>
                          {fieldErrors.execution_mode && (
                            <FieldError>{fieldErrors.execution_mode}</FieldError>
                          )}
                        </Field>

                        <Field data-invalid={Boolean(fieldErrors.provider)}>
                          <FieldLabel htmlFor="ai-provider">Nhà cung cấp</FieldLabel>
                          <AdminSelect
                            id="ai-provider"
                            value={form.provider}
                            aria-invalid={Boolean(fieldErrors.provider)}
                            onChange={(event) =>
                              handleProviderChange(event.target.value as AiProvider)
                            }
                          >
                            {(Object.keys(PROVIDER_LABELS) as AiProvider[]).map((provider) => (
                              <option key={provider} value={provider}>
                                {PROVIDER_LABELS[provider]}
                              </option>
                            ))}
                          </AdminSelect>
                          {fieldErrors.provider && <FieldError>{fieldErrors.provider}</FieldError>}
                        </Field>
                      </div>

                      {showProviderOverrideNote && (
                        <p className="text-xs text-muted-foreground">
                          Endpoint hoặc TTS tùy chỉnh có thể thuộc nhà cung cấp cũ. Kiểm tra lại
                          trong Cài đặt nâng cao.
                        </p>
                      )}

                      <Field data-invalid={Boolean(fieldErrors.model)}>
                        <FieldLabel htmlFor="ai-model">Mô hình chính</FieldLabel>
                        <TextInput
                          id="ai-model"
                          value={form.model}
                          aria-invalid={Boolean(fieldErrors.model)}
                          placeholder="gemini-2.5-flash"
                          onChange={(event) => {
                            setForm((prev) =>
                              prev ? { ...prev, model: event.target.value } : prev,
                            );
                            setFieldErrors((prev) => ({ ...prev, model: undefined }));
                          }}
                        />
                        <div className="flex flex-wrap items-center gap-1.5">
                          {presetModels.map((preset) => (
                            <Button
                              key={preset}
                              type="button"
                              size="xs"
                              variant={form.model.trim() === preset ? 'default' : 'outline'}
                              onClick={() => {
                                setForm((prev) => (prev ? { ...prev, model: preset } : prev));
                                setFieldErrors((prev) => ({ ...prev, model: undefined }));
                              }}
                            >
                              {preset}
                            </Button>
                          ))}
                        </div>
                        {fieldErrors.model && <FieldError>{fieldErrors.model}</FieldError>}
                      </Field>

                      <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                        <Field data-invalid={Boolean(fieldErrors.fallback_model)}>
                          <FieldLabel htmlFor="ai-fallback-model">Mô hình dự phòng</FieldLabel>
                          <TextInput
                            id="ai-fallback-model"
                            value={form.fallback_model}
                            aria-invalid={Boolean(fieldErrors.fallback_model)}
                            placeholder="google/gemma-3-27b-it:free"
                            onChange={(event) => {
                              setForm((prev) =>
                                prev ? { ...prev, fallback_model: event.target.value } : prev,
                              );
                              setFieldErrors((prev) => ({ ...prev, fallback_model: undefined }));
                            }}
                          />
                          {fieldErrors.fallback_model && (
                            <FieldError>{fieldErrors.fallback_model}</FieldError>
                          )}
                        </Field>

                        <Field>
                          <FieldLabel htmlFor="ai-reasoning-effort">Mức suy luận</FieldLabel>
                          <AdminSelect
                            id="ai-reasoning-effort"
                            value={form.reasoning_effort}
                            onChange={(event) =>
                              setForm((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      reasoning_effort: event.target.value as AiReasoningEffort,
                                    }
                                  : prev,
                              )
                            }
                          >
                            {(Object.keys(REASONING_EFFORT_LABELS) as AiReasoningEffort[]).map(
                              (effort) => (
                                <option key={effort} value={effort}>
                                  {REASONING_EFFORT_LABELS[effort]}
                                </option>
                              ),
                            )}
                          </AdminSelect>
                        </Field>
                      </div>

                      <Separator />

                      <Field data-invalid={Boolean(fieldErrors.api_key)}>
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                          <FieldLabel htmlFor="ai-api-key">Khóa API (API Key)</FieldLabel>
                          <ApiKeyStatusBadge
                            source={settings.api_key_source}
                            hint={settings.api_key_hint}
                            unreadable={settings.api_key_unreadable}
                            clearing={clearApiKey}
                          />
                        </div>

                        <div className="flex min-w-0 items-center gap-2">
                          <TextInput
                            id="ai-api-key"
                            type={showKey ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={apiKeyInput}
                            aria-invalid={Boolean(fieldErrors.api_key)}
                            placeholder="Để trống để giữ khóa hiện tại"
                            onChange={(event) => {
                              const nextVal = event.target.value;
                              setApiKeyInput(nextVal);
                              if (nextVal.trim()) setClearApiKey(false);
                              setFieldErrors((prev) => ({ ...prev, api_key: undefined }));
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-label={showKey ? 'Ẩn khóa API' : 'Hiện khóa API'}
                            onClick={() => setShowKey((prev) => !prev)}
                          >
                            {showKey ? <IconEyeOff /> : <IconEye />}
                          </Button>
                        </div>

                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                          <FieldDescription className="text-xs">
                            Mã hóa trên máy chủ, không hiển thị lại sau khi lưu.
                          </FieldDescription>

                          {settings.api_key_source === 'database' && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => {
                                setClearApiKey((prev) => {
                                  const next = !prev;
                                  if (next) setApiKeyInput('');
                                  return next;
                                });
                                setFieldErrors((prev) => ({ ...prev, api_key: undefined }));
                              }}
                            >
                              <IconTrash data-icon="inline-start" />
                              <span>
                                {clearApiKey ? 'Hoàn tác xóa khóa' : 'Xóa khóa tùy chỉnh'}
                              </span>
                            </Button>
                          )}
                        </div>
                        {fieldErrors.api_key && <FieldError>{fieldErrors.api_key}</FieldError>}
                      </Field>
                    </FieldGroup>
                  </CardContent>
                </Card>

                <Card className="gap-0 overflow-hidden py-0">
                  <CardHeader className="border-b px-5 py-4">
                    <CardTitle className="text-base font-semibold">
                      Kênh âm thanh &amp; TTS
                    </CardTitle>
                  </CardHeader>

                  <CardContent className="p-5">
                    <FieldGroup className="gap-4">
                      {form.audio_provider === 'disabled' ? (
                        <>
                          <Field>
                            <FieldLabel htmlFor="ai-audio-provider">Dịch vụ âm thanh</FieldLabel>
                            <AdminSelect
                              id="ai-audio-provider"
                              value={form.audio_provider}
                              onChange={(event) => {
                                const nextProvider = event.target.value as AiAudioProvider;
                                setForm((prev) =>
                                  prev ? { ...prev, audio_provider: nextProvider } : prev,
                                );
                              }}
                            >
                              {(Object.keys(AUDIO_PROVIDER_LABELS) as AiAudioProvider[]).map(
                                (provider) => (
                                  <option key={provider} value={provider}>
                                    {AUDIO_PROVIDER_LABELS[provider]}
                                  </option>
                                ),
                              )}
                            </AdminSelect>
                          </Field>
                          <p className="text-xs text-muted-foreground">
                            Kênh âm thanh đang tắt; phần Nói đánh giá 1-1 cùng giáo viên.
                          </p>
                        </>
                      ) : (
                        <>
                          <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                            <Field>
                              <FieldLabel htmlFor="ai-audio-provider">Dịch vụ âm thanh</FieldLabel>
                              <AdminSelect
                                id="ai-audio-provider"
                                value={form.audio_provider}
                                onChange={(event) => {
                                  const nextProvider = event.target.value as AiAudioProvider;
                                  setForm((prev) =>
                                    prev ? { ...prev, audio_provider: nextProvider } : prev,
                                  );
                                }}
                              >
                                {(Object.keys(AUDIO_PROVIDER_LABELS) as AiAudioProvider[]).map(
                                  (provider) => (
                                    <option key={provider} value={provider}>
                                      {AUDIO_PROVIDER_LABELS[provider]}
                                    </option>
                                  ),
                                )}
                              </AdminSelect>
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.audio_api_url)}>
                              <FieldLabel htmlFor="ai-audio-api-url">
                                Endpoint kênh âm thanh
                              </FieldLabel>
                              <TextInput
                                id="ai-audio-api-url"
                                type="url"
                                value={form.audio_api_url}
                                aria-invalid={Boolean(fieldErrors.audio_api_url)}
                                placeholder="https://..."
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, audio_api_url: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({ ...prev, audio_api_url: undefined }));
                                }}
                              />
                              {fieldErrors.audio_api_url && (
                                <FieldError>{fieldErrors.audio_api_url}</FieldError>
                              )}
                            </Field>
                          </div>

                          <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                            <Field data-invalid={Boolean(fieldErrors.audio_model)}>
                              <FieldLabel htmlFor="ai-audio-model">Mô hình chấm Nói</FieldLabel>
                              <TextInput
                                id="ai-audio-model"
                                value={form.audio_model}
                                aria-invalid={Boolean(fieldErrors.audio_model)}
                                placeholder="gemini-2.5-flash"
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, audio_model: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({ ...prev, audio_model: undefined }));
                                }}
                              />
                              {fieldErrors.audio_model && (
                                <FieldError>{fieldErrors.audio_model}</FieldError>
                              )}
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.audio_tts_model)}>
                              <FieldLabel htmlFor="ai-audio-tts-model">
                                Mô hình tạo giọng đọc
                              </FieldLabel>
                              <TextInput
                                id="ai-audio-tts-model"
                                value={form.audio_tts_model}
                                aria-invalid={Boolean(fieldErrors.audio_tts_model)}
                                placeholder="gpt-4o-mini-tts"
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, audio_tts_model: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    audio_tts_model: undefined,
                                  }));
                                }}
                              />
                              {fieldErrors.audio_tts_model && (
                                <FieldError>{fieldErrors.audio_tts_model}</FieldError>
                              )}
                            </Field>
                          </div>

                          <Field data-invalid={Boolean(fieldErrors.audio_api_key)}>
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                              <FieldLabel htmlFor="ai-audio-api-key">
                                Khóa API kênh âm thanh
                              </FieldLabel>
                              <ApiKeyStatusBadge
                                source={settings.audio_api_key_source}
                                hint={settings.audio_api_key_hint}
                                unreadable={settings.audio_api_key_unreadable}
                                clearing={clearAudioApiKey}
                              />
                            </div>

                            <div className="flex min-w-0 items-center gap-2">
                              <TextInput
                                id="ai-audio-api-key"
                                type={showAudioKey ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={audioApiKeyInput}
                                aria-invalid={Boolean(fieldErrors.audio_api_key)}
                                placeholder="Để trống để giữ khóa hiện tại"
                                onChange={(event) => {
                                  const nextVal = event.target.value;
                                  setAudioApiKeyInput(nextVal);
                                  if (nextVal.trim()) setClearAudioApiKey(false);
                                  setFieldErrors((prev) => ({ ...prev, audio_api_key: undefined }));
                                }}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                aria-label={
                                  showAudioKey ? 'Ẩn khóa kênh âm thanh' : 'Hiện khóa kênh âm thanh'
                                }
                                onClick={() => setShowAudioKey((prev) => !prev)}
                              >
                                {showAudioKey ? <IconEyeOff /> : <IconEye />}
                              </Button>
                            </div>

                            {settings.audio_api_key_source === 'database' && (
                              <div className="flex justify-end">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => {
                                    setClearAudioApiKey((prev) => {
                                      const next = !prev;
                                      if (next) setAudioApiKeyInput('');
                                      return next;
                                    });
                                    setFieldErrors((prev) => ({
                                      ...prev,
                                      audio_api_key: undefined,
                                    }));
                                  }}
                                >
                                  <IconTrash data-icon="inline-start" />
                                  <span>
                                    {clearAudioApiKey ? 'Hoàn tác xóa khóa' : 'Xóa khóa âm thanh'}
                                  </span>
                                </Button>
                              </div>
                            )}
                            {fieldErrors.audio_api_key && (
                              <FieldError>{fieldErrors.audio_api_key}</FieldError>
                            )}
                          </Field>
                        </>
                      )}
                    </FieldGroup>
                  </CardContent>
                </Card>

                <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                  <Card className="gap-0 overflow-hidden py-0">
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        <span className="text-base font-semibold text-foreground">
                          Cài đặt nâng cao
                        </span>
                        <IconChevronDown
                          className={cn(
                            'size-4 shrink-0 text-muted-foreground transition-transform',
                            advancedOpen && 'rotate-180',
                          )}
                        />
                      </button>
                    </CollapsibleTrigger>

                    <CollapsibleContent>
                      <Separator />
                      <CardContent className="p-5">
                        <FieldGroup className="gap-4">
                          <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                            <Field data-invalid={Boolean(fieldErrors.api_url)}>
                              <FieldLabel htmlFor="ai-api-url">Endpoint API tùy chỉnh</FieldLabel>
                              <TextInput
                                id="ai-api-url"
                                type="url"
                                value={form.api_url}
                                aria-invalid={Boolean(fieldErrors.api_url)}
                                placeholder="https://..."
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, api_url: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({ ...prev, api_url: undefined }));
                                }}
                              />
                              <FieldDescription className="text-xs">
                                URL HTTPS công khai; để trống dùng mặc định.
                              </FieldDescription>
                              {fieldErrors.api_url && (
                                <FieldError>{fieldErrors.api_url}</FieldError>
                              )}
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.timeout_ms)}>
                              <FieldLabel htmlFor="ai-timeout-ms">Thời gian chờ (ms)</FieldLabel>
                              <TextInput
                                id="ai-timeout-ms"
                                type="number"
                                min={1000}
                                max={120000}
                                step={500}
                                value={form.timeout_ms}
                                aria-invalid={Boolean(fieldErrors.timeout_ms)}
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, timeout_ms: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({ ...prev, timeout_ms: undefined }));
                                }}
                              />
                              <FieldDescription className="text-xs">
                                1.000–120.000 ms.
                              </FieldDescription>
                              {fieldErrors.timeout_ms && (
                                <FieldError>{fieldErrors.timeout_ms}</FieldError>
                              )}
                            </Field>
                          </div>

                          <Separator />

                          <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                            <Field data-invalid={Boolean(fieldErrors.daily_user_limit)}>
                              <FieldLabel htmlFor="ai-daily-user-limit">
                                Hạn mức giáo viên / ngày
                              </FieldLabel>
                              <TextInput
                                id="ai-daily-user-limit"
                                type="number"
                                min={1}
                                max={1000}
                                value={form.daily_user_limit}
                                aria-invalid={Boolean(fieldErrors.daily_user_limit)}
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, daily_user_limit: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    daily_user_limit: undefined,
                                  }));
                                }}
                              />
                              {fieldErrors.daily_user_limit && (
                                <FieldError>{fieldErrors.daily_user_limit}</FieldError>
                              )}
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.learner_daily_limit)}>
                              <FieldLabel htmlFor="ai-learner-daily-limit">
                                Hạn mức học viên / ngày
                              </FieldLabel>
                              <TextInput
                                id="ai-learner-daily-limit"
                                type="number"
                                min={1}
                                max={500}
                                value={form.learner_daily_limit}
                                aria-invalid={Boolean(fieldErrors.learner_daily_limit)}
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev
                                      ? { ...prev, learner_daily_limit: event.target.value }
                                      : prev,
                                  );
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    learner_daily_limit: undefined,
                                  }));
                                }}
                              />
                              {fieldErrors.learner_daily_limit && (
                                <FieldError>{fieldErrors.learner_daily_limit}</FieldError>
                              )}
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.max_input_chars)}>
                              <FieldLabel htmlFor="ai-max-input-chars">
                                Số ký tự đầu vào tối đa
                              </FieldLabel>
                              <TextInput
                                id="ai-max-input-chars"
                                type="number"
                                min={500}
                                max={50000}
                                value={form.max_input_chars}
                                aria-invalid={Boolean(fieldErrors.max_input_chars)}
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, max_input_chars: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    max_input_chars: undefined,
                                  }));
                                }}
                              />
                              {fieldErrors.max_input_chars && (
                                <FieldError>{fieldErrors.max_input_chars}</FieldError>
                              )}
                            </Field>

                            <Field>
                              <FieldLabel htmlFor="ai-consent-default">
                                Đồng thuận AI mặc định
                              </FieldLabel>
                              <AdminSelect
                                id="ai-consent-default"
                                value={form.consent_default}
                                onChange={(event) =>
                                  setForm((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          consent_default: event.target.value as ConsentDefault,
                                        }
                                      : prev,
                                  )
                                }
                              >
                                {(Object.keys(CONSENT_DEFAULT_LABELS) as ConsentDefault[]).map(
                                  (value) => (
                                    <option key={value} value={value}>
                                      {CONSENT_DEFAULT_LABELS[value]}
                                    </option>
                                  ),
                                )}
                              </AdminSelect>
                            </Field>
                          </div>

                          <Separator />

                          <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
                            <Field>
                              <FieldLabel htmlFor="ai-audio-mode">Chế độ âm thanh</FieldLabel>
                              <AdminSelect
                                id="ai-audio-mode"
                                value={form.audio_mode}
                                onChange={(event) =>
                                  setForm((prev) =>
                                    prev
                                      ? { ...prev, audio_mode: event.target.value as AudioMode }
                                      : prev,
                                  )
                                }
                              >
                                {(Object.keys(AUDIO_MODE_LABELS) as AudioMode[]).map((mode) => (
                                  <option key={mode} value={mode}>
                                    {AUDIO_MODE_LABELS[mode]}
                                  </option>
                                ))}
                              </AdminSelect>
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.max_audio_bytes)}>
                              <FieldLabel htmlFor="ai-max-audio-bytes">
                                Dung lượng âm thanh tối đa (bytes)
                              </FieldLabel>
                              <TextInput
                                id="ai-max-audio-bytes"
                                type="number"
                                min={102400}
                                max={20971520}
                                step={1024}
                                value={form.max_audio_bytes}
                                aria-invalid={Boolean(fieldErrors.max_audio_bytes)}
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, max_audio_bytes: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    max_audio_bytes: undefined,
                                  }));
                                }}
                              />
                              <FieldDescription className="text-xs tabular-nums">
                                102.400–20.971.520 bytes (≈ {formatMbHint(form.max_audio_bytes)} MB)
                              </FieldDescription>
                              {fieldErrors.max_audio_bytes && (
                                <FieldError>{fieldErrors.max_audio_bytes}</FieldError>
                              )}
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.tts_model)}>
                              <FieldLabel htmlFor="ai-tts-model">Mô hình TTS</FieldLabel>
                              <TextInput
                                id="ai-tts-model"
                                value={form.tts_model}
                                aria-invalid={Boolean(fieldErrors.tts_model)}
                                placeholder="gpt-4o-mini-tts"
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, tts_model: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({ ...prev, tts_model: undefined }));
                                }}
                              />
                              {fieldErrors.tts_model && (
                                <FieldError>{fieldErrors.tts_model}</FieldError>
                              )}
                            </Field>

                            <Field data-invalid={Boolean(fieldErrors.tts_voice)}>
                              <FieldLabel htmlFor="ai-tts-voice">Giọng đọc TTS</FieldLabel>
                              <TextInput
                                id="ai-tts-voice"
                                value={form.tts_voice}
                                aria-invalid={Boolean(fieldErrors.tts_voice)}
                                placeholder="alloy"
                                onChange={(event) => {
                                  setForm((prev) =>
                                    prev ? { ...prev, tts_voice: event.target.value } : prev,
                                  );
                                  setFieldErrors((prev) => ({ ...prev, tts_voice: undefined }));
                                }}
                              />
                              {fieldErrors.tts_voice && (
                                <FieldError>{fieldErrors.tts_voice}</FieldError>
                              )}
                            </Field>
                          </div>

                          <Field data-invalid={Boolean(fieldErrors.tts_api_url)}>
                            <FieldLabel htmlFor="ai-tts-api-url">Endpoint TTS tùy chỉnh</FieldLabel>
                            <TextInput
                              id="ai-tts-api-url"
                              type="url"
                              value={form.tts_api_url}
                              aria-invalid={Boolean(fieldErrors.tts_api_url)}
                              placeholder="https://..."
                              onChange={(event) => {
                                setForm((prev) =>
                                  prev ? { ...prev, tts_api_url: event.target.value } : prev,
                                );
                                setFieldErrors((prev) => ({ ...prev, tts_api_url: undefined }));
                              }}
                            />
                            {fieldErrors.tts_api_url && (
                              <FieldError>{fieldErrors.tts_api_url}</FieldError>
                            )}
                          </Field>
                        </FieldGroup>
                      </CardContent>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>
              </div>

              <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
                <Card className="gap-0 overflow-hidden py-0">
                  <CardHeader className="border-b px-5 py-4">
                    <CardTitle className="text-base font-semibold">Trạng thái hiện hành</CardTitle>
                  </CardHeader>

                  <CardContent className="px-5 py-1">
                    <dl className="divide-y divide-border text-sm">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">
                          Nguồn cấu hình
                        </dt>
                        <dd className="min-w-0">
                          <Badge variant={settings.has_overrides ? 'info' : 'secondary'}>
                            {settings.has_overrides ? 'Tùy chỉnh trong DB' : 'Mặc định .env'}
                          </Badge>
                        </dd>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">Chế độ</dt>
                        <dd className="min-w-0 text-right font-medium text-foreground">
                          {EXECUTION_MODE_LABELS[settings.execution_mode]}
                        </dd>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">Nhà cung cấp</dt>
                        <dd className="min-w-0 text-right font-medium break-words text-foreground">
                          {PROVIDER_LABELS[settings.provider]}
                        </dd>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">Mô hình</dt>
                        <dd className="min-w-0 text-right font-mono text-xs break-all text-foreground">
                          {settings.model}
                        </dd>
                      </div>
                      {settings.fallback_model && (
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                          <dt className="text-xs font-medium text-muted-foreground">
                            Mô hình dự phòng
                          </dt>
                          <dd className="min-w-0 text-right font-mono text-xs break-all text-foreground">
                            {settings.fallback_model}
                          </dd>
                        </div>
                      )}
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">Mức suy luận</dt>
                        <dd className="min-w-0 text-right text-xs font-medium text-foreground">
                          {REASONING_EFFORT_LABELS[settings.reasoning_effort ?? 'low']}
                        </dd>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">Kênh âm thanh</dt>
                        <dd className="min-w-0 text-right text-xs font-medium text-foreground">
                          {AUDIO_PROVIDER_LABELS[settings.audio_provider ?? 'disabled']}
                        </dd>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">Khóa API</dt>
                        <dd className="min-w-0 text-right">
                          <ApiKeyStatusBadge
                            source={settings.api_key_source}
                            hint={settings.api_key_hint}
                            unreadable={settings.api_key_unreadable}
                          />
                        </dd>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                        <dt className="text-xs font-medium text-muted-foreground">
                          Cập nhật lần cuối
                        </dt>
                        <dd className="min-w-0 text-right text-xs text-muted-foreground tabular-nums">
                          {formatUpdatedTimestamp(settings.updated_at)}
                        </dd>
                      </div>
                      {settings.updated_by_name && (
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
                          <dt className="text-xs font-medium text-muted-foreground">
                            Người cập nhật
                          </dt>
                          <dd className="min-w-0 text-right text-xs text-muted-foreground">
                            {settings.updated_by_name}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </CardContent>
                </Card>

                <Card className="gap-0 overflow-hidden py-0">
                  <CardHeader className="border-b px-5 py-4">
                    <CardTitle className="text-base font-semibold">
                      Kiểm tra kết nối &amp; Khôi phục
                    </CardTitle>
                  </CardHeader>

                  <CardContent className="flex min-w-0 flex-col gap-4 p-5">
                    {probeError && (
                      <Alert variant="destructive">
                        <IconAlertTriangle />
                        <AlertTitle>Kiểm tra kết nối thất bại</AlertTitle>
                        <AlertDescription>{probeError}</AlertDescription>
                      </Alert>
                    )}

                    {probeResult ? (
                      <div
                        aria-live="polite"
                        className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3"
                      >
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                          <Badge variant={probeResult.ok ? 'success' : 'danger'}>
                            {probeResult.ok ? 'OK' : 'Lỗi'}
                          </Badge>
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">
                            {probeResult.latency_ms} ms
                          </span>
                        </div>
                        <p className="text-sm text-foreground">{probeResult.message}</p>
                        <div className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                          <span className="break-all">
                            {probeResult.provider} / {probeResult.model}
                          </span>
                          {probeResult.error_code && (
                            <Badge variant="danger">{probeResult.error_code}</Badge>
                          )}
                        </div>
                      </div>
                    ) : (
                      !probeError && (
                        <p className="text-xs text-muted-foreground">Chưa kiểm tra kết nối.</p>
                      )
                    )}

                    <Separator />

                    <div className="flex min-w-0 items-center justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={saving || resetting}
                        onClick={() => {
                          setResetError('');
                          setResetDialogOpen(true);
                        }}
                      >
                        <IconRotate data-icon="inline-start" />
                        <span>Khôi phục mặc định (.env)</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </fieldset>
          </form>

          <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
            <DialogContent className="bg-card">
              <DialogHeader>
                <DialogTitle>Khôi phục cấu hình AI mặc định</DialogTitle>
                <DialogDescription>
                  Xóa toàn bộ tùy chỉnh đã lưu (gồm khóa API) và quay về mặc định .env.
                </DialogDescription>
              </DialogHeader>

              {resetError && (
                <Alert variant="destructive">
                  <IconAlertTriangle />
                  <AlertDescription>{resetError}</AlertDescription>
                </Alert>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={resetting}
                  onClick={() => setResetDialogOpen(false)}
                >
                  Hủy
                </Button>
                <Button
                  type="button"
                  variant="default"
                  disabled={resetting}
                  onClick={handleResetDefaults}
                >
                  {resetting ? 'Đang khôi phục...' : 'Xác nhận khôi phục'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
