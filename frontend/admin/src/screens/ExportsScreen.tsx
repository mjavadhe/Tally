// HiShot Tally — Admin Exports Screen

import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toPersianDigits } from '@shared/utils';
import { Button, useToast } from '@shared/components';
import {
  BarChart3,
  Users,
  ShieldCheck,
  History,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
} from 'lucide-react';
import {
  downloadFile,
  normalizeApiError,
  toApiError,
  useElections,
  useExportHistory,
  type ExportRecord,
  type ExportType,
} from '../api';
import {
  Alert,
  EmptyState,
  ErrorState,
  InlineLoader,
  PageHeader,
  SelectField,
  electionStateLabel,
  formatJalaliDateTimeSafe,
} from '../components/ui';

interface ExportTypeMeta {
  type: ExportType;
  title: string;
  description: string;
  icon: typeof BarChart3;
}

const EXPORT_TYPES: ExportTypeMeta[] = [
  {
    type: 'results',
    title: 'نتایج رأی‌دهی',
    description: 'امتیاز و رتبه کاندیداها بر اساس وزن آرا و نتایج نهایی انتخاب.',
    icon: BarChart3,
  },
  {
    type: 'participation',
    title: 'مشارکت رأی‌دهندگان',
    description: 'فهرست رأی‌دهندگان همراه با وزن، وضعیت مشارکت و وضعیت رأی‌دادن.',
    icon: Users,
  },
  {
    type: 'audit',
    title: 'گزارش حسابرسی',
    description: 'رویدادهای ثبت‌شده و تغییرات این انتخاب برای پیگیری و حسابرسی.',
    icon: ShieldCheck,
  },
];

const EXPORT_TYPE_LABELS: Record<string, string> = {
  results: 'نتایج رأی‌دهی',
  participation: 'مشارکت رأی‌دهندگان',
  audit: 'گزارش حسابرسی',
  voters: 'فهرست رأی‌دهندگان',
};

function exportTypeLabel(type: string): string {
  return EXPORT_TYPE_LABELS[type] ?? type;
}

// History contains exports generated from the voters screen (`voters`) as
// well as the three reports, and the voters export has its own endpoint.
function historyDownloadUrl(electionId: string, type: string): string | null {
  if (type === 'voters') return `/admin/elections/${electionId}/voters/export.xlsx`;
  if (type === 'results' || type === 'participation' || type === 'audit') {
    return `/admin/elections/${electionId}/exports/${type}.xlsx`;
  }
  return null;
}

export function ExportsScreen() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const electionsQuery = useElections();
  const elections = electionsQuery.data ?? [];
  const electionIdParam = searchParams.get('electionId') ?? '';
  const selectedElection = elections.find((election) => election.id === electionIdParam) ?? elections[0] ?? null;
  const selectedId = selectedElection?.id ?? '';

  const historyQuery = useExportHistory(selectedId);

  const [tab, setTab] = useState<'create' | 'history'>('create');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const handleDownload = async (url: string, key: string, fallbackName: string) => {
    if (!selectedElection || downloadingKey) return;
    setDownloadingKey(key);
    try {
      const filename = await downloadFile(url, fallbackName);
      showToast({ type: 'success', title: 'خروجی اکسل دانلود شد', message: filename });
      // Generating an export records an audit event, so refresh the history.
      void historyQuery.refetch();
    } catch (error) {
      const { message } = await toApiError(error, 'دانلود خروجی ناموفق بود');
      showToast({ type: 'error', title: 'دانلود خروجی ناموفق بود', message });
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleCreateDownload = (type: ExportType) => {
    if (!selectedElection) return;
    void handleDownload(
      `/admin/elections/${selectedElection.id}/exports/${type}.xlsx`,
      `create:${type}`,
      `${type}-${selectedElection.slug}.xlsx`
    );
  };

  const handleHistoryDownload = (record: ExportRecord) => {
    if (!selectedElection) return;
    const type = String(record.type);
    const url = historyDownloadUrl(selectedElection.id, type);
    if (!url) {
      showToast({
        type: 'error',
        title: 'دانلود مجدد این خروجی پشتیبانی نمی‌شود',
        message: `نوع خروجی «${type}» در تاریخچه قابل دانلود مجدد نیست.`,
      });
      return;
    }
    void handleDownload(url, `history:${record.id}`, record.filename || `${type}-${selectedElection.slug}.xlsx`);
  };

  const history = historyQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="صادرات و گزارش‌ها"
        subtitle="دریافت گزارش‌های اکسل نتایج، مشارکت و حسابرسی"
      />

      {/* Election selector */}
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 sm:w-96">
        <SelectField
          label="انتخاب"
          value={selectedId}
          onChange={(e) => {
            setSearchParams(
              (prev) => {
                const next = new URLSearchParams(prev);
                next.set('electionId', e.target.value);
                return next;
              },
              { replace: true }
            );
          }}
          disabled={electionsQuery.isLoading || elections.length === 0}
        >
          {elections.length === 0 && <option value="">انتخابی موجود نیست</option>}
          {elections.map((election) => (
            <option key={election.id} value={election.id}>
              {election.title} — {electionStateLabel(election.state)}
            </option>
          ))}
        </SelectField>
      </div>

      {electionsQuery.isLoading && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <InlineLoader label="در حال دریافت فهرست انتخابات..." />
        </div>
      )}

      {electionsQuery.isError && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <ErrorState
            title="دریافت فهرست انتخابات ناموفق بود"
            message={normalizeApiError(electionsQuery.error).message}
            onRetry={() => electionsQuery.refetch()}
          />
        </div>
      )}

      {electionsQuery.data && elections.length === 0 && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <EmptyState
            icon={FileSpreadsheet}
            title="هنوز انتخاباتی ثبت نشده است"
            description="برای دریافت خروجی، ابتدا یک انتخاب ایجاد کنید."
          />
        </div>
      )}

      {selectedElection && (
        <>
          {/* Tabs */}
          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)]"
            role="tablist"
            aria-label="بخش‌های صادرات"
          >
            <button
              type="button"
              role="tab"
              id="exports-tab-create"
              aria-selected={tab === 'create'}
              aria-controls="exports-panel-create"
              onClick={() => setTab('create')}
              className={
                tab === 'create'
                  ? 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                  : 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]'
              }
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              ایجاد خروجی
            </button>
            <button
              type="button"
              role="tab"
              id="exports-tab-history"
              aria-selected={tab === 'history'}
              aria-controls="exports-panel-history"
              onClick={() => setTab('history')}
              className={
                tab === 'history'
                  ? 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                  : 'inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]'
              }
            >
              <History className="h-4 w-4" aria-hidden="true" />
              تاریخچه خروجی‌ها
              {historyQuery.data ? (
                <span
                  className={
                    tab === 'history'
                      ? 'inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] bg-white/20'
                      : 'inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] bg-[var(--color-bg)] text-[var(--color-text-muted)]'
                  }
                >
                  {toPersianDigits(historyQuery.data.length)}
                </span>
              ) : null}
            </button>
          </div>

          {/* Create tab */}
          {tab === 'create' && (
            <div
              id="exports-panel-create"
              role="tabpanel"
              aria-labelledby="exports-tab-create"
              className="space-y-4"
            >
              <Alert tone="info" title="خروجی‌ها در قالب اکسل (XLSX)">
                <p>
                  فایل خروجی مستقیماً از سرور دریافت می‌شود و هر بار دانلود، یک رویداد در تاریخچه ثبت می‌کند. در حال
                  حاضر فقط فرمت XLSX پشتیبانی می‌شود.
                </p>
              </Alert>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {EXPORT_TYPES.map((meta) => {
                  const key = `create:${meta.type}`;
                  const isDownloading = downloadingKey === key;
                  return (
                    <div
                      key={meta.type}
                      className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-5 flex flex-col"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-3 rounded-xl bg-[var(--color-primary)]/10">
                          <meta.icon className="h-6 w-6 text-[var(--color-primary)]" aria-hidden="true" />
                        </div>
                        <h3 className="font-semibold text-[var(--color-text)]">{meta.title}</h3>
                      </div>
                      <p className="mt-3 text-sm text-[var(--color-text-muted)] leading-6 flex-1">{meta.description}</p>

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          iconLeft={<Download className="h-4 w-4" />}
                          onClick={() => handleCreateDownload(meta.type)}
                          loading={isDownloading}
                          disabled={downloadingKey !== null}
                        >
                          دانلود XLSX
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          iconLeft={<FileText className="h-4 w-4" />}
                          disabled
                          title="صادرات PDF هنوز پیاده‌سازی نشده است"
                        >
                          PDF — به‌زودی
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* History tab */}
          {tab === 'history' && (
            <div
              id="exports-panel-history"
              role="tabpanel"
              aria-labelledby="exports-tab-history"
              className="space-y-4"
            >
              <Alert tone="info" title="تاریخچه خروجی‌ها">
                <p>
                  فایل‌ها روی سرور نگهداری نمی‌شوند؛ هر ردیف فقط ثبت رویداد تولید خروجی است. با انتخاب «دانلود
                  مجدد»، همان گزارش با استفاده از داده‌های فعلی دوباره ساخته و دریافت می‌شود.
                </p>
              </Alert>

              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden">
                <div className="flex items-center justify-between gap-3 p-5 border-b border-[var(--color-border)]">
                  <div>
                    <h2 className="font-semibold text-[var(--color-text)]">تاریخچه خروجی‌های این انتخاب</h2>
                    <p className="text-sm text-[var(--color-text-muted)]">
                      {toPersianDigits(history.length)} خروجی ثبت‌شده
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    iconLeft={<RefreshCw className="h-4 w-4" />}
                    onClick={() => historyQuery.refetch()}
                    loading={historyQuery.isFetching}
                    disabled={historyQuery.isFetching}
                  >
                    به‌روزرسانی
                  </Button>
                </div>

                {historyQuery.isLoading && <InlineLoader label="در حال دریافت تاریخچه خروجی‌ها..." />}

                {historyQuery.isError && (
                  <ErrorState
                    title="دریافت تاریخچه خروجی‌ها ناموفق بود"
                    message={normalizeApiError(historyQuery.error).message}
                    onRetry={() => historyQuery.refetch()}
                  />
                )}

                {historyQuery.data && history.length === 0 && (
                  <EmptyState
                    icon={History}
                    title="هنوز خروجی‌ای برای این انتخاب ثبت نشده است"
                    description="از تب «ایجاد خروجی» یک گزارش اکسل دریافت کنید."
                    action={
                      <Button size="sm" variant="secondary" onClick={() => setTab('create')}>
                        رفتن به ایجاد خروجی
                      </Button>
                    }
                  />
                )}

                {historyQuery.data && history.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-right text-[var(--color-text-muted)] border-b border-[var(--color-border)]">
                          <th className="px-5 py-3 font-medium">نوع گزارش</th>
                          <th className="px-5 py-3 font-medium">فرمت</th>
                          <th className="px-5 py-3 font-medium hidden md:table-cell">نام فایل</th>
                          <th className="px-5 py-3 font-medium">زمان ایجاد</th>
                          <th className="px-5 py-3 font-medium hidden lg:table-cell">ایجادکننده</th>
                          <th className="px-5 py-3 font-medium">عملیات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {history.map((record) => {
                          const key = `history:${record.id}`;
                          const isDownloading = downloadingKey === key;
                          const canRedownload =
                            historyDownloadUrl(selectedElection.id, String(record.type)) !== null;
                          return (
                            <tr
                              key={record.id}
                              className="border-b border-[var(--color-border)] last:border-b-0 hover:bg-[var(--color-bg)]/60"
                              data-testid={`export-history-row-${record.id}`}
                            >
                              <td className="px-5 py-3 font-medium text-[var(--color-text)] whitespace-nowrap">
                                {exportTypeLabel(record.type)}
                              </td>
                              <td className="px-5 py-3">
                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-[var(--color-info)]/10 text-[var(--color-info)] uppercase">
                                  {record.format || 'xlsx'}
                                </span>
                              </td>
                              <td className="px-5 py-3 hidden md:table-cell">
                                <span className="font-mono text-xs text-[var(--color-text-muted)]" dir="ltr">
                                  {record.filename}
                                </span>
                              </td>
                              <td className="px-5 py-3 text-[var(--color-text-muted)] whitespace-nowrap">
                                {formatJalaliDateTimeSafe(record.created_at)}
                              </td>
                              <td className="px-5 py-3 hidden lg:table-cell">
                                <span className="text-xs text-[var(--color-text-muted)]" dir="ltr">
                                  {record.created_by ?? '—'}
                                </span>
                              </td>
                              <td className="px-5 py-3">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  iconLeft={<Download className="h-4 w-4" />}
                                  onClick={() => handleHistoryDownload(record)}
                                  loading={isDownloading}
                                  disabled={downloadingKey !== null || !canRedownload}
                                  title={!canRedownload ? 'این نوع خروجی قابل دانلود مجدد نیست' : undefined}
                                >
                                  دانلود مجدد
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
