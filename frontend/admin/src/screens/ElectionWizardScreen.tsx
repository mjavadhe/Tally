// HiShot Tally — Election Wizard Screen (Create/Edit)

import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { cn, toPersianDigits } from '@shared/utils';
import { Button, ConfirmDialog, Input, Textarea, useToast } from '@shared/components';
import { ArrowLeft, ArrowRight, Save, X, Lock } from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  TIMEZONE_OPTIONS,
  isoToLocalInput,
  normalizeApiError,
  useCreateElection,
  useElection,
  useUpdateElection,
  type AdminElection,
  type ElectionPayload,
} from '../api';
import { Alert, ErrorState, InlineLoader, SelectField, StateBadge } from '../components/ui';

interface WizardForm {
  title: string;
  slug: string;
  description: string;
  welcomeMessage: string;
  scheduledOpenAt: string;
  scheduledCloseAt: string;
  timezone: string;
  maxSelections: number;
  winnersCount: number;
  allowEmptyBallot: boolean;
  showLiveResults: boolean;
}

const EMPTY_FORM: WizardForm = {
  title: '',
  slug: '',
  description: '',
  welcomeMessage: '',
  scheduledOpenAt: '',
  scheduledCloseAt: '',
  timezone: DEFAULT_TIMEZONE,
  maxSelections: 1,
  winnersCount: 1,
  allowEmptyBallot: false,
  showLiveResults: true,
};

const STEPS = [
  { id: 'basic', label: 'اطلاعات پایه' },
  { id: 'schedule', label: 'زمان‌بندی' },
  { id: 'rules', label: 'قوانین رأی‌دهی' },
  { id: 'review', label: 'بازبینی' },
] as const;

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/;

type FieldErrors = Record<string, string>;
type UpdateField = <K extends keyof WizardForm>(key: K, value: WizardForm[K]) => void;

function parseInteger(raw: string): number {
  if (raw.trim() === '') return 0;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

function formFromElection(election: AdminElection): WizardForm {
  return {
    title: election.title,
    slug: election.slug,
    description: election.description ?? '',
    welcomeMessage: election.welcome_message ?? '',
    scheduledOpenAt: isoToLocalInput(election.scheduled_open_at, election.timezone || DEFAULT_TIMEZONE),
    scheduledCloseAt: isoToLocalInput(election.scheduled_close_at, election.timezone || DEFAULT_TIMEZONE),
    timezone: election.timezone || DEFAULT_TIMEZONE,
    maxSelections: election.max_selections,
    winnersCount: election.winners_count,
    allowEmptyBallot: election.empty_ballot_allowed,
    showLiveResults: election.show_live_results,
  };
}

function validateBasic(form: WizardForm, structuralLocked: boolean): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.title.trim()) errors.title = 'عنوان انتخاب را وارد کنید';
  if (!structuralLocked) {
    const slug = form.slug.trim();
    if (!slug) {
      errors.slug = 'اسلاگ را وارد کنید';
    } else if (slug.length < 2 || !SLUG_PATTERN.test(slug)) {
      errors.slug = 'اسلاگ باید ۲ تا ۱۰۰ نویسه، شامل حروف کوچک انگلیسی، اعداد و خط تیره باشد و با حرف یا عدد شروع و پایان یابد';
    }
  }
  return errors;
}

function validateSchedule(form: WizardForm, structuralLocked = false): FieldErrors {
  const errors: FieldErrors = {};
  const open = form.scheduledOpenAt.trim();
  const close = form.scheduledCloseAt.trim();
  // Before voting starts the schedule is edited as a pair. After opening, an
  // existing one-sided schedule may be kept while editing other fields; the
  // backend allows one-sided schedules outside the scheduling transition.
  if (!structuralLocked && !!open !== !!close) {
    if (!open) errors.scheduledOpenAt = 'زمان آغاز را وارد کنید';
    if (!close) errors.scheduledCloseAt = 'زمان پایان را وارد کنید';
  }
  if (open && close && close <= open) {
    errors.scheduledCloseAt = 'زمان پایان باید بعد از زمان آغاز باشد';
  }
  return errors;
}

function validateRules(form: WizardForm): FieldErrors {
  const errors: FieldErrors = {};
  if (!Number.isInteger(form.maxSelections) || form.maxSelections < 1) {
    errors.maxSelections = 'حداکثر تعداد انتخاب باید عدد صحیح حداقل ۱ باشد';
  }
  if (!Number.isInteger(form.winnersCount) || form.winnersCount < 1) {
    errors.winnersCount = 'تعداد برندگان باید عدد صحیح حداقل ۱ باشد';
  } else if (form.winnersCount > form.maxSelections) {
    errors.winnersCount = 'تعداد برندگان نباید بیشتر از حداکثر تعداد انتخاب باشد';
  }
  return errors;
}

function buildPayload(form: WizardForm, structuralLocked: boolean): ElectionPayload {
  // Naive datetime-local values (YYYY-MM-DDTHH:mm) are interpreted in the
  // election's timezone by the backend, so they are sent as-is.
  const payload: ElectionPayload = {
    title: form.title.trim(),
    description: form.description.trim(),
    welcome_message: form.welcomeMessage.trim(),
    timezone: form.timezone || DEFAULT_TIMEZONE,
    scheduled_open_at: form.scheduledOpenAt.trim() || null,
    scheduled_close_at: form.scheduledCloseAt.trim() || null,
    show_live_results: form.showLiveResults,
  };
  if (!structuralLocked) {
    payload.slug = form.slug.trim();
    payload.max_selections = form.maxSelections;
    payload.winners_count = form.winnersCount;
    payload.empty_ballot_allowed = form.allowEmptyBallot;
  }
  return payload;
}

function formatScheduleValue(value: string): string {
  if (!value) return '—';
  const [datePart, timePart] = value.split('T');
  const date = toPersianDigits((datePart ?? '').replace(/-/g, '/'));
  return timePart ? `${date} ساعت ${toPersianDigits(timePart)}` : date;
}

export function ElectionWizardScreen() {
  const { id } = useParams<{ id: string }>();
  return <ElectionWizard key={id ?? 'new'} electionId={id ?? null} />;
}

function ElectionWizard({ electionId }: { electionId: string | null }) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const isEditing = !!electionId;

  const electionQuery = useElection(electionId ?? '');
  const createMutation = useCreateElection();
  const updateMutation = useUpdateElection();
  const election = electionQuery.data;

  const [currentStep, setCurrentStep] = useState(0);
  const [form, setForm] = useState<WizardForm>(EMPTY_FORM);
  const [initialSnapshot, setInitialSnapshot] = useState(() => JSON.stringify(EMPTY_FORM));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [showExitDialog, setShowExitDialog] = useState(false);
  // While creating, winners_count follows max_selections until the user edits
  // it explicitly (the backend's default is also winners_count = max).
  const [winnersAuto, setWinnersAuto] = useState(!isEditing);
  const hydratedRef = useRef(false);

  // Hydrate the edit form once, from the real election.
  useEffect(() => {
    if (!isEditing || !election || hydratedRef.current) return;
    hydratedRef.current = true;
    const next = formFromElection(election);
    setForm(next);
    setInitialSnapshot(JSON.stringify(next));
  }, [isEditing, election]);

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const readOnly = isEditing && election?.state === 'finalized';
  const structuralLocked =
    isEditing && !!election && !['draft', 'configured', 'scheduled'].includes(election.state);

  const clearError = (key: string) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const update: UpdateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    clearError(key as string);
  };

  const handleMaxSelectionsChange = (raw: string) => {
    const value = parseInteger(raw);
    setForm((prev) => {
      const next = { ...prev, maxSelections: value };
      if (value >= 1) {
        if (winnersAuto) next.winnersCount = value;
        else if (next.winnersCount > value) next.winnersCount = value;
      }
      return next;
    });
    clearError('maxSelections');
    clearError('winnersCount');
  };

  const handleWinnersCountChange = (raw: string) => {
    setWinnersAuto(false);
    update('winnersCount', parseInteger(raw));
  };

  const isDirty = JSON.stringify(form) !== initialSnapshot;

  const handleExit = () => {
    if (isDirty && !isSaving) {
      setShowExitDialog(true);
    } else {
      navigate('/admin/elections');
    }
  };

  const validateStep = (step: number): FieldErrors => {
    if (step === 0) return validateBasic(form, structuralLocked);
    if (step === 1) return validateSchedule(form, structuralLocked);
    if (step === 2) return structuralLocked ? {} : validateRules(form);
    return {};
  };

  const handleNext = () => {
    const stepErrors = validateStep(currentStep);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      showToast({ type: 'error', title: 'لطفاً خطاهای فرم را برطرف کنید' });
      return;
    }
    setErrors({});
    setCurrentStep((step) => Math.min(STEPS.length - 1, step + 1));
  };

  const handleBack = () => {
    setErrors({});
    setCurrentStep((step) => Math.max(0, step - 1));
  };

  const handleSave = async () => {
    if (readOnly || isSaving) return;
    const basic = validateBasic(form, structuralLocked);
    const schedule = validateSchedule(form, structuralLocked);
    const rules = structuralLocked ? {} : validateRules(form);
    const all = { ...basic, ...schedule, ...rules };
    if (Object.keys(all).length > 0) {
      setErrors(all);
      setCurrentStep(Object.keys(basic).length > 0 ? 0 : Object.keys(schedule).length > 0 ? 1 : 2);
      showToast({ type: 'error', title: 'لطفاً خطاهای فرم را برطرف کنید' });
      return;
    }

    const payload = buildPayload(form, structuralLocked);
    try {
      if (isEditing && electionId) {
        await updateMutation.mutateAsync({ id: electionId, payload });
        showToast({ type: 'success', title: 'تغییرات انتخاب ذخیره شد' });
      } else {
        await createMutation.mutateAsync(payload);
        showToast({
          type: 'success',
          title: 'انتخاب ایجاد شد',
          message: 'اکنون می‌توانید کاندیداها و رأی‌دهندگان را اضافه کنید.',
        });
      }
      navigate('/admin/elections');
    } catch (error) {
      const { message } = normalizeApiError(error, 'ذخیره انتخاب ناموفق بود');
      showToast({
        type: 'error',
        title: isEditing ? 'ذخیره تغییرات ناموفق بود' : 'ایجاد انتخاب ناموفق بود',
        message,
      });
    }
  };

  // Editing: wait for the real election before rendering the form.
  if (isEditing && electionQuery.isLoading) {
    return (
      <div className="max-w-3xl mx-auto">
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl">
          <InlineLoader label="در حال دریافت اطلاعات انتخاب..." />
        </div>
      </div>
    );
  }

  if (isEditing && electionQuery.isError) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl">
          <ErrorState
            title="دریافت اطلاعات انتخاب ناموفق بود"
            message={normalizeApiError(electionQuery.error, 'انتخاب مورد نظر یافت نشد').message}
            onRetry={() => electionQuery.refetch()}
          />
        </div>
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => navigate('/admin/elections')}>
            بازگشت به فهرست انتخابات
          </Button>
        </div>
      </div>
    );
  }

  const progress = ((currentStep + 1) / STEPS.length) * 100;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Progress Header */}
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-xl font-bold text-[var(--color-text)]">
              {isEditing ? 'ویرایش انتخاب' : 'ایجاد انتخاب جدید'}
            </h1>
            <p className="text-[var(--color-text-muted)]">
              مرحله {toPersianDigits(currentStep + 1)} از {toPersianDigits(STEPS.length)}: {STEPS[currentStep].label}
            </p>
          </div>
          <button
            type="button"
            onClick={handleExit}
            disabled={isSaving}
            className="p-2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)] rounded-lg transition-colors disabled:opacity-50"
            aria-label="انصراف و خروج"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="relative h-2 bg-[var(--color-bg)] rounded-full overflow-hidden mb-4">
          <div
            className="h-full bg-[var(--color-primary)] rounded-full transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Step indicators */}
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
          {STEPS.map((step, index) => (
            <li key={step.id} className="flex items-center gap-2" aria-current={index === currentStep ? 'step' : undefined}>
              <span
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold flex-shrink-0',
                  index === currentStep
                    ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                    : index < currentStep
                      ? 'bg-[var(--color-success)]/15 text-[var(--color-success)]'
                      : 'bg-[var(--color-bg)] text-[var(--color-text-muted)]'
                )}
              >
                {toPersianDigits(index + 1)}
              </span>
              <span
                className={cn(
                  'whitespace-nowrap',
                  index === currentStep ? 'font-medium text-[var(--color-text)]' : 'text-[var(--color-text-muted)]'
                )}
              >
                {step.label}
              </span>
              {index < STEPS.length - 1 && <span className="w-4 h-px bg-[var(--color-border)]" aria-hidden="true" />}
            </li>
          ))}
        </ol>
      </div>

      {/* Lock notices */}
      {readOnly && (
        <Alert tone="warning" title="این انتخاب نهایی شده و قابل ویرایش نیست">
          <p>
            نتایج نهایی‌شده دیگر قابل تغییر نیستند. اطلاعات این صفحه فقط برای مشاهده نمایش داده می‌شود
            {election ? (
              <>
                {' '}
                (وضعیت: <StateBadge state={election.state} />)
              </>
            ) : null}
            .
          </p>
        </Alert>
      )}
      {!readOnly && structuralLocked && (
        <Alert tone="info" title="بخشی از تنظیمات در وضعیت فعلی قفل است">
          <p className="flex items-start gap-2">
            <Lock className="h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
            <span>
              وضعیت انتخابات «{election ? toPersianLabels(election.state) : ''}» است؛ اسلاگ، حداکثر انتخاب، تعداد
              برندگان، اجازه رأی سفید و منطقه زمانی قابل تغییر نیستند. عنوان، توضیحات، پیام خوش‌آمد، زمان‌بندی و
              نمایش نتایج زنده قابل ویرایش است.
            </span>
          </p>
        </Alert>
      )}

      {/* Step content */}
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6">
        {currentStep === 0 && (
          <BasicInfoStep
            form={form}
            update={update}
            errors={errors}
            disabled={readOnly}
            structuralLocked={structuralLocked}
          />
        )}
        {currentStep === 1 && (
          <ScheduleStep
            form={form}
            update={update}
            errors={errors}
            disabled={readOnly}
            structuralLocked={structuralLocked}
          />
        )}
        {currentStep === 2 && (
          <RulesStep
            form={form}
            update={update}
            errors={errors}
            disabled={readOnly}
            structuralLocked={structuralLocked}
            onMaxSelectionsChange={handleMaxSelectionsChange}
            onWinnersCountChange={handleWinnersCountChange}
          />
        )}
        {currentStep === 3 && (
          <ReviewStep
            form={form}
            isEditing={isEditing}
            state={election?.state}
            readOnly={readOnly}
            structuralLocked={structuralLocked}
          />
        )}
      </div>

      {/* Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={handleBack}
          disabled={currentStep === 0 || isSaving}
          iconLeft={<ArrowRight className="h-4 w-4" />}
        >
          مرحله قبل
        </Button>

        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="ghost" onClick={handleExit} disabled={isSaving}>
            انصراف
          </Button>
          {currentStep < STEPS.length - 1 ? (
            <Button type="button" onClick={handleNext} iconRight={<ArrowLeft className="h-4 w-4" />}>
              مرحله بعد
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleSave}
              loading={isSaving}
              disabled={readOnly}
              iconLeft={<Save className="h-4 w-4" />}
            >
              {isEditing ? 'ذخیره تغییرات' : 'ایجاد انتخاب'}
            </Button>
          )}
        </div>
      </div>

      {/* Exit confirmation */}
      <ConfirmDialog
        isOpen={showExitDialog}
        onClose={() => setShowExitDialog(false)}
        onConfirm={() => {
          setShowExitDialog(false);
          navigate('/admin/elections');
        }}
        title="خروج از فرم"
        message="تغییرات ذخیره‌نشده از دست خواهند رفت. آیا می‌خواهید از فرم خارج شوید؟"
        confirmText="خروج بدون ذخیره"
        cancelText="انصراف"
        variant="warning"
      />
    </div>
  );
}

function toPersianLabels(state: string): string {
  const labels: Record<string, string> = {
    draft: 'پیش‌نویس',
    configured: 'پیکربندی شده',
    scheduled: 'زمان‌بندی شده',
    open: 'باز',
    paused: 'متوقف',
    closed: 'بسته',
    finalized: 'نهایی',
  };
  return labels[state] ?? state;
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------
interface StepProps {
  form: WizardForm;
  update: UpdateField;
  errors: FieldErrors;
  disabled: boolean;
}

function BasicInfoStep({
  form,
  update,
  errors,
  disabled,
  structuralLocked,
}: StepProps & { structuralLocked: boolean }) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--color-text)]">اطلاعات پایه</h2>
        <p className="text-sm text-[var(--color-text-muted)]">عنوان، اسلاگ و متن‌های نمایشی انتخاب</p>
      </div>

      <Input
        id="title"
        label="عنوان انتخاب"
        value={form.title}
        onChange={(e) => update('title', e.target.value)}
        error={errors.title}
        disabled={disabled}
        placeholder="مثلاً: انتخاب هیئت مدیره انجمن"
        autoComplete="off"
      />

      <Input
        id="slug"
        label="اسلاگ (شناسه یکتا در نشانی)"
        value={form.slug}
        onChange={(e) => update('slug', e.target.value.toLowerCase())}
        error={errors.slug}
        disabled={disabled || structuralLocked}
        dir="ltr"
        className="font-mono text-left"
        placeholder="board-election-1404"
        autoComplete="off"
        hint={
          structuralLocked
            ? 'در وضعیت فعلی قابل تغییر نیست.'
            : 'فقط حروف کوچک انگلیسی، اعداد و خط تیره؛ ۲ تا ۱۰۰ نویسه. در نشانی رأی‌دهندگان و سالن نمایش استفاده می‌شود.'
        }
      />

      <Textarea
        id="description"
        label="توضیحات (اختیاری)"
        value={form.description}
        onChange={(e) => update('description', e.target.value)}
        disabled={disabled}
        rows={3}
        placeholder="توضیح کوتاهی درباره هدف این انتخاب..."
      />

      <Textarea
        id="welcomeMessage"
        label="پیام خوش‌آمد (اختیاری)"
        value={form.welcomeMessage}
        onChange={(e) => update('welcomeMessage', e.target.value)}
        disabled={disabled}
        rows={3}
        placeholder="مثلاً: به انتخاب هیئت مدیره خوش آمدید..."
        hint="در صفحه ورود رأی‌دهندگان نمایش داده می‌شود."
      />
    </div>
  );
}

function ScheduleStep({
  form,
  update,
  errors,
  disabled,
  structuralLocked,
}: StepProps & { structuralLocked: boolean }) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--color-text)]">زمان‌بندی</h2>
        <p className="text-sm text-[var(--color-text-muted)]">
          زمان آغاز و پایان رأی‌گیری و منطقه زمانی انتخاب
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <Input
          id="scheduledOpenAt"
          type="datetime-local"
          label="زمان آغاز رأی‌گیری"
          value={form.scheduledOpenAt}
          onChange={(e) => update('scheduledOpenAt', e.target.value)}
          error={errors.scheduledOpenAt}
          disabled={disabled}
        />
        <Input
          id="scheduledCloseAt"
          type="datetime-local"
          label="زمان پایان رأی‌گیری"
          value={form.scheduledCloseAt}
          onChange={(e) => update('scheduledCloseAt', e.target.value)}
          error={errors.scheduledCloseAt}
          disabled={disabled}
        />
      </div>

      <SelectField
        label="منطقه زمانی"
        value={form.timezone}
        onChange={(e) => update('timezone', e.target.value)}
        disabled={disabled || structuralLocked}
        hint={
          structuralLocked
            ? 'منطقه زمانی پس از شروع رأی‌گیری قابل تغییر نیست.'
            : 'زمان‌های واردشده بر اساس این منطقه زمانی تفسیر و ذخیره می‌شوند.'
        }
      >
        {TIMEZONE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectField>

      <Alert tone="info">
        <p>
          برای ذخیره پیش‌نویس، وارد کردن زمان‌ها الزامی نیست و می‌توانید آن‌ها را بعداً تنظیم کنید. برای «زمان‌بندی»
          انتخابات هر دو زمان لازم است و زمان آغاز باید در آینده باشد.
        </p>
      </Alert>
    </div>
  );
}

function RulesStep({
  form,
  update,
  errors,
  disabled,
  structuralLocked,
  onMaxSelectionsChange,
  onWinnersCountChange,
}: StepProps & {
  structuralLocked: boolean;
  onMaxSelectionsChange: (raw: string) => void;
  onWinnersCountChange: (raw: string) => void;
}) {
  const lockedHint = structuralLocked ? 'در وضعیت فعلی قابل تغییر نیست.' : undefined;
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--color-text)]">قوانین رأی‌دهی</h2>
        <p className="text-sm text-[var(--color-text-muted)]">حداکثر انتخاب‌ها، برندگان و گزینه‌های نمایش</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <Input
          id="maxSelections"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          label="حداکثر تعداد کاندیداهای قابل انتخاب"
          value={form.maxSelections || ''}
          onChange={(e) => onMaxSelectionsChange(e.target.value)}
          error={errors.maxSelections}
          disabled={disabled || structuralLocked}
          hint={lockedHint ?? 'هر رأی‌دهنده حداکثر این تعداد کاندیدا را انتخاب می‌کند.'}
        />
        <Input
          id="winnersCount"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          label="تعداد برندگان"
          value={form.winnersCount || ''}
          onChange={(e) => onWinnersCountChange(e.target.value)}
          error={errors.winnersCount}
          disabled={disabled || structuralLocked}
          hint={lockedHint ?? 'معمولاً برابر با حداکثر تعداد انتخاب است.'}
        />
      </div>

      <div className="space-y-3">
        <CheckboxField
          id="allowEmptyBallot"
          label="اجازه رأی سفید (بدون انتخاب کاندیدا)"
          checked={form.allowEmptyBallot}
          onChange={(value) => update('allowEmptyBallot', value)}
          disabled={disabled || structuralLocked}
          hint="رأی‌دهنده می‌تواند بدون انتخاب هیچ کاندیدایی رأی خود را ثبت کند."
        />
        <CheckboxField
          id="showLiveResults"
          label="نمایش نتایج زنده"
          checked={form.showLiveResults}
          onChange={(value) => update('showLiveResults', value)}
          disabled={disabled}
          hint="با فعال بودن، نتایج در سالن نمایش (با توکن نمایش) به صورت زنده قابل مشاهده است."
        />
      </div>

      <Alert tone="info">
        <p>
          رأی‌دهندگان وزن‌های متفاوتی دارند و امتیاز کاندیداها بر اساس وزن آرا محاسبه می‌شود. هر رأی‌دهنده تا سقف
          «حداکثر تعداد انتخاب» کاندیدا انتخاب می‌کند.
        </p>
      </Alert>
    </div>
  );
}

function ReviewStep({
  form,
  isEditing,
  state,
  readOnly,
  structuralLocked,
}: {
  form: WizardForm;
  isEditing: boolean;
  state?: string;
  readOnly: boolean;
  structuralLocked: boolean;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--color-text)]">بازبینی اطلاعات</h2>
        <p className="text-sm text-[var(--color-text-muted)]">پیش از ذخیره، اطلاعات زیر را بررسی کنید</p>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
        <div>
          <dt className="text-[var(--color-text-muted)]">عنوان</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">{form.title.trim() || '—'}</dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">اسلاگ</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1 font-mono" dir="ltr">
            {form.slug.trim() || '—'}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">زمان آغاز</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">{formatScheduleValue(form.scheduledOpenAt)}</dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">زمان پایان</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">{formatScheduleValue(form.scheduledCloseAt)}</dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">منطقه زمانی</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1" dir="ltr">
            {form.timezone}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">وضعیت</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">
            {isEditing && state ? <StateBadge state={state} /> : 'پیش‌نویس (پس از ذخیره)'}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">حداکثر تعداد انتخاب</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">
            {toPersianDigits(form.maxSelections || 0)}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">تعداد برندگان</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">
            {toPersianDigits(form.winnersCount || 0)}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">رأی سفید</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">
            {form.allowEmptyBallot ? 'مجاز' : 'ممنوع'}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--color-text-muted)]">نمایش نتایج زنده</dt>
          <dd className="font-medium text-[var(--color-text)] mt-1">
            {form.showLiveResults ? 'فعال' : 'غیرفعال'}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-[var(--color-text-muted)]">توضیحات</dt>
          <dd className="text-[var(--color-text)] mt-1 whitespace-pre-line leading-6">
            {form.description.trim() || '—'}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-[var(--color-text-muted)]">پیام خوش‌آمد</dt>
          <dd className="text-[var(--color-text)] mt-1 whitespace-pre-line leading-6">
            {form.welcomeMessage.trim() || '—'}
          </dd>
        </div>
      </dl>

      {readOnly ? (
        <Alert tone="warning" title="حالت فقط‌خواندنی">
          <p>این انتخاب نهایی شده است و امکان ذخیره تغییرات وجود ندارد.</p>
        </Alert>
      ) : structuralLocked ? (
        <Alert tone="info" title="تنظیمات ساختاری قفل است">
          <p>فقط فیلدهای مجاز (عنوان، توضیحات، پیام خوش‌آمد، زمان‌بندی و نمایش نتایج زنده) ارسال می‌شوند.</p>
        </Alert>
      ) : (
        <Alert tone="success" title={isEditing ? 'آماده ذخیره تغییرات' : 'آماده ایجاد'}>
          <p>
            {isEditing
              ? 'با تأیید، تغییرات روی این انتخاب ذخیره می‌شود.'
              : 'با تأیید، انتخاب در وضعیت «پیش‌نویس» ایجاد می‌شود. سپس می‌توانید کاندیداها و رأی‌دهندگان را اضافه کنید و آن را پیکربندی و زمان‌بندی کنید.'}
          </p>
        </Alert>
      )}
    </div>
  );
}

function CheckboxField({
  id,
  label,
  checked,
  onChange,
  disabled,
  hint,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'flex items-start gap-3 p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] transition-colors',
        disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:border-[var(--color-text-muted)]'
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="mt-0.5 h-4 w-4 rounded border-[var(--color-border)] text-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-focus)] disabled:cursor-not-allowed"
      />
      <span>
        <span className="block text-sm font-medium text-[var(--color-text)]">{label}</span>
        {hint && <span className="block text-xs text-[var(--color-text-muted)] mt-1">{hint}</span>}
      </span>
    </label>
  );
}
