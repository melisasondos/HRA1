import React, { useState, useEffect } from 'react';
import { 
  Users, 
  Shield, 
  Key, 
  Plus, 
  Edit3, 
  Trash2, 
  CheckCircle2, 
  Lock, 
  RefreshCw, 
  UserPlus, 
  Sliders, 
  CheckSquare, 
  Square,
  AlertCircle,
  Search,
  Eye,
  EyeOff,
  Database
} from 'lucide-react';
import { RoleDefinition, UserAccount, AuthUser, UserManagementDeepLink } from '../types';
import { BiTokensSettingsPanel } from './BiTokensSettingsPanel';
import { 
  fetchRolesApi, 
  createRoleApi, 
  updateRoleApi, 
  deleteRoleApi, 
  fetchUsersApi, 
  createUserApi, 
  updateUserApi, 
  deleteUserApi,
  changePasswordApi,
  apiFetch
} from '../services/authService';

interface UserManagementHubProps {
  currentUser: AuthUser | null;
  onRefreshSession?: () => void;
  deepLink?: UserManagementDeepLink | null;
}

export const UserManagementHub: React.FC<UserManagementHubProps> = ({ currentUser, onRefreshSession, deepLink }) => {
  const isAdminUser = Boolean(currentUser?.isAdmin);
  const [activeSubTab, setActiveSubTab] = useState<'users' | 'roles' | 'password' | 'bi-tokens'>(
    currentUser?.isAdmin ? 'users' : 'password'
  );

  // State for Roles & Users from PostgreSQL
  const [rolesList, setRolesList] = useState<RoleDefinition[]>([]);
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [sectionsList, setSectionsList] = useState<{ id: string; title: string; desc: string }[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Modals & Forms State
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [isEditUserOpen, setIsEditUserOpen] = useState(false);
  const [isAddRoleOpen, setIsAddRoleOpen] = useState(false);
  const [isEditRoleOpen, setIsEditRoleOpen] = useState(false);

  // New User Form
  const [newUser, setNewUser] = useState({
    username: '',
    password: '',
    fullName: '',
    department: 'اداره بهداشت و ایمنی (HSE)',
    email: '',
    phone: '',
    roleKey: 'occupational_hygienist'
  });

  // Edit User Form
  const [editingUser, setEditingUser] = useState<any>(null);

  // Role Form
  const [roleForm, setRoleForm] = useState<{
    key: string;
    title: string;
    description: string;
    allowedTabs: string[];
    permissions: string[];
  }>({
    key: '',
    title: '',
    description: '',
    allowedTabs: ['dashboard'],
    permissions: ['view_dashboard']
  });

  // Change Password Form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Load Data from PostgreSQL (roles & users endpoints are admin-only)
  const loadData = async () => {
    setIsLoading(true);
    try {
      if (isAdminUser) {
        const [fetchedRoles, fetchedUsers, sectionsRes] = await Promise.all([
          fetchRolesApi(),
          fetchUsersApi(),
          apiFetch('/api/system/sections').then(r => (r.ok ? r.json() : []))
        ]);
        setRolesList(fetchedRoles);
        setUsersList(fetchedUsers);
        setSectionsList(Array.isArray(sectionsRes) ? sectionsRes : []);
      } else {
        setRolesList([]);
        setUsersList([]);
        const sectionsRes = await apiFetch('/api/system/sections').then(r => (r.ok ? r.json() : []));
        setSectionsList(Array.isArray(sectionsRes) ? sectionsRes : []);
      }
    } catch (err) {
      console.error('Error loading RBAC data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdminUser && activeSubTab !== 'password') {
      setActiveSubTab('password');
    }
  }, [isAdminUser, activeSubTab]);

  useEffect(() => {
    if (!deepLink) return;
    if (!isAdminUser && deepLink.subTab !== 'password') {
      setActiveSubTab('password');
      return;
    }
    setActiveSubTab(deepLink.subTab);
  }, [deepLink?.nonce, isAdminUser]);

  useEffect(() => {
    loadData();
  }, [isAdminUser]);

  // Handle Add User
  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createUserApi(newUser);
      setIsAddUserOpen(false);
      setNewUser({
        username: '',
        password: '',
        fullName: '',
        department: 'اداره بهداشت و ایمنی (HSE)',
        email: '',
        phone: '',
        roleKey: rolesList[0]?.key || 'occupational_hygienist'
      });
      await loadData();
      alert('کاربر جدید با موفقیت در پایگاه داده محلی روی هارد سرور ثبت شد.');
    } catch (err: any) {
      alert(err.message || 'خطا در ثبت کاربر');
    }
  };

  // Handle Update User
  const handleUpdateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      await updateUserApi(editingUser.id, {
        fullName: editingUser.fullName,
        department: editingUser.department,
        email: editingUser.email,
        phone: editingUser.phone,
        roleKey: editingUser.roleKey,
        isActive: editingUser.isActive,
        ...(editingUser.newPassword ? { newPassword: editingUser.newPassword } : {})
      });
      setIsEditUserOpen(false);
      setEditingUser(null);
      await loadData();
      alert('اطلاعات کاربر با موفقیت در هارد محلی سرور بروزرسانی شد.');
    } catch (err: any) {
      alert(err.message || 'خطا در ویرایش کاربر');
    }
  };

  // Handle Delete User
  const handleDeleteUser = async (id: number, username: string) => {
    if (username === 'admin') {
      alert('کاربر admin اصلی سیستم قابل حذف نمی‌باشد.');
      return;
    }
    if (window.confirm(`آیا از حذف حساب کاربری «${username}» از پایگاه داده اطمینان دارید؟`)) {
      try {
        await deleteUserApi(id);
        await loadData();
      } catch (err: any) {
        alert(err.message || 'خطا در حذف کاربر');
      }
    }
  };

  // Handle Role Creation
  const handleCreateRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createRoleApi(roleForm);
      setIsAddRoleOpen(false);
      setRoleForm({
        key: '',
        title: '',
        description: '',
        allowedTabs: ['dashboard'],
        permissions: ['view_dashboard']
      });
      await loadData();
      alert('نقش جدید با دسترسی‌های مشخص‌شده در هارد محلی سرور ذخیره شد.');
    } catch (err: any) {
      alert(err.message || 'خطا در ایجاد نقش');
    }
  };

  // Handle Role Update
  const handleUpdateRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateRoleApi(roleForm.key, {
        title: roleForm.title,
        description: roleForm.description,
        allowedTabs: roleForm.allowedTabs,
        permissions: roleForm.permissions
      });
      setIsEditRoleOpen(false);
      await loadData();
      alert('دسترسی‌های بخش‌های مختلف برای این نقش بروزرسانی شد.');
    } catch (err: any) {
      alert(err.message || 'خطا در بروزرسانی نقش');
    }
  };

  // Handle Role Delete
  const handleDeleteRole = async (key: string) => {
    if (window.confirm(`آیا از حذف نقش «${key}» اطمینان دارید؟`)) {
      try {
        await deleteRoleApi(key);
        await loadData();
      } catch (err: any) {
        alert(err.message || 'خطا در حذف نقش');
      }
    }
  };

  // Handle Password Change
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
      setPasswordMsg({ type: 'success', text: 'کلمه عبور شما با موفقیت در پایگاه داده تغییر یافت.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPasswordMsg({ type: 'error', text: err.message || 'خطا در تغییر کلمه عبور' });
    }
  };

  const toggleTabInRole = (tabId: string) => {
    setRoleForm(prev => {
      const exists = prev.allowedTabs.includes(tabId);
      const updated = exists 
        ? prev.allowedTabs.filter(t => t !== tabId)
        : [...prev.allowedTabs, tabId];
      return { ...prev, allowedTabs: updated };
    });
  };

  const filteredUsers = usersList.filter(u => 
    u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (u.department || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right text-xs">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-indigo-500/20">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 text-xs font-semibold">
              <Shield className="w-3.5 h-3.5 text-indigo-300" />
              <span>کنترل دسترسی مبتنی بر نقش سازمانی (RBAC) با ذخیره‌سازی روی هارد سرور</span>
            </div>
            <div className="text-[11px] font-mono text-emerald-300 bg-white/10 px-3 py-1 rounded-full border border-emerald-500/30 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>پایگاه داده لوکال: Local Server Hard Disk (بدون وابستگی ابری)</span>
            </div>
          </div>

          <h1 className="text-xl sm:text-2xl font-black text-white">
            پنل مدیریت کاربران، تعریف نقش‌ها و ماتریس تفکیک دسترسی‌ها
          </h1>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            امکان تعریف نقش‌های سفارشی، تعیین سطوح دسترسی دقیق به بخش‌های مختلف برنامه، ایجاد کاربران با نام کاربری و رمز عبور یکتا، انتساب نقش و تغییر رمز عبور.
          </p>

          {/* Sub Tab Navigation */}
          <div className="flex flex-wrap gap-2 pt-3">
            {isAdminUser && (
              <>
                <button
                  onClick={() => setActiveSubTab('users')}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                    activeSubTab === 'users'
                      ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <Users className="w-4 h-4 text-amber-600" />
                  <span>۱. مدیریت کاربران سیستم ({usersList.length} کاربر)</span>
                </button>

                <button
                  onClick={() => setActiveSubTab('roles')}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                    activeSubTab === 'roles'
                      ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <Sliders className="w-4 h-4 text-amber-600" />
                  <span>۲. تعریف نقش‌ها و سطوح دسترسی ({rolesList.length} نقش)</span>
                </button>
              </>
            )}

            <button
              onClick={() => setActiveSubTab('password')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                activeSubTab === 'password'
                  ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Lock className="w-4 h-4 text-amber-600" />
              <span>۳. تغییر کلمه عبور کاربر لاگین‌شده</span>
            </button>

            {currentUser?.isAdmin && (
              <button
                onClick={() => setActiveSubTab('bi-tokens')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold transition-all cursor-pointer ${
                  activeSubTab === 'bi-tokens'
                    ? 'bg-amber-400 text-slate-950 font-black shadow-md'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Database className="w-4 h-4 text-amber-600" />
                <span>۴. توکن‌های اتصال Power BI</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: USERS MANAGEMENT */}
      {/* ========================================================= */}
      {isAdminUser && activeSubTab === 'users' && (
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
              <button
                onClick={() => setIsAddUserOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>تعریف کاربر جدید</span>
              </button>

              <button
                onClick={loadData}
                disabled={isLoading}
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600"
                title="بارگذاری مجدد"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Users Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                  <th className="p-3">نام کاربری</th>
                  <th className="p-3">نام و نام خانوادگی</th>
                  <th className="p-3">نقش سازمانی</th>
                  <th className="p-3">واحد / اداره</th>
                  <th className="p-3">شماره تماس / ایمیل</th>
                  <th className="p-3 text-center">وضعیت</th>
                  <th className="p-3 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map(user => {
                  const roleObj = rolesList.find(r => r.key === user.roleKey);
                  const isAdmin = user.username === 'admin';

                  return (
                    <tr key={user.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="p-3 font-mono font-bold text-slate-900">
                        {user.username}
                        {isAdmin && (
                          <span className="mr-1.5 text-[10px] bg-amber-100 text-amber-900 font-bold px-1.5 py-0.2 rounded">
                            پیش‌فرض سیستم
                          </span>
                        )}
                      </td>
                      <td className="p-3 font-bold text-slate-800">{user.fullName}</td>
                      <td className="p-3">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 border border-indigo-200 text-indigo-700">
                          {roleObj?.title || user.roleKey}
                        </span>
                      </td>
                      <td className="p-3 text-slate-600">{user.department || '—'}</td>
                      <td className="p-3 font-mono text-[11px] text-slate-500">
                        {user.phone || user.email || '—'}
                      </td>
                      <td className="p-3 text-center">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          user.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}>
                          {user.isActive ? 'فعال' : 'غیرفعال'}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => {
                              setEditingUser({
                                ...user,
                                newPassword: ''
                              });
                              setIsEditUserOpen(true);
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                            title="ویرایش کاربر یا بازنشانی رمز"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>

                          {!isAdmin && (
                            <button
                              onClick={() => handleDeleteUser(user.id, user.username)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                              title="حذف کاربر"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: ROLES DEFINITIONS & PERMISSIONS */}
      {/* ========================================================= */}
      {isAdminUser && activeSubTab === 'roles' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <h2 className="text-sm font-black text-slate-900">فهرست نقش‌های تعریف‌شده و سطوح دسترسی بخش‌ها</h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                تعریف نقش‌های جدید یا تغییر بخش‌های مجاز برای هر نقش به منظور اعمال تفکیک دسترسی.
              </p>
            </div>

            <button
              onClick={() => {
                setRoleForm({
                  key: '',
                  title: '',
                  description: '',
                  allowedTabs: ['dashboard'],
                  permissions: ['view_dashboard']
                });
                setIsAddRoleOpen(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-md cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>تعریف نقش سفارشی جدید</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {rolesList.map(r => {
              const isAdmin = r.key === 'admin';

              return (
                <div key={r.key} className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between border-b pb-2">
                      <span className="font-black text-slate-900 text-sm">{r.title}</span>
                      <span className="font-mono text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                        {r.key}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 leading-relaxed min-h-[35px]">
                      {r.description || 'نقش تخصصی جهت دسترسی به بخش‌های معین'}
                    </p>

                    <div className="pt-2 space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 block">
                        بخش‌های مجاز ({r.allowedTabs.length} از {sectionsList.length} بخش):
                      </span>
                      <div className="flex flex-wrap gap-1 max-h-[140px] overflow-y-auto pt-1">
                        {r.allowedTabs.map(tId => {
                          const sec = sectionsList.find(s => s.id === tId);
                          return (
                            <span key={tId} className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium border border-slate-200">
                              {sec?.title || tId}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t flex items-center justify-between">
                    <button
                      onClick={() => {
                        setRoleForm({
                          key: r.key,
                          title: r.title,
                          description: r.description || '',
                          allowedTabs: r.allowedTabs || [],
                          permissions: r.permissions || []
                        });
                        setIsEditRoleOpen(true);
                      }}
                      className="text-indigo-600 hover:text-indigo-800 font-bold text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تنظیم سطوح دسترسی</span>
                    </button>

                    {!r.isSystem && !isAdmin && (
                      <button
                        onClick={() => handleDeleteRole(r.key)}
                        className="text-rose-600 hover:text-rose-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: CHANGE PASSWORD */}
      {/* ========================================================= */}
      {activeSubTab === 'password' && (
        <div className="max-w-md mx-auto bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="border-b pb-3 space-y-1">
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Key className="w-4 h-4 text-amber-500" />
              <span>تغییر کلمه عبور کاربر جاری ({currentUser?.username})</span>
            </h2>
            <p className="text-[11px] text-slate-500">
              رمز جدید بلافاصله هش شده و در پایگاه داده Cloud SQL PostgreSQL ذخیره می‌شود.
            </p>
          </div>

          {passwordMsg && (
            <div className={`p-3.5 rounded-2xl flex items-center gap-2 text-xs font-bold ${
              passwordMsg.type === 'success'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}>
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
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="کلمه عبور فعلی خود را وارد کنید"
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">کلمه عبور جدید:</label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="حداقل ۴ کاراکتر"
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">تکرار کلمه عبور جدید:</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="تکرار کلمه عبور جدید"
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black shadow-md cursor-pointer"
            >
              ذخیره کلمه عبور جدید در پایگاه داده
            </button>
          </form>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 4: POWER BI STATIC TOKENS (ADMIN ONLY) */}
      {/* ========================================================= */}
      {activeSubTab === 'bi-tokens' && (
        <BiTokensSettingsPanel currentUser={currentUser} />
      )}

      {/* ========================================================= */}
      {/* MODAL: ADD NEW USER */}
      {/* ========================================================= */}
      {isAddUserOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h2 className="text-base font-black text-slate-900 border-b pb-2 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-indigo-600" />
              <span>تعریف کاربر جدید در پایگاه داده PostgreSQL</span>
            </h2>

            <form onSubmit={handleCreateUserSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نام کاربری (Username):</label>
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
                  <label className="block text-slate-700 font-bold mb-1">کلمه عبور (Password):</label>
                  <input
                    type="password"
                    required
                    value={newUser.password}
                    onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                    placeholder="رمز ورود کاربر"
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
                  placeholder="مثال: مهندس محمد هاشمی"
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نقش سازمانی و دسترسی:</label>
                  <select
                    value={newUser.roleKey}
                    onChange={(e) => setNewUser({ ...newUser, roleKey: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900"
                  >
                    {rolesList.map(r => (
                      <option key={r.key} value={r.key}>{r.title} ({r.key})</option>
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">ایمیل سازمانی:</label>
                  <input
                    type="email"
                    value={newUser.email}
                    onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    placeholder="user@bipc.ir"
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">شماره تماس:</label>
                  <input
                    type="text"
                    value={newUser.phone}
                    onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                    placeholder="۰۹۱۲۰۰۰۰۰۰۰"
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddUserOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black shadow-md cursor-pointer"
                >
                  ثبت در دیتابیس
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: EDIT USER & RESET PASSWORD */}
      {/* ========================================================= */}
      {isEditUserOpen && editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h2 className="text-base font-black text-slate-900 border-b pb-2 flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-indigo-600" />
              <span>ویرایش کاربر: {editingUser.username}</span>
            </h2>

            <form onSubmit={handleUpdateUserSubmit} className="space-y-3">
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نقش سازمانی:</label>
                  <select
                    value={editingUser.roleKey}
                    onChange={(e) => setEditingUser({ ...editingUser, roleKey: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900"
                  >
                    {rolesList.map(r => (
                      <option key={r.key} value={r.key}>{r.title} ({r.key})</option>
                    ))}
                  </select>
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

              <div>
                <label className="block text-slate-700 font-bold mb-1">بازنشانی رمز عبور (در صورت نیاز به تغییر):</label>
                <input
                  type="password"
                  value={editingUser.newPassword || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, newPassword: e.target.value })}
                  placeholder="خالی بگذارید تا رمز تغییر نکند"
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="userActiveCheck"
                  checked={editingUser.isActive}
                  onChange={(e) => setEditingUser({ ...editingUser, isActive: e.target.checked })}
                  className="w-4 h-4 rounded text-indigo-600"
                />
                <label htmlFor="userActiveCheck" className="text-slate-800 font-bold">
                  حساب کاربری فعال باشد و اجازه ورود داشته باشد
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsEditUserOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black shadow-md cursor-pointer"
                >
                  ذخیره تغییرات
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: ADD/EDIT ROLE & DEFINE SECTION PERMISSIONS */}
      {/* ========================================================= */}
      {(isAddRoleOpen || isEditRoleOpen) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
            <h2 className="text-base font-black text-slate-900 border-b pb-2 flex items-center gap-2 shrink-0">
              <Sliders className="w-5 h-5 text-amber-500" />
              <span>{isAddRoleOpen ? 'تعریف نقش سازمانی جدید' : `تنظیم سطوح دسترسی نقش: ${roleForm.title}`}</span>
            </h2>

            <form onSubmit={isAddRoleOpen ? handleCreateRoleSubmit : handleUpdateRoleSubmit} className="space-y-4 flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">شناسه یکتای نقش (انگلیسی):</label>
                  <input
                    type="text"
                    required
                    disabled={isEditRoleOpen}
                    value={roleForm.key}
                    onChange={(e) => setRoleForm({ ...roleForm, key: e.target.value })}
                    placeholder="مثال: site_inspector"
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-left font-bold disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">عنوان فارسی نقش:</label>
                  <input
                    type="text"
                    required
                    value={roleForm.title}
                    onChange={(e) => setRoleForm({ ...roleForm, title: e.target.value })}
                    placeholder="مثال: بازرس میدانی سایت"
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">توضیحات و دامنه اختیارات:</label>
                <input
                  type="text"
                  value={roleForm.description}
                  onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                  placeholder="شرح وظایف و محدوده دسترسی این نقش"
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50"
                />
              </div>

              {/* Granular Section Access Matrix */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-800 font-black block">
                    تعیین بخش‌های مجاز برای این نقش (کاربران دارای این نقش فقط این بخش‌ها را می‌بینند):
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (roleForm.allowedTabs.length === sectionsList.length) {
                        setRoleForm({ ...roleForm, allowedTabs: ['dashboard'] });
                      } else {
                        setRoleForm({ ...roleForm, allowedTabs: sectionsList.map(s => s.id) });
                      }
                    }}
                    className="text-[11px] text-indigo-600 hover:text-indigo-800 font-bold"
                  >
                    {roleForm.allowedTabs.length === sectionsList.length ? 'لغو انتخاب همه' : 'انتخاب همه بخش‌ها'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  {sectionsList.map(sec => {
                    const isChecked = roleForm.allowedTabs.includes(sec.id);

                    return (
                      <div
                        key={sec.id}
                        onClick={() => toggleTabInRole(sec.id)}
                        className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                          isChecked
                            ? 'bg-indigo-50/80 border-indigo-300 text-indigo-950 font-bold shadow-xs'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <span className="block text-xs">{sec.title}</span>
                          <span className="block text-[10px] text-slate-400 font-normal">{sec.desc}</span>
                        </div>
                        {isChecked ? (
                          <CheckSquare className="w-5 h-5 text-indigo-600 shrink-0" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-300 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddRoleOpen(false);
                    setIsEditRoleOpen(false);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black shadow-md cursor-pointer"
                >
                  ذخیره نقش و دسترسی‌ها در PostgreSQL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
