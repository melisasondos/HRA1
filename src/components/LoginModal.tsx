import React, { useState } from 'react';
import { ShieldCheck, Lock, User, Key, AlertCircle, ArrowLeft, Loader2, Sparkles } from 'lucide-react';
import { loginUser } from '../services/authService';
import { AuthUser } from '../types';

interface LoginModalProps {
  onSuccess: (user: AuthUser) => void;
  sessionNotice?: string | null;
}

export const LoginModal: React.FC<LoginModalProps> = ({ onSuccess, sessionNotice }) => {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const user = await loginUser(username, password);
      onSuccess(user);
    } catch (err: any) {
      setError(err.message || 'نام کاربری یا رمز عبور اشتباه است.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFillDemo = (user: string, pass: string) => {
    setUsername(user);
    setPassword(pass);
    setError(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn text-right text-xs">
      <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-2xl border border-slate-200 space-y-6">
        
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-500 via-rose-500 to-indigo-600 flex items-center justify-center mx-auto shadow-xl shadow-amber-500/25">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-900">
              سامانه بهداشت حرفه‌ای و ارگونومی BIPC
            </h1>
            <p className="text-[11px] text-slate-500 mt-0.5">
              احراز هویت سازمانی و ورود به کنترل پنل با دسترسی نقش (RBAC)
            </p>
          </div>
        </div>

        {/* Session Expiration / 401 Notice */}
        {sessionNotice && !error && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2 text-xs font-bold animate-fadeIn">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 text-xs font-bold animate-fadeIn">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-700 font-bold mb-1.5">نام کاربری (Username):</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="مثال: admin"
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-left font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1.5">کلمه عبور (Password):</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-left font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs shadow-lg shadow-slate-900/20 transition-all cursor-pointer disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                <span>در حال اعتبارسنجی در هارد محلی سرور...</span>
              </>
            ) : (
              <>
                <span>ورود به سامانه</span>
                <ArrowLeft className="w-4 h-4 text-amber-400" />
              </>
            )}
          </button>
        </form>

        {/* Default Admin Notice & Demo Quick Select */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 text-[11px] text-amber-900 space-y-1">
            <span className="font-black block flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-amber-600" />
              اطلاعات ورود پیش‌فرض مدیر ارشد (Admin):
            </span>
            <div className="flex items-center justify-between font-mono pt-1 text-[11px]">
              <span>یوزرنیم: <strong>admin</strong></span>
              <span>رمز عبور: <strong>admin</strong></span>
              <button
                type="button"
                onClick={() => handleFillDemo('admin', 'admin')}
                className="text-[10px] bg-amber-200/80 hover:bg-amber-300 px-2 py-0.5 rounded font-sans font-bold text-amber-950 transition-colors"
              >
                درج خودکار
              </button>
            </div>
          </div>

          <div className="text-center text-[11px] text-slate-400">
            ذخیره‌سازی اطلاعات کاربران و نقش‌ها روی هارد دیسک محلی سرور (Local Server Hard Drive)
          </div>
        </div>

      </div>
    </div>
  );
};
