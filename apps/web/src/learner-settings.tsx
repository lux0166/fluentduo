import { useState } from 'react';
import { Link } from 'react-router';
import { IconDeviceDesktop, IconKey, IconMoon, IconSun } from '@tabler/icons-react';
import type { User } from './api';
import { StudentAiConsentSettings } from './ai-consent';
import { NotificationPreferencesCard } from './notification-preferences-card';
import { PrivacySettingsCard } from './privacy-settings-card';
import { StudentProfile } from './student-profile';
import { useLearnerTheme, type LearnerThemePreference } from './learner-theme';
import { MotionSettings } from './motion-settings';
import { SessionDevicesCard } from './session-devices-card';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Heading } from './ui';

type SettingsSectionTab = 'all' | 'profile' | 'notifications' | 'ai' | 'appearance';

export function LearnerSettingsPage({ user }: { user: User }) {
  const [activeTab, setActiveTab] = useState<SettingsSectionTab>('all');
  const { preference, setTheme } = useLearnerTheme();

  const sectionTabs: ReadonlyArray<{ id: SettingsSectionTab; label: string }> = [
    { id: 'all', label: 'Tổng quan' },
    { id: 'profile', label: 'Hồ sơ' },
    { id: 'notifications', label: 'Thông báo email' },
    { id: 'ai', label: 'Quyền riêng tư AI' },
    { id: 'appearance', label: 'Giao diện & Bảo mật' },
  ];

  const themeOptions: ReadonlyArray<{
    value: LearnerThemePreference;
    label: string;
    Icon: typeof IconSun;
  }> = [
    { value: 'light', label: 'Sáng', Icon: IconSun },
    { value: 'dark', label: 'Tối', Icon: IconMoon },
    { value: 'system', label: 'Hệ thống', Icon: IconDeviceDesktop },
  ];

  const showProfile = activeTab === 'all' || activeTab === 'profile';
  const showNotifications = activeTab === 'all' || activeTab === 'notifications';
  const showAi = activeTab === 'all' || activeTab === 'ai';
  const showAppearance = activeTab === 'all' || activeTab === 'appearance';

  return (
    <div className="flex flex-col gap-5" data-testid="learner-settings-page">
      <Heading
        title="Thông tin cá nhân"
        description="Cập nhật liên hệ, mục tiêu học, giao diện và quyền riêng tư AI."
      />

      <div
        role="group"
        aria-label="Phân khu cài đặt học viên"
        className="flex flex-wrap items-center gap-2"
      >
        {sectionTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              data-testid={`settings-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {showProfile && <StudentProfile key={user.id} studentId={user.id} />}

      {showProfile && <PrivacySettingsCard key={`${user.id}:privacy`} userId={user.id} />}

      {showNotifications && (
        <NotificationPreferencesCard key={`${user.id}:email-prefs`} userId={user.id} />
      )}

      {showAi && <StudentAiConsentSettings key={`${user.id}:consent`} studentId={user.id} />}

      {showAppearance && (
        <Card data-testid="learner-settings-appearance">
          <CardHeader>
            <CardTitle>Giao diện & Bảo mật</CardTitle>
            <CardDescription>
              Chọn chế độ hiển thị, chuyển động giao diện và quản lý mật khẩu đăng nhập.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-foreground">
                Chế độ màu không gian học
              </span>
              <div
                role="group"
                aria-label="Chế độ màu giao diện"
                className="inline-flex w-full max-w-md flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-muted/50 p-1"
              >
                {themeOptions.map(({ value, label, Icon }) => {
                  const selected = preference === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`settings-theme-mode-${value}`}
                      onClick={() => setTheme(value)}
                      className={cn(
                        'inline-flex min-h-11 min-w-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        selected
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Icon size={15} stroke={1.75} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/35 p-3">
              <MotionSettings />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-semibold text-foreground">Mật khẩu tài khoản</span>
                <span className="text-xs text-muted-foreground">
                  Đổi mật khẩu định kỳ để bảo vệ hồ sơ học và lịch học cá nhân.
                </span>
              </div>
              <Button variant="outline" className="min-h-11 min-w-11 rounded-full" asChild>
                <Link to="/doi-mat-khau" state={{ returnTo: '/student/ho-so' }}>
                  <IconKey data-icon="inline-start" aria-hidden="true" />
                  <span>Đổi mật khẩu</span>
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {showAppearance && <SessionDevicesCard key={`${user.id}:sessions`} userId={user.id} />}
    </div>
  );
}
