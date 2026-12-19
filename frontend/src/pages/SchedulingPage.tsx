import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
} from "lucide-react";
import { ApiError } from "../api/client";
import {
  enrollmentsApi,
  fleetApi,
  instructorsApi,
  lessonsApi,
  schedulingApi,
} from "../api/services";
import type {
  AvailableSlot,
  CreditBalance,
  DrivingSkill,
  Enrollment,
  Instructor,
  InstructorLeave,
  LessonBooking,
  Shift,
  Vehicle,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  formatDateIST,
  formatDateTimeIST,
  formatTimeIST,
  humanizeEnum,
  todayLocalISO,
} from "../utils/format";

const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatDayRanges(days: number[]): string {
  const sorted = Array.from(new Set(days)).sort((a, b) => a - b);
  if (sorted.length === 0) return "—";
  const parts: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      parts.push(
        start === end
          ? DAY_SHORT[start]
          : end === start + 1
          ? `${DAY_SHORT[start]}, ${DAY_SHORT[end]}`
          : `${DAY_SHORT[start]} – ${DAY_SHORT[end]}`
      );
      start = sorted[i];
      end = sorted[i];
    }
  }
  parts.push(
    start === end
      ? DAY_SHORT[start]
      : end === start + 1
      ? `${DAY_SHORT[start]}, ${DAY_SHORT[end]}`
      : `${DAY_SHORT[start]} – ${DAY_SHORT[end]}`
  );
  return parts.join(", ");
}
import { PageHeader } from "../components/ui/PageHeader";
import { Tabs } from "../components/ui/Tabs";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Drawer, Modal } from "../components/ui/Modal";
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
} from "../components/ui/FormControls";

export function SchedulingPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const isInstructor = user?.role === "instructor";
  const canBook =
    user?.role === "admin" ||
    user?.role === "receptionist" ||
    user?.role === "student";

  const [tab, setTab] = useState("bookings");
  const [viewMode, setViewMode] = useState<"calendar" | "table">("calendar");
  const [calendarDate, setCalendarDate] = useState(todayLocalISO());
  const [bookings, setBookings] = useState<LessonBooking[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reference data
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [skills, setSkills] = useState<DrivingSkill[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [leaves, setLeaves] = useState<InstructorLeave[]>([]);

  // Book Modal
  const [bookOpen, setBookOpen] = useState(false);
  const [selectedEnrId, setSelectedEnrId] = useState<number | "">("");
  const [enrCredits, setEnrCredits] = useState<CreditBalance[]>([]);
  const [selectedCompId, setSelectedCompId] = useState<number | "">("");
  const [slotDate, setSlotDate] = useState(todayLocalISO());
  const [genderPref, setGenderPref] = useState<string>("");
  const [prefInstId, setPrefInstId] = useState<string>("");
  const [prefVehId, setPrefVehId] = useState<string>("");
  const [pickupReq, setPickupReq] = useState(false);
  const [pickupAddr, setPickupAddr] = useState("");
  const [availSlots, setAvailSlots] = useState<AvailableSlot[]>([]);
  const [selectedStartISO, setSelectedStartISO] = useState("");
  const [customTime, setCustomTime] = useState("07:00");
  const [bookingErr, setBookingErr] = useState<string | null>(null);
  const [altSlots, setAltSlots] = useState<AvailableSlot[]>([]);
  const [bookingBusy, setBookingBusy] = useState(false);

  // Booking Detail Drawer
  const [activeBooking, setActiveBooking] = useState<LessonBooking | null>(null);
  const [bookingEvents, setBookingEvents] = useState<Record<string, unknown>[]>([]);
  const [reschedDate, setReschedDate] = useState(todayLocalISO());
  const [reschedTime, setReschedTime] = useState("09:00");
  const [cancelReason, setCancelReason] = useState("Learner requested cancellation");
  const [drawerErr, setDrawerErr] = useState<string | null>(null);
  const [drawerAltSlots, setDrawerAltSlots] = useState<AvailableSlot[]>([]);

  // Complete Lesson Modal
  const [evalOpen, setEvalOpen] = useState(false);
  const [evalRating, setEvalRating] = useState(4);
  const [evalNotes, setEvalNotes] = useState("");
  const [evalWeak, setEvalWeak] = useState("");
  const [evalNext, setEvalNext] = useState("");
  const [skillInputs, setSkillInputs] = useState<
    Record<number, { selected: boolean; rating: number; weak: boolean }>
  >({});

  // Leave / Shift Forms
  const [leaveType, setLeaveType] = useState("sick");
  const [leaveStart, setLeaveStart] = useState(`${todayLocalISO()}T06:00`);
  const [leaveEnd, setLeaveEnd] = useState(`${todayLocalISO()}T20:00`);
  const [leaveReason, setLeaveReason] = useState("");
  const [leaveInstId, setLeaveInstId] = useState<number | "">("");

  const loadBookings = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await schedulingApi.listBookings({
        booking_status: statusFilter || undefined,
        page,
        page_size: viewMode === "table" ? 15 : 50,
      });
      setBookings(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : "Failed to load timetable"
      );
    } finally {
      setLoading(false);
    }
  };

  const loadRefs = async () => {
    try {
      const [instRes, vehRes, skRes] = await Promise.all([
        instructorsApi.list({ active_only: true, page: 1, page_size: 50 }),
        fleetApi.listVehicles({ active_only: true, page: 1, page_size: 50 }),
        lessonsApi.listSkills(),
      ]);
      setInstructors(instRes.items);
      setVehicles(vehRes.items);
      setSkills(skRes);

      if (canBook && user?.role !== "instructor") {
        const enrRes = await enrollmentsApi.list({ page: 1, page_size: 50 });
        setEnrollments(enrRes.items.filter((e) => e.status === "active"));
      }
      if (isStaff || isInstructor) {
        const [sh, lv] = await Promise.all([
          schedulingApi.listShifts(),
          schedulingApi.listLeaves(),
        ]);
        setShifts(sh);
        setLeaves(lv);
      }
    } catch {
      // ignore non-critical reference loads for restricted roles
    }
  };

  useEffect(() => {
    loadRefs();
  }, []);

  useEffect(() => {
    loadBookings();
  }, [page, statusFilter, viewMode]);

  useEffect(() => {
    if (!selectedEnrId) {
      setEnrCredits([]);
      setSelectedCompId("");
      return;
    }
    enrollmentsApi.credits(Number(selectedEnrId)).then((list) => {
      const bookable = list.filter((c) =>
        [
          "driving_lesson",
          "simulator_session",
          "road_signs_class",
          "theory_access",
        ].includes(c.component_type)
      );
      setEnrCredits(bookable);
      if (bookable.length > 0) setSelectedCompId(bookable[0].component_id);
    });
  }, [selectedEnrId]);

  const currentComp = useMemo(
    () => enrCredits.find((c) => c.component_id === Number(selectedCompId)),
    [enrCredits, selectedCompId]
  );

  const fetchSlots = async () => {
    setBookingErr(null);
    const duration = currentComp?.duration_minutes || 45;
    const category =
      currentComp?.component_type === "simulator_session"
        ? "simulator"
        : currentComp?.vehicle_type || "dual_control_car";
    try {
      const list = await schedulingApi.availableSlots({
        target_date: slotDate,
        duration_minutes: duration,
        vehicle_category: category,
        gender_preference: genderPref || undefined,
        instructor_id: prefInstId ? Number(prefInstId) : undefined,
        vehicle_id: prefVehId ? Number(prefVehId) : undefined,
        slot_step_minutes: 30,
      });
      setAvailSlots(list);
      if (list.length > 0) {
        setSelectedStartISO(list[0].start_time);
      } else {
        setSelectedStartISO("");
      }
    } catch (err) {
      setBookingErr(
        err instanceof ApiError ? err.detail : "Could not check availability"
      );
    }
  };

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnrId) return;
    setBookingErr(null);
    setAltSlots([]);
    setBookingBusy(true);
    const startISO = selectedStartISO || `${slotDate}T${customTime}:00+05:30`;
    try {
      const b = await schedulingApi.book({
        enrollment_id: Number(selectedEnrId),
        enrollment_component_id: selectedCompId
          ? Number(selectedCompId)
          : undefined,
        start_time: startISO,
        instructor_id: prefInstId ? Number(prefInstId) : undefined,
        vehicle_id: prefVehId ? Number(prefVehId) : undefined,
        pickup_required: pickupReq,
        pickup_address: pickupAddr.trim() || undefined,
        preferred_instructor_gender: genderPref || undefined,
      });
      notify(
        `Lesson booked (${b.booking_number}) with ${b.instructor_name || "Instructor"}`
      );
      setBookOpen(false);
      loadBookings();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.detail : "Booking could not be confirmed";
      setBookingErr(msg);
      // Automatically suggest alternative slots on constraint failure
      try {
        const duration = currentComp?.duration_minutes || 45;
        const category =
          currentComp?.component_type === "simulator_session"
            ? "simulator"
            : currentComp?.vehicle_type || "dual_control_car";
        const alts = await schedulingApi.availableSlots({
          target_date: slotDate,
          duration_minutes: duration,
          vehicle_category: category,
          gender_preference: genderPref || undefined,
        });
        setAltSlots(alts.slice(0, 6));
      } catch {
        setAltSlots([]);
      }
    } finally {
      setBookingBusy(false);
    }
  };

  const openBookingDrawer = async (b: LessonBooking) => {
    setActiveBooking(b);
    setDrawerErr(null);
    setDrawerAltSlots([]);
    try {
      setBookingEvents(await schedulingApi.bookingEvents(b.id));
    } catch {
      setBookingEvents([]);
    }
  };

  const handleReschedule = async () => {
    if (!activeBooking) return;
    setDrawerErr(null);
    setDrawerAltSlots([]);
    try {
      const updated = await schedulingApi.reschedule(activeBooking.id, {
        new_start_time: `${reschedDate}T${reschedTime}:00+05:30`,
        notes: "Rescheduled via ERP",
      });
      notify(`Rescheduled ${updated.booking_number}`);
      await loadBookings();
      await openBookingDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Reschedule failed");
      try {
        const alts = await schedulingApi.availableSlots({
          target_date: reschedDate,
          duration_minutes: 45,
          vehicle_category: "dual_control_car",
        });
        setDrawerAltSlots(alts.slice(0, 4));
      } catch {
        setDrawerAltSlots([]);
      }
    }
  };

  const handleCancel = async () => {
    if (!activeBooking) return;
    setDrawerErr(null);
    try {
      const updated = await schedulingApi.cancel(activeBooking.id, cancelReason);
      notify(
        updated.status === "cancelled_late"
          ? "Cancelled inside 3-hour cutoff — 1 credit consumed per policy"
          : "Cancelled early — credit preserved"
      );
      await loadBookings();
      await openBookingDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Cancellation failed");
    }
  };

  const openCompleteModal = () => {
    const initial: Record<
      number,
      { selected: boolean; rating: number; weak: boolean }
    > = {};
    skills.slice(0, 3).forEach((s) => {
      initial[s.id] = { selected: true, rating: 4, weak: false };
    });
    setSkillInputs(initial);
    setEvalNotes("");
    setEvalWeak("");
    setEvalNext("");
    setEvalOpen(true);
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBooking) return;
    const chosen = Object.entries(skillInputs)
      .filter(([, v]) => v.selected)
      .map(([sid, v]) => ({
        skill_id: Number(sid),
        rating: v.rating,
        weak_area_flagged: v.weak,
      }));
    if (chosen.length === 0) {
      setDrawerErr("Select at least one skill practised");
      return;
    }
    try {
      await lessonsApi.completeLesson(activeBooking.id, {
        overall_rating: evalRating,
        summary_notes: evalNotes,
        weak_areas: evalWeak.trim() || undefined,
        recommended_next_practice: evalNext.trim() || undefined,
        skills_practised: chosen,
      });
      notify("Lesson completed, evaluation saved, and credit updated");
      setEvalOpen(false);
      setActiveBooking(null);
      loadBookings();
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Failed to complete lesson"
      );
    }
  };

  const handleNoShow = async () => {
    if (!activeBooking) return;
    try {
      const updated = await lessonsApi.markNoShow(activeBooking.id);
      notify("Marked as learner no-show");
      await loadBookings();
      await openBookingDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Action failed");
    }
  };

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (isInstructor) {
        await schedulingApi.requestLeave({
          leave_type: leaveType,
          start_at: `${leaveStart}:00+05:30`,
          end_at: `${leaveEnd}:00+05:30`,
          reason: leaveReason,
        });
        notify("Leave request submitted");
      } else {
        await schedulingApi.createLeave({
          instructor_id: Number(leaveInstId),
          leave_type: leaveType,
          start_at: `${leaveStart}:00+05:30`,
          end_at: `${leaveEnd}:00+05:30`,
          reason: leaveReason,
        });
        notify("Instructor leave recorded");
      }
      setLeaveReason("");
      loadRefs();
      loadBookings();
    } catch (err) {
      notify(
        err instanceof ApiError ? err.detail : "Leave submission failed",
        "error"
      );
    }
  };

  const handleLeaveReview = async (leaveId: number, approve: boolean) => {
    try {
      await schedulingApi.reviewLeave(leaveId, approve);
      notify(approve ? "Leave approved" : "Leave rejected");
      loadRefs();
      loadBookings();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Review failed", "error");
    }
  };

  // Condense identical weekly shifts into readable day-span rows
  const shiftSummaryRows = useMemo(() => {
    type SummaryRow = {
      key: string;
      instructor_id: number;
      shift_type: Shift["shift_type"];
      day_label: string;
      hours: string;
    };
    const weeklyMap = new Map<
      string,
      {
        instructor_id: number;
        shift_type: Shift["shift_type"];
        start_time: string;
        end_time: string;
        days: number[];
      }
    >();
    const datedRows: SummaryRow[] = [];

    for (const s of shifts) {
      const start = s.start_time.slice(0, 5);
      const end = s.end_time.slice(0, 5);
      if (s.shift_date) {
        datedRows.push({
          key: `date-${s.id}`,
          instructor_id: s.instructor_id,
          shift_type: s.shift_type,
          day_label: formatDateIST(s.shift_date),
          hours: `${start} – ${end}`,
        });
      } else {
        const k = `${s.instructor_id}|${s.shift_type}|${start}|${end}`;
        const existing = weeklyMap.get(k);
        if (existing) {
          if (s.day_of_week !== null) existing.days.push(s.day_of_week);
        } else {
          weeklyMap.set(k, {
            instructor_id: s.instructor_id,
            shift_type: s.shift_type,
            start_time: start,
            end_time: end,
            days: s.day_of_week !== null ? [s.day_of_week] : [],
          });
        }
      }
    }

    const recurringRows: SummaryRow[] = Array.from(weeklyMap.entries()).map(
      ([key, v]) => ({
        key: `wk-${key}`,
        instructor_id: v.instructor_id,
        shift_type: v.shift_type,
        day_label: formatDayRanges(v.days),
        hours: `${v.start_time} – ${v.end_time}`,
      })
    );

    return [...recurringRows, ...datedRows];
  }, [shifts]);

  // Group bookings for selected day calendar (06:00 - 20:00 IST)
  const dayBookings = useMemo(() => {
    return bookings
      .filter((b) => {
        const localDate = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(b.start_time));
        return localDate === calendarDate;
      })
      .sort(
        (a, b) =>
          new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
      );
  }, [bookings, calendarDate]);

  return (
    <div>
      <PageHeader
        breadcrumbs={["Operations", "Lesson Scheduling"]}
        title="Scheduling & Timetable"
        subtitle="Operating hours 06:00 AM – 08:00 PM IST • Database-enforced conflict prevention"
        actions={
          canBook && (
            <button
              type="button"
              onClick={() => {
                setBookingErr(null);
                setAltSlots([]);
                setBookOpen(true);
              }}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              Book Lesson
            </button>
          )
        }
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: "bookings", label: "Timetable & Bookings", count: total },
          ...(isStaff || isInstructor
            ? [
                {
                  id: "shifts",
                  label: "Shifts & Leave",
                  count: shiftSummaryRows.length + leaves.length,
                },
              ]
            : []),
        ]}
      />

      <ErrorAlert message={error} />

      {tab === "bookings" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setViewMode("calendar");
                  setPage(1);
                }}
                className={
                  viewMode === "calendar"
                    ? "h-10 inline-flex items-center gap-1.5 rounded-[6px] border border-[#1C1C1B] bg-[#1C1C1B] text-white px-4 text-[13.5px] font-medium cursor-pointer"
                    : btnSecondary
                }
              >
                <CalendarIcon className="w-4 h-4" />
                Day Calendar
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode("table");
                  setPage(1);
                }}
                className={
                  viewMode === "table"
                    ? "h-10 inline-flex items-center gap-1.5 rounded-[6px] border border-[#1C1C1B] bg-[#1C1C1B] text-white px-4 text-[13.5px] font-medium cursor-pointer"
                    : btnSecondary
                }
              >
                All Bookings Table
              </button>
            </div>

            <div className="flex items-center gap-2">
              {viewMode === "calendar" && (
                <input
                  type="date"
                  value={calendarDate}
                  onChange={(e) => setCalendarDate(e.target.value)}
                  className="h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[13.5px] text-[#171717]"
                />
              )}
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[13.5px] font-medium text-[#171717]"
              >
                <option value="">All Statuses</option>
                <option value="scheduled">Scheduled</option>
                <option value="rescheduled">Rescheduled</option>
                <option value="completed">Completed</option>
                <option value="cancelled_early">Cancelled Early</option>
                <option value="cancelled_late">Cancelled Late</option>
              </select>
            </div>
          </div>

          {viewMode === "calendar" ? (
            <div className="rounded-lg border border-[#EAE8E4] bg-white overflow-hidden">
              <div className="bg-[#FAF9F7] px-4 py-2.5 border-b border-[#EAE8E4] flex items-center justify-between text-xs text-[#8A8884]">
                <span className="font-medium text-[#171717]">
                  Timetable for {calendarDate} (IST)
                </span>
                <span>{dayBookings.length} scheduled slots</span>
              </div>
              {dayBookings.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#8A8884]">
                  No lessons scheduled on {calendarDate}. Switch date or inspect All Bookings Table.
                </div>
              ) : (
                <div className="divide-y divide-[#F0EDE8] max-h-[460px] overflow-y-auto">
                  {dayBookings.map((b) => (
                    <div
                      key={b.id}
                      onClick={() => openBookingDrawer(b)}
                      className="group px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAF9F7] hover:shadow-[inset_3px_0_0_#B5503A] active:bg-[#F3F1ED] transition-all duration-150 cursor-pointer"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-36 text-[13px] font-semibold text-[#171717] tabular-nums">
                          {formatTimeIST(b.start_time)} –{" "}
                          {formatTimeIST(b.end_time)}
                        </div>
                        <div>
                          <div className="text-[14.5px] font-medium text-[#171717] flex items-center gap-2">
                            <span>
                              {b.student_name || b.lead_name || "Learner"}
                            </span>
                            {b.needs_reassignment && (
                              <span className="inline-flex items-center gap-1 text-[12px] text-[#9E3F2B] border border-[#DFD2CE] bg-white px-2 py-0.5 rounded-[4px]">
                                <AlertTriangle className="w-3 h-3" />
                                Needs Reassignment
                              </span>
                            )}
                          </div>
                          <div className="text-[12.5px] text-[#73706B]">
                            {humanizeEnum(b.session_type)} •{" "}
                            {b.instructor_name || "Unassigned"} •{" "}
                            {b.vehicle_label || "No vehicle"}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-[12px] font-mono text-[#73706B]">
                          {b.booking_number}
                        </span>
                        <StatusBadge status={b.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <DataTable
              rows={bookings}
              keyField={(b) => b.id}
              loading={loading}
              page={page}
              pageSize={15}
              total={total}
              onPageChange={setPage}
              onRowClick={openBookingDrawer}
              columns={[
                {
                  key: "ref",
                  header: "Booking Ref",
                  render: (b) => (
                    <span className="font-medium text-[#171717]">
                      {b.booking_number}
                    </span>
                  ),
                },
                {
                  key: "learner",
                  header: "Learner",
                  render: (b) => b.student_name || b.lead_name || "Trial Lead",
                },
                {
                  key: "session",
                  header: "Session",
                  render: (b) => humanizeEnum(b.session_type),
                },
                {
                  key: "resource",
                  header: "Instructor & Vehicle",
                  render: (b) => (
                    <div>
                      <div>{b.instructor_name || "—"}</div>
                      <div className="text-[12.5px] text-[#73706B]">
                        {b.vehicle_label || "—"}
                      </div>
                    </div>
                  ),
                },
                {
                  key: "when",
                  header: "Start Time (IST)",
                  render: (b) => formatDateTimeIST(b.start_time),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (b) => <StatusBadge status={b.status} />,
                },
              ]}
            />
          )}
        </>
      )}

      {tab === "shifts" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <form
              onSubmit={handleLeaveSubmit}
              className="rounded-lg border border-[#EAE8E4] p-4 space-y-3"
            >
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                {isInstructor ? "Request Leave" : "Record Instructor Leave"}
              </h3>
              {!isInstructor && (
                <div>
                  <label className={labelCls}>Instructor *</label>
                  <select
                    required
                    value={leaveInstId}
                    onChange={(e) => setLeaveInstId(Number(e.target.value))}
                    className={inputCls}
                  >
                    <option value="">Select instructor...</option>
                    {instructors.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.full_name} ({i.employee_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={labelCls}>Leave Type</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value)}
                    className={inputCls}
                  >
                    <option value="sick">Sick</option>
                    <option value="casual">Casual</option>
                    <option value="emergency">Emergency</option>
                    <option value="earned">Earned</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Reason *</label>
                  <input
                    type="text"
                    required
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>From (IST)</label>
                  <input
                    type="datetime-local"
                    required
                    value={leaveStart}
                    onChange={(e) => setLeaveStart(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>To (IST)</label>
                  <input
                    type="datetime-local"
                    required
                    value={leaveEnd}
                    onChange={(e) => setLeaveEnd(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
              <button type="submit" className={btnPrimary}>
                Submit Leave
              </button>
            </form>

            <div>
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
                Leave Records
              </h3>
              <DataTable
                rows={leaves}
                keyField={(l) => l.id}
                columns={[
                  {
                    key: "inst",
                    header: "Instructor",
                    render: (l) =>
                      instructors.find((i) => i.id === l.instructor_id)
                        ?.full_name || `#${l.instructor_id}`,
                  },
                  {
                    key: "window",
                    header: "Window",
                    render: (l) =>
                      `${formatDateTimeIST(l.start_at)} → ${formatDateTimeIST(
                        l.end_at
                      )}`,
                  },
                  {
                    key: "status",
                    header: "Status",
                    render: (l) => <StatusBadge status={l.status} />,
                  },
                  {
                    key: "act",
                    header: "",
                    render: (l) =>
                      isStaff && l.status === "pending" ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLeaveReview(l.id, true)}
                            className={btnSecondary}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleLeaveReview(l.id, false)}
                            className={btnDanger}
                          >
                            Reject
                          </button>
                        </div>
                      ) : null,
                  },
                ]}
              />
            </div>
          </div>

          <div>
            <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
              Configured Instructor Shifts (06:00 – 20:00 IST)
            </h3>
            <DataTable
              rows={shiftSummaryRows}
              keyField={(s) => s.key}
              emptyTitle="No instructor shifts configured"
              columns={[
                {
                  key: "inst",
                  header: "Instructor",
                  render: (s) =>
                    instructors.find((i) => i.id === s.instructor_id)
                      ?.full_name || `#${s.instructor_id}`,
                },
                {
                  key: "type",
                  header: "Shift",
                  render: (s) => humanizeEnum(s.shift_type),
                },
                {
                  key: "day",
                  header: "Day / Date",
                  render: (s) => s.day_label,
                },
                {
                  key: "hours",
                  header: "Hours",
                  render: (s) => (
                    <span className="tabular-nums">{s.hours}</span>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* Book Lesson Modal */}
      <Modal
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        title="Schedule Lesson"
        subtitle="Validates credits, 6 AM–8 PM operating window, shifts, leave, maintenance, and overlap constraints"
        maxWidth="max-w-2xl"
      >
        <ErrorAlert message={bookingErr} />
        {altSlots.length > 0 && (
          <div className="rounded-[6px] border border-[#E2DFDA] bg-[#FAF9F7] p-3 mb-3">
            <div className="text-xs font-semibold text-[#171717] mb-1.5">
              Suggested Alternative Available Slots on {slotDate}:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {altSlots.map((slot) => (
                <button
                  key={slot.start_time}
                  type="button"
                  onClick={() => {
                    setSelectedStartISO(slot.start_time);
                    setBookingErr(null);
                  }}
                  className="px-2.5 py-1 rounded-[5px] border border-[#E2DFDA] bg-white text-xs text-[#171717] hover:bg-[#F3F1ED] cursor-pointer"
                >
                  {formatTimeIST(slot.start_time)}
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleBookSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Active Enrolment *</label>
              <select
                required
                value={selectedEnrId}
                onChange={(e) => setSelectedEnrId(Number(e.target.value))}
                className={inputCls}
              >
                <option value="">Select active enrolment...</option>
                {enrollments.map((enr) => (
                  <option key={enr.id} value={enr.id}>
                    {enr.student_name || `#${enr.student_id}`} —{" "}
                    {enr.course_name_snapshot} ({enr.enrollment_number})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Lesson Component *</label>
              <select
                required
                value={selectedCompId}
                onChange={(e) => setSelectedCompId(Number(e.target.value))}
                className={inputCls}
              >
                {enrCredits.map((c) => (
                  <option key={c.component_id} value={c.component_id}>
                    {c.label} ({c.available_to_book} bookable)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Date *</label>
              <input
                type="date"
                required
                value={slotDate}
                onChange={(e) => setSlotDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Instructor Preference</label>
              <select
                value={genderPref}
                onChange={(e) => setGenderPref(e.target.value)}
                className={inputCls}
              >
                <option value="">Use Profile Default / Any</option>
                <option value="female">Woman Instructor</option>
                <option value="male">Male Instructor</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={fetchSlots}
                disabled={!selectedEnrId}
                className={`${btnSecondary} w-full`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Check Available Slots
              </button>
            </div>
          </div>

          {availSlots.length > 0 && (
            <div>
              <label className={labelCls}>
                Available Slots ({availSlots.length} found — click to select)
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 border border-[#EAE8E4] rounded-md">
                {availSlots.map((slot) => {
                  const active = selectedStartISO === slot.start_time;
                  return (
                    <button
                      key={slot.start_time}
                      type="button"
                      onClick={() => setSelectedStartISO(slot.start_time)}
                      className={`px-3 py-1.5 rounded-[5px] text-xs font-medium border cursor-pointer ${
                        active
                          ? "bg-[#1C1C1B] text-white border-[#1C1C1B]"
                          : "bg-white text-[#57544F] border-[#EAE8E4] hover:bg-[#F5F3EF]"
                      }`}
                    >
                      {formatTimeIST(slot.start_time)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>
                Or Custom Time (IST)
              </label>
              <input
                type="time"
                value={customTime}
                onChange={(e) => {
                  setCustomTime(e.target.value);
                  setSelectedStartISO("");
                }}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Specific Instructor (Optional)</label>
              <select
                value={prefInstId}
                onChange={(e) => setPrefInstId(e.target.value)}
                className={inputCls}
              >
                <option value="">Auto-assign eligible</option>
                {instructors.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.full_name} ({humanizeEnum(i.gender)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Specific Vehicle (Optional)</label>
              <select
                value={prefVehId}
                onChange={(e) => setPrefVehId(e.target.value)}
                className={inputCls}
              >
                <option value="">Auto-assign available</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration_number} ({humanizeEnum(v.vehicle_type)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
              <input
                type="checkbox"
                checked={pickupReq}
                onChange={(e) => setPickupReq(e.target.checked)}
              />
              Home pickup required for this lesson
            </label>
            {pickupReq && (
              <input
                type="text"
                value={pickupAddr}
                onChange={(e) => setPickupAddr(e.target.value)}
                placeholder="Pickup address override (optional)"
                className={inputCls}
              />
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBookOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={bookingBusy || !selectedEnrId}
              className={btnPrimary}
            >
              {bookingBusy ? "Reserving..." : "Confirm Booking"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Booking Action Drawer */}
      <Drawer
        open={Boolean(activeBooking)}
        onClose={() => setActiveBooking(null)}
        title={activeBooking?.booking_number || "Booking"}
        subtitle={
          activeBooking
            ? `${activeBooking.student_name || activeBooking.lead_name || "Learner"} • ${formatDateTimeIST(
                activeBooking.start_time
              )}`
            : ""
        }
      >
        {activeBooking && (
          <div className="space-y-5">
            <ErrorAlert message={drawerErr} />
            {drawerAltSlots.length > 0 && (
              <div className="rounded-[6px] border border-[#E2DFDA] bg-[#FAF9F7] p-3 text-xs">
                <div className="font-medium text-[#171717] mb-1.5">
                  Available slots on {reschedDate}:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {drawerAltSlots.map((s) => (
                    <span
                      key={s.start_time}
                      className="px-2 py-0.5 bg-white border border-[#EAE8E4] rounded"
                    >
                      {formatTimeIST(s.start_time)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-md border border-[#EAE8E4] p-3.5 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Status</span>
                <StatusBadge status={activeBooking.status} />
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Instructor</span>
                <span className="font-medium">
                  {activeBooking.instructor_name || "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Vehicle</span>
                <span className="font-medium">
                  {activeBooking.vehicle_label || "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Pickup</span>
                <span>
                  {activeBooking.pickup_required
                    ? activeBooking.pickup_address || "Required"
                    : "At School"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Credit Consumed</span>
                <span>{activeBooking.credit_consumed ? "Yes (1 credit)" : "No"}</span>
              </div>
            </div>

            {["scheduled", "rescheduled", "in_progress"].includes(
              activeBooking.status
            ) && (
              <>
                {(isStaff || isInstructor) && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={openCompleteModal}
                      className={btnPrimary}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Complete Lesson & Record Progress
                    </button>
                    <button
                      type="button"
                      onClick={handleNoShow}
                      className={btnSecondary}
                    >
                      Mark No-Show
                    </button>
                  </div>
                )}

                {canBook && !activeBooking.is_trial && (
                  <div className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-[#171717]">
                      Reschedule Lesson
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={reschedDate}
                        onChange={(e) => setReschedDate(e.target.value)}
                        className={inputCls}
                      />
                      <input
                        type="time"
                        value={reschedTime}
                        onChange={(e) => setReschedTime(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleReschedule}
                      className={btnSecondary}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Reschedule Slot
                    </button>
                  </div>
                )}

                {canBook && (
                  <div className="border border-[#DFD2CE] rounded-[6px] p-4 space-y-2.5 bg-[#FAF9F7]">
                    <div className="text-[13px] font-semibold text-[#9E3F2B]">
                      Cancel Lesson (3-Hour Cutoff Policy)
                    </div>
                    <p className="text-xs text-[#6E6C68]">
                      Cancelling less than 3 hours before start time consumes 1 lesson credit. Cancelling ≥ 3 hours prior preserves credit.
                    </p>
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={handleCancel}
                      className={btnDanger}
                    >
                      Cancel Booking
                    </button>
                  </div>
                )}
              </>
            )}

            <div>
              <h4 className="text-xs font-semibold text-[#171717] mb-2">
                Booking Audit Trail
              </h4>
              <div className="space-y-1.5">
                {bookingEvents.map((ev, i) => (
                  <div
                    key={i}
                    className="border border-[#F0EDE8] rounded px-3 py-2 text-xs"
                  >
                    <div className="font-medium text-[#171717]">
                      {humanizeEnum(String(ev.event_type))}
                    </div>
                    {Boolean(ev.notes) && (
                      <div className="text-[#8A8884]">{String(ev.notes)}</div>
                    )}
                    <div className="text-[11px] text-[#8A8884]">
                      {formatDateTimeIST(String(ev.created_at))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Lesson Completion & Skills Modal */}
      <Modal
        open={evalOpen}
        onClose={() => setEvalOpen(false)}
        title="Complete Lesson & Evaluate Skills"
        subtitle="Saves append-only learner progress and consumes 1 lesson credit"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCompleteSubmit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Overall Performance Rating (1–5)</label>
              <select
                value={evalRating}
                onChange={(e) => setEvalRating(Number(e.target.value))}
                className={inputCls}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} / 5
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Recommended Next Practice</label>
              <input
                type="text"
                value={evalNext}
                onChange={(e) => setEvalNext(e.target.value)}
                placeholder="e.g. Hill start & reverse parking"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Skills Practised *</label>
            <div className="border border-[#EAE8E4] rounded-[6px] divide-y divide-[#F0EDE8] max-h-52 overflow-y-auto">
              {skills.map((skill) => {
                const st = skillInputs[skill.id] || {
                  selected: false,
                  rating: 4,
                  weak: false,
                };
                return (
                  <div
                    key={skill.id}
                    className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={st.selected}
                        onChange={(e) =>
                          setSkillInputs((prev) => ({
                            ...prev,
                            [skill.id]: { ...st, selected: e.target.checked },
                          }))
                        }
                      />
                      <span className="font-medium text-[#171717]">
                        {skill.name}
                      </span>
                    </label>
                    {st.selected && (
                      <div className="flex items-center gap-3">
                        <select
                          value={st.rating}
                          onChange={(e) =>
                            setSkillInputs((prev) => ({
                              ...prev,
                              [skill.id]: {
                                ...st,
                                rating: Number(e.target.value),
                              },
                            }))
                          }
                          className="rounded border border-[#EAE8E4] px-2 py-1 text-xs"
                        >
                          {[1, 2, 3, 4, 5].map((r) => (
                            <option key={r} value={r}>
                              {r}/5
                            </option>
                          ))}
                        </select>
                        <label className="flex items-center gap-1 text-[#94611F] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={st.weak}
                            onChange={(e) =>
                              setSkillInputs((prev) => ({
                                ...prev,
                                [skill.id]: { ...st, weak: e.target.checked },
                              }))
                            }
                          />
                          Weak area
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label className={labelCls}>Instructor Summary Notes *</label>
            <textarea
              rows={2}
              required
              minLength={2}
              value={evalNotes}
              onChange={(e) => setEvalNotes(e.target.value)}
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>Weak / Improvement Areas</label>
            <input
              type="text"
              value={evalWeak}
              onChange={(e) => setEvalWeak(e.target.value)}
              className={inputCls}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEvalOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Complete & Save Progress
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
