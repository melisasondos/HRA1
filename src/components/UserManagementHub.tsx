import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  Eye,
  Key,
  KeyRound,
  Lock,
  Power,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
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
  type ComplexScopingOption,
} from '../services/authService';
import { toFaDigits } from '../utils/persianAndExport';
import { BiTokensSettingsPanel } from './BiTokensSettingsPanel';

interface UserManagementHubProps {
  currentUser: AuthUser | null;
  onRefreshSession?: () => void | Promise<void>;
  deepLink?: UserManagementDeepLink | null;
}

type HubSubTab = 'users' | 'roles' | 'password' | 'audit-log' | 'bi-tokens';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24476B]/30 focus-visible:border-[#24476B]';

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 placeholder:text-slate-400 transition-colors focus:outline-none focus:border-[#24476B] focus:ring-2 focus:ring-[#24476B]/20 disabled:bg-slate-50 disabled:text-slate-500';

const SELECT_CLASS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 transition-colors focus:outline-none focus:border-[#24476B] focus:ring-2 focus:ring-[#24476B]/20 disabled:bg-slate-50 disabled:text-slate-500';

const BTN_PRIMARY = `h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${FOCUS_RING}`;

const BTN_SECONDARY = `h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${FOCUS_RING}`;

const ICON_BTN = `h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-600 hover:text-[#24476B] hover:bg-slate-100 transition-colors cursor-pointer ${FOCUS_RING}`;

// Soft readable access-level styles & icons so color never conveys level meaning alone
const SOFT_LEVEL_STYLE: Record<AccessLevel, string> = {
  0: 'bg-slate-50 text-slate-700 border-slate-200',
  1: 'bg-sky-50 text-sky-900 border-sky-200',
  2: 'bg-amber-50 text-amber-900 border-amber-200',
  3: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  4: 'bg-[#24476B]/10 text-[#1B365D] border-[#24476B]/25',
};

function renderLevelIcon(level: AccessLevel, className = 'w-3.5 h-3.5 shrink-0') {
  switch (level) {
    case 0:
      return <Ban className={className} aria-hidden="true" />;
    case 1:
      return <Eye className={className} aria-hidden="true" />;
    case 2:
      return <Edit3 className={className} aria-hidden="true" />;
    case 3:
      return <ShieldCheck className={className} aria-hidden="true" />;
    case 4:
      return <Settings className={className} aria-hidden="true" />;
  }
}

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
  const [complexes, setComplexes] = useState<ComplexScopingOption[]>([]);
  const [complexesLoading, setComplexesLoading] = useState(false);
  const [complexesError, setComplexesError] = useState<string | null>(null);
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

  const loadComplexOptions = useCallback(async () => {
    if (!canManageUsers) return;
    setComplexesLoading(true);
    setComplexesError(null);
    try {
      const fetchedComplexes = await fetchComplexesForScopingApi();
      setComplexes(fetchedComplexes);
    } catch (err: unknown) {
      setComplexes([]);
      setComplexesError(
        err instanceof Error ? err.message : 'خطا در دریافت فهرست مجتمع‌های فعال.'
      );
    } finally {
      setComplexesLoading(false);
    }
  }, [canManageUsers]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      if (canManageUsers) {
        await loadComplexOptions();
      }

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
  }, [canManageUsers, loadComplexOptions, canViewUsers, canViewRoles, canManageRoles]);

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

  const renderComplexScopePicker = (
    selectedIds: string[],
    onChangeIds: (next: string[]) => void,
    disabled = false
  ) => {
    const selectedSet = new Set(selectedIds);
    const activeSelectedCount = complexes.filter((c) => selectedSet.has(c.id)).length;
    const displayCount = complexes.length > 0 ? activeSelectedCount : selectedIds.length;

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-700 font-medium">
            انتخاب مجتمع‌های مجاز
            {complexes.length > 0 && (
              <span className="mr-2 text-[11px] font-normal text-slate-500 tabular-nums">
                ({toFaDigits(displayCount)} از {toFaDigits(complexes.length)} انتخاب شده)
              </span>
            )}
          </div>
          {complexes.length > 0 && !disabled && (
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onChangeIds(complexes.map((c) => c.id))}
                disabled={complexesLoading || displayCount === complexes.length}
                className="text-[#24476B] hover:underline font-medium disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
              >
                انتخاب همه
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => onChangeIds([])}
                disabled={complexesLoading || selectedIds.length === 0}
                className="text-slate-600 hover:text-rose-700 hover:underline font-medium disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
              >
                پاک کردن
              </button>
            </div>
          )}
        </div>

        {complexesLoading ? (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-600">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#24476B] shrink-0" />
            <span>در حال بارگذاری فهرست مجتمع‌های فعال...</span>
          </div>
        ) : complexesError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{complexesError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadComplexOptions()}
              className="px-2.5 py-1 rounded-md bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              تلاش دوباره
            </button>
          </div>
        ) : complexes.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <span>هیچ مجتمع فعالی برای انتخاب دریافت نشد.</span>
            <button
              type="button"
              onClick={() => void loadComplexOptions()}
              className="px-2.5 py-1 rounded-md bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              تلاش دوباره
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {complexes.map((c) => {
              const checked = selectedSet.has(c.id);
              return (
                <label
                  key={c.id}
                  className={`flex items-center justify-between gap-2 min-h-[42px] px-3 py-2 rounded-lg border text-xs transition-colors ${
                    disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                  } ${
                    checked
                      ? 'bg-[#24476B]/5 border-[#24476B]/45 text-[#1B365D] font-medium'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={checked}
                      onChange={() => toggleComplexSelection(selectedIds, c.id, onChangeIds)}
                      className="w-4 h-4 rounded accent-[#24476B] shrink-0"
                    />
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span
                    dir="ltr"
                    className="text-[10px] font-mono text-slate-400 shrink-0"
                  >
                    {c.code || c.id}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {!disabled && !complexesLoading && !complexesError && complexes.length > 0 && displayCount === 0 && (
          <p className="text-[11px] text-amber-800 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>برای ذخیرهٔ کاربر محدود، انتخاب حداقل یک مجتمع الزامی است.</span>
          </p>
        )}
      </div>
    );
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

  const tabs: Array<{
    key: HubSubTab;
    label: string;
    count?: number;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    {
      key: 'users',
      label: 'کاربران',
      count: usersList.length,
      icon: <Users className="w-4 h-4 shrink-0" aria-hidden="true" />,
      visible: canViewUsers,
    },
    {
      key: 'roles',
      label: 'نقش‌ها و ماتریس دسترسی',
      count: rolesList.length,
      icon: <Sliders className="w-4 h-4 shrink-0" aria-hidden="true" />,
      visible: canViewRoles,
    },
    {
      key: 'password',
      label: 'پروفایل من و تغییر رمز',
      icon: <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />,
      visible: true,
    },
    {
      key: 'audit-log',
      label: 'گزارش فعالیت کاربران',
      icon: <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />,
      visible: canViewAuditLog,
    },
    {
      key: 'bi-tokens',
      label: 'توکن‌های اتصال Power BI',
      icon: <Database className="w-4 h-4 shrink-0" aria-hidden="true" />,
      visible: canManageBiTokens,
    },
  ];

  const visibleTabs = tabs.filter((t) => t.visible);

  return (
    <div dir="rtl" className="space-y-5 animate-fadeIn pb-12 text-right text-slate-800 min-w-0">
      {/* Simple Light Page Header */}
      <header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-[21px] font-semibold text-slate-800 tracking-tight">
            مدیریت کاربران
          </h1>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" aria-hidden="true" />
            <span>پایگاه داده محلی</span>
          </span>
        </div>
        <p className="text-sm text-slate-600">
          کاربران، نقش‌ها، مجوزها و گزارش فعالیت
        </p>
      </header>

      {/* Clean Underline Sub-Tab Bar */}
      <div className="border-b border-slate-200 -mx-1 px-1">
        <nav
          role="tablist"
          aria-label="بخش‌های مدیریت کاربران"
          className="flex items-center gap-5 sm:gap-6 overflow-x-auto"
        >
          {visibleTabs.map((tab) => {
            const isActive = activeSubTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveSubTab(tab.key)}
                className={`min-h-[44px] inline-flex items-center gap-2 px-1 py-2.5 -mb-px border-b-2 text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24476B]/30 focus-visible:ring-offset-1 rounded-t-md ${
                  isActive
                    ? 'border-[#24476B] text-[#24476B] font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-800 hover:border-slate-300 font-medium'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`text-[11px] tabular-nums ${
                      isActive ? 'text-[#24476B]/80' : 'text-slate-500'
                    }`}
                  >
                    ({toFaDigits(tab.count)})
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Inline Status Banner */}
      {banner && (
        <div
          role="status"
          className={`px-4 py-3 rounded-lg border flex items-center justify-between gap-3 text-xs font-medium ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className={`h-10 w-10 -my-1.5 -ml-2 inline-flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-black/5 cursor-pointer shrink-0 ${FOCUS_RING}`}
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
        <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="جستجوی کاربران"
                placeholder="جستجو بر اساس نام کاربری، نام کامل یا واحد..."
                className={`${INPUT_CLASS} pr-9 pl-3`}
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {canManageUsers && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAddUserOpen(true);
                    if (complexes.length === 0 || complexesError) {
                      void loadComplexOptions();
                    }
                  }}
                  className={`${BTN_PRIMARY} flex-1 sm:flex-initial`}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>تعریف کاربر جدید</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void loadData()}
                disabled={isLoading}
                className={`${BTN_SECONDARY} w-10 px-0`}
                title="بارگذاری مجدد"
                aria-label="بارگذاری مجدد"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[760px] text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-700 font-medium border-y border-slate-200">
                  <th className="py-2.5 px-3">نام کاربری</th>
                  <th className="py-2.5 px-3">نام و نام خانوادگی</th>
                  <th className="py-2.5 px-3">نقش سازمانی</th>
                  <th className="py-2.5 px-3">دامنهٔ مجتمع‌ها</th>
                  <th className="py-2.5 px-3">آخرین ورود</th>
                  <th className="py-2.5 px-3 text-center">وضعیت</th>
                  <th className="py-2.5 px-3 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-600">
                      هیچ کاربری با این جستجو یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((user) => {
                    const roleObj = rolesList.find((r) => r.key === user.roleKey);
                    const self = isSelfUser(user);

                    return (
                      <tr key={user.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span dir="ltr" className="font-mono font-medium text-slate-800 inline-block">
                              {user.username}
                            </span>
                            {self && (
                              <span className="text-[11px] bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded-md">
                                شما
                              </span>
                            )}
                            {user.isDevAccount && (
                              <span className="text-[11px] bg-rose-50 text-rose-800 border border-rose-200 px-1.5 py-0.5 rounded-md">
                                توسعه
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-800">{user.fullName}</div>
                          <div className="text-[11px] text-slate-600">{user.department || '—'}</div>
                        </td>
                        <td className="py-3 px-3 text-slate-700">
                          {roleObj?.title || user.roleTitle || user.roleKey}
                        </td>
                        <td className="py-3 px-3">
                          {user.allComplexes ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md border bg-[#24476B]/5 text-[#1B365D] border-[#24476B]/20 text-[11px] font-medium whitespace-nowrap">
                              همهٔ مجتمع‌ها
                            </span>
                          ) : (user.complexIds || []).length > 0 ? (
                            (() => {
                              const allNames = (user.complexIds || []).map(
                                (cid) => complexNameMap.get(cid) || cid
                              );
                              const visibleNames = allNames.slice(0, 3);
                              const extraCount = allNames.length - visibleNames.length;
                              return (
                                <div
                                  className="flex flex-wrap items-center gap-1 max-w-[260px]"
                                  title={allNames.join('، ')}
                                >
                                  {visibleNames.map((name, idx) => (
                                    <span
                                      key={`${user.id}-cmp-${idx}`}
                                      className="inline-flex items-center px-1.5 py-0.5 rounded-md border bg-slate-50 text-slate-700 border-slate-200 text-[11px] whitespace-nowrap"
                                    >
                                      {name}
                                    </span>
                                  ))}
                                  {extraCount > 0 && (
                                    <span
                                      title={allNames.join('، ')}
                                      className="inline-flex items-center px-1.5 py-0.5 rounded-md border bg-slate-100 text-slate-600 border-slate-300 text-[11px] font-medium tabular-nums whitespace-nowrap"
                                    >
                                      +{toFaDigits(extraCount)}
                                    </span>
                                  )}
                                </div>
                              );
                            })()
                          ) : (
                            <span className="text-rose-700 font-medium text-[11px]">بدون مجتمع</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                          {formatJalaliDateTime(user.lastLoginAt)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="inline-flex flex-wrap items-center justify-center gap-1">
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-md border whitespace-nowrap ${
                                user.isActive
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {user.isActive ? 'فعال' : 'غیرفعال'}
                            </span>
                            {user.isLocked && (
                              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md border bg-rose-50 text-rose-800 border-rose-200 whitespace-nowrap">
                                قفل موقت
                              </span>
                            )}
                            {user.mustChangePassword && (
                              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md border bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
                                الزام تغییر رمز
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          {canManageUsers ? (
                            <div className="inline-flex items-center justify-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUser({
                                    ...user,
                                    complexIds: [...(user.complexIds || [])],
                                  });
                                  if (complexes.length === 0 || complexesError) {
                                    void loadComplexOptions();
                                  }
                                }}
                                className={ICON_BTN}
                                title="ویرایش مشخصات، نقش و دامنه مجتمع‌ها"
                                aria-label={`ویرایش کاربر ${user.username}`}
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
                                className={ICON_BTN}
                                title="بازنشانی رمز عبور (الزام تغییر در ورود بعدی)"
                                aria-label={`بازنشانی رمز عبور ${user.username}`}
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
                                    className={`${ICON_BTN} hover:text-rose-700 hover:bg-rose-50`}
                                    title="غیرفعال‌سازی حساب"
                                    aria-label={`غیرفعال‌سازی حساب ${user.username}`}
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
                                  className={`${ICON_BTN} hover:text-emerald-700 hover:bg-emerald-50`}
                                  title="فعال‌سازی مجدد حساب"
                                  aria-label={`فعال‌سازی حساب ${user.username}`}
                                >
                                  <UserCheck className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-600">فقط مشاهده</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-slate-600 pt-2 border-t border-slate-100 leading-relaxed">
            حذف فیزیکی کاربران مجاز نیست؛ برای حفظ تاریخچهٔ ممیزی، حساب‌ها فقط غیرفعال می‌شوند و تمام نشست‌های فعال کاربر فوراً بسته می‌شوند.
          </p>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: ROLES & 11x5 PERMISSION MATRIX + SESSION TIMEOUT */}
      {/* ========================================================= */}
      {canViewRoles && activeSubTab === 'roles' && (
        <div className="space-y-4 sm:space-y-5 min-w-0">
          {/* Session Idle Timeout Card */}
          {canManageRoles && (
            <form
              onSubmit={handleSaveIdleTimeout}
              className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
            >
              <div className="space-y-1">
                <h2 className="text-[15px] font-semibold text-slate-800 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>مهلت بی‌فعالیتی نشست کاربری</span>
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  پس از این مدت عدم فعالیت، نشست کاربر به‌طور خودکار در سرور منقضی می‌شود (۵ تا ۴۸۰ دقیقه).
                </p>
              </div>
              <div className="flex items-end gap-2 shrink-0">
                <div>
                  <label htmlFor="idle-timeout-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                    مدت (دقیقه)
                  </label>
                  <input
                    id="idle-timeout-input"
                    type="number"
                    min={5}
                    max={480}
                    required
                    dir="ltr"
                    value={idleTimeoutInput}
                    onChange={(e) => setIdleTimeoutInput(e.target.value)}
                    className={`${INPUT_CLASS} w-28 text-center font-mono tabular-nums`}
                  />
                </div>
                <button type="submit" disabled={savingTimeout} className={BTN_PRIMARY}>
                  <Save className="w-4 h-4" />
                  <span>{savingTimeout ? 'در حال ذخیره...' : 'ذخیره'}</span>
                </button>
              </div>
            </form>
          )}

          {/* 11x5 Matrix Table */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <h2 className="text-[15px] font-semibold text-slate-800">
                  ماتریس سطوح دسترسی نقش‌ها و ماژول‌ها
                </h2>
                <p className="text-xs text-slate-600">
                  تمام تغییرات در <span dir="ltr" className="font-mono inline-block">audit_log</span> ثبت می‌شوند.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ACCESS_LEVELS.map((lvl) => (
                  <span
                    key={lvl.level}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${SOFT_LEVEL_STYLE[lvl.level]}`}
                  >
                    {renderLevelIcon(lvl.level, 'w-3 h-3 shrink-0')}
                    <span>
                      {toFaDigits(lvl.level)}: {lvl.labelFa}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
              <table className="w-full min-w-[980px] text-right border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-700 font-medium border-y border-slate-200">
                    <th className="py-2.5 px-3 sticky right-0 bg-slate-50 z-10 min-w-[175px] border-l border-slate-200">
                      نقش سازمانی
                    </th>
                    {MODULE_DEFINITIONS.map((m) => (
                      <th
                        key={m.key}
                        className="py-2.5 px-2 text-center min-w-[100px] font-medium"
                        title={m.descriptionFa}
                      >
                        <div className="text-slate-800 whitespace-nowrap">{m.titleFa}</div>
                        <div dir="ltr" className="text-[10px] font-mono text-slate-500 font-normal mt-0.5">
                          {m.key}
                        </div>
                      </th>
                    ))}
                    {canManageRoles && (
                      <th className="py-2.5 px-3 text-center min-w-[88px]">عملیات</th>
                    )}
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
                      <tr key={role.key} className="group hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-3 sticky right-0 bg-white group-hover:bg-slate-50 z-10 border-l border-slate-200 transition-colors">
                          <div className="font-medium text-slate-800">{role.title}</div>
                          <div dir="ltr" className="text-[11px] font-mono text-slate-500 text-right mt-0.5">
                            {role.key}
                          </div>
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
                                  aria-label={`دسترسی ${role.title} به ${m.titleFa}`}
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
                                  className={`w-full h-10 px-1.5 rounded-lg border text-[11px] font-medium text-center cursor-pointer transition-colors ${SOFT_LEVEL_STYLE[currentVal]} ${FOCUS_RING}`}
                                >
                                  {ACCESS_LEVELS.map((lvl) => (
                                    <option key={lvl.level} value={lvl.level} className="bg-white text-slate-800">
                                      {toFaDigits(lvl.level)} - {lvl.shortLabelFa}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span
                                  className={`inline-flex items-center justify-center gap-1 w-full h-10 px-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap ${SOFT_LEVEL_STYLE[currentVal]}`}
                                >
                                  {renderLevelIcon(currentVal, 'w-3 h-3 shrink-0')}
                                  <span>
                                    {toFaDigits(currentVal)} - {def.shortLabelFa}
                                  </span>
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
                              className={isDirty ? BTN_PRIMARY : BTN_SECONDARY}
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
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-start">
          {/* Current Account Info Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="border-b border-slate-100 pb-3.5 space-y-1">
              <h2 className="text-[15px] font-semibold text-slate-800 flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-500 shrink-0" />
                <span>مشخصات حساب جاری</span>
              </h2>
              <p className="text-xs text-slate-600">
                اطلاعات نقش و دامنهٔ مجتمع‌های فعال برای نشست شما
              </p>
            </div>
            <dl className="divide-y divide-slate-100 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-3">
                <dt className="text-slate-600">نام و نام خانوادگی</dt>
                <dd className="font-medium text-slate-800">{currentUser?.fullName || '—'}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-3">
                <dt className="text-slate-600">نام کاربری</dt>
                <dd>
                  <span dir="ltr" className="inline-block font-mono font-medium text-slate-800 text-left">
                    {currentUser?.username || '—'}
                  </span>
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-3">
                <dt className="text-slate-600">نقش سازمانی</dt>
                <dd className="font-medium text-slate-800">{currentUser?.roleTitle || '—'}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-3">
                <dt className="text-slate-600 shrink-0">دامنهٔ مجتمع‌ها</dt>
                <dd className="font-medium text-slate-800 sm:text-left">
                  {currentUser?.allComplexes
                    ? 'همهٔ مجتمع‌ها'
                    : (currentUser?.complexIds || [])
                        .map((id) => complexNameMap.get(id) || id)
                        .join('، ') || 'تخصیص نیافته'}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-3">
                <dt className="text-slate-600">مهلت بی‌فعالیتی نشست</dt>
                <dd className="font-medium text-slate-800 tabular-nums">
                  {toFaDigits(currentUser?.idleTimeoutMinutes ?? 30)} دقیقه
                </dd>
              </div>
            </dl>
          </div>

          {/* Change Password Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="border-b border-slate-100 pb-3.5 space-y-1">
              <h2 className="text-[15px] font-semibold text-slate-800 flex items-center gap-2">
                <Key className="w-4 h-4 text-slate-500 shrink-0" />
                <span>تغییر کلمه عبور</span>
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                رمز عبور جدید با <span dir="ltr" className="font-mono">scrypt</span> و نمک تصادفی اختصاصی هش شده و در پایگاه داده محلی ذخیره می‌شود. سایر نشست‌های فعال شما بسته می‌شوند.
              </p>
            </div>

            {passwordMsg && (
              <div
                role="status"
                className={`p-3 rounded-lg border flex items-center gap-2 text-xs font-medium ${
                  passwordMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {passwordMsg.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                )}
                <span>{passwordMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleChangePasswordSubmit} className="space-y-4">
              <div>
                <label htmlFor="own-current-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  کلمه عبور فعلی
                </label>
                <input
                  id="own-current-password"
                  type="password"
                  required
                  dir="ltr"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="کلمه عبور فعلی خود را وارد کنید"
                  className={`${INPUT_CLASS} font-mono text-left`}
                />
              </div>

              <div>
                <label htmlFor="own-new-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  کلمه عبور جدید
                </label>
                <input
                  id="own-new-password"
                  type="password"
                  required
                  minLength={10}
                  dir="ltr"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="حداقل ۱۰ کاراکتر شامل حرف و عدد"
                  className={`${INPUT_CLASS} font-mono text-left`}
                />
              </div>

              <div>
                <label htmlFor="own-confirm-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  تکرار کلمه عبور جدید
                </label>
                <input
                  id="own-confirm-password"
                  type="password"
                  required
                  minLength={10}
                  dir="ltr"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="کلمه عبور جدید را دوباره وارد کنید"
                  className={`${INPUT_CLASS} font-mono text-left`}
                />
              </div>

              <div className="pt-1">
                <button type="submit" className={`${BTN_PRIMARY} w-full sm:w-auto px-6`}>
                  ذخیره کلمه عبور جدید
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 4: USER ACTIVITY LOG (audit_log) */}
      {/* ========================================================= */}
      {canViewAuditLog && activeSubTab === 'audit-log' && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <h2 className="text-[15px] font-semibold text-slate-800">
                گزارش فعالیت کاربران (<span dir="ltr" className="font-mono">audit_log</span>)
              </h2>
              <p className="text-xs text-slate-600 tabular-nums">
                رویدادهای ورود، خروج، قفل حساب، تغییر رمز، نقش و تغییرات داده‌ها — مجموع: {toFaDigits(auditTotal)} رکورد
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAuditLogs(0)}
              disabled={auditLoading}
              className={`${BTN_SECONDARY} self-start sm:self-auto`}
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
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-lg border border-slate-200"
          >
            <div>
              <label htmlFor="audit-search" className="block text-[11px] font-medium text-slate-700 mb-1">
                جستجو
              </label>
              <input
                id="audit-search"
                type="text"
                value={auditFilters.search}
                onChange={(e) => setAuditFilters((p) => ({ ...p, search: e.target.value }))}
                placeholder="جستجو در کل رویدادها..."
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="audit-actor" className="block text-[11px] font-medium text-slate-700 mb-1">
                نام کاربری انجام‌دهنده
              </label>
              <input
                id="audit-actor"
                type="text"
                dir="ltr"
                value={auditFilters.actor}
                onChange={(e) => setAuditFilters((p) => ({ ...p, actor: e.target.value }))}
                placeholder="username"
                className={`${INPUT_CLASS} font-mono text-left`}
              />
            </div>
            <div>
              <label htmlFor="audit-role" className="block text-[11px] font-medium text-slate-700 mb-1">
                نقش
              </label>
              <select
                id="audit-role"
                value={auditFilters.role}
                onChange={(e) => setAuditFilters((p) => ({ ...p, role: e.target.value }))}
                className={SELECT_CLASS}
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
            </div>
            <div>
              <label htmlFor="audit-action" className="block text-[11px] font-medium text-slate-700 mb-1">
                نوع رویداد
              </label>
              <input
                id="audit-action"
                type="text"
                dir="ltr"
                value={auditFilters.action}
                onChange={(e) => setAuditFilters((p) => ({ ...p, action: e.target.value }))}
                placeholder="login_failed"
                className={`${INPUT_CLASS} font-mono text-left`}
              />
            </div>
            <div>
              <label htmlFor="audit-entity" className="block text-[11px] font-medium text-slate-700 mb-1">
                جدول / موجودیت
              </label>
              <input
                id="audit-entity"
                type="text"
                dir="ltr"
                value={auditFilters.entity}
                onChange={(e) => setAuditFilters((p) => ({ ...p, entity: e.target.value }))}
                placeholder="users"
                className={`${INPUT_CLASS} font-mono text-left`}
              />
            </div>
            <div>
              <label htmlFor="audit-from" className="block text-[11px] font-medium text-slate-700 mb-1">
                از تاریخ
              </label>
              <input
                id="audit-from"
                type="date"
                dir="ltr"
                value={auditFilters.dateFrom}
                onChange={(e) => setAuditFilters((p) => ({ ...p, dateFrom: e.target.value }))}
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="audit-to" className="block text-[11px] font-medium text-slate-700 mb-1">
                تا تاریخ
              </label>
              <input
                id="audit-to"
                type="date"
                dir="ltr"
                value={auditFilters.dateTo}
                onChange={(e) => setAuditFilters((p) => ({ ...p, dateTo: e.target.value }))}
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className={`${BTN_PRIMARY} flex-1`}>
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
                className={BTN_SECONDARY}
              >
                پاک
              </button>
            </div>
          </form>

          {/* Logs Table */}
          <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[780px] text-right border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-700 font-medium border-y border-slate-200">
                  <th className="py-2.5 px-3">زمان</th>
                  <th className="py-2.5 px-3">کاربر / نقش</th>
                  <th className="py-2.5 px-3">رویداد</th>
                  <th className="py-2.5 px-3">موجودیت / شناسه</th>
                  <th className="py-2.5 px-3">توضیح</th>
                  <th className="py-2.5 px-3 text-center">جزئیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-600">
                      رویدادی با این فیلترها یافت نشد.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                        {formatJalaliDateTime(row.createdAt)}
                      </td>
                      <td className="py-3 px-3">
                        <div dir="ltr" className="font-mono font-medium text-slate-800 text-right">
                          {row.actorUsername || row.actorRole || 'system'}
                        </div>
                        <div className="text-[11px] text-slate-600">{row.actorRole}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span dir="ltr" className="font-mono text-[#24476B] font-medium inline-block">
                          {row.action}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700">
                        <div dir="ltr" className="text-right">{row.entity}</div>
                        <div dir="ltr" className="text-[11px] text-slate-500 text-right">{row.entityId}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 max-w-[240px] truncate" title={row.reason || ''}>
                        {row.reason || '—'}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedAuditRow(row)}
                          className={ICON_BTN}
                          title="مشاهده جزئیات"
                          aria-label={`مشاهده جزئیات رویداد ${row.id}`}
                        >
                          <Eye className="w-4 h-4" />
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
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
              <span className="text-slate-600 tabular-nums">
                نمایش {toFaDigits(auditOffset + 1)} تا{' '}
                {toFaDigits(Math.min(auditOffset + AUDIT_PAGE_SIZE, auditTotal))} از{' '}
                {toFaDigits(auditTotal)}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={auditOffset === 0 || auditLoading}
                  onClick={() => void loadAuditLogs(Math.max(0, auditOffset - AUDIT_PAGE_SIZE))}
                  className={BTN_SECONDARY}
                >
                  قبلی
                </button>
                <button
                  type="button"
                  disabled={auditOffset + AUDIT_PAGE_SIZE >= auditTotal || auditLoading}
                  onClick={() => void loadAuditLogs(auditOffset + AUDIT_PAGE_SIZE)}
                  className={BTN_SECONDARY}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="bg-white rounded-xl max-w-xl w-full p-5 sm:p-6 shadow-lg border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-[15px] font-semibold text-slate-800 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-slate-500 shrink-0" />
                <span>تعریف کاربر جدید</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsAddUserOpen(false)}
                className={`${ICON_BTN} -ml-2`}
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUserSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="add-username" className="block text-xs font-medium text-slate-700 mb-1.5">
                    نام کاربری (انگلیسی)
                  </label>
                  <input
                    id="add-username"
                    type="text"
                    required
                    dir="ltr"
                    value={newUser.username}
                    onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                    placeholder="m.hashemi"
                    className={`${INPUT_CLASS} font-mono text-left`}
                  />
                </div>
                <div>
                  <label htmlFor="add-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                    رمز موقت (حداقل ۱۰ کاراکتر)
                  </label>
                  <input
                    id="add-password"
                    type="password"
                    required
                    minLength={10}
                    dir="ltr"
                    autoComplete="new-password"
                    value={newUser.password}
                    onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                    placeholder="حرف و عدد"
                    className={`${INPUT_CLASS} font-mono text-left`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="add-fullname" className="block text-xs font-medium text-slate-700 mb-1.5">
                  نام و نام خانوادگی
                </label>
                <input
                  id="add-fullname"
                  type="text"
                  required
                  value={newUser.fullName}
                  onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="add-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                    نقش سازمانی
                  </label>
                  <select
                    id="add-role"
                    value={newUser.roleKey}
                    onChange={(e) => {
                      const nextRole = e.target.value;
                      setNewUser((prev) => ({
                        ...prev,
                        roleKey: nextRole,
                        allComplexes: nextRole === 'admin' || nextRole === 'hse_manager',
                      }));
                    }}
                    className={SELECT_CLASS}
                  >
                    {rolesList.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="add-dept" className="block text-xs font-medium text-slate-700 mb-1.5">
                    واحد سازمانی
                  </label>
                  <input
                    id="add-dept"
                    type="text"
                    value={newUser.department}
                    onChange={(e) => setNewUser({ ...newUser, department: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="add-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                    ایمیل سازمانی
                  </label>
                  <input
                    id="add-email"
                    type="email"
                    dir="ltr"
                    value={newUser.email}
                    onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    placeholder="name@example.local"
                    className={`${INPUT_CLASS} font-mono text-left`}
                  />
                </div>
                <div>
                  <label htmlFor="add-phone" className="block text-xs font-medium text-slate-700 mb-1.5">
                    شماره تماس
                  </label>
                  <input
                    id="add-phone"
                    type="text"
                    dir="ltr"
                    value={newUser.phone}
                    onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                    className={`${INPUT_CLASS} font-mono text-left`}
                  />
                </div>
              </div>

              {/* Complex Scope Multi-Select */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer min-h-[24px]">
                  <input
                    type="checkbox"
                    checked={newUser.allComplexes}
                    onChange={(e) =>
                      setNewUser({ ...newUser, allComplexes: e.target.checked })
                    }
                    className="w-4 h-4 rounded accent-[#24476B]"
                  />
                  <span>دسترسی به همهٔ مجتمع‌ها</span>
                </label>

                {!newUser.allComplexes &&
                  renderComplexScopePicker(newUser.complexIds, (next) =>
                    setNewUser((prev) => ({ ...prev, complexIds: next }))
                  )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddUserOpen(false)}
                  className={BTN_SECONDARY}
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={
                    submittingAction ||
                    (!newUser.allComplexes && newUser.complexIds.length === 0)
                  }
                  className={BTN_PRIMARY}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="bg-white rounded-xl max-w-xl w-full p-5 sm:p-6 shadow-lg border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-[15px] font-semibold text-slate-800 flex items-center gap-2 min-w-0">
                <Edit3 className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="truncate">
                  ویرایش کاربر:{' '}
                  <span dir="ltr" className="font-mono inline-block">{editingUser.username}</span>
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className={`${ICON_BTN} -ml-2 shrink-0`}
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateUserSubmit} className="space-y-4">
              <div>
                <label htmlFor="edit-fullname" className="block text-xs font-medium text-slate-700 mb-1.5">
                  نام و نام خانوادگی
                </label>
                <input
                  id="edit-fullname"
                  type="text"
                  required
                  value={editingUser.fullName}
                  onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                    نقش سازمانی
                  </label>
                  <select
                    id="edit-role"
                    disabled={isSelfUser(editingUser)}
                    value={editingUser.roleKey}
                    onChange={(e) => setEditingUser({ ...editingUser, roleKey: e.target.value })}
                    className={SELECT_CLASS}
                  >
                    {rolesList.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                  {isSelfUser(editingUser) && (
                    <span className="text-[11px] text-amber-800 block mt-1">
                      تغییر نقش حساب خودتان مجاز نیست.
                    </span>
                  )}
                </div>

                <div>
                  <label htmlFor="edit-dept" className="block text-xs font-medium text-slate-700 mb-1.5">
                    واحد سازمانی
                  </label>
                  <input
                    id="edit-dept"
                    type="text"
                    value={editingUser.department || ''}
                    onChange={(e) => setEditingUser({ ...editingUser, department: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                    ایمیل سازمانی
                  </label>
                  <input
                    id="edit-email"
                    type="email"
                    dir="ltr"
                    value={editingUser.email || ''}
                    onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                    className={`${INPUT_CLASS} font-mono text-left`}
                  />
                </div>
                <div>
                  <label htmlFor="edit-phone" className="block text-xs font-medium text-slate-700 mb-1.5">
                    شماره تماس
                  </label>
                  <input
                    id="edit-phone"
                    type="text"
                    dir="ltr"
                    value={editingUser.phone || ''}
                    onChange={(e) => setEditingUser({ ...editingUser, phone: e.target.value })}
                    className={`${INPUT_CLASS} font-mono text-left`}
                  />
                </div>
              </div>

              {/* Complex Scope */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer min-h-[24px]">
                  <input
                    type="checkbox"
                    disabled={isSelfUser(editingUser)}
                    checked={Boolean(editingUser.allComplexes)}
                    onChange={(e) =>
                      setEditingUser({ ...editingUser, allComplexes: e.target.checked })
                    }
                    className="w-4 h-4 rounded accent-[#24476B]"
                  />
                  <span>دسترسی به همهٔ مجتمع‌ها</span>
                </label>
                {isSelfUser(editingUser) && (
                  <span className="text-[11px] text-amber-800 block">
                    تغییر دامنهٔ مجتمع‌های حساب خودتان مجاز نیست.
                  </span>
                )}

                {!editingUser.allComplexes &&
                  renderComplexScopePicker(
                    editingUser.complexIds || [],
                    (next) =>
                      setEditingUser((prev) => (prev ? { ...prev, complexIds: next } : prev)),
                    isSelfUser(editingUser)
                  )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className={BTN_SECONDARY}
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={
                    submittingAction ||
                    (!isSelfUser(editingUser) &&
                      !editingUser.allComplexes &&
                      (editingUser.complexIds || []).length === 0)
                  }
                  className={BTN_PRIMARY}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="bg-white rounded-xl max-w-md w-full p-5 sm:p-6 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-[15px] font-semibold text-slate-800 flex items-center gap-2 min-w-0">
                <KeyRound className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="truncate">
                  بازنشانی رمز:{' '}
                  <span dir="ltr" className="font-mono inline-block">{resetPwdUser.username}</span>
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setResetPwdUser(null)}
                className={`${ICON_BTN} -ml-2 shrink-0`}
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              پس از ثبت رمز موقت جدید، تمام نشست‌های فعال این کاربر بسته می‌شوند و کاربر در ورود بعدی ملزم به تعیین رمز اختصاصی جدید خواهد بود.
            </p>
            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              <div>
                <label htmlFor="reset-temp-pwd" className="block text-xs font-medium text-slate-700 mb-1.5">
                  رمز عبور موقت جدید
                </label>
                <input
                  id="reset-temp-pwd"
                  type="password"
                  required
                  minLength={10}
                  dir="ltr"
                  autoComplete="new-password"
                  value={resetPwdValue}
                  onChange={(e) => setResetPwdValue(e.target.value)}
                  placeholder="حداقل ۱۰ کاراکتر (حرف + عدد)"
                  className={`${INPUT_CLASS} font-mono text-left`}
                />
              </div>
              <div>
                <label htmlFor="reset-temp-pwd-confirm" className="block text-xs font-medium text-slate-700 mb-1.5">
                  تکرار رمز موقت
                </label>
                <input
                  id="reset-temp-pwd-confirm"
                  type="password"
                  required
                  minLength={10}
                  dir="ltr"
                  autoComplete="new-password"
                  value={resetPwdConfirm}
                  onChange={(e) => setResetPwdConfirm(e.target.value)}
                  className={`${INPUT_CLASS} font-mono text-left`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setResetPwdUser(null)}
                  className={BTN_SECONDARY}
                >
                  انصراف
                </button>
                <button type="submit" disabled={submittingAction} className={BTN_PRIMARY}>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="bg-white rounded-xl max-w-md w-full p-5 sm:p-6 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 text-slate-800 font-semibold text-[15px]">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  confirmToggleUser.targetActive ? 'text-emerald-700' : 'text-rose-700'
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
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmToggleUser(null)}
                className={BTN_SECONDARY}
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleConfirmToggleActive()}
                className={`h-10 inline-flex items-center justify-center px-4 rounded-lg text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-50 ${FOCUS_RING} ${
                  confirmToggleUser.targetActive
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-rose-700 hover:bg-rose-800'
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45">
          <div className="bg-white rounded-xl max-w-2xl w-full p-5 sm:p-6 shadow-lg border border-slate-200 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-[15px] font-semibold text-slate-800 tabular-nums">
                جزئیات رویداد ممیزی #{toFaDigits(selectedAuditRow.id)}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedAuditRow(null)}
                className={`${ICON_BTN} -ml-2`}
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-600 mb-0.5">انجام‌دهنده</dt>
                <dd dir="ltr" className="font-mono font-medium text-slate-800 text-right">
                  {selectedAuditRow.actorUsername || selectedAuditRow.actorRole}
                </dd>
              </div>
              <div>
                <dt className="text-slate-600 mb-0.5">نقش</dt>
                <dd dir="ltr" className="font-mono font-medium text-slate-800 text-right">
                  {selectedAuditRow.actorRole}
                </dd>
              </div>
              <div>
                <dt className="text-slate-600 mb-0.5">موجودیت</dt>
                <dd dir="ltr" className="font-mono text-slate-800 text-right">
                  {selectedAuditRow.entity} ({selectedAuditRow.entityId})
                </dd>
              </div>
              <div>
                <dt className="text-slate-600 mb-0.5">batch_id</dt>
                <dd dir="ltr" className="font-mono text-slate-800 text-right break-all">
                  {selectedAuditRow.batchId || '—'}
                </dd>
              </div>
            </dl>
            {selectedAuditRow.reason && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                <span className="font-medium text-slate-800">توضیح: </span>
                <span>{selectedAuditRow.reason}</span>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-700 mb-1.5">
                  مقدار قبلی (<span dir="ltr" className="font-mono">before</span>)
                </div>
                <pre
                  dir="ltr"
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono text-[11px] overflow-x-auto max-h-56 text-left"
                >
                  {selectedAuditRow.beforeJson
                    ? JSON.stringify(selectedAuditRow.beforeJson, null, 2)
                    : 'null'}
                </pre>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-700 mb-1.5">
                  مقدار جدید (<span dir="ltr" className="font-mono">after</span>)
                </div>
                <pre
                  dir="ltr"
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono text-[11px] overflow-x-auto max-h-56 text-left"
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
