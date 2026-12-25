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
      <div className="bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-3 shadow-sm">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-sm font-black text-slate-900">
          دسترسی محدود به مدیر ارشد سیستم (Admin)
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          ساخت و ابطال توکن‌های اتصال Power BI فقط از حساب کاربری مدیر ارشد سیستم امکان‌پذیر است.
        </p>
      </div>
    );
  }

  if (needsReauth) {
    return (
      <div className="max-w-md mx-auto bg-white rounded-3xl border border-amber-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2 text-amber-800 font-black text-sm">
          <Lock className="w-5 h-5 text-amber-600" />
          <span>تایید مجدد نشست برای مدیریت توکن‌های امنیتی</span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          توکن نشست کاربری فقط در <span className="font-mono">sessionStorage</span> مرورگر نگهداری می‌شود. برای مشاهده و مدیریت توکن‌های اتصال BI، لطفاً کلمه عبور مدیر ({currentUser?.username}) را مجدداً وارد کنید.
        </p>
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        <form onSubmit={handleReauthSubmit} className="space-y-3">
          <input
            type="password"
            required
            value={reauthPassword}
            onChange={(e) => setReauthPassword(e.target.value)}
            placeholder="کلمه عبور حساب مدیر"
            className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left text-xs"
          />
          <button
            type="submit"
            disabled={reauthLoading}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs cursor-pointer disabled:opacity-60"
          >
            {reauthLoading ? 'در حال بررسی...' : 'تایید هویت و نمایش پنل توکن‌ها'}
          </button>
        </form>
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-5">
      {/* Create New Static BI Token Card */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-500" />
              <span>صدور توکن ثابت اتصال Power BI (فقط‌خواندنی)</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              این توکن به‌صورت هش‌شده (SHA-256) روی سرور ذخیره شده و تنها در لحظه صدور نمایش داده می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTokens()}
            disabled={loading}
            className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>بروزرسانی لیست</span>
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-bold flex items-start gap-2 leading-relaxed">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            هشدار دامنهٔ دسترسی: توکن‌های اتصال Power BI به‌صورت فقط‌خواندنی، داده‌های <strong>همهٔ مجتمع‌ها</strong> را در مسیرهای <span dir="ltr" className="font-mono">/api/bi/*</span> در دسترس قرار می‌دهند و محدود به مجتمع خاصی نیستند. این توکن‌ها را فقط در سامانهٔ گزارش‌گیری مجاز ثبت کنید و در صورت عدم نیاز فوراً باطل نمایید.
          </span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleCreateToken} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            required
            minLength={2}
            maxLength={100}
            value={newTokenName}
            onChange={(e) => setNewTokenName(e.target.value)}
            placeholder="نام شناسایی اتصال (مثال: Power BI Gateway - دفتر مرکزی)"
            className="flex-1 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-900"
          />
          <button
            type="submit"
            disabled={creating || !newTokenName.trim()}
            className="flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{creating ? 'در حال صدور...' : 'ایجاد توکن جدید'}</span>
          </button>
        </form>

        {/* One-time token reveal banner */}
        {revealedToken && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-900 font-black text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>توکن اتصال «{revealedToken.name}» با موفقیت ایجاد شد</span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyToken(revealedToken.token)}
                className="flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
              >
                {copiedFlag ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedFlag ? 'کپی شد' : 'کپی توکن'}</span>
              </button>
            </div>
            <div
              dir="ltr"
              className="p-2.5 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] break-all select-all"
            >
              {revealedToken.token}
            </div>
            <p className="text-[11px] text-emerald-800 font-bold">
              هشدار امنیتی: این مقدار فقط یک‌بار نمایش داده می‌شود و قابل بازیابی نیست. آن را در تنظیمات هدر <code className="font-mono bg-emerald-100 px-1 rounded">X-BI-Token</code> یا <code className="font-mono bg-emerald-100 px-1 rounded">Authorization: Bearer</code> در Power BI قرار دهید.
            </p>
          </div>
        )}
      </div>

      {/* Tokens List Table */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900">
            توکن‌های ثبت‌شده ({toFaDigits(tokens.length)})
          </h3>
          <span className="text-[11px] text-slate-500">
            توکن‌های باطل‌شده بلافاصله دسترسی مسیرهای <span dir="ltr" className="font-mono">/api/bi/*</span> را قطع می‌کنند.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                <th className="p-3">نام اتصال</th>
                <th className="p-3">پیشوند توکن</th>
                <th className="p-3">صادرکننده</th>
                <th className="p-3">تاریخ صدور</th>
                <th className="p-3">آخرین استفاده</th>
                <th className="p-3 text-center">وضعیت</th>
                <th className="p-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tokens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-400 font-bold">
                    هنوز هیچ توکن Power BI صادر نشده است.
                  </td>
                </tr>
              ) : (
                tokens.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="p-3 font-bold text-slate-900">{t.name}</td>
                    <td className="p-3 font-mono text-[11px] text-slate-600" dir="ltr">
                      {t.tokenPrefix}
                    </td>
                    <td className="p-3 font-mono text-[11px] text-slate-600">{t.createdBy}</td>
                    <td className="p-3 text-[11px] text-slate-600">
                      {formatJalaliDateTime(t.createdAt)}
                    </td>
                    <td className="p-3 text-[11px] text-slate-600">
                      {formatJalaliDateTime(t.lastUsedAt)}
                    </td>
                    <td className="p-3 text-center">
                      {t.isActive ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          فعال
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                          باطل‌شده
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      {t.isActive ? (
                        confirmRevokeId === t.id ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              disabled={revokingId === t.id}
                              onClick={() => void handleConfirmRevoke(t.id)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              {revokingId === t.id ? '...' : 'تایید ابطال'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(null)}
                              className="px-2 py-1 rounded-lg border border-slate-200 text-slate-600 text-[10px] font-bold cursor-pointer"
                            >
                              انصراف
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(t.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-600 hover:bg-rose-50 border border-rose-200 text-[11px] font-bold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ابطال</span>
                          </button>
                        )
                      ) : (
                        <span className="text-[10px] text-slate-400">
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
      <div className="bg-slate-900 text-slate-100 rounded-3xl p-6 space-y-3 border border-slate-800">
        <div className="flex items-center gap-2 text-amber-400 font-black text-xs">
          <Database className="w-4 h-4" />
          <span>مرجع سریع آدرس‌های فقط‌خواندنی Power BI (پشتیبانی از CSV با BOM، JSON و updated_since)</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {BI_ENDPOINTS.map((ep) => (
            <div
              key={ep.key}
              className="p-3 rounded-2xl bg-slate-800/80 border border-slate-700 space-y-1"
            >
              <div className="text-[11px] font-bold text-white">{ep.title}</div>
              <div dir="ltr" className="font-mono text-[11px] text-emerald-300 break-all">
                GET {origin}{ep.path}?format=csv
              </div>
              <div dir="ltr" className="font-mono text-[10px] text-slate-400 break-all">
                GET {origin}{ep.path}?format=json&amp;updated_since=2026-01-01T00:00:00Z
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
