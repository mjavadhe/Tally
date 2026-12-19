// HiShot Tally — Admin Settings Screen

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toEnglishDigits, toPersianDigits } from '@shared/utils';
import { Button, Input, useToast } from '@shared/components';
import {
  Building2,
  Mail,
  Shield,
  Palette,
  Lock,
  LogOut,
  Save,
  RotateCcw,
  KeyRound,
  UserCog,
} from 'lucide-react';
import {
  normalizeApiError,
  readSettingString,
  useAdminLogout,
  useChangePassword,
  useSettings,
  useUpdateSettings,
} from '../api';
import { clearAdminReturnTo } from '../returnTo';
import {
  Alert,
  ErrorState,
  InlineLoader,
  PageHeader,
  adminRoleLabel,
} from '../components/ui';

type SettingsTab = 'general' | 'security';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const PHONE_PATTERN = /^[0-9+\-\s()]{3,30}$/;
const DEFAULT_BRAND_COLOR = '#1e3a5f';

export function SettingsScreen() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const settingsQuery = useSettings();
  const updateSettingsMutation = useUpdateSettings();
  const changePasswordMutation = useChangePassword();
  const logoutMutation = useAdminLogout();
  const settings = settingsQuery.data;

  const [tab, setTab] = useState<SettingsTab>('general');

  // Organization / branding form
  const [orgName, setOrgName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [brandColor, setBrandColor] = useState('');
  const [orgErrors, setOrgErrors] = useState<Record<string, string>>({});

  // Change-password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});

  const [loggingOut, setLoggingOut] = useState(false);

  // Hydrate the forms from the real settings whenever the server data changes.
  useEffect(() => {
    if (!settings) return;
    const settingsJson = settings.organization.settings_json;
    setOrgName(settings.organization.name);
    setSupportEmail(readSettingString(settingsJson, 'support_email'));
    setSupportPhone(readSettingString(settingsJson, 'support_phone'));
    setBrandColor(readSettingString(settingsJson, 'brand_color'));
    setOrgErrors({});
  }, [settings]);

  const isSavingOrg = updateSettingsMutation.isPending;
  const isChangingPassword = changePasswordMutation.isPending;

  const serverSettings = settings?.organization.settings_json;
  const isOrgDirty =
    !!settings &&
    (orgName !== settings.organization.name ||
      supportEmail !== readSettingString(serverSettings, 'support_email') ||
      supportPhone !== readSettingString(serverSettings, 'support_phone') ||
      brandColor !== readSettingString(serverSettings, 'brand_color'));

  const clearOrgError = (key: string) => {
    setOrgErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const clearPasswordError = (key: string) => {
    setPasswordErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleResetOrg = () => {
    if (!settings) return;
    const settingsJson = settings.organization.settings_json;
    setOrgName(settings.organization.name);
    setSupportEmail(readSettingString(settingsJson, 'support_email'));
    setSupportPhone(readSettingString(settingsJson, 'support_phone'));
    setBrandColor(readSettingString(settingsJson, 'brand_color'));
    setOrgErrors({});
  };

  const handleSaveOrg = async (event: FormEvent) => {
    event.preventDefault();
    if (isSavingOrg) return;

    const nextErrors: Record<string, string> = {};
    const name = orgName.trim();
    const email = supportEmail.trim();
    const phone = toEnglishDigits(supportPhone.trim());
    const color = brandColor.trim();

    if (!name) nextErrors.orgName = 'نام سازمان را وارد کنید';
    else if (name.length > 255) nextErrors.orgName = 'نام سازمان حداکثر ۲۵۵ نویسه است';
    if (email && !EMAIL_PATTERN.test(email)) nextErrors.supportEmail = 'نشانی ایمیل پشتیبانی نامعتبر است';
    if (phone && !PHONE_PATTERN.test(phone)) nextErrors.supportPhone = 'شماره تلفن پشتیبانی نامعتبر است';
    if (color && !COLOR_PATTERN.test(color)) nextErrors.brandColor = 'کد رنگ باید به شکل #RRGGBB باشد؛ مثال: #1e3a5f';

    if (Object.keys(nextErrors).length > 0) {
      setOrgErrors(nextErrors);
      showToast({ type: 'error', title: 'لطفاً خطاهای فرم را برطرف کنید' });
      return;
    }

    try {
      await updateSettingsMutation.mutateAsync({
        organization_name: name,
        settings_json: {
          support_email: email,
          support_phone: phone,
          brand_color: color,
        },
      });
      showToast({ type: 'success', title: 'تنظیمات سازمان ذخیره شد' });
    } catch (error) {
      showToast({
        type: 'error',
        title: 'ذخیره تنظیمات ناموفق بود',
        message: normalizeApiError(error).message,
      });
    }
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (isChangingPassword) return;

    const nextErrors: Record<string, string> = {};
    if (!currentPassword) nextErrors.current = 'رمز عبور فعلی را وارد کنید';
    if (!newPassword) nextErrors.newPassword = 'رمز عبور جدید را وارد کنید';
    else if (newPassword.length < 8) nextErrors.newPassword = 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد';
    else if (newPassword.length > 128) nextErrors.newPassword = 'رمز عبور جدید بیش از حد طولانی است';
    else if (newPassword === currentPassword) nextErrors.newPassword = 'رمز عبور جدید باید با رمز عبور فعلی متفاوت باشد';
    if (!confirmPassword) nextErrors.confirm = 'تکرار رمز عبور جدید را وارد کنید';
    else if (confirmPassword !== newPassword) nextErrors.confirm = 'تکرار رمز عبور با رمز عبور جدید مطابقت ندارد';

    if (Object.keys(nextErrors).length > 0) {
      setPasswordErrors(nextErrors);
      return;
    }

    try {
      await changePasswordMutation.mutateAsync({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordErrors({});
      showToast({
        type: 'success',
        title: 'رمز عبور تغییر کرد',
        message: 'سایر نشست‌های فعال شما بسته شد.',
      });
    } catch (error) {
      const { code, message } = normalizeApiError(error, 'تغییر رمز عبور ناموفق بود');
      if (code === 'INVALID_CURRENT_PASSWORD') {
        setPasswordErrors({ current: message });
      } else if (code === 'WEAK_PASSWORD') {
        setPasswordErrors({ newPassword: message });
      }
      showToast({ type: 'error', title: 'تغییر رمز عبور ناموفق بود', message });
    }
  };

  const handleLogout = async () => {
    if (loggingOut || logoutMutation.isPending) return;
    setLoggingOut(true);
    try {
      await logoutMutation.mutateAsync();
      showToast({ type: 'success', title: 'با موفقیت خارج شدید' });
    } catch (error) {
      const { message } = normalizeApiError(error, 'خروج از حساب انجام نشد');
      showToast({ type: 'error', title: 'خروج از حساب', message });
    } finally {
      clearAdminReturnTo();
      queryClient.clear();
      setLoggingOut(false);
      navigate('/admin/login', { replace: true });
    }
  };

  if (settingsQuery.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="تنظیمات" subtitle="مدیریت اطلاعات سازمان، برندینگ و امنیت حساب" />
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <InlineLoader label="در حال دریافت تنظیمات..." />
        </div>
      </div>
    );
  }

  if (settingsQuery.isError || !settings) {
    return (
      <div className="space-y-6">
        <PageHeader title="تنظیمات" subtitle="مدیریت اطلاعات سازمان، برندینگ و امنیت حساب" />
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <ErrorState
            title="دریافت تنظیمات ناموفق بود"
            message={normalizeApiError(settingsQuery.error, 'تنظیمات در دسترس نیست').message}
            onRetry={() => settingsQuery.refetch()}
          />
        </div>
      </div>
    );
  }

  const admin = settings.admin;
  const organization = settings.organization;
  const roleLabel = adminRoleLabel(admin.role, admin.is_superadmin);
  const isBusy = isSavingOrg || isChangingPassword || loggingOut;
  const colorInputValue = COLOR_PATTERN.test(brandColor.trim()) ? brandColor.trim() : DEFAULT_BRAND_COLOR;

  return (
    <div className="space-y-6">
      <PageHeader title="تنظیمات" subtitle="مدیریت اطلاعات سازمان، برندینگ و امنیت حساب" />

      {/* Tabs */}
      <div
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]"
        role="tablist"
        aria-label="بخش‌های تنظیمات"
      >
        <button
          type="button"
          role="tab"
          id="settings-tab-general"
          aria-selected={tab === 'general'}
          aria-controls="settings-panel-general"
          onClick={() => setTab('general')}
          className={
            tab === 'general'
              ? 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
              : 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]'
          }
        >
          <Building2 className="h-4 w-4" aria-hidden="true" />
          عمومی
        </button>
        <button
          type="button"
          role="tab"
          id="settings-tab-security"
          aria-selected={tab === 'security'}
          aria-controls="settings-panel-security"
          onClick={() => setTab('security')}
          className={
            tab === 'security'
              ? 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
              : 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]'
          }
        >
          <Lock className="h-4 w-4" aria-hidden="true" />
          امنیت
        </button>
      </div>

      {/* General tab */}
      {tab === 'general' && (
        <div
          id="settings-panel-general"
          role="tabpanel"
          aria-labelledby="settings-tab-general"
          className="space-y-6"
        >
          {/* Account (read-only) */}
          <section className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden">
            <div className="p-5 border-b border-[var(--color-border)]">
              <h2 className="font-semibold text-[var(--color-text)] flex items-center gap-2">
                <UserCog className="h-5 w-5 text-[var(--color-primary)]" aria-hidden="true" />
                حساب کاربری مدیر
              </h2>
              <p className="text-sm text-[var(--color-text-muted)] mt-1">
                اطلاعات حساب فعلی؛ ایمیل، نقش و سازمان از سرور خوانده می‌شود.
              </p>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-5 text-sm">
              <div>
                <dt className="text-[var(--color-text-muted)] flex items-center gap-1.5">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  ایمیل مدیر
                </dt>
                <dd className="mt-1 font-medium text-[var(--color-text)] break-all" dir="ltr">
                  {admin.email}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--color-text-muted)] flex items-center gap-1.5">
                  <Shield className="h-4 w-4" aria-hidden="true" />
                  نقش
                </dt>
                <dd className="mt-1 font-medium text-[var(--color-text)]">
                  {roleLabel}
                  {admin.is_superadmin && (
                    <span className="mr-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--color-primary)]/10 text-[var(--color-primary)]">
                      سوپرادمین
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--color-text-muted)] flex items-center gap-1.5">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                  سازمان
                </dt>
                <dd className="mt-1 font-medium text-[var(--color-text)]">{admin.organization_name || organization.name}</dd>
              </div>
            </dl>
          </section>

          {/* Organization & branding form */}
          <form
            onSubmit={handleSaveOrg}
            className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden"
            noValidate
          >
            <div className="p-5 border-b border-[var(--color-border)]">
              <h2 className="font-semibold text-[var(--color-text)] flex items-center gap-2">
                <Building2 className="h-5 w-5 text-[var(--color-primary)]" aria-hidden="true" />
                اطلاعات سازمان و برندینگ
              </h2>
              <p className="text-sm text-[var(--color-text-muted)] mt-1">
                نام سازمان و اطلاعات تماس پشتیبانی و رنگ برند را ویرایش کنید.
              </p>
            </div>

            <div className="p-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <Input
                  id="settings-org-name"
                  label="نام سازمان"
                  value={orgName}
                  onChange={(e) => {
                    setOrgName(e.target.value);
                    clearOrgError('orgName');
                  }}
                  error={orgErrors.orgName}
                  disabled={isSavingOrg}
                  placeholder="نام سازمان"
                  autoComplete="organization"
                />

                <div>
                  <Input
                    id="settings-org-slug"
                    label="اسلاگ سازمان"
                    value={organization.slug}
                    readOnly
                    disabled
                    dir="ltr"
                    className="text-left font-mono"
                    hint="اسلاگ سازمان پس از ایجاد قابل تغییر نیست."
                  />
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    شناسه سازمان: <span className="font-mono" dir="ltr">{organization.id}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <Input
                  id="settings-support-email"
                  type="email"
                  label="ایمیل پشتیبانی (اختیاری)"
                  value={supportEmail}
                  onChange={(e) => {
                    setSupportEmail(e.target.value);
                    clearOrgError('supportEmail');
                  }}
                  error={orgErrors.supportEmail}
                  disabled={isSavingOrg}
                  dir="ltr"
                  className="text-left"
                  placeholder="support@organization.ir"
                  autoComplete="email"
                />

                <Input
                  id="settings-support-phone"
                  type="tel"
                  label="تلفن پشتیبانی (اختیاری)"
                  value={supportPhone}
                  onChange={(e) => {
                    setSupportPhone(e.target.value);
                    clearOrgError('supportPhone');
                  }}
                  error={orgErrors.supportPhone}
                  disabled={isSavingOrg}
                  dir="ltr"
                  className="text-left"
                  placeholder="021-00000000"
                  inputMode="tel"
                  autoComplete="tel"
                />
              </div>

              <div>
                <label htmlFor="settings-brand-color-text" className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <Palette className="h-4 w-4" aria-hidden="true" />
                    رنگ اصلی برند (اختیاری)
                  </span>
                </label>
                <div className="flex flex-wrap items-start gap-3">
                  <input
                    type="color"
                    aria-label="انتخاب رنگ برند"
                    value={colorInputValue}
                    onChange={(e) => {
                      setBrandColor(e.target.value);
                      clearOrgError('brandColor');
                    }}
                    disabled={isSavingOrg}
                    className="h-11 w-14 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <div className="flex-1 min-w-[200px] max-w-xs">
                    <Input
                      id="settings-brand-color-text"
                      value={brandColor}
                      onChange={(e) => {
                        setBrandColor(e.target.value);
                        clearOrgError('brandColor');
                      }}
                      error={orgErrors.brandColor}
                      disabled={isSavingOrg}
                      dir="ltr"
                      className="text-left font-mono"
                      placeholder="#1e3a5f"
                      maxLength={7}
                      autoComplete="off"
                    />
                  </div>
                  {brandColor && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setBrandColor('');
                        clearOrgError('brandColor');
                      }}
                      disabled={isSavingOrg}
                    >
                      پاک کردن رنگ
                    </Button>
                  )}
                </div>
                <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                  کد رنگ شش‌رقمی به شکل <span dir="ltr" className="font-mono">#RRGGBB</span>؛ برای نمونه{' '}
                  <span dir="ltr" className="font-mono">#1e3a5f</span>. این مقدار در تنظیمات سازمان (settings_json) ذخیره
                  می‌شود.
                </p>
              </div>

              <Alert tone="info">
                <p>
                  اطلاعات تماس پشتیبانی و رنگ برند در <span dir="ltr" className="font-mono">settings_json</span>{' '}
                  سازمان ذخیره می‌شوند و برای تغییر نام سازمان از همین فرم استفاده کنید. سایر تنظیمات پشتیبانی‌نشده
                  در این صفحه نمایش داده نمی‌شوند.
                </p>
              </Alert>
            </div>

            <div className="px-5 py-4 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-3 bg-[var(--color-bg)]/40">
              <span className="text-xs text-[var(--color-text-muted)]">
                {isOrgDirty ? 'تغییرات ذخیره‌نشده دارید.' : 'همه تغییرات ذخیره شده است.'}
              </span>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  iconLeft={<RotateCcw className="h-4 w-4" />}
                  onClick={handleResetOrg}
                  disabled={!isOrgDirty || isSavingOrg}
                >
                  بازنشانی
                </Button>
                <Button
                  type="submit"
                  iconLeft={<Save className="h-4 w-4" />}
                  loading={isSavingOrg}
                  disabled={isSavingOrg || !isOrgDirty}
                >
                  ذخیره تنظیمات
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Security tab */}
      {tab === 'security' && (
        <div
          id="settings-panel-security"
          role="tabpanel"
          aria-labelledby="settings-tab-security"
          className="space-y-6"
        >
          <form
            onSubmit={handleChangePassword}
            className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden"
            noValidate
          >
            <div className="p-5 border-b border-[var(--color-border)]">
              <h2 className="font-semibold text-[var(--color-text)] flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-[var(--color-primary)]" aria-hidden="true" />
                تغییر رمز عبور
              </h2>
              <p className="text-sm text-[var(--color-text-muted)] mt-1">
                برای امنیت بیشتر، پس از تغییر رمز عبور سایر نشست‌های فعال شما بسته می‌شوند.
              </p>
            </div>

            <div className="p-5 space-y-5 max-w-xl">
              <Input
                id="settings-current-password"
                type="password"
                label="رمز عبور فعلی"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  clearPasswordError('current');
                }}
                error={passwordErrors.current}
                disabled={isChangingPassword}
                autoComplete="current-password"
                placeholder="••••••••"
                dir="ltr"
                className="text-left"
              />

              <Input
                id="settings-new-password"
                type="password"
                label="رمز عبور جدید"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  clearPasswordError('newPassword');
                  clearPasswordError('confirm');
                }}
                error={passwordErrors.newPassword}
                disabled={isChangingPassword}
                autoComplete="new-password"
                placeholder="••••••••"
                hint={`حداقل ۸ کاراکتر. طول فعلی: ${toPersianDigits(newPassword.length)}`}
                dir="ltr"
                className="text-left"
              />

              <Input
                id="settings-confirm-password"
                type="password"
                label="تکرار رمز عبور جدید"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  clearPasswordError('confirm');
                }}
                error={passwordErrors.confirm}
                disabled={isChangingPassword}
                autoComplete="new-password"
                placeholder="••••••••"
                dir="ltr"
                className="text-left"
              />

              <Alert tone="info">
                <p>
                  رمز عبور جدید باید حداقل ۸ کاراکتر باشد و با رمز عبور فعلی متفاوت باشد. در صورت فراموشی رمز عبور، با
                  مدیر ارشد سازمان تماس بگیرید.
                </p>
              </Alert>
            </div>

            <div className="px-5 py-4 border-t border-[var(--color-border)] flex justify-end gap-3 bg-[var(--color-bg)]/40">
              <Button
                type="submit"
                iconLeft={<KeyRound className="h-4 w-4" />}
                loading={isChangingPassword}
                disabled={isChangingPassword}
              >
                تغییر رمز عبور
              </Button>
            </div>
          </form>

          {/* Session / logout */}
          <section className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden">
            <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="font-semibold text-[var(--color-text)] flex items-center gap-2">
                  <LogOut className="h-5 w-5 text-[var(--color-danger)]" aria-hidden="true" />
                  نشست کاربری
                </h2>
                <p className="text-sm text-[var(--color-text-muted)] mt-1">
                  با خروج، نشست فعلی شما بسته می‌شود و برای دسترسی دوباره باید وارد شوید.
                </p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1" dir="ltr">
                  {admin.email}
                </p>
              </div>
              <Button
                type="button"
                variant="danger"
                iconLeft={<LogOut className="h-4 w-4" />}
                onClick={handleLogout}
                loading={loggingOut || logoutMutation.isPending}
                disabled={isBusy}
              >
                خروج از حساب
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
