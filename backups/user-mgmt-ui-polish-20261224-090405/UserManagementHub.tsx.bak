import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  Key,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  Save,
  Search,
  Shield,
  Sliders,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ACCESS_LEVELS,
  MODULE_DEFINITIONS,
  type AccessLevel,
  type ModuleKey,
} from '../auth/rbacCatalog';
import type {
  AuditLogRecord,
  AuthUser,
  RoleDefinition,
  UserAccount,
  UserManagementDeepLink,
} from '../types';
import {
  activateUserApi,
  changePasswordApi,
  createUserApi,
  deactivateUserApi,
  fetchAuditLogsApi,
  fetchComplexesForScopingApi,
  fetchRolesApi,
  fetchSystemSettingsApi,
  fetchUsersApi,
  resetUserPasswordApi,
  updateRoleMatrixApi,
  updateSystemSettingsApi,
  updateUserApi,
} from '../services/authService';
import { toFaDigits } from '../utils/persianAndExport';
import { BiTokensSettingsPanel } from './BiTokensSettingsPanel';

interface UserManagementHubProps {
  currentUser: AuthUser | null;
  onRefreshSession?: () => void | Promise<void>;
  deepLink?: UserManagementDeepLink | null;
}

type HubSubTab = 'users' | 'roles' | 'password' | 'audit-log' | 'bi-tokens';

function formatJalaliDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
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
}

export const UserManagementHub: React.FC<UserManagementHubProps> = ({
  currentUser,
  onRefreshSession,
  deepLink,
}) => {
  const userMgmtLevel = Number(currentUser?.modulePermissions?.user_management ?? 0);
  const auditLogLevel = Number(currentUser?.modulePermissions?.audit_log ?? 0);
  const backupLevel = Number(currentUser?.modulePermissions?.backup_restore ?? 0);

  const canViewUsers = Boolean(currentUser?.isAdmin || userMgmtLevel >= 1);
  const canManageUsers = Boolean(currentUser?.isAdmin || userMgmtLevel >= 4);
  const canViewRoles = Boolean(currentUser?.isAdmin || userMgmtLevel >= 1);
  const canManageRoles = Boolean(currentUser?.isAdmin || userMgmtLevel >= 4);
  const canViewAuditLog = Boolean(currentUser?.isAdmin || auditLogLevel >= 1);
  const canManageBiTokens = Boolean(currentUser?.isAdmin || backupLevel >= 4);

  const getDefaultTab = (): HubSubTab => {
    if (canViewUsers) return 'users';
    if (canViewAuditLog) return 'audit-log';
    if (canManageBiTokens) return 'bi-tokens';
    return 'password';
  };

  const [activeSubTab, setActiveSubTab] = useState<HubSubTab>(getDefaultTab);

  // Shared banner message (replaces window.alert)
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Data
  const [rolesList, setRolesList] = useState<RoleDefinition[]>([]);
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [complexes, setComplexes] = useState<Array<{ id: string; name: string }>>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Idle timeout setting
  const [idleTimeoutInput, setIdleTimeoutInput] = useState<string>(
    String(currentUser?.idleTimeoutMinutes ?? 30)
  );
  const [savingTimeout, setSavingTimeout] = useState(false);

  // Matrix editing drafts per roleKey
  const [matrixDrafts, setMatrixDrafts] = useState<Record<string, Record<string, number>>>({});
  const [savingRoleKey, setSavingRoleKey] = useState<string | null>(null);

  // User modals
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [resetPwdUser, setResetPwdUser] = useState<UserAccount | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');
  const [resetPwdConfirm, setResetPwdConfirm] = useState('');
  const [confirmToggleUser, setConfirmToggleUser] = useState<{
    user: UserAccount;
    targetActive: boolean;
  } | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  const [newUser, setNewUser] = useState<{
    username: string;
    password: string;
    fullName: string;
    department: string;
    email: string;
    phone: string;
    roleKey: string;
    allComplexes: boolean;
    complexIds: string[];
  }>({
    username: '',
    password: '',
    fullName: '',
    department: 'اداره بهداشت و ایمنی (HSE)',
    email: '',
    phone: '',
    roleKey: 'occupational_hygienist',
    allComplexes: false,
    complexIds: [],
  });

  // Own password change (Profile tab)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Audit Log tab
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditOffset, setAuditOffset] = useState(0);
  const AUDIT_PAGE_SIZE = 50;
  const [auditFilters, setAuditFilters] = useState({
    actor: '',
    role: '',
    action: '',
    entity: '',
    dateFrom: '',
    dateTo: '',
    search: '',
  });
  const [selectedAuditRow, setSelectedAuditRow] = useState<AuditLogRecord | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
  };

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [fetchedComplexes] = await Promise.all([fetchComplexesForScopingApi()]);
      setComplexes(fetchedComplexes);

      if (canViewUsers || canViewRoles) {
        const [fetchedRoles, fetchedUsers] = await Promise.all([
          fetchRolesApi(),
          fetchUsersApi(),
        ]);
        setRolesList(fetchedRoles);
        setUsersList(fetchedUsers);
        const drafts: Record<string, Record<string, number>> = {};
        for (const r of fetchedRoles) {
          drafts[r.key] = { ...(r.modulePermissions || {}) };
        }
        setMatrixDrafts(drafts);
      }

      if (canManageRoles) {
        try {
          const settings = await fetchSystemSettingsApi();
          setIdleTimeoutInput(String(settings.sessionIdleTimeoutMinutes));
        } catch {
          // Ignore if forbidden
        }
      }
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در بارگذاری اطلاعات مدیریت کاربران');
    } finally {
      setIsLoading(false);
    }
  }, [canViewUsers, canViewRoles, canManageRoles]);

  const loadAuditLogs = useCallback(
    async (offset = 0) => {
      if (!canViewAuditLog) return;
      setAuditLoading(true);
      try {
        const res = await fetchAuditLogsApi({
          actor: auditFilters.actor || undefined,
          role: auditFilters.role || undefined,
          action: auditFilters.action || undefined,
          entity: auditFilters.entity || undefined,
          dateFrom: auditFilters.dateFrom ? new Date(auditFilters.dateFrom).toISOString() : undefined,
          dateTo: auditFilters.dateTo
            ? new Date(`${auditFilters.dateTo}T23:59:59.999Z`).toISOString()
            : undefined,
          search: auditFilters.search || undefined,
          limit: AUDIT_PAGE_SIZE,
          offset,
        });
        setAuditLogs(res.logs);
        setAuditTotal(res.total);
        setAuditOffset(offset);
      } catch (err: unknown) {
        showToast('error', err instanceof Error ? err.message : 'خطا در دریافت گزارش فعالیت کاربران');
      } finally {
        setAuditLoading(false);
      }
    },
    [canViewAuditLog, auditFilters]
  );

  // Enforce tab permissions when role changes
  useEffect(() => {
    const allowed: Record<HubSubTab, boolean> = {
      users: canViewUsers,
      roles: canViewRoles,
      password: true,
      'audit-log': canViewAuditLog,
      'bi-tokens': canManageBiTokens,
    };
    if (!allowed[activeSubTab]) {
      setActiveSubTab(getDefaultTab());
    }
  }, [canViewUsers, canViewRoles, canViewAuditLog, canManageBiTokens, activeSubTab]);

  useEffect(() => {
    if (!deepLink) return;
    const requested = deepLink.subTab;
    const allowed: Record<HubSubTab, boolean> = {
      users: canViewUsers,
      roles: canViewRoles,
      password: true,
      'audit-log': canViewAuditLog,
      'bi-tokens': canManageBiTokens,
    };
    setActiveSubTab(allowed[requested] ? requested : getDefaultTab());
  }, [deepLink?.nonce, canViewUsers, canViewRoles, canViewAuditLog, canManageBiTokens]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (activeSubTab === 'audit-log' && canViewAuditLog) {
      void loadAuditLogs(0);
    }
  }, [activeSubTab, canViewAuditLog]);

  const toggleComplexSelection = (
    currentIds: string[],
    complexId: string,
    setter: (next: string[]) => void
  ) => {
    if (currentIds.includes(complexId)) {
      setter(currentIds.filter((id) => id !== complexId));
    } else {
      setter([...currentIds, complexId]);
    }
  };

  // Create user
  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAction(true);
    setBanner(null);
    try {
      await createUserApi({
        ...newUser,
        username: newUser.username.trim(),
        fullName: newUser.fullName.trim(),
        complexIds: newUser.allComplexes ? [] : newUser.complexIds,
      });
      setIsAddUserOpen(false);
      setNewUser({
        username: '',
        password: '',
        fullName: '',
        department: 'اداره بهداشت و ایمنی (HSE)',
        email: '',
        phone: '',
        roleKey: 'occupational_hygienist',
        allComplexes: false,
        complexIds: [],
      });
      await loadData();
      showToast('success', 'حساب کاربری جدید با موفقیت ایجاد شد. کاربر در اولین ورود ملزم به تغییر رمز خواهد بود.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در ثبت کاربر');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Update user
  const handleUpdateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSubmittingAction(true);
    setBanner(null);
    try {
      await updateUserApi(editingUser.id, {
        fullName: editingUser.fullName,
        department: editingUser.department,
        email: editingUser.email,
        phone: editingUser.phone,
        roleKey: editingUser.roleKey,
        allComplexes: Boolean(editingUser.allComplexes),
        complexIds: editingUser.allComplexes ? [] : editingUser.complexIds || [],
      });
      setEditingUser(null);
      await loadData();
      if (onRefreshSession) await onRefreshSession();
      showToast('success', 'اطلاعات و دامنهٔ مجتمع‌های کاربر با موفقیت بروزرسانی شد.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در ویرایش کاربر');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Confirm Activate / Deactivate user (replaces window.confirm and physical delete)
  const handleConfirmToggleActive = async () => {
    if (!confirmToggleUser) return;
    setSubmittingAction(true);
    setBanner(null);
    try {
      if (confirmToggleUser.targetActive) {
        await activateUserApi(confirmToggleUser.user.id);
        showToast('success', `حساب کاربری «${confirmToggleUser.user.username}» فعال شد.`);
      } else {
        await deactivateUserApi(confirmToggleUser.user.id);
        showToast(
          'success',
          `حساب کاربری «${confirmToggleUser.user.username}» غیرفعال شد و تمام نشست‌های فعال آن بسته شدند.`
        );
      }
      setConfirmToggleUser(null);
      await loadData();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در تغییر وضعیت حساب کاربری');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Admin reset password
  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwdUser) return;
    if (resetPwdValue !== resetPwdConfirm) {
      showToast('error', 'رمز عبور موقت و تکرار آن یکسان نیستند.');
      return;
    }
    setSubmittingAction(true);
    setBanner(null);
    try {
      const msg = await resetUserPasswordApi(resetPwdUser.id, resetPwdValue);
      setResetPwdUser(null);
      setResetPwdValue('');
      setResetPwdConfirm('');
      await loadData();
      showToast('success', msg);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در بازنشانی کلمه عبور');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Save matrix row for a role
  const handleSaveRoleMatrix = async (role: RoleDefinition) => {
    const draft = matrixDrafts[role.key];
    if (!draft) return;
    setSavingRoleKey(role.key);
    setBanner(null);
    try {
      await updateRoleMatrixApi(role.key, {
        modulePermissions: draft,
      });
      await loadData();
      if (onRefreshSession) await onRefreshSession();
      showToast('success', `ماتریس مجوزهای نقش «${role.title}» با موفقیت ذخیره شد.`);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در ذخیره ماتریس دسترسی');
    } finally {
      setSavingRoleKey(null);
    }
  };

  // Save idle timeout setting
  const handleSaveIdleTimeout = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(idleTimeoutInput);
    if (!Number.isFinite(num) || num < 5 || num > 480) {
      showToast('error', 'مهلت بی‌فعالیتی نشست باید بین ۵ تا ۴۸۰ دقیقه باشد.');
      return;
    }
    setSavingTimeout(true);
    setBanner(null);
    try {
      const saved = await updateSystemSettingsApi(num);
      setIdleTimeoutInput(String(saved));
      if (onRefreshSession) await onRefreshSession();
      showToast('success', `مهلت بی‌فعالیتی نشست روی ${toFaDigits(saved)} دقیقه تنظیم شد.`);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات نشست');
    } finally {
      setSavingTimeout(false);
    }
  };

  // Own password change
  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    if (!currentUser) return;
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ type: 'error', text: 'کلمه عبور جدید و تکرار آن یکسان نیستند.' });
      return;
    }
    try {
      await changePasswordApi(currentUser.id, currentPassword, newPassword);
      setPasswordMsg({
        type: 'success',
        text: 'کلمه عبور با موفقیت تغییر یافت و سایر نشست‌های فعال شما بسته شدند.',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (onRefreshSession) await onRefreshSession();
    } catch (err: unknown) {
      setPasswordMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'خطا در تغییر کلمه عبور',
      });
    }
  };

  const filteredUsers = usersList.filter(
    (u) =>
      u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.department || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const complexNameMap = new Map<string, string>(complexes.map((c) => [c.id, c.name]));

  const isSelfUser = (u: UserAccount): boolean => currentUser?.id === u.id;

  return (
    <div dir="rtl" className="space-y-6 animate-fadeIn pb-12 text-right text-xs">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#1B365D] via-[#24476B] to-[#1E3A5F] rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-slate-700/40">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-white/10 text-sky-100 text-xs font-bold">
              <Shield className="w-3.5 h-3.5 text-amber-300" />
              <span>مدیریت کاربران، ماتریس ۱۱×۵ مجوزها و دامنهٔ مجتمع‌ها</span>
            </div>
            <div className="text-[11px] text-emerald-200 bg-white/10 px-3 py-1 rounded-md border border-emerald-400/30 flex items-center gap-1.5 font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span>پایگاه داده آفلاین محلی PostgreSQL</span>
            </div>
          </div>

          <h1 className="text-xl sm:text-2xl font-black text-white">
            مدیریت کاربران، نقش‌ها، ممیزی فعالیت و نشست‌های سامانه
          </h1>
          <p className="text-xs text-slate-200 max-w-3xl leading-relaxed">
            تعریف حساب‌های کاربری با دامنهٔ مجتمع مجزا، تنظیم ماتریس دسترسی ۶ نقش ثابت در ۱۱ ماژول سامانه، بازبینی گزارش فعالیت کاربران (audit_log) و مدیریت توکن‌های اتصال BI.
          </p>

          {/* Sub Tab Navigation */}
          <div className="flex flex-wrap gap-2 pt-3">
            {canViewUsers && (
              <button
                type="button"
                onClick={() => setActiveSubTab('users')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                  activeSubTab === 'users'
                    ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>۱. کاربران ({toFaDigits(usersList.length)})</span>
              </button>
            )}

            {canViewRoles && (
              <button
                type="button"
                onClick={() => setActiveSubTab('roles')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                  activeSubTab === 'roles'
                    ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Sliders className="w-4 h-4" />
                <span>۲. نقش‌ها و ماتریس دسترسی ({toFaDigits(rolesList.length)})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveSubTab('password')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                activeSubTab === 'password'
                  ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Lock className="w-4 h-4" />
              <span>۳. پروفایل من و تغییر رمز</span>
            </button>

            {canViewAuditLog && (
              <button
                type="button"
                onClick={() => setActiveSubTab('audit-log')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                  activeSubTab === 'audit-log'
                    ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Activity className="w-4 h-4" />
                <span>۴. گزارش فعالیت کاربران</span>
              </button>
            )}

            {canManageBiTokens && (
              <button
                type="button"
                onClick={() => setActiveSubTab('bi-tokens')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                  activeSubTab === 'bi-tokens'
                    ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Database className="w-4 h-4" />
                <span>۵. توکن‌های اتصال Power BI</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Status Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
            aria-label="بستن پیام"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 1: USERS MANAGEMENT */}
      {/* ========================================================= */}
      {canViewUsers && activeSubTab === 'users' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="جستجو بر اساس نام کاربری، نام کامل یا واحد..."
                className="w-full pr-9 pl-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium"
              />
            </div>

            <div className="flex items-center gap-2">
              {canManageUsers && (
                <button
                  type="button"
                  onClick={() => setIsAddUserOpen(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#24476B] hover:bg-[#1B365D] text-white text-xs font-black shadow-sm transition-all cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>تعریف کاربر جدید</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void loadData()}
                disabled={isLoading}
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
                title="بارگذاری مجدد"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                  <th className="p-3">نام کاربری</th>
                  <th className="p-3">نام و نام خانوادگی</th>
                  <th className="p-3">نقش سازمانی</th>
                  <th className="p-3">دامنهٔ مجتمع‌ها</th>
                  <th className="p-3">آخرین ورود</th>
                  <th className="p-3 text-center">وضعیت حساب</th>
                  <th className="p-3 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400 font-bold">
                      هیچ کاربری با این جستجو یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((user) => {
                    const roleObj = rolesList.find((r) => r.key === user.roleKey);
                    const self = isSelfUser(user);

                    return (
                      <tr key={user.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="p-3 font-mono font-bold text-slate-900">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{user.username}</span>
                            {self && (
                              <span className="text-[10px] bg-sky-100 text-sky-900 font-sans font-bold px-1.5 py-0.5 rounded">
                                شما
                              </span>
                            )}
                            {user.isDevAccount && (
                              <span className="text-[10px] bg-rose-100 text-rose-800 font-sans font-bold px-1.5 py-0.5 rounded">
                                توسعه
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-800">{user.fullName}</div>
                          <div className="text-[10px] text-slate-500">{user.department || '—'}</div>
                        </td>
                        <td className="p-3">
                          <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 border border-indigo-200 text-indigo-800">
                            {roleObj?.title || user.roleTitle || user.roleKey}
                          </span>
                        </td>
                        <td className="p-3 text-[11px]">
                          {user.allComplexes ? (
                            <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded font-bold">
                              <Building2 className="w-3 h-3" />
                              <span>همهٔ مجتمع‌ها</span>
                            </span>
                          ) : (user.complexIds || []).length > 0 ? (
                            <div className="flex flex-wrap gap-1 max-w-[230px]">
                              {(user.complexIds || []).map((cid) => (
                                <span
                                  key={cid}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold"
                                >
                                  {complexNameMap.get(cid) || cid}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-rose-600 font-bold">بدون مجتمع</span>
                          )}
                        </td>
                        <td className="p-3 text-[11px] text-slate-600">
                          {formatJalaliDateTime(user.lastLoginAt)}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                user.isActive
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {user.isActive ? 'فعال' : 'غیرفعال'}
                            </span>
                            {user.isLocked && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800">
                                قفل موقت
                              </span>
                            )}
                            {user.mustChangePassword && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                                الزام تغییر رمز
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          {canManageUsers ? (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingUser({ ...user })}
                                className="p-1.5 rounded-lg text-slate-600 hover:text-[#24476B] hover:bg-slate-100 cursor-pointer"
                                title="ویرایش مشخصات، نقش و دامنه مجتمع‌ها"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPwdUser(user);
                                  setResetPwdValue('');
                                  setResetPwdConfirm('');
                                }}
                                className="p-1.5 rounded-lg text-slate-600 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                title="بازنشانی رمز عبور (الزام تغییر در ورود بعدی)"
                              >
                                <KeyRound className="w-4 h-4" />
                              </button>
                              {user.isActive ? (
                                !self && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmToggleUser({ user, targetActive: false })
                                    }
                                    className="p-1.5 rounded-lg text-slate-600 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                    title="غیرفعال‌سازی حساب"
                                  >
                                    <Power className="w-4 h-4" />
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmToggleUser({ user, targetActive: true })
                                  }
                                  className="p-1.5 rounded-lg text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                                  title="فعال‌سازی مجدد حساب"
                                >
                                  <UserCheck className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">فقط مشاهده</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            حذف فیزیکی کاربران مجاز نیست؛ برای حفظ تاریخچهٔ ممیزی، حساب‌ها فقط غیرفعال می‌شوند و با غیرفعال‌سازی تمام نشست‌های فعال کاربر فوراً بسته می‌شوند.
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: ROLES & 11x5 PERMISSION MATRIX + SESSION TIMEOUT */}
      {/* ========================================================= */}
      {canViewRoles && activeSubTab === 'roles' && (
        <div className="space-y-5">
          {/* Session Idle Timeout Card */}
          {canManageRoles && (
            <form
              onSubmit={handleSaveIdleTimeout}
              className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#24476B]" />
                  <span>مهلت بی‌فعالیتی نشست کاربری (دقیقه)</span>
                </h2>
                <p className="text-[11px] text-slate-500">
                  پس از این مدت عدم فعالیت، نشست کاربر به‌طور خودکار در سرور منقضی می‌شود (مقدار مجاز: ۵ تا ۴۸۰ دقیقه).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={5}
                  max={480}
                  required
                  value={idleTimeoutInput}
                  onChange={(e) => setIdleTimeoutInput(e.target.value)}
                  className="w-24 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-center font-mono"
                />
                <span className="text-[11px] text-slate-600 font-bold">دقیقه</span>
                <button
                  type="submit"
                  disabled={savingTimeout}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingTimeout ? 'در حال ذخیره...' : 'ذخیره'}</span>
                </button>
              </div>
            </form>
          )}

          {/* 11x5 Matrix Table */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-black text-slate-900">
                  ماتریس سطوح دسترسی ۶ نقش ثابت × ۱۱ ماژول سامانه
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  سطوح: ۰ بدون دسترسی، ۱ مشاهده، ۲ ویرایش، ۳ تأیید، ۴ مدیریت. تمام تغییرات در audit_log ثبت می‌شوند.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ACCESS_LEVELS.map((lvl) => (
                  <span
                    key={lvl.level}
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold ${lvl.colorClass}`}
                  >
                    {toFaDigits(lvl.level)}: {lvl.labelFa}
                  </span>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                    <th className="p-2.5 sticky right-0 bg-slate-50 z-10 min-w-[170px]">نقش سازمانی</th>
                    {MODULE_DEFINITIONS.map((m) => (
                      <th key={m.key} className="p-2 text-center min-w-[92px]" title={m.descriptionFa}>
                        <div className="font-black text-slate-800">{m.titleFa}</div>
                        <div className="text-[9px] font-mono text-slate-400 font-normal">{m.key}</div>
                      </th>
                    ))}
                    {canManageRoles && <th className="p-2.5 text-center min-w-[85px]">ذخیره</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rolesList.map((role) => {
                    const draft = matrixDrafts[role.key] || role.modulePermissions || {};
                    const isDirty = MODULE_DEFINITIONS.some(
                      (m) =>
                        Number(draft[m.key] ?? 0) !== Number(role.modulePermissions?.[m.key] ?? 0)
                    );
                    const isRoleAdmin = role.key === 'admin';

                    return (
                      <tr key={role.key} className="hover:bg-slate-50/70">
                        <td className="p-2.5 sticky right-0 bg-white z-10 border-l border-slate-100">
                          <div className="font-black text-slate-900">{role.title}</div>
                          <div className="text-[10px] font-mono text-slate-400">{role.key}</div>
                        </td>
                        {MODULE_DEFINITIONS.map((m) => {
                          const currentVal = Number(draft[m.key] ?? 0) as AccessLevel;
                          const def = ACCESS_LEVELS.find((l) => l.level === currentVal) || ACCESS_LEVELS[0];
                          const lockedAdminCell =
                            isRoleAdmin && (m.key === 'user_management' || m.key === 'audit_log');

                          return (
                            <td key={m.key} className="p-1.5 text-center">
                              {canManageRoles && !lockedAdminCell ? (
                                <select
                                  value={currentVal}
                                  onChange={(e) => {
                                    const nextLvl = Number(e.target.value);
                                    setMatrixDrafts((prev) => ({
                                      ...prev,
                                      [role.key]: {
                                        ...(prev[role.key] || {}),
                                        [m.key as ModuleKey]: nextLvl,
                                      },
                                    }));
                                  }}
                                  className={`w-full px-1.5 py-1.5 rounded-lg border text-[10px] font-bold text-center cursor-pointer ${def.colorClass}`}
                                >
                                  {ACCESS_LEVELS.map((lvl) => (
                                    <option key={lvl.level} value={lvl.level}>
                                      {toFaDigits(lvl.level)} - {lvl.shortLabelFa}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span
                                  className={`inline-block w-full px-1.5 py-1.5 rounded-lg border text-[10px] font-bold ${def.colorClass}`}
                                >
                                  {toFaDigits(currentVal)} - {def.shortLabelFa}
                                </span>
                              )}
                            </td>
                          );
                        })}
                        {canManageRoles && (
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              disabled={!isDirty || savingRoleKey === role.key}
                              onClick={() => void handleSaveRoleMatrix(role)}
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                isDirty
                                  ? 'bg-[#24476B] hover:bg-[#1B365D] text-white shadow-sm'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {savingRoleKey === role.key ? '...' : 'ذخیره'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: MY PROFILE & OWN PASSWORD CHANGE */}
      {/* ========================================================= */}
      {activeSubTab === 'password' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 pb-3 space-y-1">
              <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#24476B]" />
                <span>مشخصات حساب جاری</span>
              </h2>
              <p className="text-[11px] text-slate-500">
                اطلاعات نقش و دامنهٔ مجتمع‌های فعال برای نشست شما
              </p>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-2 border-b border-slate-50">
                <span className="text-slate-500 font-bold">نام و نام خانوادگی:</span>
                <span className="font-black text-slate-900">{currentUser?.fullName}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-50">
                <span className="text-slate-500 font-bold">نام کاربری:</span>
                <span className="font-mono font-bold text-slate-900">{currentUser?.username}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-50">
                <span className="text-slate-500 font-bold">نقش سازمانی:</span>
                <span className="font-bold text-indigo-800">{currentUser?.roleTitle}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-50">
                <span className="text-slate-500 font-bold">دامنهٔ مجتمع‌ها:</span>
                <span className="font-bold text-slate-900">
                  {currentUser?.allComplexes
                    ? 'همهٔ مجتمع‌ها'
                    : (currentUser?.complexIds || [])
                        .map((id) => complexNameMap.get(id) || id)
                        .join('، ') || 'تخصیص نیافته'}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 font-bold">مهلت بی‌فعالیتی نشست:</span>
                <span className="font-bold text-slate-900">
                  {toFaDigits(currentUser?.idleTimeoutMinutes ?? 30)} دقیقه
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="border-b border-slate-100 pb-3 space-y-1">
              <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Key className="w-4 h-4 text-amber-500" />
                <span>تغییر کلمه عبور</span>
              </h2>
              <p className="text-[11px] text-slate-500">
                رمز عبور جدید با الگوریتم scrypt و نمک تصادفی اختصاصی هش شده و در پایگاه داده محلی PostgreSQL ذخیره می‌شود. با تغییر رمز، سایر نشست‌های فعال شما بسته می‌شوند.
              </p>
            </div>

            {passwordMsg && (
              <div
                className={`p-3.5 rounded-2xl flex items-center gap-2 text-xs font-bold ${
                  passwordMsg.type === 'success'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border border-rose-200 text-rose-800'
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{passwordMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleChangePasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-slate-700 font-bold mb-1">کلمه عبور فعلی:</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">کلمه عبور جدید:</label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="حداقل ۱۰ کاراکتر شامل حرف و عدد"
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">تکرار کلمه عبور جدید:</label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black shadow-md cursor-pointer"
              >
                ذخیره کلمه عبور جدید
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 4: USER ACTIVITY LOG (audit_log) */}
      {/* ========================================================= */}
      {canViewAuditLog && activeSubTab === 'audit-log' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                گزارش فعالیت کاربران و ممیزی تغییرات (audit_log)
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                ثبت متمرکز رویدادهای ورود، خروج، قفل حساب، تغییر رمز، تغییر نقش/دامنه و همهٔ تغییرات داده‌ها (مجموع: {toFaDigits(auditTotal)} رکورد)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAuditLogs(0)}
              disabled={auditLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
              <span>بروزرسانی</span>
            </button>
          </div>

          {/* Filter Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadAuditLogs(0);
            }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200"
          >
            <input
              type="text"
              value={auditFilters.search}
              onChange={(e) => setAuditFilters((p) => ({ ...p, search: e.target.value }))}
              placeholder="جستجو در کل رویدادها..."
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <input
              type="text"
              value={auditFilters.actor}
              onChange={(e) => setAuditFilters((p) => ({ ...p, actor: e.target.value }))}
              placeholder="نام کاربری انجام‌دهنده..."
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-left"
            />
            <select
              value={auditFilters.role}
              onChange={(e) => setAuditFilters((p) => ({ ...p, role: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
            >
              <option value="">همهٔ نقش‌ها</option>
              {rolesList.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.title}
                </option>
              ))}
              <option value="system">system</option>
              <option value="anonymous">anonymous</option>
            </select>
            <input
              type="text"
              value={auditFilters.action}
              onChange={(e) => setAuditFilters((p) => ({ ...p, action: e.target.value }))}
              placeholder="نوع رویداد (مثال: login_failed)"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-left"
            />
            <input
              type="text"
              value={auditFilters.entity}
              onChange={(e) => setAuditFilters((p) => ({ ...p, entity: e.target.value }))}
              placeholder="جدول / موجودیت (مثال: users)"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-left"
            />
            <input
              type="date"
              value={auditFilters.dateFrom}
              onChange={(e) => setAuditFilters((p) => ({ ...p, dateFrom: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono"
              aria-label="از تاریخ"
            />
            <input
              type="date"
              value={auditFilters.dateTo}
              onChange={(e) => setAuditFilters((p) => ({ ...p, dateTo: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono"
              aria-label="تا تاریخ"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 px-4 py-2 rounded-xl bg-[#24476B] hover:bg-[#1B365D] text-white font-black cursor-pointer"
              >
                اعمال فیلتر
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuditFilters({
                    actor: '',
                    role: '',
                    action: '',
                    entity: '',
                    dateFrom: '',
                    dateTo: '',
                    search: '',
                  });
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-600 font-bold cursor-pointer"
              >
                پاک
              </button>
            </div>
          </form>

          {/* Logs Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                  <th className="p-2.5">زمان</th>
                  <th className="p-2.5">کاربر / نقش</th>
                  <th className="p-2.5">رویداد</th>
                  <th className="p-2.5">موجودیت / شناسه</th>
                  <th className="p-2.5">توضیح</th>
                  <th className="p-2.5 text-center">جزئیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400 font-bold">
                      رویدادی با این فیلترها یافت نشد.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="p-2.5 text-slate-600 whitespace-nowrap">
                        {formatJalaliDateTime(row.createdAt)}
                      </td>
                      <td className="p-2.5">
                        <div className="font-mono font-bold text-slate-900">
                          {row.actorUsername || row.actorRole || 'system'}
                        </div>
                        <div className="text-[10px] text-slate-500">{row.actorRole}</div>
                      </td>
                      <td className="p-2.5 font-mono text-indigo-800 font-bold">{row.action}</td>
                      <td className="p-2.5 font-mono text-slate-700">
                        <div>{row.entity}</div>
                        <div className="text-[10px] text-slate-400">{row.entityId}</div>
                      </td>
                      <td className="p-2.5 text-slate-600 max-w-[240px] truncate" title={row.reason || ''}>
                        {row.reason || '—'}
                      </td>
                      <td className="p-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedAuditRow(row)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 font-bold cursor-pointer"
                        >
                          مشاهده
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {auditTotal > AUDIT_PAGE_SIZE && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
              <span className="text-slate-600 font-bold">
                نمایش {toFaDigits(auditOffset + 1)} تا{' '}
                {toFaDigits(Math.min(auditOffset + AUDIT_PAGE_SIZE, auditTotal))} از{' '}
                {toFaDigits(auditTotal)}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={auditOffset === 0 || auditLoading}
                  onClick={() => void loadAuditLogs(Math.max(0, auditOffset - AUDIT_PAGE_SIZE))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                >
                  قبلی
                </button>
                <button
                  type="button"
                  disabled={auditOffset + AUDIT_PAGE_SIZE >= auditTotal || auditLoading}
                  onClick={() => void loadAuditLogs(auditOffset + AUDIT_PAGE_SIZE)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                >
                  بعدی
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 5: POWER BI TOKENS */}
      {/* ========================================================= */}
      {canManageBiTokens && activeSubTab === 'bi-tokens' && (
        <BiTokensSettingsPanel currentUser={currentUser} />
      )}

      {/* ========================================================= */}
      {/* MODAL: ADD NEW USER */}
      {/* ========================================================= */}
      {isAddUserOpen && canManageUsers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-base font-black text-slate-900 border-b pb-2 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#24476B]" />
              <span>تعریف کاربر جدید</span>
            </h2>

            <form onSubmit={handleCreateUserSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نام کاربری (انگلیسی):</label>
                  <input
                    type="text"
                    required
                    value={newUser.username}
                    onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                    placeholder="مثال: m.hashemi"
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left font-bold"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">رمز موقت (حداقل ۱۰ کاراکتر):</label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={newUser.password}
                    onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                    placeholder="حرف + عدد"
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">نام و نام خانوادگی:</label>
                <input
                  type="text"
                  required
                  value={newUser.fullName}
                  onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نقش سازمانی:</label>
                  <select
                    value={newUser.roleKey}
                    onChange={(e) => {
                      const nextRole = e.target.value;
                      setNewUser((prev) => ({
                        ...prev,
                        roleKey: nextRole,
                        allComplexes: nextRole === 'admin' || nextRole === 'hse_manager',
                      }));
                    }}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900"
                  >
                    {rolesList.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">واحد سازمانی:</label>
                  <input
                    type="text"
                    value={newUser.department}
                    onChange={(e) => setNewUser({ ...newUser, department: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">ایمیل سازمانی:</label>
                  <input
                    type="email"
                    value={newUser.email}
                    onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">شماره تماس:</label>
                  <input
                    type="text"
                    value={newUser.phone}
                    onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                  />
                </div>
              </div>

              {/* Complex Scope Multi-Select */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <label className="flex items-center gap-2 font-black text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newUser.allComplexes}
                    onChange={(e) =>
                      setNewUser({ ...newUser, allComplexes: e.target.checked })
                    }
                    className="w-4 h-4 rounded"
                  />
                  <span>دسترسی به همهٔ مجتمع‌ها</span>
                </label>

                {!newUser.allComplexes && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600">
                      انتخاب مجتمع‌های مجاز (حداقل یک مجتمع الزامی است):
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {complexes.map((c) => {
                        const checked = newUser.complexIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                              checked
                                ? 'bg-indigo-50 border-indigo-300 text-indigo-900'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleComplexSelection(newUser.complexIds, c.id, (next) =>
                                  setNewUser((prev) => ({ ...prev, complexIds: next }))
                                )
                              }
                            />
                            <span className="truncate">{c.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddUserOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-5 py-2 rounded-xl bg-[#24476B] hover:bg-[#1B365D] text-white font-black shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {submittingAction ? 'در حال ثبت...' : 'ایجاد حساب کاربری'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: EDIT USER */}
      {/* ========================================================= */}
      {editingUser && canManageUsers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-base font-black text-slate-900 border-b pb-2 flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-[#24476B]" />
              <span>ویرایش کاربر: {editingUser.username}</span>
            </h2>

            <form onSubmit={handleUpdateUserSubmit} className="space-y-3.5">
              <div>
                <label className="block text-slate-700 font-bold mb-1">نام و نام خانوادگی:</label>
                <input
                  type="text"
                  required
                  value={editingUser.fullName}
                  onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نقش سازمانی:</label>
                  <select
                    disabled={isSelfUser(editingUser)}
                    value={editingUser.roleKey}
                    onChange={(e) => setEditingUser({ ...editingUser, roleKey: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 disabled:opacity-60"
                  >
                    {rolesList.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                  {isSelfUser(editingUser) && (
                    <span className="text-[10px] text-amber-700 font-bold block mt-1">
                      تغییر نقش حساب خودتان مجاز نیست.
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">واحد سازمانی:</label>
                  <input
                    type="text"
                    value={editingUser.department || ''}
                    onChange={(e) => setEditingUser({ ...editingUser, department: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">ایمیل سازمانی:</label>
                  <input
                    type="email"
                    value={editingUser.email || ''}
                    onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">شماره تماس:</label>
                  <input
                    type="text"
                    value={editingUser.phone || ''}
                    onChange={(e) => setEditingUser({ ...editingUser, phone: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                  />
                </div>
              </div>

              {/* Complex Scope */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <label className="flex items-center gap-2 font-black text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isSelfUser(editingUser)}
                    checked={Boolean(editingUser.allComplexes)}
                    onChange={(e) =>
                      setEditingUser({ ...editingUser, allComplexes: e.target.checked })
                    }
                    className="w-4 h-4 rounded"
                  />
                  <span>دسترسی به همهٔ مجتمع‌ها</span>
                </label>
                {isSelfUser(editingUser) && (
                  <span className="text-[10px] text-amber-700 font-bold block">
                    تغییر دامنهٔ مجتمع‌های حساب خودتان مجاز نیست.
                  </span>
                )}

                {!editingUser.allComplexes && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {complexes.map((c) => {
                      const list = editingUser.complexIds || [];
                      const checked = list.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                            checked
                              ? 'bg-indigo-50 border-indigo-300 text-indigo-900'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={isSelfUser(editingUser)}
                            checked={checked}
                            onChange={() =>
                              toggleComplexSelection(list, c.id, (next) =>
                                setEditingUser((prev) =>
                                  prev ? { ...prev, complexIds: next } : prev
                                )
                              )
                            }
                          />
                          <span className="truncate">{c.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-5 py-2 rounded-xl bg-[#24476B] hover:bg-[#1B365D] text-white font-black shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {submittingAction ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: ADMIN RESET PASSWORD */}
      {/* ========================================================= */}
      {resetPwdUser && canManageUsers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h2 className="text-base font-black text-slate-900 border-b pb-2 flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-amber-500" />
              <span>بازنشانی رمز عبور: {resetPwdUser.username}</span>
            </h2>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              پس از ثبت رمز موقت جدید، تمام نشست‌های فعال این کاربر بسته می‌شوند و کاربر در ورود بعدی ملزم به تعیین رمز اختصاصی جدید خواهد بود.
            </p>
            <form onSubmit={handleResetPasswordSubmit} className="space-y-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">رمز عبور موقت جدید:</label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={resetPwdValue}
                  onChange={(e) => setResetPwdValue(e.target.value)}
                  placeholder="حداقل ۱۰ کاراکتر (حرف + عدد)"
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-bold mb-1">تکرار رمز موقت:</label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={resetPwdConfirm}
                  onChange={(e) => setResetPwdConfirm(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setResetPwdUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer disabled:opacity-50"
                >
                  {submittingAction ? 'در حال ثبت...' : 'ثبت رمز موقت'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: IN-APP CONFIRM ACTIVATE / DEACTIVATE */}
      {/* ========================================================= */}
      {confirmToggleUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 text-slate-900 font-black text-base">
              <AlertTriangle
                className={`w-5 h-5 ${
                  confirmToggleUser.targetActive ? 'text-emerald-600' : 'text-rose-600'
                }`}
              />
              <span>
                {confirmToggleUser.targetActive
                  ? 'تأیید فعال‌سازی حساب کاربری'
                  : 'تأیید غیرفعال‌سازی حساب کاربری'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmToggleUser.targetActive
                ? `آیا از فعال‌سازی مجدد حساب «${confirmToggleUser.user.username}» (${confirmToggleUser.user.fullName}) اطمینان دارید؟`
                : `آیا از غیرفعال‌سازی حساب «${confirmToggleUser.user.username}» (${confirmToggleUser.user.fullName}) اطمینان دارید؟ با این کار تمام نشست‌های فعال کاربر فوراً بسته می‌شوند و تاریخچهٔ ممیزی حفظ خواهد شد.`}
            </p>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                type="button"
                onClick={() => setConfirmToggleUser(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleConfirmToggleActive()}
                className={`px-5 py-2 rounded-xl font-black text-white cursor-pointer disabled:opacity-50 ${
                  confirmToggleUser.targetActive
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {submittingAction
                  ? 'در حال انجام...'
                  : confirmToggleUser.targetActive
                    ? 'بله، فعال شود'
                    : 'بله، غیرفعال شود'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: AUDIT LOG DETAIL */}
      {/* ========================================================= */}
      {selectedAuditRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-2">
              <h2 className="text-sm font-black text-slate-900">
                جزئیات رویداد ممیزی #{toFaDigits(selectedAuditRow.id)}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedAuditRow(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <div>
                <span className="text-slate-500 font-bold block">انجام‌دهنده:</span>
                <span className="font-mono font-bold text-slate-900">
                  {selectedAuditRow.actorUsername || selectedAuditRow.actorRole}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-bold block">نقش:</span>
                <span className="font-mono font-bold text-slate-900">
                  {selectedAuditRow.actorRole}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-bold block">موجودیت:</span>
                <span className="font-mono text-slate-800">
                  {selectedAuditRow.entity} ({selectedAuditRow.entityId})
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-bold block">batch_id:</span>
                <span className="font-mono text-slate-800">{selectedAuditRow.batchId || '—'}</span>
              </div>
            </div>
            {selectedAuditRow.reason && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <span className="font-bold text-slate-600">توضیح: </span>
                <span>{selectedAuditRow.reason}</span>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] font-black text-slate-700 mb-1">مقدار قبلی (before):</div>
                <pre
                  dir="ltr"
                  className="p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[10px] overflow-x-auto max-h-56"
                >
                  {selectedAuditRow.beforeJson
                    ? JSON.stringify(selectedAuditRow.beforeJson, null, 2)
                    : 'null'}
                </pre>
              </div>
              <div>
                <div className="text-[11px] font-black text-slate-700 mb-1">مقدار جدید (after):</div>
                <pre
                  dir="ltr"
                  className="p-3 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[10px] overflow-x-auto max-h-56"
                >
                  {selectedAuditRow.afterJson
                    ? JSON.stringify(selectedAuditRow.afterJson, null, 2)
                    : 'null'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
