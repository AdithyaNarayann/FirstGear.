import { useEffect, useState } from "react";
import { KeyRound, Plus, Shield, SlidersHorizontal, UserCheck } from "lucide-react";
import { auditApi, authApi, schoolSettingsApi, usersApi } from "../api/services";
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
  SelectBox,
} from "../components/ui/FormControls";
import { formatDateTimeIST, humanizeEnum } from "../utils/format";
import { evaluatePassword } from "../utils/password";
import type { AuditLogItem, SchoolSettings, User, UserRole } from "../types/api";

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

  // Admin School Configuration State
  const [schoolCfg, setSchoolCfg] = useState<SchoolSettings | null>(null);
  const [cfgForm, setCfgForm] = useState({
    school_name: "FirstGear Driving School",
    extra_lesson_price: "450.00",
    default_tax_rate_percent: "18.00",
    min_activation_payment_percent: "50.00",
    operating_start_hour: 6,
    operating_end_hour: 20,
    cancellation_cutoff_hours: 3,
    reminder_lead_hours: 24,
    pickup_buffer_minutes: 15,
  });
  const [cfgSaving, setCfgSaving] = useState(false);
  const [cfgError, setCfgError] = useState<string | null>(null);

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

  useEffect(() => {
    if (tab === "school" && isAdmin) {
      schoolSettingsApi
        .get()
        .then((res) => {
          setSchoolCfg(res);
          setCfgForm({
            school_name: res.school_name,
            extra_lesson_price: res.extra_lesson_price,
            default_tax_rate_percent: res.default_tax_rate_percent,
            min_activation_payment_percent: res.min_activation_payment_percent,
            operating_start_hour: res.operating_start_hour,
            operating_end_hour: res.operating_end_hour,
            cancellation_cutoff_hours: res.cancellation_cutoff_hours,
            reminder_lead_hours: res.reminder_lead_hours,
            pickup_buffer_minutes: res.pickup_buffer_minutes,
          });
        })
        .catch(() => {});
    }
  }, [tab, isAdmin]);

  const handleSaveSchoolConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfgError(null);
    setCfgSaving(true);
    try {
      const updated = await schoolSettingsApi.update(cfgForm);
      setSchoolCfg(updated);
      notify("School operational & pricing configuration saved", "success");
    } catch (err) {
      setCfgError(
        err instanceof ApiError ? err.detail : "Failed to save school settings"
      );
    } finally {
      setCfgSaving(false);
    }
  };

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
            className="fg-press text-xs font-medium text-[#D94E34] hover:underline cursor-pointer"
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
        <span className="font-mono text-xs text-[#D94E34] font-medium">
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
        subtitle="Manage credentials, staff user accounts, school policies, and audit trails."
      />

      {isAdmin && (
        <Tabs
          tabs={[
            { id: "account", label: "My Account & Security", mobileLabel: "Profile" },
            { id: "school", label: "School & Pricing Policy", mobileLabel: "Policy" },
            { id: "users", label: "Users & Roles", mobileLabel: "Users", count: usersTotal || undefined },
            { id: "audit", label: "Audit Logs", mobileLabel: "Audit", count: auditsTotal || undefined },
          ]}
          activeTab={tab}
          onChange={setTab}
        />
      )}

      {tab === "account" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6 fg-animate-fade">
          <div className="border border-[#EAE8E4] rounded-[6px] p-4 md:p-5 bg-white">
            <div className="flex items-center gap-2 mb-3">
              <UserCheck className="w-4 h-4 text-[#D94E34]" />
              <h2 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                Authenticated Session Profile
              </h2>
            </div>
            <dl className="space-y-2 text-[14px]">
              <div className="flex justify-between gap-3 py-1.5 border-b border-[#F0EDE8]">
                <dt className="text-[#8A8884] shrink-0">Full Name</dt>
                <dd className="font-medium text-[#171717] text-right truncate">
                  {user?.full_name || "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-[#F0EDE8]">
                <dt className="text-[#8A8884] shrink-0">Email</dt>
                <dd className="text-[13px] md:font-mono md:text-xs text-[#171717] text-right break-all">
                  {user?.email}
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-[#F0EDE8]">
                <dt className="text-[#8A8884] shrink-0">Role</dt>
                <dd>
                  <StatusBadge status={user?.role} />
                </dd>
              </div>
              <div className="flex justify-between gap-3 py-1.5">
                <dt className="text-[#8A8884] shrink-0">Phone</dt>
                <dd className="text-[#171717] tabular-nums">{user?.phone || "—"}</dd>
              </div>
            </dl>
          </div>

          <div className="border border-[#EAE8E4] rounded-[6px] p-4 md:p-5 bg-white">
            <div className="flex items-center gap-2 mb-3">
              <KeyRound className="w-4 h-4 text-[#D94E34]" />
              <h2 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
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
                <button type="submit" disabled={pwSaving} className={btnPrimary + " w-full sm:w-auto"}>
                  {pwSaving ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {tab === "users" && isAdmin && (
        <div className="space-y-3 fg-animate-fade">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setUserError(null);
                setCreateOpen(true);
              }}
              className={btnPrimary + " w-full sm:w-auto"}
            >
              <Plus className="w-4 h-4" /> Create Staff / User
            </button>
          </div>
          <DataTable
            columns={userCols}
            rows={users}
            keyField={(u) => u.id}
            loading={usersLoading}
            page={usersPage}
            pageSize={20}
            total={usersTotal}
            onPageChange={setUsersPage}
            mobileRender={(u) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] truncate">
                      {u.full_name || "Unnamed User"}
                    </div>
                    <div className="text-[12px] text-[#73706B] truncate">
                      {u.email}
                    </div>
                  </div>
                  <StatusBadge status={u.is_active ? "active" : "inactive"} />
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0EDE8]">
                  <SelectBox
                    value={u.role}
                    disabled={u.id === user?.id}
                    onChange={(e) =>
                      void handleRoleChange(u, e.target.value as UserRole)
                    }
                    className="h-[40px] w-44 px-3 text-[13px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
                  >
                    <option value="admin">Admin</option>
                    <option value="receptionist">Receptionist</option>
                    <option value="instructor">Instructor</option>
                    <option value="student">Student</option>
                    <option value="parent">Parent</option>
                  </SelectBox>
                  {u.id !== user?.id ? (
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(u)}
                      className="fg-press h-[40px] px-3 rounded-[6px] border border-[#EBD5D2] bg-[#FEF8F7] text-xs font-medium text-[#C23B2B] cursor-pointer"
                    >
                      {u.is_active ? "Deactivate" : "Activate"}
                    </button>
                  ) : (
                    <span className="text-xs text-[#8A8884]">Current</span>
                  )}
                </div>
              </div>
            )}
          />
        </div>
      )}

      {tab === "school" && isAdmin && (
        <div className="border border-[#EAE8E4] rounded-[6px] p-4 md:p-5 bg-white max-w-3xl fg-animate-fade">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 mb-4">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#D94E34] shrink-0" />
              <h2 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                Configurable School Policies & Pricing
              </h2>
            </div>
            {schoolCfg && (
              <span className="text-[11.5px] text-[#8A8884]">
                Last updated {formatDateTimeIST(schoolCfg.updated_at)}
              </span>
            )}
          </div>
          <form onSubmit={handleSaveSchoolConfig} className="space-y-4">
            <ErrorAlert message={cfgError} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className={labelCls}>School Display Name</label>
                <input
                  required
                  value={cfgForm.school_name}
                  onChange={(e) =>
                    setCfgForm((f) => ({ ...f, school_name: e.target.value }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Extra Lesson Price (INR / lesson)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={cfgForm.extra_lesson_price}
                  onChange={(e) =>
                    setCfgForm((f) => ({ ...f, extra_lesson_price: e.target.value }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Default GST Tax Rate (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  required
                  value={cfgForm.default_tax_rate_percent}
                  onChange={(e) =>
                    setCfgForm((f) => ({
                      ...f,
                      default_tax_rate_percent: e.target.value,
                    }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>
                  Minimum Activation Payment (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  required
                  value={cfgForm.min_activation_payment_percent}
                  onChange={(e) =>
                    setCfgForm((f) => ({
                      ...f,
                      min_activation_payment_percent: e.target.value,
                    }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>
                  Chargeable Cancellation Window (&lt; hours)
                </label>
                <input
                  type="number"
                  min={0}
                  max={72}
                  required
                  value={cfgForm.cancellation_cutoff_hours}
                  onChange={(e) =>
                    setCfgForm((f) => ({
                      ...f,
                      cancellation_cutoff_hours: Number(e.target.value),
                    }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Operating Start Hour (0–23)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  required
                  value={cfgForm.operating_start_hour}
                  onChange={(e) =>
                    setCfgForm((f) => ({
                      ...f,
                      operating_start_hour: Number(e.target.value),
                    }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Operating End Hour (1–24)</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  required
                  value={cfgForm.operating_end_hour}
                  onChange={(e) =>
                    setCfgForm((f) => ({
                      ...f,
                      operating_end_hour: Number(e.target.value),
                    }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Lesson Reminder Lead (hours)</label>
                <input
                  type="number"
                  min={1}
                  max={168}
                  required
                  value={cfgForm.reminder_lead_hours}
                  onChange={(e) =>
                    setCfgForm((f) => ({
                      ...f,
                      reminder_lead_hours: Number(e.target.value),
                    }))
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Home Pickup Buffer (minutes)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  required
                  value={cfgForm.pickup_buffer_minutes}
                  onChange={(e) =>
                    setCfgForm((f) => ({
                      ...f,
                      pickup_buffer_minutes: Number(e.target.value),
                    }))
                  }
                  className={inputCls}
                />
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <button type="submit" disabled={cfgSaving} className={btnPrimary}>
                {cfgSaving ? "Saving..." : "Save School Configuration"}
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === "audit" && isAdmin && (
        <div className="fg-animate-fade">
          <div className="mb-3 relative w-full sm:w-84">
            <Shield className="w-4 h-4 text-[#8A8884] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={entityFilter}
              onChange={(e) => {
                setEntityFilter(e.target.value);
                setAuditsPage(1);
              }}
              placeholder="Filter entity (e.g. invoice, booking)..."
              className="h-11 md:h-10 w-full pl-10 pr-3.5 text-[14px] md:text-[13.5px] border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717] placeholder:text-[#9C9993]"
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
            mobileRender={(a) => (
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[12.5px] text-[#D94E34] font-semibold">
                    {a.action}
                  </span>
                  <span className="text-[11.5px] text-[#8A8884] shrink-0">
                    {a.entity_type} #{a.entity_id}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[12px] text-[#57544F]">
                  <span>
                    User #{a.actor_user_id ?? "system"} (
                    {a.actor_role ? humanizeEnum(a.actor_role) : "System"})
                  </span>
                  <span className="text-[#8A8884] tabular-nums">
                    {formatDateTimeIST(a.created_at)}
                  </span>
                </div>
              </div>
            )}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
