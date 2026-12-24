import React, { useEffect, useState } from "react";
import { Edit3, Plus, UserCheck } from "lucide-react";
import { ApiError } from "../api/client";
import { instructorsApi } from "../api/services";
import type {
  CompensationModel,
  EmploymentStatus,
  Instructor,
  InstructorGender,
  VehicleCategory,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { formatDateIST, formatINR, humanizeEnum } from "../utils/format";
import { PageHeader } from "../components/ui/PageHeader";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Modal } from "../components/ui/Modal";
import {
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
} from "../components/ui/FormControls";

export function InstructorsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.role === "admin";

  const [items, setItems] = useState<Instructor[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "",
    phone: "",
    gender: "female" as InstructorGender,
    licence_number: "",
    licence_expiry: "2032-12-31",
    experience_years: 3,
    joining_date: "2026-01-01",
    compensation_model: "hourly" as CompensationModel,
    compensation_rate: "350.00",
    categories: ["dual_control_car"] as VehicleCategory[],
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await instructorsApi.list({
        active_only: false,
        page,
        page_size: 20,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : "Failed to load instructors"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [page]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    try {
      const created = await instructorsApi.create({
        full_name: form.full_name,
        email: form.email,
        password: form.password,
        phone: form.phone,
        gender: form.gender,
        licence_number: form.licence_number,
        licence_expiry: form.licence_expiry,
        experience_years: form.experience_years,
        joining_date: form.joining_date,
        compensation_model: form.compensation_model,
        compensation_rate: form.compensation_rate,
        vehicle_categories: form.categories,
      });
      notify(`Created instructor ${created.full_name}`);
      setOpen(false);
      load();
    } catch (err) {
      setFormErr(
        err instanceof ApiError ? err.detail : "Failed to create instructor"
      );
    }
  };

  const [editInst, setEditInst] = useState<Instructor | null>(null);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    full_name: "",
    phone: "",
    gender: "female" as InstructorGender,
    employment_status: "active" as EmploymentStatus,
    licence_number: "",
    licence_expiry: "",
    experience_years: 0,
    compensation_model: "hourly" as CompensationModel,
    compensation_rate: "350.00",
    is_active: true,
    categories: ["dual_control_car"] as VehicleCategory[],
  });

  const toggleCategory = (cat: VehicleCategory) => {
    setForm((prev) => {
      const has = prev.categories.includes(cat);
      const next = has
        ? prev.categories.filter((c) => c !== cat)
        : [...prev.categories, cat];
      return { ...prev, categories: next.length > 0 ? next : [cat] };
    });
  };

  const openEdit = (inst: Instructor) => {
    setEditInst(inst);
    setEditErr(null);
    setEditForm({
      full_name: inst.full_name,
      phone: inst.phone || "",
      gender: inst.gender,
      employment_status: inst.employment_status,
      licence_number: inst.licence_number || "",
      licence_expiry: inst.licence_expiry || "",
      experience_years: inst.experience_years,
      compensation_model: inst.compensation_model || "hourly",
      compensation_rate: inst.compensation_rate || "350.00",
      is_active: inst.is_active,
      categories:
        inst.vehicle_categories.length > 0
          ? inst.vehicle_categories
          : ["dual_control_car"],
    });
  };

  const toggleEditCategory = (cat: VehicleCategory) => {
    setEditForm((prev) => {
      const has = prev.categories.includes(cat);
      const next = has
        ? prev.categories.filter((c) => c !== cat)
        : [...prev.categories, cat];
      return { ...prev, categories: next.length > 0 ? next : [cat] };
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editInst) return;
    setEditErr(null);
    try {
      const patch: Record<string, unknown> = {
        full_name: editForm.full_name.trim(),
        gender: editForm.gender,
        employment_status: editForm.employment_status,
        experience_years: Number(editForm.experience_years) || 0,
        compensation_model: editForm.compensation_model,
        compensation_rate: editForm.compensation_rate,
        is_active: editForm.is_active,
      };
      if (editForm.phone.trim()) patch.phone = editForm.phone.trim();
      if (editForm.licence_number.trim())
        patch.licence_number = editForm.licence_number.trim();
      if (editForm.licence_expiry) patch.licence_expiry = editForm.licence_expiry;

      await instructorsApi.update(editInst.id, patch);
      await instructorsApi.updateCategories(editInst.id, editForm.categories);
      notify(`Updated instructor ${editForm.full_name}`);
      setEditInst(null);
      load();
    } catch (err) {
      setEditErr(
        err instanceof ApiError ? err.detail : "Failed to update instructor"
      );
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={["Operations", "Instructors"]}
        title="Instructors"
        subtitle="Manage instructor profiles, gender preference matching, qualified vehicle categories, and pay rates"
        actions={
          isAdmin && (
            <button
              type="button"
              onClick={() => {
                setFormErr(null);
                setOpen(true);
              }}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Instructor
            </button>
          )
        }
      />

      <DataTable
        rows={items}
        keyField={(i) => i.id}
        loading={loading}
        error={error}
        page={page}
        pageSize={20}
        total={total}
        onPageChange={setPage}
        mobileRender={(i) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium text-[14.5px] text-[#171717] truncate">
                  {i.full_name}
                </div>
                <div className="text-[12px] text-[#6E6C68]">
                  {i.employee_code} · {i.phone || "—"} · {i.experience_years} yrs
                </div>
              </div>
              <StatusBadge status={i.employment_status} />
            </div>
            <div className="space-y-2 pt-2 border-t border-[#F0EDE8] text-[12px] text-[#57544F]">
              <div>{i.vehicle_categories.map(humanizeEnum).join(", ")}</div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#171717] tabular-nums">
                  {i.compensation_rate
                    ? `${formatINR(i.compensation_rate)} / ${
                        i.compensation_model === "per_lesson" ? "lesson" : "hr"
                      }`
                    : "Rate restricted"}
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => openEdit(i)}
                    className={btnSecondary + " !px-3.5 !text-[12.5px] shrink-0"}
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        columns={[
          {
            key: "name",
            header: "Instructor",
            render: (i) => (
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#8A8984]" />
                <div>
                  <div className="font-medium text-[#141413]">
                    {i.full_name}
                  </div>
                  <div className="text-[12.5px] text-[#6B6A65]">
                    {i.employee_code} • {i.phone || "—"}
                  </div>
                </div>
              </div>
            ),
          },
          {
            key: "gender",
            header: "Gender",
            render: (i) => humanizeEnum(i.gender),
          },
          {
            key: "cats",
            header: "Qualified Categories",
            render: (i) =>
              i.vehicle_categories.map(humanizeEnum).join(", "),
          },
          {
            key: "exp",
            header: "Experience / Joined",
            render: (i) => (
              <div>
                <div>{i.experience_years} yrs</div>
                <div className="text-[12.5px] text-[#6B6A65]">
                  {formatDateIST(i.joining_date)}
                </div>
              </div>
            ),
          },
          {
            key: "comp",
            header: "Compensation",
            render: (i) =>
              i.compensation_rate
                ? `${formatINR(i.compensation_rate)} (${humanizeEnum(
                    i.compensation_model || "hourly"
                  )})`
                : "Restricted",
          },
          {
            key: "status",
            header: "Status",
            render: (i) => <StatusBadge status={i.employment_status} />,
          },
          ...(isAdmin
            ? [
                {
                  key: "actions",
                  header: "",
                  render: (i: Instructor) => (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEdit(i);
                      }}
                      className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  ),
                },
              ]
            : []),
        ]}
      />

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Register New Instructor"
        subtitle="Atomically provisions INSTRUCTOR login account and profile"
        maxWidth="max-w-2xl"
      >
        <ErrorAlert message={formErr} />
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Full Name *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Email *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Initial Password *</label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Phone *</label>
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Gender *</label>
              <select
                value={form.gender}
                onChange={(e) =>
                  setForm({ ...form, gender: e.target.value as InstructorGender })
                }
                className={inputCls}
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Driving Licence # *</label>
              <input
                type="text"
                required
                value={form.licence_number}
                onChange={(e) =>
                  setForm({ ...form, licence_number: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Licence Expiry *</label>
              <input
                type="date"
                required
                value={form.licence_expiry}
                onChange={(e) =>
                  setForm({ ...form, licence_expiry: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Joining Date *</label>
              <input
                type="date"
                required
                value={form.joining_date}
                onChange={(e) =>
                  setForm({ ...form, joining_date: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Compensation Model</label>
              <select
                value={form.compensation_model}
                onChange={(e) =>
                  setForm({
                    ...form,
                    compensation_model: e.target.value as CompensationModel,
                  })
                }
                className={inputCls}
              >
                <option value="hourly">Hourly</option>
                <option value="per_lesson">Per Lesson</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Rate (INR) *</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.compensation_rate}
                onChange={(e) =>
                  setForm({ ...form, compensation_rate: e.target.value })
                }
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Vehicle Categories Qualified to Teach</label>
            <div className="flex flex-wrap gap-4 pt-1">
              {(
                [
                  "dual_control_car",
                  "scooter",
                  "simulator",
                  "other",
                ] as VehicleCategory[]
              ).map((cat) => (
                <label
                  key={cat}
                  className="flex items-center gap-2 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form.categories.includes(cat)}
                    onChange={() => toggleCategory(cat)}
                  />
                  {humanizeEnum(cat)}
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Create Instructor
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editInst)}
        onClose={() => setEditInst(null)}
        title={`Edit Instructor${editInst ? `: ${editInst.full_name}` : ""}`}
        subtitle="Update contact, licence, employment status, compensation, and vehicle qualifications"
        maxWidth="max-w-2xl"
      >
        <ErrorAlert message={editErr} />
        <form onSubmit={handleEdit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Full Name *</label>
              <input
                type="text"
                required
                value={editForm.full_name}
                onChange={(e) =>
                  setEditForm({ ...editForm, full_name: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input
                type="text"
                value={editForm.phone}
                onChange={(e) =>
                  setEditForm({ ...editForm, phone: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Gender *</label>
              <select
                value={editForm.gender}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    gender: e.target.value as InstructorGender,
                  })
                }
                className={inputCls}
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Employment Status *</label>
              <select
                value={editForm.employment_status}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    employment_status: e.target.value as EmploymentStatus,
                  })
                }
                className={inputCls}
              >
                <option value="active">Active</option>
                <option value="on_leave">On Leave</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Driving Licence #</label>
              <input
                type="text"
                value={editForm.licence_number}
                onChange={(e) =>
                  setEditForm({ ...editForm, licence_number: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Licence Expiry</label>
              <input
                type="date"
                value={editForm.licence_expiry}
                onChange={(e) =>
                  setEditForm({ ...editForm, licence_expiry: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Experience (Years)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={editForm.experience_years}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    experience_years: Number(e.target.value),
                  })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Compensation Model</label>
              <select
                value={editForm.compensation_model}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    compensation_model: e.target.value as CompensationModel,
                  })
                }
                className={inputCls}
              >
                <option value="hourly">Hourly</option>
                <option value="per_lesson">Per Lesson</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Rate (INR) *</label>
              <input
                type="number"
                step="0.01"
                required
                value={editForm.compensation_rate}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    compensation_rate: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs text-[#575652] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.is_active}
                  onChange={(e) =>
                    setEditForm({ ...editForm, is_active: e.target.checked })
                  }
                />
                Instructor active for new lesson assignments
              </label>
            </div>
          </div>

          <div>
            <label className={labelCls}>Vehicle Categories Qualified to Teach</label>
            <div className="flex flex-wrap gap-4 pt-1">
              {(
                [
                  "dual_control_car",
                  "scooter",
                  "simulator",
                  "other",
                ] as VehicleCategory[]
              ).map((cat) => (
                <label
                  key={cat}
                  className="flex items-center gap-2 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={editForm.categories.includes(cat)}
                    onChange={() => toggleEditCategory(cat)}
                  />
                  {humanizeEnum(cat)}
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditInst(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Changes
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
