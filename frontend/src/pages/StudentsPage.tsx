import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { GraduationCap, Plus, Search } from "lucide-react";
import { ApiError } from "../api/client";
import { studentsApi } from "../api/services";
import type { GenderPreference, Student } from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { formatDateIST, humanizeEnum } from "../utils/format";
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

export function StudentsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [items, setItems] = useState<Student[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    phone: "",
    email: "",
    date_of_birth: "",
    address: "",
    pickup_address: "",
    requires_pickup: false,
    has_learner_license: false,
    preferred_instructor_gender: "any" as GenderPreference,
  });
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const isStaff = user?.role === "admin" || user?.role === "receptionist";

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await studentsApi.list({
        q: q.trim() || undefined,
        page,
        page_size: 20,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load students");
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
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        full_name: form.full_name,
        phone: form.phone,
        requires_pickup: form.requires_pickup,
        has_learner_license: form.has_learner_license,
        preferred_instructor_gender: form.preferred_instructor_gender,
      };
      if (form.email.trim()) payload.email = form.email.trim();
      if (form.date_of_birth) payload.date_of_birth = form.date_of_birth;
      if (form.address.trim()) payload.address = form.address.trim();
      if (form.pickup_address.trim())
        payload.pickup_address = form.pickup_address.trim();

      const stu = await studentsApi.create(payload);
      notify(`Registered student ${stu.full_name}`);
      setCreateOpen(false);
      navigate(`/students/${stu.id}`);
    } catch (err) {
      setFormErr(
        err instanceof ApiError ? err.detail : "Failed to register student"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={["Learners", "Students"]}
        title="Students"
        subtitle="Learner profiles, licence eligibility, guardians, enrolments, and complete history"
        actions={
          isStaff && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              Register Student
            </button>
          )
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 mb-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            load();
          }}
          className="flex items-center gap-2 w-full sm:w-auto"
        >
          <div className="relative flex-1 sm:flex-none min-w-0">
            <Search className="w-4 h-4 text-[#8A8884] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or phone..."
              className="h-11 md:h-10 rounded-[6px] border border-[#E2DFDA] bg-white pl-10 pr-3.5 text-[14px] md:text-[13.5px] text-[#171717] placeholder:text-[#9C9993] w-full sm:w-72 focus:outline-none focus:border-[#1C1C1B]"
            />
          </div>
          <button type="submit" className={btnSecondary}>
            Search
          </button>
        </form>
        <div className="text-xs text-[#8A8884] flex items-center gap-1.5">
          <GraduationCap className="w-4 h-4 text-[#8A8884]" />
          <span className="tabular-nums">{total} records</span>
        </div>
      </div>

      <DataTable
        rows={items}
        keyField={(s) => s.id}
        loading={loading}
        error={error}
        page={page}
        pageSize={20}
        total={total}
        onPageChange={setPage}
        onRowClick={(s) => navigate(`/students/${s.id}`)}
        mobileRender={(s) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium text-[14.5px] text-[#171717] truncate">
                  {s.full_name}
                </div>
                <div className="text-[12.5px] text-[#6E6C68] tabular-nums truncate">
                  {s.phone} {s.email ? `· ${s.email}` : ""}
                </div>
              </div>
              <StatusBadge status={s.licence_status} />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px] text-[#73706B]">
              <span className="truncate">
                {s.requires_pickup ? s.pickup_address || "Pickup Yes" : "At School"}
              </span>
              <StatusBadge
                status={s.user_id ? "active" : "pending"}
                label={s.user_id ? "Portal Linked" : "No Portal"}
                className="!text-[11.5px]"
              />
            </div>
          </div>
        )}
        columns={[
          {
            key: "name",
            header: "Learner",
            render: (s) => (
              <div>
                <div className="font-medium text-[#171717]">{s.full_name}</div>
                <div className="text-[12.5px] text-[#73706B]">
                  {s.phone} {s.email ? `• ${s.email}` : ""}
                </div>
              </div>
            ),
          },
          {
            key: "dob",
            header: "DOB",
            render: (s) => formatDateIST(s.date_of_birth),
          },
          {
            key: "pref",
            header: "Pickup & Preference",
            render: (s) => (
              <div>
                <div className="text-[13.5px] text-[#171717]">
                  {s.requires_pickup ? s.pickup_address || "Pickup Yes" : "At School"}
                </div>
                <div className="text-[12.5px] text-[#73706B]">
                  Instructor: {humanizeEnum(s.preferred_instructor_gender)}
                </div>
              </div>
            ),
          },
          {
            key: "licence",
            header: "Licence Status",
            render: (s) => <StatusBadge status={s.licence_status} />,
          },
          {
            key: "account",
            header: "Portal Login",
            render: (s) => (
              <StatusBadge
                status={s.user_id ? "active" : "pending"}
                label={s.user_id ? "Linked" : "Not Linked"}
              />
            ),
          },
        ]}
      />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register Student"
        subtitle="Creates a learner record directly (with age eligibility checks)"
        maxWidth="max-w-xl"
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
              <label className={labelCls}>Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Date of Birth</label>
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) =>
                  setForm({ ...form, date_of_birth: e.target.value })
                }
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Address</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Pickup Address</label>
              <input
                type="text"
                value={form.pickup_address}
                onChange={(e) =>
                  setForm({ ...form, pickup_address: e.target.value })
                }
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label className={labelCls}>Instructor Preference</label>
              <select
                value={form.preferred_instructor_gender}
                onChange={(e) =>
                  setForm({
                    ...form,
                    preferred_instructor_gender: e.target
                      .value as GenderPreference,
                  })
                }
                className={inputCls}
              >
                <option value="any">Any</option>
                <option value="female">Woman Instructor</option>
                <option value="male">Male Instructor</option>
              </select>
            </div>
            <div className="pt-4 space-y-1.5">
              <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.requires_pickup}
                  onChange={(e) =>
                    setForm({ ...form, requires_pickup: e.target.checked })
                  }
                />
                Home Pickup Required
              </label>
              <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.has_learner_license}
                  onChange={(e) =>
                    setForm({ ...form, has_learner_license: e.target.checked })
                  }
                />
                Holds Learner's Licence
              </label>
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
            <button type="submit" disabled={submitting} className={btnPrimary}>
              {submitting ? "Saving..." : "Register Student"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
