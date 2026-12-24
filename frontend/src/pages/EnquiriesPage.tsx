import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Inbox, Plus, Search, UserPlus, CheckCircle2 } from "lucide-react";
import { ApiError } from "../api/client";
import { coursesApi, enquiriesApi } from "../api/services";
import type {
  Course,
  EnquiryMetrics,
  EnquirySource,
  GenderPreference,
  Lead,
  LeadFollowUp,
  LeadStatus,
  LessonBooking,
  TrialResult,
  VehicleInterest,
} from "../types/api";
import { formatDateTimeIST, humanizeEnum, todayLocalISO } from "../utils/format";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { KpiStrip } from "../components/ui/KpiStrip";
import { Tabs } from "../components/ui/Tabs";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Drawer, Modal } from "../components/ui/Modal";
import {
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
  SelectBox,
} from "../components/ui/FormControls";

export function EnquiriesPage() {
  const { notify } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [tabStatus, setTabStatus] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState("");
  const [metrics, setMetrics] = useState<EnquiryMetrics | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    phone: "",
    email: "",
    date_of_birth: "",
    source: "phone" as EnquirySource,
    vehicle_interest: "car" as VehicleInterest,
    interested_course_id: "",
    has_learner_license: false,
    requested_trial: false,
    pickup_address: "",
    preferred_schedule: "",
    preferred_instructor_gender: "any" as GenderPreference,
    notes: "",
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Detail Drawer
  const [selected, setSelected] = useState<Lead | null>(null);
  const [followUps, setFollowUps] = useState<LeadFollowUp[]>([]);
  const [trialBookings, setTrialBookings] = useState<LessonBooking[]>([]);
  const [fuChannel, setFuChannel] = useState<EnquirySource>("phone");
  const [fuNotes, setFuNotes] = useState("");
  const [trialDate, setTrialDate] = useState(todayLocalISO());
  const [trialTime, setTrialTime] = useState("08:00");
  const [trialDuration, setTrialDuration] = useState(30);
  const [trialGender, setTrialGender] = useState("");
  const [trialResult, setTrialResult] = useState<TrialResult>("passed");
  const [trialResultNotes, setTrialResultNotes] = useState("");
  const [convAddress, setConvAddress] = useState("");
  const [convPickup, setConvPickup] = useState(false);
  const [convGenderPref, setConvGenderPref] = useState<"any" | "female" | "male">("any");
  const [drawerErr, setDrawerErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, metricsRes, courseRes] = await Promise.all([
        enquiriesApi.list({
          q: search.trim() || undefined,
          lead_status: tabStatus !== "all" ? tabStatus : undefined,
          source: sourceFilter || undefined,
          page,
          page_size: 15,
        }),
        enquiriesApi.metrics(),
        coursesApi.list(true),
      ]);
      setLeads(listRes.items);
      setTotal(listRes.total);
      setMetrics(metricsRes);
      setCourses(courseRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load enquiries");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [page, tabStatus, sourceFilter]);

  const openLeadDrawer = async (lead: Lead) => {
    setSelected(lead);
    setDrawerErr(null);
    setConvAddress(lead.pickup_address || "");
    setConvPickup(Boolean(lead.pickup_address && lead.pickup_address.trim()));
    setConvGenderPref(lead.preferred_instructor_gender || "any");
    setTrialGender(
      lead.preferred_instructor_gender && lead.preferred_instructor_gender !== "any"
        ? lead.preferred_instructor_gender
        : ""
    );
    try {
      const [fu, tb] = await Promise.all([
        enquiriesApi.listFollowUps(lead.id),
        enquiriesApi.listTrialBookings(lead.id).catch(() => [] as LessonBooking[]),
      ]);
      setFollowUps(fu);
      setTrialBookings(tb);
    } catch {
      setFollowUps([]);
      setTrialBookings([]);
    }
  };

  useEffect(() => {
    const selParam = searchParams.get("selected");
    if (!selParam) return;
    const id = Number(selParam);
    if (!Number.isFinite(id) || id <= 0) return;
    enquiriesApi
      .get(id)
      .then((lead) => {
        void openLeadDrawer(lead);
      })
      .catch(() => {});
  }, [searchParams]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const payload: Record<string, unknown> = {
        full_name: form.full_name,
        phone: form.phone,
        source: form.source,
        vehicle_interest: form.vehicle_interest,
        has_learner_license: form.has_learner_license,
        requested_trial: form.requested_trial,
        preferred_instructor_gender: form.preferred_instructor_gender,
      };
      if (form.email.trim()) payload.email = form.email.trim();
      if (form.date_of_birth) payload.date_of_birth = form.date_of_birth;
      if (form.interested_course_id)
        payload.interested_course_id = Number(form.interested_course_id);
      if (form.pickup_address.trim())
        payload.pickup_address = form.pickup_address.trim();
      if (form.preferred_schedule.trim())
        payload.preferred_schedule = form.preferred_schedule.trim();
      if (form.notes.trim()) payload.notes = form.notes.trim();

      const created = await enquiriesApi.create(payload);
      notify(`Enquiry created for ${created.full_name}`);
      setCreateOpen(false);
      setForm({
        full_name: "",
        phone: "",
        email: "",
        date_of_birth: "",
        source: "phone",
        vehicle_interest: "car",
        interested_course_id: "",
        has_learner_license: false,
        requested_trial: false,
        pickup_address: "",
        preferred_schedule: "",
        preferred_instructor_gender: "any",
        notes: "",
      });
      loadData();
    } catch (err) {
      setCreateError(
        err instanceof ApiError ? err.detail : "Unable to create enquiry"
      );
    } finally {
      setCreating(false);
    }
  };

  const handleAddFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !fuNotes.trim()) return;
    setDrawerErr(null);
    setBusy(true);
    try {
      const item = await enquiriesApi.addFollowUp(selected.id, {
        channel: fuChannel,
        notes: fuNotes.trim(),
      });
      setFollowUps((prev) => [item, ...prev]);
      setFuNotes("");
      const updated = await enquiriesApi.get(selected.id);
      setSelected(updated);
      notify("Follow-up note recorded");
      loadData();
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Failed to save note");
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleTrial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setDrawerErr(null);
    setBusy(true);
    try {
      const startISO = `${trialDate}T${trialTime}:00+05:30`;
      const booking = await enquiriesApi.scheduleTrial(selected.id, {
        start_time: startISO,
        duration_minutes: trialDuration,
        preferred_instructor_gender: trialGender || undefined,
        pickup_required: Boolean(selected.pickup_address),
        pickup_address: selected.pickup_address || undefined,
      });
      const [updated, tb] = await Promise.all([
        enquiriesApi.get(selected.id),
        enquiriesApi.listTrialBookings(selected.id).catch(() => [] as LessonBooking[]),
      ]);
      setSelected(updated);
      setTrialBookings(tb);
      notify(`Trial booked (${booking.booking_number})`);
      loadData();
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Could not schedule trial lesson"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTrialResult = async () => {
    if (!selected) return;
    setDrawerErr(null);
    setBusy(true);
    try {
      const [updated, tb] = await Promise.all([
        enquiriesApi.recordTrialResult(selected.id, {
          result: trialResult,
          notes: trialResultNotes.trim() || undefined,
        }),
        enquiriesApi.listTrialBookings(selected.id).catch(() => [] as LessonBooking[]),
      ]);
      setSelected(updated);
      setTrialBookings(tb);
      notify("Trial result recorded");
      loadData();
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Failed to record trial result"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConvert = async () => {
    if (!selected) return;
    setDrawerErr(null);
    setBusy(true);
    try {
      const student = await enquiriesApi.convert(selected.id, {
        address: convAddress.trim() || undefined,
        pickup_address: selected.pickup_address || undefined,
        requires_pickup: convPickup,
        preferred_instructor_gender: convGenderPref,
      });
      notify(`Converted ${student.full_name} to Student profile`);
      setSelected(null);
      navigate(`/students/${student.id}`);
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Conversion failed"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (newStatus: LeadStatus) => {
    if (!selected) return;
    setDrawerErr(null);
    setBusy(true);
    try {
      const updated = await enquiriesApi.updateStatus(selected.id, newStatus);
      setSelected(updated);
      notify(`Enquiry status updated to ${humanizeEnum(newStatus)}`);
      loadData();
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Status transition invalid"
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={["Admissions", "Enquiries"]}
        title="Enquiries & Leads"
        subtitle="Capture calls, walk-ins, and WhatsApp leads, schedule trial lessons, and convert to learners"
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className={btnPrimary}
          >
            <Plus className="w-3.5 h-3.5" />
            New Enquiry
          </button>
        }
      />

      {metrics && (
        <KpiStrip
          items={[
            {
              label: "Total Enquiries",
              value: metrics.total_enquiries,
              icon: <Inbox className="w-4 h-4" />,
            },
            {
              label: "New / Contacted",
              value:
                (metrics.by_status["new"] || 0) +
                (metrics.by_status["contacted"] || 0),
              icon: <Search className="w-4 h-4" />,
            },
            {
              label: "Trial Pipeline",
              value:
                (metrics.by_status["trial_scheduled"] || 0) +
                (metrics.by_status["trial_completed"] || 0),
              icon: <UserPlus className="w-4 h-4" />,
            },
            {
              label: "Converted Learners",
              value: metrics.converted_count,
              icon: <CheckCircle2 className="w-4 h-4" />,
              hint: `${Number(metrics.conversion_rate_percent).toFixed(1).replace(/\.0$/, "")}% conversion`,
            },
          ]}
        />
      )}

      <Tabs
        activeTab={tabStatus}
        onChange={(t) => {
          setTabStatus(t);
          setPage(1);
        }}
        tabs={[
          { id: "all", label: "All Enquiries", mobileLabel: "All", count: metrics?.total_enquiries },
          { id: "new", label: "New", mobileLabel: "New", count: metrics?.by_status["new"] || 0 },
          {
            id: "trial_scheduled",
            label: "Trial Scheduled",
            mobileLabel: "Trial Sched",
            count: metrics?.by_status["trial_scheduled"] || 0,
          },
          {
            id: "trial_completed",
            label: "Trial Completed",
            mobileLabel: "Trial Done",
            count: metrics?.by_status["trial_completed"] || 0,
          },
          {
            id: "converted",
            label: "Converted",
            mobileLabel: "Converted",
            count: metrics?.by_status["converted"] || 0,
          },
        ]}
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 mb-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            loadData();
          }}
          className="flex items-center gap-2 w-full sm:w-auto"
        >
          <div className="relative flex-1 sm:flex-none min-w-0">
            <Search className="w-4 h-4 text-[#8A8884] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or phone..."
              className="h-11 md:h-10 rounded-[6px] border border-[#E2DFDA] bg-white pl-10 pr-3.5 text-[14px] md:text-[13.5px] text-[#171717] placeholder:text-[#9C9993] w-full sm:w-72 focus:outline-none focus:border-[#1C1C1B]"
            />
          </div>
          <button type="submit" className={btnSecondary}>
            Search
          </button>
        </form>

        <SelectBox
          value={sourceFilter}
          onChange={(e) => {
            setSourceFilter(e.target.value);
            setPage(1);
          }}
          className="h-11 md:h-10 w-full sm:w-auto sm:min-w-[160px] rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[15px] md:text-[13.5px] font-medium text-[#171717]"
        >
          <option value="">All Sources</option>
          <option value="phone">Phone</option>
          <option value="walk_in">Walk-in</option>
          <option value="whatsapp">WhatsApp</option>
        </SelectBox>
      </div>

      <DataTable
        rows={leads}
        keyField={(l) => l.id}
        loading={loading}
        error={error}
        page={page}
        pageSize={15}
        total={total}
        onPageChange={setPage}
        onRowClick={openLeadDrawer}
        mobileRender={(l) => (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium text-[14.5px] text-[#171717] truncate">
                  {l.full_name}
                </div>
                <div className="text-[12.5px] text-[#6E6C68] tabular-nums">
                  {l.phone} · {humanizeEnum(l.source)}
                </div>
              </div>
              <StatusBadge status={l.status} />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px] text-[#73706B]">
              <span>
                {humanizeEnum(l.vehicle_interest)} ·{" "}
                {l.has_learner_license ? "Has LL" : "Needs LL"}
              </span>
              <span>{l.requested_trial ? "Trial Req." : "Direct"}</span>
            </div>
          </div>
        )}
        columns={[
          {
            key: "name",
            header: "Prospective Learner",
            render: (l) => (
              <div>
                <div className="font-medium text-[#171717]">{l.full_name}</div>
                <div className="text-[12.5px] text-[#73706B]">
                  {l.phone} {l.email ? `• ${l.email}` : ""}
                </div>
              </div>
            ),
          },
          {
            key: "interest",
            header: "Vehicle & Licence",
            render: (l) => (
              <div>
                <div className="text-[13.5px] text-[#171717]">
                  {humanizeEnum(l.vehicle_interest)}
                </div>
                <div className="text-[12.5px] text-[#73706B]">
                  {l.has_learner_license ? "Has LL" : "Needs LL"} •{" "}
                  {l.requested_trial ? "Trial Req." : "Direct"}
                </div>
              </div>
            ),
          },
          {
            key: "source",
            header: "Source",
            render: (l) => humanizeEnum(l.source),
          },
          {
            key: "created",
            header: "Received",
            render: (l) => (
              <span className="tabular-nums">
                {formatDateTimeIST(l.created_at)}
              </span>
            ),
          },
          {
            key: "status",
            header: "Status",
            render: (l) => <StatusBadge status={l.status} />,
          },
        ]}
      />

      {/* Create Enquiry Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Learner Enquiry"
        subtitle="Capture intake details once — preserved automatically during conversion"
        maxWidth="max-w-2xl"
      >
        <ErrorAlert message={createError} />
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Full Name *</label>
              <input
                type="text"
                required
                minLength={2}
                value={form.full_name}
                onChange={(e) =>
                  setForm({ ...form, full_name: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Phone Number *</label>
              <input
                type="text"
                required
                minLength={7}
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
            <div>
              <label className={labelCls}>Source *</label>
              <SelectBox
                value={form.source}
                onChange={(e) =>
                  setForm({ ...form, source: e.target.value as EnquirySource })
                }
                className={inputCls}
              >
                <option value="phone">Phone Call</option>
                <option value="walk_in">Walk-in</option>
                <option value="whatsapp">WhatsApp</option>
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Vehicle Interest *</label>
              <SelectBox
                value={form.vehicle_interest}
                onChange={(e) =>
                  setForm({
                    ...form,
                    vehicle_interest: e.target.value as VehicleInterest,
                  })
                }
                className={inputCls}
              >
                <option value="car">Car (Dual-Control)</option>
                <option value="two_wheeler">Two-Wheeler (Scooter)</option>
                <option value="undecided">Undecided</option>
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Interested Course</label>
              <SelectBox
                value={form.interested_course_id}
                onChange={(e) =>
                  setForm({ ...form, interested_course_id: e.target.value })
                }
                className={inputCls}
              >
                <option value="">Select later</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (₹{c.price})
                  </option>
                ))}
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Preferred Schedule</label>
              <input
                type="text"
                value={form.preferred_schedule}
                onChange={(e) =>
                  setForm({ ...form, preferred_schedule: e.target.value })
                }
                placeholder="e.g. Morning 7–9 AM"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Pickup Location / Area</label>
            <input
              type="text"
              value={form.pickup_address}
              onChange={(e) =>
                setForm({ ...form, pickup_address: e.target.value })
              }
              placeholder="e.g. Kothrud, Pune"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>Instructor Gender Preference</label>
            <select
              value={form.preferred_instructor_gender}
              onChange={(e) =>
                setForm({
                  ...form,
                  preferred_instructor_gender: e.target.value as GenderPreference,
                })
              }
              className={inputCls}
            >
              <option value="any">Any Instructor</option>
              <option value="female">Woman Instructor Preferred</option>
              <option value="male">Male Instructor Preferred</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
              <input
                type="checkbox"
                checked={form.has_learner_license}
                onChange={(e) =>
                  setForm({ ...form, has_learner_license: e.target.checked })
                }
              />
              Already holds Learner's Licence
            </label>
            <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
              <input
                type="checkbox"
                checked={form.requested_trial}
                onChange={(e) =>
                  setForm({ ...form, requested_trial: e.target.checked })
                }
              />
              Requested Trial Lesson before enrolment
            </label>
          </div>

          <div>
            <label className={labelCls}>Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputCls}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={creating} className={btnPrimary}>
              {creating ? "Saving..." : "Create Enquiry"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Enquiry Workflow Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => {
          setSelected(null);
          if (searchParams.get("selected")) {
            searchParams.delete("selected");
            setSearchParams(searchParams, { replace: true });
          }
        }}
        title={selected?.full_name || "Enquiry"}
        subtitle={
          selected
            ? `${selected.phone} • ${humanizeEnum(selected.source)} • ${humanizeEnum(
                selected.vehicle_interest
              )}`
            : ""
        }
      >
        {selected && (
          <div className="space-y-5">
            <ErrorAlert message={drawerErr} />

            <div className="flex flex-wrap items-center justify-between gap-2.5 border border-[#EAE8E4] rounded-md p-3 bg-[#FAF9F7]">
              <div className="text-xs space-y-1">
                <div>
                  <span className="text-[#8A8884]">Current Stage: </span>
                  <StatusBadge status={selected.status} />
                  {selected.trial_result && (
                    <span className="ml-2 text-[#8A8884]">
                      Trial: {humanizeEnum(selected.trial_result)}
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] text-[#57544F]">
                  Instructor Pref:{" "}
                  <strong className="text-[#171717]">
                    {selected.preferred_instructor_gender === "female"
                      ? "Woman Instructor"
                      : selected.preferred_instructor_gender === "male"
                      ? "Male Instructor"
                      : "Any Instructor"}
                  </strong>
                  {selected.pickup_address ? ` • Pickup: ${selected.pickup_address}` : ""}
                </div>
              </div>
              {selected.status === "new" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleStatusChange("contacted")}
                  className={btnSecondary}
                >
                  Mark Contacted
                </button>
              )}
            </div>

            {trialBookings.length > 0 && (
              <div className="border border-[#EAE8E4] rounded-md p-3 bg-white space-y-2">
                <div className="text-xs font-semibold text-[#171717]">
                  Trial Lesson History ({trialBookings.length})
                </div>
                <div className="space-y-1.5">
                  {trialBookings.map((tb) => (
                    <div
                      key={tb.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs border border-[#F0EDE8] rounded px-2.5 py-2 bg-[#FAF9F7]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-medium text-[#171717]">
                          {tb.booking_number} · {formatDateTimeIST(tb.start_time)}
                        </div>
                        <div className="text-[11px] text-[#6E6C68]">
                          {tb.instructor_name || "Instructor"} ·{" "}
                          {tb.vehicle_label || "School Vehicle"}
                        </div>
                      </div>
                      <StatusBadge status={tb.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Trial Booking Section */}
            {!["converted", "lost", "trial_scheduled"].includes(
              selected.status
            ) && (
              <form
                onSubmit={handleScheduleTrial}
                className="border border-[#EAE8E4] rounded-md p-3.5 space-y-3"
              >
                <div className="text-xs font-semibold text-[#171717]">
                  Schedule Trial Lesson (Checks Shifts & Fleet Conflicts)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Date</label>
                    <input
                      type="date"
                      value={trialDate}
                      onChange={(e) => setTrialDate(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Start Time (IST)</label>
                    <input
                      type="time"
                      value={trialTime}
                      onChange={(e) => setTrialTime(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Duration (min)</label>
                    <select
                      value={trialDuration}
                      onChange={(e) => setTrialDuration(Number(e.target.value))}
                      className={inputCls}
                    >
                      <option value={30}>30 minutes</option>
                      <option value={45}>45 minutes</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Instructor Preference</label>
                    <select
                      value={trialGender}
                      onChange={(e) => setTrialGender(e.target.value)}
                      className={inputCls}
                    >
                      <option value="">Any Instructor</option>
                      <option value="female">Woman Instructor</option>
                      <option value="male">Male Instructor</option>
                    </select>
                  </div>
                </div>
                <button type="submit" disabled={busy} className={btnSecondary + " w-full sm:w-auto"}>
                  Schedule Trial Lesson
                </button>
              </form>
            )}

            {/* Record Trial Result */}
            {selected.status === "trial_scheduled" && (
              <div className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-[#171717]">
                  Complete Trial & Record Result
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={trialResult}
                    onChange={(e) =>
                      setTrialResult(e.target.value as TrialResult)
                    }
                    className={inputCls}
                  >
                    <option value="passed">Passed / Ready to Enrol</option>
                    <option value="needs_practice">Needs Practice</option>
                    <option value="not_interested">Not Interested</option>
                    <option value="no_show">No Show</option>
                  </select>
                  <input
                    type="text"
                    value={trialResultNotes}
                    onChange={(e) => setTrialResultNotes(e.target.value)}
                    placeholder="Trial notes..."
                    className={inputCls}
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleTrialResult}
                  className={btnPrimary + " w-full sm:w-auto"}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Save Trial Result
                </button>
              </div>
            )}

            {/* Convert to Student */}
            {!["converted", "lost"].includes(selected.status) && (
              <div className="border border-[#E2DFDA] bg-[#FAF9F7] rounded-[6px] p-4 space-y-2.5">
                <div className="text-[13px] font-semibold text-[#171717]">
                  Convert to Student Profile (Zero Re-entry)
                </div>
                {selected.requested_trial &&
                  selected.status !== "trial_completed" && (
                    <p className="text-xs text-[#9E3F2B]">
                      This lead requested a trial lesson; trial must be completed before conversion.
                    </p>
                  )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={convAddress}
                    onChange={(e) => setConvAddress(e.target.value)}
                    placeholder="Residential address"
                    className={inputCls}
                  />
                  <select
                    value={convGenderPref}
                    onChange={(e) =>
                      setConvGenderPref(
                        e.target.value as "any" | "female" | "male"
                      )
                    }
                    className={inputCls}
                  >
                    <option value="any">Any Instructor</option>
                    <option value="female">Prefer Woman Instructor</option>
                    <option value="male">Prefer Male Instructor</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={convPickup}
                    onChange={(e) => setConvPickup(e.target.checked)}
                  />
                  Requires home pickup
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConvert}
                  className={btnPrimary + " w-full sm:w-auto"}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Convert Enquiry to Student
                </button>
              </div>
            )}

            {/* Follow-up History */}
            <div className="border-t border-[#EAE8E4] pt-4">
              <div className="text-xs font-semibold text-[#171717] mb-2">
                Follow-Up Communication Log
              </div>
              <form onSubmit={handleAddFollowUp} className="flex flex-col sm:flex-row gap-2 mb-3">
                <select
                  value={fuChannel}
                  onChange={(e) =>
                    setFuChannel(e.target.value as EnquirySource)
                  }
                  className="h-11 sm:h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-2.5 text-xs font-medium text-[#171717]"
                >
                  <option value="phone">Phone</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="walk_in">Walk-in</option>
                </select>
                <div className="flex gap-2 flex-1 min-w-0">
                  <input
                    type="text"
                    value={fuNotes}
                    onChange={(e) => setFuNotes(e.target.value)}
                    placeholder="Add follow-up note..."
                    className={inputCls}
                  />
                  <button type="submit" disabled={busy} className={btnSecondary}>
                    Log
                  </button>
                </div>
              </form>
              <div className="space-y-2">
                {followUps.map((f) => (
                  <div
                    key={f.id}
                    className="rounded border border-[#F0EDE8] p-2.5 text-xs"
                  >
                    <div className="text-[#171717]">{f.notes}</div>
                    <div className="text-[11px] text-[#8A8884] mt-1">
                      {humanizeEnum(f.channel)} • {formatDateTimeIST(f.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
