import { useEffect, useState } from "react";
import { KeyRound, Plus, Shield, UserCheck } from "lucide-react";
import { auditApi, authApi, usersApi } from "../api/services";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { Tabs } from "../components/ui/Tabs";
import { DataTable, type Column } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Modal } from "../components/ui/Modal";
import {
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
} from "../components/ui/FormControls";
import { formatDateTimeIST, humanizeEnum } from "../utils/format";
import { evaluatePassword } from "../utils/password";
import type { AuditLogItem, User, UserRole } from "../types/api";

export function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.role === "admin";

  const [tab, setTab] = useState("account");

  // Password Change State
  const [pwForm, setPwForm] = useState({
    current_password: "",
    new_password: "",
  });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  // Admin Users State
  const [users, setUsers] = useState<User[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersPage, setUsersPage] = useState(1);
  const [usersLoading, setUsersLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [userForm, setUserForm] = useState({
    email: "",
    password: "",
    full_name: "",
    phone: "",
    role: "receptionist" as UserRole,
  });
  const [userSaving, setUserSaving] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);

  // Admin Audit Logs State
  const [audits, setAudits] = useState<AuditLogItem[]>([]);
  const [auditsTotal, setAuditsTotal] = useState(0);
  const [auditsPage, setAuditsPage] = useState(1);
  const [auditsLoading, setAuditsLoading] = useState(false);
  const [entityFilter, setEntityFilter] = useState("");

  const loadUsers = async (p = usersPage) => {
    if (!isAdmin) return;
    setUsersLoading(true);
    try {
      const res = await usersApi.list({ page: p, page_size: 20 });
      setUsers(res.items);
      setUsersTotal(res.total);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to load users", "error");
    } finally {
      setUsersLoading(false);
    }
  };

  const loadAudits = async (p = auditsPage) => {
    if (!isAdmin) return;
    setAuditsLoading(true);
    try {
      const res = await auditApi.list({
        entity_type: entityFilter || undefined,
        page: p,
        page_size: 25,
      });
      setAudits(res.items);
      setAuditsTotal(res.total);
    } catch (err) {
      notify(
        err instanceof ApiError ? err.detail : "Failed to load audit logs",
        "error"
      );
    } finally {
      setAuditsLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "users" && isAdmin) void loadUsers(usersPage);
  }, [tab, usersPage, isAdmin]);

  useEffect(() => {
    if (tab === "audit" && isAdmin) void loadAudits(auditsPage);
  }, [tab, auditsPage, entityFilter, isAdmin]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    const check = evaluatePassword(pwForm.new_password);
    if (!check.valid) {
      setPwError(check.error || "Password does not meet complexity rules");
      return;
    }
    setPwSaving(true);
    try {
      await authApi.changePassword(pwForm.current_password, pwForm.new_password);
      notify("Password updated successfully", "success");
      setPwForm({ current_password: "", new_password: "" });
      await refreshUser();
    } catch (err) {
      setPwError(err instanceof ApiError ? err.detail : "Failed to update password");
    } finally {
      setPwSaving(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError(null);
    const check = evaluatePassword(userForm.password);
    if (!check.valid) {
      setUserError(check.error || "Password does not meet complexity rules");
      return;
    }
    setUserSaving(true);
    try {
      await usersApi.create({
        email: userForm.email,
        password: userForm.password,
        full_name: userForm.full_name || undefined,
        phone: userForm.phone || undefined,
        role: userForm.role,
        is_active: true,
      });
      notify("Staff/user account created", "success");
      setCreateOpen(false);
      setUserForm({
        email: "",
        password: "",
        full_name: "",
        phone: "",
        role: "receptionist",
      });
      await loadUsers(1);
    } catch (err) {
      setUserError(err instanceof ApiError ? err.detail : "Failed to create user");
    } finally {
      setUserSaving(false);
    }
  };

  const handleRoleChange = async (u: User, role: UserRole) => {
    try {
      await usersApi.updateRole(u.id, role);
      notify(`Updated ${u.email} role to ${role}`, "success");
      await loadUsers(usersPage);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to update role", "error");
    }
  };

  const handleToggleActive = async (u: User) => {
    try {
      await usersApi.updateStatus(u.id, !u.is_active);
      notify(
        `${u.email} ${u.is_active ? "deactivated" : "activated"}`,
        "success"
      );
      await loadUsers(usersPage);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to update status", "error");
    }
  };

  const userCols: Column<User>[] = [
    {
      key: "user",
      header: "Account",
      render: (u) => (
        <div>
          <div className="font-medium text-[#171717]">
            {u.full_name || "Unnamed User"}
          </div>
          <div className="text-xs text-[#8A8884] font-mono">{u.email}</div>
        </div>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      render: (u) => <span className="text-xs">{u.phone || "—"}</span>,
    },
    {
      key: "role",
      header: "Role",
      render: (u) => (
        <select
          value={u.role}
          disabled={u.id === user?.id}
          onChange={(e) => void handleRoleChange(u, e.target.value as UserRole)}
          className="px-2 py-1 text-xs border border-[#E2DFDA] rounded-[4px] bg-white text-[#171717] disabled:bg-[#F3F1ED]"
        >
          <option value="admin">Admin</option>
          <option value="receptionist">Receptionist</option>
          <option value="instructor">Instructor</option>
          <option value="student">Student</option>
          <option value="parent">Parent</option>
        </select>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (u) => (
        <StatusBadge status={u.is_active ? "active" : "inactive"} />
      ),
    },
    {
      key: "created",
      header: "Created",
      render: (u) => (
        <span className="text-xs text-[#8A8884]">
          {formatDateTimeIST(u.created_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      className: "text-right",
      render: (u) =>
        u.id !== user?.id ? (
          <button
            type="button"
            onClick={() => void handleToggleActive(u)}
            className="text-xs font-medium text-[#B5503A] hover:underline"
          >
            {u.is_active ? "Deactivate" : "Activate"}
          </button>
        ) : (
          <span className="text-xs text-[#8A8884]">Current</span>
        ),
    },
  ];

  const auditCols: Column<AuditLogItem>[] = [
    {
      key: "time",
      header: "Timestamp",
      render: (a) => (
        <span className="text-xs text-[#8A8884]">
          {formatDateTimeIST(a.created_at)}
        </span>
      ),
    },
    {
      key: "actor",
      header: "Actor",
      render: (a) => (
        <div className="text-xs">
          <span className="font-medium text-[#171717]">
            User #{a.actor_user_id ?? "system"}
          </span>{" "}
          <span className="text-[#8A8884]">
            ({a.actor_role ? humanizeEnum(a.actor_role) : "System"})
          </span>
        </div>
      ),
    },
    {
      key: "action",
      header: "Action",
      render: (a) => (
        <span className="font-mono text-xs text-[#B5503A] font-medium">
          {a.action}
        </span>
      ),
    },
    {
      key: "entity",
      header: "Target",
      render: (a) => (
        <span className="text-xs text-[#57544F]">
          {a.entity_type} #{a.entity_id}
        </span>
      ),
    },
    {
      key: "req",
      header: "Request ID",
      render: (a) => (
        <span className="font-mono text-[11px] text-[#8A8884]">
          {a.request_id || "—"}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumbs={["Administration", "Settings"]}
        title="Account & Security Settings"
        subtitle="Manage your credentials, staff user accounts, role permissions, and immutable system audit trails."
        actions={
          isAdmin &&
          tab === "users" && (
            <button
              type="button"
              onClick={() => {
                setUserError(null);
                setCreateOpen(true);
              }}
              className={btnPrimary}
            >
              <Plus className="w-4 h-4" /> Create Staff / User
            </button>
          )
        }
      />

      {isAdmin && (
        <Tabs
          tabs={[
            { id: "account", label: "My Account & Security" },
            { id: "users", label: "Users & Roles", count: usersTotal || undefined },
            { id: "audit", label: "Audit Logs", count: auditsTotal || undefined },
          ]}
          activeTab={tab}
          onChange={setTab}
        />
      )}

      {tab === "account" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-[#EAE8E4] rounded-[6px] p-5 bg-white">
            <div className="flex items-center gap-2 mb-3">
              <UserCheck className="w-4 h-4 text-[#B5503A]" />
              <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                Authenticated Session Profile
              </h2>
            </div>
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between py-1.5 border-b border-[#F0EDE8]">
                <dt className="text-[#8A8884]">Full Name</dt>
                <dd className="font-medium text-[#171717]">
                  {user?.full_name || "—"}
                </dd>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#F0EDE8]">
                <dt className="text-[#8A8884]">Email</dt>
                <dd className="font-mono text-xs text-[#171717]">{user?.email}</dd>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#F0EDE8]">
                <dt className="text-[#8A8884]">Role</dt>
                <dd>
                  <StatusBadge status={user?.role} />
                </dd>
              </div>
              <div className="flex justify-between py-1.5">
                <dt className="text-[#8A8884]">Phone</dt>
                <dd className="text-[#171717]">{user?.phone || "—"}</dd>
              </div>
            </dl>
          </div>

          <div className="border border-[#EAE8E4] rounded-[6px] p-5 bg-white">
            <div className="flex items-center gap-2 mb-3">
              <KeyRound className="w-4 h-4 text-[#B5503A]" />
              <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                Change Password
              </h2>
            </div>
            <form onSubmit={handlePasswordChange} className="space-y-3">
              {pwError && <ErrorAlert message={pwError} />}
              <div>
                <label className={labelCls}>Current Password</label>
                <input
                  required
                  type="password"
                  value={pwForm.current_password}
                  onChange={(e) =>
                    setPwForm((f) => ({ ...f, current_password: e.target.value }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>
                  New Password (8+ chars, upper, lower, digit, symbol)
                </label>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={pwForm.new_password}
                  onChange={(e) =>
                    setPwForm((f) => ({ ...f, new_password: e.target.value }))
                  }
                  className={inputCls}
                />
              </div>
              <div className="pt-1">
                <button type="submit" disabled={pwSaving} className={btnPrimary}>
                  {pwSaving ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {tab === "users" && isAdmin && (
        <DataTable
          columns={userCols}
          rows={users}
          keyField={(u) => u.id}
          loading={usersLoading}
          page={usersPage}
          pageSize={20}
          total={usersTotal}
          onPageChange={setUsersPage}
        />
      )}

      {tab === "audit" && isAdmin && (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#8A8884]" />
            <input
              value={entityFilter}
              onChange={(e) => {
                setEntityFilter(e.target.value);
                setAuditsPage(1);
              }}
              placeholder="Filter entity type (e.g. invoice, payment, lesson_booking, user)..."
              className="h-10 w-84 px-3.5 text-[13.5px] border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717] placeholder:text-[#9C9993]"
            />
          </div>
          <DataTable
            columns={auditCols}
            rows={audits}
            keyField={(a) => a.id}
            loading={auditsLoading}
            page={auditsPage}
            pageSize={25}
            total={auditsTotal}
            onPageChange={setAuditsPage}
          />
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Privileged / Staff User Account"
        subtitle="Only Administrators can provision staff and instructor login accounts."
      >
        <form onSubmit={handleCreateUser} className="space-y-3">
          {userError && <ErrorAlert message={userError} />}
          <div>
            <label className={labelCls}>Full Name</label>
            <input
              value={userForm.full_name}
              onChange={(e) =>
                setUserForm((f) => ({ ...f, full_name: e.target.value }))
              }
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Email *</label>
              <input
                required
                type="email"
                value={userForm.email}
                onChange={(e) =>
                  setUserForm((f) => ({ ...f, email: e.target.value }))
                }
                placeholder="name@firstgear.com"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input
                value={userForm.phone}
                onChange={(e) =>
                  setUserForm((f) => ({ ...f, phone: e.target.value }))
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Role *</label>
              <select
                value={userForm.role}
                onChange={(e) =>
                  setUserForm((f) => ({ ...f, role: e.target.value as UserRole }))
                }
                className={inputCls}
              >
                <option value="receptionist">Receptionist</option>
                <option value="instructor">Instructor</option>
                <option value="admin">Admin</option>
                <option value="student">Student</option>
                <option value="parent">Parent</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>
                Temporary Password (8+ chars, A-Z, a-z, 0-9, symbol) *
              </label>
              <input
                required
                minLength={8}
                type="password"
                value={userForm.password}
                onChange={(e) =>
                  setUserForm((f) => ({ ...f, password: e.target.value }))
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={userSaving} className={btnPrimary}>
              {userSaving ? "Creating..." : "Create Account"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
