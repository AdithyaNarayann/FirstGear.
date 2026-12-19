import React, { useEffect, useState } from "react";
import { Plus, UserCheck } from "lucide-react";
import { ApiError } from "../api/client";
import { instructorsApi } from "../api/services";
import type {
  CompensationModel,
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

  const toggleCategory = (cat: VehicleCategory) => {
    setForm((prev) => {
      const has = prev.categories.includes(cat);
      const next = has
        ? prev.categories.filter((c) => c !== cat)
        : [...prev.categories, cat];
      return { ...prev, categories: next.length > 0 ? next : [cat] };
    });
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
        columns={[
          {
            key: "name",
            header: "Instructor",
            render: (i) => (
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#8A8884]" />
                <div>
                  <div className="font-medium text-[#171717]">
                    {i.full_name}
                  </div>
                  <div className="text-[12.5px] text-[#73706B]">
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
                <div className="text-[12.5px] text-[#73706B]">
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
                    i.compensation_model
                  )})`
                : "Restricted",
          },
          {
            key: "status",
            header: "Status",
            render: (i) => <StatusBadge status={i.employment_status} />,
          },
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
    </div>
  );
}
