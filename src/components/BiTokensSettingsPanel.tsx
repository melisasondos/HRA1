import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Database,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AuthUser, BiApiTokenSummary } from '../types';
import { getInMemoryAuthToken, loginUser } from '../services/authService';
import {
  BiTokenApiError,
  createBiTokenApi,
  fetchBiTokensApi,
  revokeBiTokenApi,
} from '../services/biTokenApiService';
import { toFaDigits } from '../utils/persianAndExport';

interface BiTokensSettingsPanelProps {
  currentUser: AuthUser | null;
}

const BI_ENDPOINTS = [
  { key: 'dim-org', path: '/api/bi/dim-org', title: 'بعد سازمان و مشاغل (vw_dim_org)' },
  { key: 'fact-risk', path: '/api/bi/fact-risk', title: 'واقعیت ارزیابی ریسک (vw_fact_risk)' },
  { key: 'fact-actions', path: '/api/bi/fact-actions', title: 'واقعیت اقدامات اصلاحی (vw_fact_actions)' },
  { key: 'dim-date', path: '/api/bi/dim-date', title: 'بعد تقویم شمسی و میلادی (vw_dim_date)' },
] as const;

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24476B]/30 focus-visible:border-[#24476B]';

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 placeholder:text-slate-400 transition-colors focus:outline-none focus:border-[#24476B] focus:ring-2 focus:ring-[#24476B]/20';

export const BiTokensSettingsPanel: React.FC<BiTokensSettingsPanelProps> = ({ currentUser }) => {
  const [tokens, setTokens] = useState<BiApiTokenSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const [newTokenName, setNewTokenName] = useState('');
  const [revealedToken, setRevealedToken] = useState<{ token: string; name: string } | null>(null);
  const [copiedFlag, setCopiedFlag] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthLoading, setReauthLoading] = useState(false);

  const isAdmin = Boolean(currentUser?.isAdmin);

  const loadTokens = useCallback(async () => {
    if (!isAdmin) return;
    if (!getInMemoryAuthToken()) {
      setNeedsReauth(true);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await fetchBiTokensApi();
      setTokens(list);
      setNeedsReauth(false);
    } catch (err) {
      if (err instanceof BiTokenApiError && err.status === 401) {
        setNeedsReauth(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در دریافت لیست توکن‌ها');
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  const handleReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !reauthPassword.trim()) return;
    setReauthLoading(true);
    setErrorMsg(null);
    try {
      await loginUser(currentUser.username, reauthPassword);
      setReauthPassword('');
      setNeedsReauth(false);
      await loadTokens();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'کلمه عبور نادرست است.');
    } finally {
      setReauthLoading(false);
    }
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTokenName.trim()) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const created = await createBiTokenApi(newTokenName.trim());
      setRevealedToken({ token: created.token, name: created.record.name });
      setNewTokenName('');
      setCopiedFlag(false);
      setTokens((prev) => [created.record, ...prev]);
    } catch (err) {
      if (err instanceof BiTokenApiError && err.status === 401) {
        setNeedsReauth(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در صدور توکن جدید');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRevoke = async (id: string) => {
    setRevokingId(id);
    setErrorMsg(null);
    try {
      const updated = await revokeBiTokenApi(id);
      setTokens((prev) => prev.map((t) => (t.id === id ? updated : t)));
      setConfirmRevokeId(null);
    } catch (err) {
      if (err instanceof BiTokenApiError && err.status === 401) {
        setNeedsReauth(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'خطا در ابطال توکن');
      }
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopyToken = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedFlag(true);
      setTimeout(() => setCopiedFlag(false), 2500);
    } catch {
      setErrorMsg('امکان کپی خودکار در مرورگر وجود ندارد؛ متن توکن را به‌صورت دستی کپی کنید.');
    }
  };

  const formatJalaliDateTime = (iso: string | null): string => {
    if (!iso) return 'هنوز استفاده نشده';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    try {
      return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(d);
    } catch {
      return iso.slice(0, 16);
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-xl border border-rose-200 p-6 sm:p-8 text-center space-y-2.5">
        <ShieldAlert className="w-7 h-7 text-rose-600 mx-auto" />
        <h2 className="text-[15px] font-semibold text-slate-800">
          دسترسی محدود به مدیر ارشد سیستم
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
          ساخت و ابطال توکن‌های اتصال Power BI فقط از حساب کاربری مدیر ارشد سیستم امکان‌پذیر است.
        </p>
      </div>
    );
  }

  if (needsReauth) {
    return (
      <div className="max-w-md mx-auto bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-slate-800 font-semibold text-[15px]">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          <span>تایید مجدد نشست برای مدیریت توکن‌ها</span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          توکن نشست کاربری فقط در <span dir="ltr" className="font-mono text-slate-700">sessionStorage</span> مرورگر نگهداری می‌شود. برای مشاهده و مدیریت توکن‌های اتصال BI، لطفاً کلمه عبور حساب{' '}
          <span dir="ltr" className="font-mono text-slate-800 inline-block">{currentUser?.username}</span>{' '}
          را دوباره وارد کنید.
        </p>
        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        <form onSubmit={handleReauthSubmit} className="space-y-3">
          <div>
            <label htmlFor="bi-reauth-password" className="block text-xs font-medium text-slate-700 mb-1.5">
              کلمه عبور حساب مدیر
            </label>
            <input
              id="bi-reauth-password"
              type="password"
              required
              dir="ltr"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              placeholder="کلمه عبور حساب مدیر"
              className={`${INPUT_CLASS} font-mono text-left`}
            />
          </div>
          <button
            type="submit"
            disabled={reauthLoading}
            className={`w-full h-10 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white font-medium text-xs transition-colors cursor-pointer disabled:opacity-50 ${FOCUS_RING}`}
          >
            {reauthLoading ? 'در حال بررسی...' : 'تایید هویت و نمایش توکن‌ها'}
          </button>
        </form>
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-4 sm:space-y-5 min-w-0">
      {/* Create New Static BI Token Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-slate-800 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-500 shrink-0" />
              <span>صدور توکن ثابت اتصال Power BI</span>
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              دسترسی فقط‌خواندنی؛ توکن به‌صورت هش‌شده (<span dir="ltr" className="font-mono">SHA-256</span>) روی سرور ذخیره شده و تنها یک‌بار در لحظه صدور نمایش داده می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTokens()}
            disabled={loading}
            className={`self-start sm:self-auto h-10 inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${FOCUS_RING}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>بروزرسانی لیست</span>
          </button>
        </div>

        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 leading-relaxed">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            هشدار دامنهٔ دسترسی: توکن‌های اتصال Power BI به‌صورت فقط‌خواندنی، داده‌های <strong className="font-semibold">همهٔ مجتمع‌ها</strong> را در مسیرهای{' '}
            <span dir="ltr" className="font-mono inline-block">/api/bi/*</span>{' '}
            در دسترس قرار می‌دهند و محدود به مجتمع خاصی نیستند. این توکن‌ها را فقط در سامانهٔ گزارش‌گیری مجاز ثبت کنید و در صورت عدم نیاز فوراً باطل نمایید.
          </span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleCreateToken} className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 min-w-0">
            <label htmlFor="bi-token-name" className="block text-xs font-medium text-slate-700 mb-1.5">
              نام شناسایی اتصال
            </label>
            <input
              id="bi-token-name"
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={newTokenName}
              onChange={(e) => setNewTokenName(e.target.value)}
              placeholder="مثال: Power BI Gateway - دفتر مرکزی"
              className={INPUT_CLASS}
            />
          </div>
          <button
            type="submit"
            disabled={creating || !newTokenName.trim()}
            className={`h-10 inline-flex items-center justify-center gap-1.5 px-5 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white font-medium text-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${FOCUS_RING}`}
          >
            <Plus className="w-4 h-4" />
            <span>{creating ? 'در حال صدور...' : 'ایجاد توکن جدید'}</span>
          </button>
        </form>

        {/* One-time token reveal banner */}
        {revealedToken && (
          <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-900 font-semibold text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>توکن اتصال «{revealedToken.name}» با موفقیت ایجاد شد</span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyToken(revealedToken.token)}
                className={`h-10 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white text-xs font-medium transition-colors cursor-pointer ${FOCUS_RING}`}
              >
                {copiedFlag ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedFlag ? 'کپی شد' : 'کپی توکن'}</span>
              </button>
            </div>
            <div
              dir="ltr"
              className="p-3 rounded-lg bg-white border border-emerald-200 text-slate-800 font-mono text-xs break-all select-all text-left"
            >
              {revealedToken.token}
            </div>
            <p className="text-xs text-emerald-900 leading-relaxed">
              این مقدار فقط یک‌بار نمایش داده می‌شود و قابل بازیابی نیست. آن را در تنظیمات هدر{' '}
              <code dir="ltr" className="font-mono bg-white border border-emerald-200 px-1.5 py-0.5 rounded text-[11px] inline-block">
                X-BI-Token
              </code>{' '}
              یا{' '}
              <code dir="ltr" className="font-mono bg-white border border-emerald-200 px-1.5 py-0.5 rounded text-[11px] inline-block">
                Authorization: Bearer
              </code>{' '}
              در Power BI قرار دهید.
            </p>
          </div>
        )}
      </div>

      {/* Tokens List Table */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-slate-800 tabular-nums">
            توکن‌های ثبت‌شده ({toFaDigits(tokens.length)})
          </h3>
          <span className="text-xs text-slate-600">
            توکن‌های باطل‌شده بلافاصله دسترسی مسیرهای{' '}
            <span dir="ltr" className="font-mono inline-block">/api/bi/*</span> را قطع می‌کنند.
          </span>
        </div>

        <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[680px] text-right border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-700 font-medium border-y border-slate-200">
                <th className="py-2.5 px-3">نام اتصال</th>
                <th className="py-2.5 px-3">پیشوند توکن</th>
                <th className="py-2.5 px-3">صادرکننده</th>
                <th className="py-2.5 px-3">تاریخ صدور</th>
                <th className="py-2.5 px-3">آخرین استفاده</th>
                <th className="py-2.5 px-3 text-center">وضعیت</th>
                <th className="py-2.5 px-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tokens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-600">
                    هنوز هیچ توکن Power BI صادر نشده است.
                  </td>
                </tr>
              ) : (
                tokens.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-3 font-medium text-slate-800">{t.name}</td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-600 text-left" dir="ltr">
                      {t.tokenPrefix}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-600">
                      <span dir="ltr" className="inline-block">{t.createdBy}</span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatJalaliDateTime(t.createdAt)}
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatJalaliDateTime(t.lastUsedAt)}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {t.isActive ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                          فعال
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-rose-50 text-rose-800 border border-rose-200">
                          باطل‌شده
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      {t.isActive ? (
                        confirmRevokeId === t.id ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              disabled={revokingId === t.id}
                              onClick={() => void handleConfirmRevoke(t.id)}
                              className={`h-10 px-3 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${FOCUS_RING}`}
                            >
                              {revokingId === t.id ? '...' : 'تایید ابطال'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(null)}
                              className={`h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer ${FOCUS_RING}`}
                            >
                              انصراف
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(t.id)}
                            className={`h-10 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white text-rose-700 hover:bg-rose-50 hover:border-rose-200 text-xs font-medium transition-colors cursor-pointer ${FOCUS_RING}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ابطال</span>
                          </button>
                        )
                      ) : (
                        <span className="text-xs text-slate-600 tabular-nums">
                          {formatJalaliDateTime(t.revokedAt)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Reference for Read-Only BI Endpoints */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-slate-800 font-semibold text-[15px]">
          <Database className="w-4 h-4 text-slate-500 shrink-0" />
          <span>مرجع آدرس‌های فقط‌خواندنی Power BI</span>
        </div>
        <p className="text-xs text-slate-600 -mt-2">
          پشتیبانی از <span dir="ltr" className="font-mono">CSV (BOM)</span>،{' '}
          <span dir="ltr" className="font-mono">JSON</span> و پارامتر{' '}
          <span dir="ltr" className="font-mono">updated_since</span>
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {BI_ENDPOINTS.map((ep) => (
            <div
              key={ep.key}
              className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 min-w-0"
            >
              <div className="text-xs font-medium text-slate-800">{ep.title}</div>
              <div dir="ltr" className="font-mono text-[11px] text-[#24476B] break-all text-left">
                GET {origin}{ep.path}?format=csv
              </div>
              <div dir="ltr" className="font-mono text-[11px] text-slate-600 break-all text-left">
                GET {origin}{ep.path}?format=json&amp;updated_since=2026-01-01T00:00:00Z
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
