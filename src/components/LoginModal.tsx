import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Key,
  Loader2,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  ClientAuthError,
  bootstrapAdminApi,
  changePasswordApi,
  fetchCurrentUserApi,
  fetchSetupStatus,
  loginUser,
} from '../services/authService';
import type { AuthUser } from '../types';
import { toFaDigits } from '../utils/persianAndExport';

interface LoginModalProps {
  onSuccess: (user: AuthUser) => void;
  sessionNotice?: string | null;
  forcePasswordChangeUser?: AuthUser | null;
  onCancelForcePasswordChange?: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  onSuccess,
  sessionNotice,
  forcePasswordChangeUser,
  onCancelForcePasswordChange,
}) => {
  const [checkingSetup, setCheckingSetup] = useState(!forcePasswordChangeUser);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [devDefaultAdminActive, setDevDefaultAdminActive] = useState(
    Boolean(forcePasswordChangeUser?.devDefaultAdminActive)
  );

  // Login form (strictly empty — zero prefill, zero demo buttons)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Bootstrap admin form
  const [bootFullName, setBootFullName] = useState('');
  const [bootUsername, setBootUsername] = useState('');
  const [bootPassword, setBootPassword] = useState('');
  const [bootConfirm, setBootConfirm] = useState('');
  const [bootDepartment, setBootDepartment] = useState('مدیریت ارشد سیستم');

  // Forced password change form
  const [pendingUser, setPendingUser] = useState<AuthUser | null>(
    forcePasswordChangeUser || null
  );
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [lockSecondsLeft, setLockSecondsLeft] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (forcePasswordChangeUser) {
      setPendingUser(forcePasswordChangeUser);
      setDevDefaultAdminActive(Boolean(forcePasswordChangeUser.devDefaultAdminActive));
      setCheckingSetup(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const status = await fetchSetupStatus();
        if (!cancelled) {
          setNeedsBootstrap(Boolean(status.needsBootstrap));
          setDevDefaultAdminActive(Boolean(status.devDefaultAdminActive));
        }
      } catch {
        // Keep login view if setup check transiently fails
      } finally {
        if (!cancelled) setCheckingSetup(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [forcePasswordChangeUser]);

  // Countdown ticker for temporary lockout (HTTP 423)
  useEffect(() => {
    if (lockSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setLockSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSecondsLeft]);

  const formatCountdown = (totalSec: number): string => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${toFaDigits(String(mins).padStart(2, '0'))}:${toFaDigits(String(secs).padStart(2, '0'))}`;
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const user = await loginUser(username.trim(), password);
      if (user.devDefaultAdminActive) {
        setDevDefaultAdminActive(true);
      }
      if (user.mustChangePassword) {
        setPendingUser(user);
        setCurPwd(password);
        setPassword('');
        setNewPwd('');
        setConfirmPwd('');
        return;
      }
      onSuccess(user);
    } catch (err: unknown) {
      if (err instanceof ClientAuthError) {
        if (err.status === 423) {
          if (err.lockedUntil) {
            const diffSec = Math.max(
              1,
              Math.ceil((new Date(err.lockedUntil).getTime() - Date.now()) / 1000)
            );
            setLockSecondsLeft(diffSec);
          } else if (err.remainingMinutes) {
            setLockSecondsLeft(err.remainingMinutes * 60);
          }
        }
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'نام کاربری یا کلمه عبور نادرست است.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (bootPassword !== bootConfirm) {
      setError('کلمه عبور و تکرار آن یکسان نیستند.');
      return;
    }
    setIsLoading(true);
    try {
      const user = await bootstrapAdminApi({
        fullName: bootFullName.trim(),
        username: bootUsername.trim(),
        password: bootPassword,
        department: bootDepartment.trim() || 'مدیریت ارشد سیستم',
      });
      onSuccess(user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'خطا در ایجاد حساب مدیر ارشد اولیه');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForcePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUser) return;
    setError(null);
    if (newPwd !== confirmPwd) {
      setError('کلمه عبور جدید و تکرار آن یکسان نیستند.');
      return;
    }
    setIsLoading(true);
    try {
      await changePasswordApi(pendingUser.id, curPwd, newPwd);
      const refreshed = (await fetchCurrentUserApi()) || {
        ...pendingUser,
        mustChangePassword: false,
      };
      onSuccess(refreshed);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر کلمه عبور');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-fadeIn text-right text-xs overflow-y-auto"
    >
      {/* Fixed Red DEV Warning Banner */}
      {devDefaultAdminActive && (
        <div className="fixed top-0 inset-x-0 z-50 bg-rose-700 text-white px-4 py-2 text-center text-xs font-black shadow-lg flex items-center justify-center gap-2 border-b border-rose-500">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>حالت توسعه فعال است — فقط برای محیط غیرعملیاتی</span>
        </div>
      )}

      <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-2xl border border-slate-200 space-y-5 mt-8">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#1B365D] via-[#24476B] to-[#3B6D8C] flex items-center justify-center mx-auto shadow-lg">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-900">
              سامانه مدیریت ریسک بهداشت حرفه‌ای (PetroHRA)
            </h1>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {pendingUser
                ? 'تغییر اجباری کلمه عبور پیش از ورود به سامانه'
                : needsBootstrap
                  ? 'راه‌اندازی اولیه سامانه و ایجاد نخستین مدیر ارشد'
                  : 'احراز هویت آفلاین سازمانی با کنترل دسترسی نقش‌محور'}
            </p>
          </div>
        </div>

        {checkingSetup ? (
          <div className="py-8 text-center space-y-2 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#24476B]" />
            <p className="font-bold">در حال بررسی وضعیت سامانه محلی...</p>
          </div>
        ) : (
          <>
            {/* Session Expiration / Notice Banner */}
            {sessionNotice && !error && !pendingUser && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2 text-xs font-bold">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{sessionNotice}</span>
              </div>
            )}

            {/* Error Banner */}
            {error && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 space-y-1 text-xs font-bold">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                {lockSecondsLeft > 0 && (
                  <div className="text-[11px] text-rose-700 font-black pt-1">
                    زمان باقی‌مانده تا آزادسازی دسترسی: {formatCountdown(lockSecondsLeft)}
                  </div>
                )}
              </div>
            )}

            {/* Mode 1: Forced Password Change */}
            {pendingUser ? (
              <form onSubmit={handleForcePasswordSubmit} className="space-y-4">
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold leading-relaxed">
                  برای حفظ امنیت حساب <strong>{pendingUser.fullName}</strong>، پیش از دسترسی به سامانه باید کلمه عبور جدیدی انتخاب کنید (حداقل ۱۰ کاراکتر شامل حرف و عدد).
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1.5">کلمه عبور فعلی:</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={curPwd}
                      onChange={(e) => setCurPwd(e.target.value)}
                      className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1.5">کلمه عبور جدید:</label>
                  <div className="relative">
                    <Key className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                    <input
                      type="password"
                      required
                      minLength={10}
                      autoComplete="new-password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="حداقل ۱۰ کاراکتر (حرف + عدد)"
                      className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1.5">تکرار کلمه عبور جدید:</label>
                  <div className="relative">
                    <CheckCircle2 className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                    <input
                      type="password"
                      required
                      minLength={10}
                      autoComplete="new-password"
                      value={confirmPwd}
                      onChange={(e) => setConfirmPwd(e.target.value)}
                      className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                    />
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                        <span>در حال ذخیره...</span>
                      </>
                    ) : (
                      <span>ثبت رمز جدید و ورود به سامانه</span>
                    )}
                  </button>
                  {onCancelForcePasswordChange && (
                    <button
                      type="button"
                      onClick={onCancelForcePasswordChange}
                      className="px-4 py-3 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
                    >
                      خروج
                    </button>
                  )}
                </div>
              </form>
            ) : needsBootstrap ? (
              /* Mode 2: Initial Admin Bootstrap */
              <form onSubmit={handleBootstrapSubmit} className="space-y-3.5">
                <div className="p-3 rounded-2xl bg-sky-50 border border-sky-200 text-sky-900 text-[11px] font-bold leading-relaxed">
                  هیچ مدیر ارشد فعالی در سامانه ثبت نشده است. برای آغاز کار، نخستین حساب مدیر ارشد را ایجاد کنید. کلمه عبور باید حداقل ۱۰ کاراکتر و ترکیبی از حروف و اعداد باشد.
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">نام و نام خانوادگی مدیر:</label>
                  <input
                    type="text"
                    required
                    value={bootFullName}
                    onChange={(e) => setBootFullName(e.target.value)}
                    placeholder="نام و نام خانوادگی"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">نام کاربری (انگلیسی):</label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={bootUsername}
                    onChange={(e) => setBootUsername(e.target.value)}
                    placeholder="مثال: hse.director"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">واحد / سمت:</label>
                  <input
                    type="text"
                    value={bootDepartment}
                    onChange={(e) => setBootDepartment(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">کلمه عبور:</label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={bootPassword}
                    onChange={(e) => setBootPassword(e.target.value)}
                    placeholder="حداقل ۱۰ کاراکتر (حرف + عدد)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">تکرار کلمه عبور:</label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={bootConfirm}
                    onChange={(e) => setBootConfirm(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs shadow-lg transition-all cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                      <span>در حال ایجاد حساب مدیر...</span>
                    </>
                  ) : (
                    <>
                      <span>ایجاد مدیر ارشد و ورود</span>
                      <ArrowLeft className="w-4 h-4 text-amber-400" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              /* Mode 3: Standard Empty Login Form */
              <form onSubmit={handleLoginSubmit} className="space-y-4 text-xs">
                <div>
                  <label className="block text-slate-700 font-bold mb-1.5">نام کاربری:</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="نام کاربری خود را وارد کنید"
                      className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1.5">کلمه عبور:</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="کلمه عبور خود را وارد کنید"
                      className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#24476B]/20 text-left font-mono"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || lockSecondsLeft > 0}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs shadow-lg transition-all cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                      <span>در حال اعتبارسنجی آفلاین...</span>
                    </>
                  ) : (
                    <>
                      <span>ورود به سامانه</span>
                      <ArrowLeft className="w-4 h-4 text-amber-400" />
                    </>
                  )}
                </button>
              </form>
            )}
          </>
        )}

        <div className="pt-2 border-t border-slate-100 text-center text-[11px] text-slate-500">
          ذخیره‌سازی کاملاً آفلاین در پایگاه داده محلی PostgreSQL (بدون نیاز به اینترنت)
        </div>
      </div>
    </div>
  );
};
