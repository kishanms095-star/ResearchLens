import { useEffect, useState, type FormEvent } from 'react';
import { History, LogOut, Shield, UserCheck } from 'lucide-react';
import { apiFetch } from '../api';
import type { AuthConfig, LoginHistoryRecord, User } from '../types';

interface SettingsViewProps {
  user: User;
  authConfig: AuthConfig | null;
  onUserUpdated: (user: User) => void;
  onLogout: () => void;
}

export function SettingsView({ user, authConfig, onUserUpdated, onLogout }: SettingsViewProps) {
  const [username, setUsername] = useState(user.username || user.full_name);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [loginHistory, setLoginHistory] = useState<LoginHistoryRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUsername(user.username || user.full_name);
  }, [user.username, user.full_name]);

  useEffect(() => {
    let cancelled = false;
    setHistoryLoading(true);
    apiFetch<{ records: LoginHistoryRecord[] }>('/api/auth/login-history')
      .then((res) => {
        if (!cancelled) setLoginHistory(res.records || []);
      })
      .catch(() => {
        if (!cancelled) setLoginHistory([]);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ username, fullName: username }),
      });
      onUserUpdated(res.user);
      setNotice('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password.');
    }
  };

  const handleLogoutAll = async () => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch<{ ok: boolean }>('/api/auth/logout-all', { method: 'POST' });
      onLogout();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke active sessions.');
    }
  };

  const handleAdminClaim = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/admin-bootstrap', {
        method: 'POST',
        body: JSON.stringify({ passcode: adminPasscode }),
      });
      onUserUpdated(res.user);
      setAdminPasscode('');
      setNotice('Administrator role granted. You can now open Admin Audit in the sidebar.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim administrator role.');
    }
  };

  const canClaimAdmin =
    user.role !== 'admin' &&
    authConfig &&
    (!authConfig.adminClaim.hasAdmin || authConfig.adminClaim.requiresPasscode);

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          User Profile & Settings
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Manage your account credentials, active sessions, and personal login records.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {/* Profile Form */}
      <form
        onSubmit={handleProfileSave}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-slate-900">Account Details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="profile-username" className="block text-xs font-semibold text-slate-700 mb-1">
              Username
            </label>
            <input
              id="profile-username"
              type="text"
              required
              minLength={3}
              maxLength={50}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label htmlFor="profile-email" className="block text-xs font-semibold text-slate-700 mb-1">
              Email Address
            </label>
            <input
              id="profile-email"
              type="text"
              disabled
              value={user.email}
              className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-500 rounded-lg"
            />
          </div>
        </div>
        <p className="text-xs text-slate-500 font-mono">
          User ID: #{user.id} · Role: {user.role.toUpperCase()} · Created: {user.created_at}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={handleLogoutAll}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out All Sessions
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg"
          >
            Save Profile
          </button>
        </div>
      </form>

      {/* Change Password */}
      <form
        onSubmit={handlePasswordChange}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-slate-900">Change Password</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Current Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 text-sm font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg"
          >
            Update Password
          </button>
        </div>
      </form>

      {/* Personal Login History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-blue-800" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              My Login History
            </h2>
            <p className="text-xs text-slate-500">
              Recent authentication activity isolated exclusively to your account.
            </p>
          </div>
        </div>
        {historyLoading ? (
          <div className="p-6 text-sm text-slate-500">Loading login records...</div>
        ) : loginHistory.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No login records recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loginHistory.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">
                        {item.username || user.username || user.full_name}
                      </p>
                      <p className="text-xs text-slate-500">{item.email}</p>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                      {item.login_date}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                      {item.login_time}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-semibold uppercase">
                      <span
                        className={
                          item.login_status === 'success' ? 'text-emerald-700' : 'text-red-700'
                        }
                      >
                        {item.login_status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {item.failure_reason || 'Authenticated'} · {item.ip_address || 'local'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* First-Run Admin Claim (only shown if no admin exists yet or ADMIN_PASSCODE is configured) */}
      {canClaimAdmin && (
        <form
          onSubmit={handleAdminClaim}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-800" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Administrator Setup
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {authConfig.adminClaim.requiresPasscode
              ? 'Enter the server ADMIN_PASSCODE to promote this account to administrator.'
              : 'No administrator account exists in this database yet. Claim initial administrator access for this workspace.'}
          </p>
          {authConfig.adminClaim.requiresPasscode && (
            <input
              type="password"
              required
              value={adminPasscode}
              onChange={(e) => setAdminPasscode(e.target.value)}
              placeholder="Enter ADMIN_PASSCODE"
              className="w-full sm:max-w-xs px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          )}
          <div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              <UserCheck className="w-3.5 h-3.5" />
              Claim Administrator Role
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

interface AdminUserRow {
  id: number;
  username?: string;
  full_name: string;
  email: string;
  role: 'user' | 'admin';
  status: 'active' | 'disabled';
  created_at: string;
  last_login_at: string | null;
  paper_count: number;
  comparison_count: number;
}

interface AdminLoginLog {
  id: number;
  user_id: number | null;
  username: string | null;
  email: string;
  login_date: string;
  login_time: string;
  login_status: string;
  success: number;
  ip_address: string | null;
  failure_reason: string | null;
  created_at: string;
}

export function AdminView({ currentUserId }: { currentUserId: number }) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<AdminLoginLog[]>([]);
  const [stats, setStats] = useState<{
    total_users: number;
    successful_logins: number;
    failed_logins: number;
    total_papers: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAdmin = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        users: AdminUserRow[];
        loginLogs: AdminLoginLog[];
        stats: {
          total_users: number;
          successful_logins: number;
          failed_logins: number;
          total_papers: number;
        };
      }>('/api/admin/overview');
      setUsers(res.users);
      setLogs(res.loginLogs);
      setStats(res.stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load administrator overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmin();
  }, []);

  const toggleStatus = async (u: AdminUserRow) => {
    try {
      await apiFetch(`/api/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: u.status === 'active' ? 'disabled' : 'active' }),
      });
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  if (loading) {
    return <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Administrator Audit Dashboard
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Role-restricted overview of registered accounts, login history, and failed sign-in attempts.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Registered Users</p>
            <p className="font-mono text-3xl font-semibold text-slate-900 tabular-nums mt-1">
              {stats.total_users}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Successful Logins</p>
            <p className="font-mono text-3xl font-semibold text-emerald-700 tabular-nums mt-1">
              {stats.successful_logins}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Failed Attempts</p>
            <p className="font-mono text-3xl font-semibold text-red-700 tabular-nums mt-1">
              {stats.failed_logins}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Total Stored Papers</p>
            <p className="font-mono text-3xl font-semibold text-slate-900 tabular-nums mt-1">
              {stats.total_papers}
            </p>
          </div>
        </div>
      )}

      {/* Users Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Registered Researchers
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Registered</th>
                <th className="py-3 px-4">Last Login</th>
                <th className="py-3 px-4">Papers</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900">{u.username || u.full_name}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs uppercase">{u.role}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {u.created_at.slice(0, 10)}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {u.last_login_at ? u.last_login_at.slice(0, 19).replace('T', ' ') : '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums">{u.paper_count}</td>
                  <td className="py-3 px-4 text-xs font-medium">
                    <span className={u.status === 'active' ? 'text-emerald-700' : 'text-red-700'}>
                      {u.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    {u.id !== currentUserId && (
                      <button
                        type="button"
                        onClick={() => toggleStatus(u)}
                        className="text-xs font-medium text-blue-800 hover:underline"
                      >
                        {u.status === 'active' ? 'Disable' : 'Enable'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Login Audit Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Recent Login Activity
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">User ID</th>
                <th className="py-3 px-4">Username / Email</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {l.user_id ? `#${l.user_id}` : '—'}
                  </td>
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-slate-900">{l.username || '—'}</p>
                    <p className="text-xs text-slate-500">{l.email}</p>
                  </td>
                  <td className="py-2.5 px-4 font-medium uppercase text-xs">
                    <span className={l.success ? 'text-emerald-700' : 'text-red-700'}>
                      {l.login_status || (l.success ? 'success' : 'failed')}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {l.login_date}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {l.login_time}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    {l.failure_reason || 'Authenticated'} · {l.ip_address || 'local'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
