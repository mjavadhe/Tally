// HiShot Tally — Receipt Verification Screen

import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Input } from '@shared/components';
import { useVerifyReceipt, extractApiError } from '@shared/hooks/useApi';
import { cn, formatJalali } from '@shared/utils';
import { Search, CheckCircle, XCircle, ArrowRight, AlertCircle } from 'lucide-react';

interface VerifyResult {
  verified: boolean;
  submitted_date?: string;
  selections?: Array<{ candidate_name: string; weight: number }>;
  total_weight?: number;
}

export function ReceiptScreen() {
  const navigate = useNavigate();
  const { electionSlug, code } = useParams<{ electionSlug: string; code?: string }>();
  const { mutateAsync: verifyReceiptAsync, isPending } = useVerifyReceipt(electionSlug!);

  const [receiptCode, setReceiptCode] = useState(() => (code ? safeDecode(code) : ''));
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  // Guards against double auto-verification (React StrictMode re-runs effects).
  const autoVerifiedRef = useRef<string | null>(null);

  const runVerify = useCallback(
    async (rawCode: string) => {
      const normalized = rawCode.trim();
      if (!normalized) return;

      setSearchError(null);
      setResult(null);
      try {
        const data = await verifyReceiptAsync({ receipt_code: normalized });
        // The backend returns 200 with verified=false for an unknown receipt.
        if (data.verified) {
          setResult({
            verified: true,
            submitted_date: data.submitted_date,
            selections: data.selections,
            total_weight: data.total_weight,
          });
        } else {
          setResult({ verified: false });
        }
      } catch (error) {
        // Network/HTTP failure is not the same as "invalid code": keep the
        // form usable and show the real error instead of a false negative.
        const apiError = extractApiError(error);
        setResult(null);
        setSearchError(apiError.message || 'بررسی کد پیگیری ناموفق بود. لطفاً دوباره تلاش کنید.');
      }
    },
    [verifyReceiptAsync]
  );

  // Auto-verify when the receipt code is part of the URL (/receipt/:code).
  useEffect(() => {
    if (!code) return;
    const routeCode = safeDecode(code).trim();
    if (!routeCode || autoVerifiedRef.current === routeCode) return;
    autoVerifiedRef.current = routeCode;
    setReceiptCode(routeCode);
    void runVerify(routeCode);
  }, [code, runVerify]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = receiptCode.trim();
    if (!normalized || isPending) return;
    void runVerify(normalized);
  };

  const handleNewSearch = () => {
    autoVerifiedRef.current = null;
    setReceiptCode('');
    setResult(null);
    setSearchError(null);
  };

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-[var(--color-text)] mb-2">تأیید کد پیگیری</h1>
          <p className="text-[var(--color-text-muted)]">کد پیگیری خود را وارد کنید تا از ثبت رأی اطمینان حاصل کنید</p>
        </div>

        {/* Search Form */}
        <form onSubmit={handleSubmit} className="mb-6">
          <div className="relative">
            <Search className="absolute top-1/2 right-3 -translate-y-1/2 h-5 w-5 text-[var(--color-text-muted)]" aria-hidden="true" />
            <Input
              value={receiptCode}
              onChange={(e) => {
                setReceiptCode(e.target.value);
                if (searchError) setSearchError(null);
              }}
              placeholder="کد پیگیری را وارد کنید"
              className="pl-10 pr-10 text-center text-lg font-mono tracking-widest"
              disabled={isPending}
              autoFocus
              inputMode="text"
              autoComplete="off"
              dir="ltr"
              aria-label="کد پیگیری"
            />
          </div>
          <div className="mt-4">
            <Button
              type="submit"
              fullWidth
              loading={isPending}
              disabled={isPending || !receiptCode.trim()}
              iconRight={<ArrowRight className="h-4 w-4" />}
            >
              جستجو
            </Button>
          </div>
        </form>

        {/* Network / HTTP error (not an invalid code) */}
        {searchError && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger)]/10 p-4 flex items-start gap-3"
          >
            <AlertCircle className="h-5 w-5 text-[var(--color-danger)] flex-shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-sm text-[var(--color-text)]">{searchError}</p>
          </div>
        )}

        {/* Result */}
        {result !== null && (
          <div className={cn(
            'rounded-2xl p-6 animate-fade-in',
            result.verified
              ? 'bg-[var(--color-success)]/10 border border-[var(--color-success)]/30'
              : 'bg-[var(--color-danger)]/10 border border-[var(--color-danger)]/30'
          )}>
            <div className="flex items-center justify-center gap-3 mb-4">
              {result.verified ? (
                <CheckCircle className="h-10 w-10 text-[var(--color-success)] flex-shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="h-10 w-10 text-[var(--color-danger)] flex-shrink-0" aria-hidden="true" />
              )}
              <div>
                <h3 className="text-lg font-semibold text-[var(--color-text)]">
                  {result.verified ? 'رای تأیید شد' : 'کد پیگیری نامعتبر'}
                </h3>
                <p className="text-sm text-[var(--color-text-muted)]">
                  {result.verified
                    ? 'رای شما در این انتخاب با موفقیت ثبت شده است'
                    : 'کد وارد شده معتبر نیست یا مربوط به این انتخاب نمی‌باشد'}
                </p>
              </div>
            </div>

            {result.verified && result.submitted_date && (
              <div className="bg-[var(--color-bg)] rounded-xl p-4 mb-4">
                <div className="grid grid-cols-2 gap-4 text-sm mb-4">
                  <div className="text-center p-3 bg-[var(--color-surface)] rounded-lg">
                    <p className="text-[var(--color-text-muted)]">تاریخ ثبت</p>
                    <p className="font-medium text-[var(--color-text)] persian-digits">
                      {formatJalali(result.submitted_date)}
                    </p>
                  </div>
                  <div className="text-center p-3 bg-[var(--color-surface)] rounded-lg">
                    <p className="text-[var(--color-text-muted)]">مجموع امتیاز</p>
                    <p className="font-bold text-xl text-[var(--color-primary)] persian-digits">
                      {result.total_weight?.toLocaleString('fa-IR') || '۰'}
                    </p>
                  </div>
                </div>

                {result.selections && result.selections.length > 0 ? (
                  <div>
                    <h4 className="font-medium text-[var(--color-text)] mb-3">کاندیداهای انتخاب شده:</h4>
                    <ul className="space-y-2">
                      {result.selections.map((selection, index) => (
                        <li key={index} className="flex items-center justify-between p-3 bg-[var(--color-surface)] rounded-lg">
                          <span className="text-[var(--color-text)]">{selection.candidate_name}</span>
                          <span className="font-mono font-semibold text-[var(--color-primary)] persian-digits">
                            {selection.weight.toLocaleString('fa-IR')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-sm text-[var(--color-text-muted)] text-center">
                    این رأی بدون انتخاب کاندیدا (رأی خالی) ثبت شده است.
                  </p>
                )}
              </div>
            )}

            <div className="flex gap-3">
              <Button variant="secondary" fullWidth onClick={handleNewSearch} iconLeft={<Search className="h-4 w-4" />}>
                جستجوی مجدد
              </Button>
              <Button fullWidth onClick={() => navigate(`/${electionSlug}/login`)} iconRight={<ArrowRight className="h-4 w-4" />}>
                بازگشت به ورود
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
