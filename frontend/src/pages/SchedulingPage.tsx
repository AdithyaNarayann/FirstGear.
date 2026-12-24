import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  RefreshCw,
  Trash2,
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
  BookingContext,
  Classroom,
  CreditBalance,
  DrivingSkill,
  Enrollment,
  Instructor,
  InstructorLeave,
  LessonBooking,
  SchoolHoliday,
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
  SelectBox,
} from "../components/ui/FormControls";

function isClassroomComponent(comp?: CreditBalance): boolean {
  return (
    comp?.component_type === "road_signs_class" ||
    comp?.component_type === "theory_access"
  );
}

function getSlotQueryArgs(comp?: CreditBalance): {
  duration_minutes: number;
  vehicle_category: string;
  session_type?: string;
} {
  if (!comp) {
    return { duration_minutes: 45, vehicle_category: "dual_control_car" };
  }
  if (comp.component_type === "road_signs_class") {
    return {
      duration_minutes: comp.duration_minutes || 60,
      vehicle_category: "other",
      session_type: "road_signs_class",
    };
  }
  if (comp.component_type === "theory_access") {
    return {
      duration_minutes: comp.duration_minutes || 60,
      vehicle_category: "other",
      session_type: "theory_class",
    };
  }
  if (comp.component_type === "simulator_session") {
    return {
      duration_minutes: comp.duration_minutes || 30,
      vehicle_category: "simulator",
      session_type: "simulator_session",
    };
  }
  return {
    duration_minutes: comp.duration_minutes || 45,
    vehicle_category: comp.vehicle_type || "dual_control_car",
    session_type: "driving_lesson",
  };
}

export function SchedulingPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const isAdmin = user?.role === "admin";
  const isInstructor = user?.role === "instructor";
  const canBook =
    user?.role === "admin" ||
    user?.role === "receptionist" ||
    user?.role === "student";

  const [tab, setTab] = useState("bookings");
  const [mobileShiftSection, setMobileShiftSection] = useState<"leave" | "shifts">("leave");
  const [viewMode, setViewMode] = useState<"calendar" | "table">(
    searchParams.get("needs_reassignment") === "true" ? "table" : "calendar"
  );
  const [calendarDate, setCalendarDate] = useState(todayLocalISO());
  const [bookings, setBookings] = useState<LessonBooking[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [needsReassignOnly, setNeedsReassignOnly] = useState(
    searchParams.get("needs_reassignment") === "true"
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reference data
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [holidays, setHolidays] = useState<SchoolHoliday[]>([]);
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
  const [prefClassroomId, setPrefClassroomId] = useState<string>("");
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
  const [bookingContext, setBookingContext] = useState<BookingContext | null>(null);
  const [bookingEvents, setBookingEvents] = useState<Record<string, unknown>[]>([]);
  const [reschedDate, setReschedDate] = useState(todayLocalISO());
  const [reschedTime, setReschedTime] = useState("09:00");
  const [reassignInstId, setReassignInstId] = useState<string>("");
  const [reassignVehId, setReassignVehId] = useState<string>("");
  const [reassignRoomId, setReassignRoomId] = useState<string>("");
  const [reassignKeepTime, setReassignKeepTime] = useState(true);
  const [reassignNotes, setReassignNotes] = useState("Replacement resource assigned");
  const [drawerPickupReq, setDrawerPickupReq] = useState(false);
  const [drawerPickupAddr, setDrawerPickupAddr] = useState("");
  const [cancelReason, setCancelReason] = useState("Learner requested cancellation");
  const [drawerErr, setDrawerErr] = useState<string | null>(null);
  const [drawerAltSlots, setDrawerAltSlots] = useState<AvailableSlot[]>([]);

  // Complete Lesson Modal
  const [evalOpen, setEvalOpen] = useState(false);
  const [evalErr, setEvalErr] = useState<string | null>(null);
  const [evalRating, setEvalRating] = useState(4);
  const [evalNotes, setEvalNotes] = useState("");
  const [evalWeak, setEvalWeak] = useState("");
  const [evalNext, setEvalNext] = useState("");
  const [skillInputs, setSkillInputs] = useState<
    Record<number, { selected: boolean; rating: number; weak: boolean }>
  >({});

  // Leave / Shift / Holiday / Classroom Forms
  const [leaveType, setLeaveType] = useState("sick");
  const [leaveStart, setLeaveStart] = useState(`${todayLocalISO()}T06:00`);
  const [leaveEnd, setLeaveEnd] = useState(`${todayLocalISO()}T20:00`);
  const [leaveReason, setLeaveReason] = useState("");
  const [leaveInstId, setLeaveInstId] = useState<number | "">("");

  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [shiftInstId, setShiftInstId] = useState<number | "">("");
  const [shiftType, setShiftType] = useState<"morning" | "evening" | "custom">("morning");
  const [shiftDayOfWeek, setShiftDayOfWeek] = useState<string>("0");
  const [shiftDate, setShiftDate] = useState<string>("");
  const [shiftStart, setShiftStart] = useState("06:00");
  const [shiftEnd, setShiftEnd] = useState("13:00");
  const [shiftErr, setShiftErr] = useState<string | null>(null);

  const [holidayDate, setHolidayDate] = useState("");
  const [holidayName, setHolidayName] = useState("");
  const [holidayClosed, setHolidayClosed] = useState(true);
  const [classroomCode, setClassroomCode] = useState("");
  const [classroomName, setClassroomName] = useState("");
  const [classroomCap, setClassroomCap] = useState("12");
  const [classroomLoc, setClassroomLoc] = useState("");

  const loadBookings = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await schedulingApi.listBookings({
        booking_status: statusFilter || undefined,
        needs_reassignment: needsReassignOnly ? true : undefined,
        date: viewMode === "calendar" ? calendarDate : undefined,
        page: viewMode === "calendar" ? 1 : page,
        page_size: viewMode === "table" ? 15 : 200,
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
      const [instRes, vehRes, skRes, roomRes, holRes] = await Promise.all([
        instructorsApi.list({ active_only: true, page: 1, page_size: 100 }),
        fleetApi.listVehicles({ active_only: true, page: 1, page_size: 100 }),
        lessonsApi.listSkills(),
        schedulingApi.listClassrooms().catch(() => [] as Classroom[]),
        schedulingApi.listHolidays().catch(() => [] as SchoolHoliday[]),
      ]);
      setInstructors(instRes.items);
      setVehicles(vehRes.items);
      setSkills(skRes);
      setClassrooms(roomRes);
      setHolidays(holRes);

      if (canBook && user?.role !== "instructor") {
        const enrRes = await enrollmentsApi.list({ page: 1, page_size: 100 });
        setEnrollments(
          enrRes.items.filter((e) => ["active", "completed"].includes(e.status))
        );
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
  }, [page, statusFilter, viewMode, needsReassignOnly, calendarDate]);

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

  const selectedIsClassroom = isClassroomComponent(currentComp);

  const fetchSlots = async () => {
    setBookingErr(null);
    const args = getSlotQueryArgs(currentComp);
    try {
      const list = await schedulingApi.availableSlots({
        target_date: slotDate,
        duration_minutes: args.duration_minutes,
        vehicle_category: args.vehicle_category,
        session_type: args.session_type,
        classroom_id:
          selectedIsClassroom && prefClassroomId
            ? Number(prefClassroomId)
            : undefined,
        gender_preference: genderPref || undefined,
        instructor_id: prefInstId ? Number(prefInstId) : undefined,
        vehicle_id:
          !selectedIsClassroom && prefVehId ? Number(prefVehId) : undefined,
        pickup_required: !selectedIsClassroom && pickupReq,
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
        vehicle_id:
          !selectedIsClassroom && prefVehId ? Number(prefVehId) : undefined,
        classroom_id:
          selectedIsClassroom && prefClassroomId
            ? Number(prefClassroomId)
            : undefined,
        pickup_required: selectedIsClassroom ? false : pickupReq,
        pickup_address:
          !selectedIsClassroom && pickupAddr.trim()
            ? pickupAddr.trim()
            : undefined,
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
      try {
        const args = getSlotQueryArgs(currentComp);
        const alts = await schedulingApi.availableSlots({
          target_date: slotDate,
          duration_minutes: args.duration_minutes,
          vehicle_category: args.vehicle_category,
          session_type: args.session_type,
          gender_preference: genderPref || undefined,
          pickup_required: !selectedIsClassroom && pickupReq,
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
    setReassignInstId(b.instructor_id ? String(b.instructor_id) : "");
    setReassignVehId("");
    setReassignRoomId(b.classroom_id ? String(b.classroom_id) : "");
    setReassignKeepTime(true);
    setDrawerPickupReq(b.pickup_required);
    setDrawerPickupAddr(b.pickup_address || "");
    const [evRes, ctxRes] = await Promise.allSettled([
      schedulingApi.bookingEvents(b.id),
      schedulingApi.bookingContext(b.id),
    ]);
    setBookingEvents(evRes.status === "fulfilled" ? evRes.value : []);
    setBookingContext(ctxRes.status === "fulfilled" ? ctxRes.value : null);
  };

  const handleReschedule = async () => {
    if (!activeBooking) return;
    setDrawerErr(null);
    setDrawerAltSlots([]);
    try {
      const updated = await schedulingApi.reschedule(activeBooking.id, {
        new_start_time: `${reschedDate}T${reschedTime}:00+05:30`,
        auto_select_vehicle: activeBooking.needs_reassignment,
        notes: "Rescheduled via ERP",
      });
      notify(`Rescheduled ${updated.booking_number}`);
      await loadBookings();
      await openBookingDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Reschedule failed");
      try {
        const isRoom =
          activeBooking.session_type === "road_signs_class" ||
          activeBooking.session_type === "theory_class";
        const durMins = Math.max(
          15,
          Math.round(
            (new Date(activeBooking.end_time).getTime() -
              new Date(activeBooking.start_time).getTime()) /
              60000
          )
        );
        const currVeh = vehicles.find((v) => v.id === activeBooking.vehicle_id);
        const alts = await schedulingApi.availableSlots({
          target_date: reschedDate,
          duration_minutes: durMins,
          vehicle_category: isRoom
            ? "other"
            : activeBooking.session_type === "simulator_session"
            ? "simulator"
            : currVeh?.vehicle_type || "dual_control_car",
          session_type: activeBooking.session_type,
          pickup_required: activeBooking.pickup_required,
        });
        setDrawerAltSlots(alts.slice(0, 4));
      } catch {
        setDrawerAltSlots([]);
      }
    }
  };

  const handleReassign = async () => {
    if (!activeBooking) return;
    setDrawerErr(null);
    try {
      const isRoom =
        activeBooking.session_type === "road_signs_class" ||
        activeBooking.session_type === "theory_class";
      const updated = await schedulingApi.reassign(activeBooking.id, {
        instructor_id: reassignInstId ? Number(reassignInstId) : undefined,
        vehicle_id:
          !isRoom && reassignVehId ? Number(reassignVehId) : undefined,
        classroom_id:
          isRoom && reassignRoomId ? Number(reassignRoomId) : undefined,
        new_start_time: reassignKeepTime
          ? undefined
          : `${reschedDate}T${reschedTime}:00+05:30`,
        notes: reassignNotes.trim() || "Manual resource reassignment",
      });
      notify(`Reassigned ${updated.booking_number} cleanly`);
      await loadBookings();
      await openBookingDrawer(updated);
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Reassignment failed"
      );
    }
  };

  const handleUpdatePickup = async () => {
    if (!activeBooking) return;
    setDrawerErr(null);
    try {
      const updated = await schedulingApi.updatePickup(activeBooking.id, {
        pickup_required: drawerPickupReq,
        pickup_address: drawerPickupAddr.trim() || null,
      });
      notify("Pickup preferences updated");
      await loadBookings();
      await openBookingDrawer(updated);
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Could not update pickup"
      );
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
    setEvalErr(null);
    setEvalOpen(true);
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBooking) return;
    setEvalErr(null);
    const chosen = Object.entries(skillInputs)
      .filter(([, v]) => v.selected)
      .map(([sid, v]) => ({
        skill_id: Number(sid),
        rating: v.rating,
        weak_area_flagged: v.weak,
      }));
    if (chosen.length === 0) {
      setEvalErr("Select at least one skill practised");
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
      setEvalErr(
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

  const openCreateShift = () => {
    setEditingShift(null);
    setShiftInstId(instructors[0]?.id ?? "");
    setShiftType("morning");
    setShiftDayOfWeek("0");
    setShiftDate("");
    setShiftStart("06:00");
    setShiftEnd("13:00");
    setShiftErr(null);
    setShiftModalOpen(true);
  };

  const openEditShift = (s: Shift) => {
    setEditingShift(s);
    setShiftInstId(s.instructor_id);
    setShiftType(s.shift_type);
    setShiftDayOfWeek(s.day_of_week != null ? String(s.day_of_week) : "");
    setShiftDate(s.shift_date ?? "");
    setShiftStart(s.start_time.slice(0, 5));
    setShiftEnd(s.end_time.slice(0, 5));
    setShiftErr(null);
    setShiftModalOpen(true);
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setShiftErr(null);
    if (!editingShift && !shiftInstId) {
      setShiftErr("Select an instructor.");
      return;
    }
    if (!shiftDate && shiftDayOfWeek === "") {
      setShiftErr("Choose either a recurring weekday or a specific date.");
      return;
    }
    try {
      const startTime = shiftStart.length === 5 ? `${shiftStart}:00` : shiftStart;
      const endTime = shiftEnd.length === 5 ? `${shiftEnd}:00` : shiftEnd;
      if (editingShift) {
        await schedulingApi.updateShift(editingShift.id, {
          shift_type: shiftType,
          day_of_week: shiftDate ? null : Number(shiftDayOfWeek),
          shift_date: shiftDate || null,
          start_time: startTime,
          end_time: endTime,
        });
        notify("Instructor shift updated");
      } else {
        await schedulingApi.createShift({
          instructor_id: Number(shiftInstId),
          shift_type: shiftType,
          day_of_week: shiftDate ? null : Number(shiftDayOfWeek),
          shift_date: shiftDate || null,
          start_time: startTime,
          end_time: endTime,
        });
        notify("Instructor shift created");
      }
      setShiftModalOpen(false);
      loadRefs();
    } catch (err) {
      setShiftErr(err instanceof ApiError ? err.detail : "Failed to save shift");
    }
  };

  const handleDeactivateShift = async (shiftId: number) => {
    try {
      await schedulingApi.deactivateShift(shiftId);
      notify("Shift deactivated");
      loadRefs();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to deactivate shift", "error");
    }
  };

  const handleCreateHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await schedulingApi.createHoliday({
        holiday_date: holidayDate,
        name: holidayName.trim(),
        is_closed: holidayClosed,
      });
      notify("School holiday configured");
      setHolidayDate("");
      setHolidayName("");
      setHolidayClosed(true);
      loadRefs();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to create holiday", "error");
    }
  };

  const handleDeleteHoliday = async (holidayId: number) => {
    try {
      await schedulingApi.deleteHoliday(holidayId);
      notify("Holiday removed");
      loadRefs();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to remove holiday", "error");
    }
  };

  const handleCreateClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await schedulingApi.createClassroom({
        code: classroomCode.trim().toUpperCase(),
        name: classroomName.trim(),
        capacity: Number(classroomCap) || 12,
        location: classroomLoc.trim() || undefined,
      });
      notify("Classroom added");
      setClassroomCode("");
      setClassroomName("");
      setClassroomCap("12");
      setClassroomLoc("");
      loadRefs();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to create classroom", "error");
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
          { id: "bookings", label: "Timetable & Bookings", mobileLabel: "Bookings", count: total },
          ...(isStaff || isInstructor
            ? [
                {
                  id: "shifts",
                  label: "Shifts & Leave",
                  mobileLabel: "Shifts",
                  count: shiftSummaryRows.length + leaves.length,
                },
                {
                  id: "holidays",
                  label: "Holidays & Classrooms",
                  mobileLabel: "Days & Rooms",
                  count: holidays.length + classrooms.length,
                },
              ]
            : []),
        ]}
      />

      <ErrorAlert message={error} />

      {tab === "bookings" && (
        <div className="fg-animate-fade">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 mb-4">
            <div className="grid grid-cols-2 p-1 rounded-[10px] bg-[#EFECE7]/85 border border-[#E6E2DA] gap-1 sm:flex sm:bg-transparent sm:border-0 sm:p-0 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  setViewMode("calendar");
                  setPage(1);
                }}
                className={
                  viewMode === "calendar"
                    ? "fg-btn h-[36px] sm:h-10 rounded-[7px] sm:rounded-[6px] inline-flex items-center justify-center gap-1.5 bg-white sm:bg-[#18181B] text-[#171717] sm:text-white shadow-xs sm:shadow-none sm:border sm:border-[#18181B] px-3 sm:px-4 text-[13px] sm:text-[13.5px] font-semibold sm:font-medium cursor-pointer"
                    : "fg-btn h-[36px] sm:h-10 rounded-[7px] sm:rounded-[6px] inline-flex items-center justify-center gap-1.5 text-[#6E6C68] sm:bg-white sm:text-[#171717] sm:border sm:border-[#E2DFDA] px-3 sm:px-4 text-[13px] sm:text-[13.5px] font-medium cursor-pointer"
                }
              >
                <CalendarIcon className="w-3.5 h-3.5" />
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
                    ? "fg-btn h-[36px] sm:h-10 rounded-[7px] sm:rounded-[6px] inline-flex items-center justify-center gap-1.5 bg-white sm:bg-[#18181B] text-[#171717] sm:text-white shadow-xs sm:shadow-none sm:border sm:border-[#18181B] px-3 sm:px-4 text-[13px] sm:text-[13.5px] font-semibold sm:font-medium cursor-pointer"
                    : "fg-btn h-[36px] sm:h-10 rounded-[7px] sm:rounded-[6px] inline-flex items-center justify-center gap-1.5 text-[#6E6C68] sm:bg-white sm:text-[#171717] sm:border sm:border-[#E2DFDA] px-3 sm:px-4 text-[13px] sm:text-[13.5px] font-medium cursor-pointer"
                }
              >
                All Bookings
              </button>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {viewMode === "calendar" && (
                <input
                  type="date"
                  value={calendarDate}
                  onChange={(e) => setCalendarDate(e.target.value)}
                  className="h-11 md:h-10 w-full sm:w-auto rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-[13.5px] text-[#171717]"
                />
              )}
              <SelectBox
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className={`h-11 md:h-10 w-full sm:w-auto sm:min-w-[160px] rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-[15px] md:text-[13.5px] font-medium text-[#171717] ${
                  viewMode !== "calendar" && !isStaff ? "col-span-2" : ""
                }`}
              >
                <option value="">All Statuses</option>
                <option value="scheduled">Scheduled</option>
                <option value="rescheduled">Rescheduled</option>
                <option value="completed">Completed</option>
                <option value="cancelled_early">Cancelled Early</option>
                <option value="cancelled_late">Cancelled Late</option>
              </SelectBox>
              {isStaff && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !needsReassignOnly;
                    setNeedsReassignOnly(next);
                    setViewMode(next ? "table" : viewMode);
                    setPage(1);
                    setSearchParams(next ? { needs_reassignment: "true" } : {});
                  }}
                  className={
                    needsReassignOnly
                      ? `fg-btn fg-btn-danger h-11 md:h-10 inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-[#C23B2B] bg-[#FEF5F4] text-[#C23B2B] px-3 text-[13px] font-medium cursor-pointer ${
                          viewMode === "calendar" ? "col-span-2 sm:col-span-1" : "w-full sm:w-auto"
                        }`
                      : btnSecondary +
                        ` ${viewMode === "calendar" ? "col-span-2 sm:col-span-1" : "w-full sm:w-auto"}`
                  }
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Needs Reassignment</span>
                </button>
              )}
            </div>
          </div>

          {viewMode === "calendar" ? (
            <div className="rounded-lg border border-[#EAE8E4] bg-white overflow-hidden">
              <div className="bg-[#FAF9F7] px-4 py-2.5 border-b border-[#EAE8E4] flex items-center justify-between text-xs text-[#8A8884]">
                <span className="font-medium text-[#171717]">
                  Timetable for {formatDateIST(calendarDate)}
                </span>
                <span className="tabular-nums">{dayBookings.length} slots</span>
              </div>
              {dayBookings.length === 0 ? (
                <div className="p-8 md:p-10 text-center text-xs text-[#8A8884]">
                  No lessons scheduled on {calendarDate}. Switch date or inspect All Bookings.
                </div>
              ) : (
                <div className="divide-y divide-[#F0EDE8] md:max-h-[460px] md:overflow-y-auto">
                  {dayBookings.map((b) => (
                    <div
                      key={b.id}
                      onClick={() => openBookingDrawer(b)}
                      className="group px-3.5 py-3 md:px-4 md:py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-3 hover:bg-[#FAF9F7] active:bg-[#F3F0EA] transition-colors duration-150 cursor-pointer"
                    >
                      <div className="flex flex-col md:flex-row md:items-center gap-1 md:gap-4 min-w-0">
                        <div className="flex items-center justify-between gap-2 md:w-36 shrink-0">
                          <span className="text-[12.5px] md:text-[13px] font-semibold text-[#D94E34] md:text-[#171717] tabular-nums">
                            {formatTimeIST(b.start_time)} –{" "}
                            {formatTimeIST(b.end_time)}
                          </span>
                          <span className="md:hidden">
                            <StatusBadge status={b.status} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-medium text-[#171717] flex flex-wrap items-center gap-2">
                            <span className="truncate">
                              {b.student_name || b.lead_name || "Learner"}
                            </span>
                            {b.needs_reassignment && (
                              <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#C23B2B]">
                                <AlertTriangle className="w-3 h-3" />
                                Needs Reassignment
                              </span>
                            )}
                          </div>
                          <div className="text-[12px] md:text-[12.5px] text-[#73706B] truncate">
                            {humanizeEnum(b.session_type)} •{" "}
                            {b.instructor_name || "Unassigned"} •{" "}
                            {b.classroom_label || b.vehicle_label || "Unassigned"}
                          </div>
                        </div>
                      </div>
                      <div className="hidden md:flex items-center gap-2.5 shrink-0">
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
              mobileRender={(b) => (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[#D94E34] tabular-nums">
                      {formatDateTimeIST(b.start_time)}
                    </span>
                    <StatusBadge status={b.status} />
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-[14.5px] text-[#171717] truncate">
                      {b.student_name || b.lead_name || "Trial Lead"}
                    </span>
                    {b.needs_reassignment && (
                      <span className="text-[10.5px] font-medium text-[#9E3F2B] border border-[#DFD2CE] bg-[#FBF0ED] px-1.5 py-0.5 rounded shrink-0">
                        Reassign
                      </span>
                    )}
                  </div>
                  <div className="text-[12.5px] text-[#57544F] leading-snug">
                    {b.instructor_name || "Unassigned"} ·{" "}
                    {b.classroom_label || b.vehicle_label || "—"}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[11.5px] text-[#8A8884]">
                    <span>{humanizeEnum(b.session_type)}</span>
                    <span className="font-mono shrink-0">
                      {b.booking_number}
                    </span>
                  </div>
                </div>
              )}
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
                  header: "Instructor & Resource",
                  render: (b) => (
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span>{b.instructor_name || "—"}</span>
                        {b.needs_reassignment && (
                          <span className="text-[11px] font-medium text-[#9E3F2B] border border-[#DFD2CE] bg-[#FBF0ED] px-1.5 py-0.5 rounded">
                            Needs Reassignment
                          </span>
                        )}
                      </div>
                      <div className="text-[12.5px] text-[#73706B]">
                        {b.classroom_label || b.vehicle_label || "—"}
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
        </div>
      )}

      {tab === "shifts" && (
        <div className="space-y-4">
          <div className="md:hidden grid grid-cols-2 gap-2 rounded-[8px] border border-[#EAE8E4] bg-white p-1">
            <button
              type="button"
              onClick={() => setMobileShiftSection("leave")}
              className={`fg-press h-[40px] rounded-[6px] text-[13px] font-medium cursor-pointer ${
                mobileShiftSection === "leave"
                  ? "bg-[#18181B] text-white"
                  : "text-[#6E6C68]"
              }`}
            >
              Leave ({leaves.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileShiftSection("shifts")}
              className={`fg-press h-[40px] rounded-[6px] text-[13px] font-medium cursor-pointer ${
                mobileShiftSection === "shifts"
                  ? "bg-[#18181B] text-white"
                  : "text-[#6E6C68]"
              }`}
            >
              Shifts ({shiftSummaryRows.length})
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div
              className={`space-y-4 ${
                mobileShiftSection === "leave" ? "block" : "hidden md:block"
              }`}
            >
              <form
                onSubmit={handleLeaveSubmit}
                className="rounded-lg border border-[#EAE8E4] bg-white p-4 space-y-3"
              >
                <h3 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                <button type="submit" className={btnPrimary + " w-full sm:w-auto"}>
                  Submit Leave
                </button>
              </form>

              <div>
                <h3 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
                  Leave Records
                </h3>
                <DataTable
                  rows={leaves}
                  keyField={(l) => l.id}
                  mobileRender={(l) => (
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium text-[#171717]">
                          {instructors.find((i) => i.id === l.instructor_id)
                            ?.full_name || `#${l.instructor_id}`}
                        </div>
                        <StatusBadge status={l.status} />
                      </div>
                      <div className="text-[12px] text-[#6E6C68]">
                        {formatDateTimeIST(l.start_at)} → {formatDateTimeIST(l.end_at)}
                      </div>
                      {isStaff && l.status === "pending" && (
                        <div className="flex gap-2 pt-1.5 border-t border-[#F0EDE8]">
                          <button
                            type="button"
                            onClick={() => handleLeaveReview(l.id, true)}
                            className={btnSecondary + " flex-1 !h-[40px] !text-xs"}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleLeaveReview(l.id, false)}
                            className={btnDanger + " flex-1 !h-[40px] !text-xs"}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  )}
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

            <div
              className={`space-y-4 ${
                mobileShiftSection === "shifts" ? "block" : "hidden md:block"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                  Configured Instructor Shifts (06:00 – 20:00 IST)
                </h3>
                {isStaff && (
                  <button
                    type="button"
                    onClick={openCreateShift}
                    className={btnPrimary}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Shift
                  </button>
                )}
              </div>
              <DataTable
                rows={shiftSummaryRows}
                keyField={(s) => s.key}
                emptyTitle="No instructor shifts configured"
                mobileRender={(s) => (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-[#171717] truncate">
                        {instructors.find((i) => i.id === s.instructor_id)
                          ?.full_name || `#${s.instructor_id}`}
                      </div>
                      <div className="text-[12px] text-[#6E6C68]">
                        {humanizeEnum(s.shift_type)} · {s.day_label}
                      </div>
                    </div>
                    <span className="font-mono text-[12.5px] font-medium text-[#171717] shrink-0">
                      {s.hours}
                    </span>
                  </div>
                )}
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

              {isStaff && shifts.length > 0 && (
                <div>
                  <h4 className="text-[14px] font-semibold text-[#171717] mb-2">
                    Individual Shift Rules (Edit / Remove)
                  </h4>
                  <DataTable
                    rows={shifts}
                    keyField={(s) => s.id}
                    mobileRender={(s) => (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-[#171717] truncate">
                            {instructors.find((i) => i.id === s.instructor_id)
                              ?.full_name || `#${s.instructor_id}`}
                          </div>
                          <div className="text-[12px] text-[#6E6C68]">
                            {s.shift_date
                              ? formatDateIST(s.shift_date)
                              : s.day_of_week !== null
                              ? DAY_SHORT[s.day_of_week]
                              : "—"}{" "}
                            · {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
                          </div>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditShift(s)}
                            className={btnSecondary + " !h-[40px] !px-3 !text-[12px]"}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeactivateShift(s.id)}
                            className={btnDanger + " !h-[40px] !px-3 !text-[12px]"}
                            aria-label="Remove shift rule"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                    columns={[
                      {
                        key: "inst",
                        header: "Instructor",
                        render: (s) =>
                          instructors.find((i) => i.id === s.instructor_id)
                            ?.full_name || `#${s.instructor_id}`,
                      },
                      {
                        key: "day",
                        header: "Day / Date",
                        render: (s) =>
                          s.shift_date
                            ? formatDateIST(s.shift_date)
                            : s.day_of_week !== null
                            ? DAY_SHORT[s.day_of_week]
                            : "—",
                      },
                      {
                        key: "win",
                        header: "Window",
                        render: (s) => `${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}`,
                      },
                      {
                        key: "act",
                        header: "",
                        render: (s) => (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditShift(s)}
                              className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
                            >
                              <Edit3 className="w-3 h-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeactivateShift(s.id)}
                              className={btnDanger + " !h-8 !px-2.5 !text-[12px]"}
                            >
                              <Trash2 className="w-3 h-3" /> Remove
                            </button>
                          </div>
                        ),
                      },
                    ]}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "holidays" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            {isAdmin && (
              <form
                onSubmit={handleCreateHoliday}
                className="rounded-lg border border-[#EAE8E4] bg-white p-4 space-y-3"
              >
                <h3 className="text-[16.5px] font-semibold text-[#171717]">
                  Configure School Holiday
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Date *</label>
                    <input
                      type="date"
                      required
                      value={holidayDate}
                      onChange={(e) => setHolidayDate(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Holiday Name *</label>
                    <input
                      type="text"
                      required
                      value={holidayName}
                      onChange={(e) => setHolidayName(e.target.value)}
                      placeholder="e.g. Republic Day"
                      className={inputCls}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={holidayClosed}
                    onChange={(e) => setHolidayClosed(e.target.checked)}
                  />
                  School closed (blocks all new bookings on this date)
                </label>
                <button type="submit" className={btnPrimary}>
                  <Plus className="w-3.5 h-3.5" /> Add Holiday
                </button>
              </form>
            )}

            <div>
              <h3 className="text-[16.5px] font-semibold text-[#171717] mb-2">
                School Holiday Calendar
              </h3>
              <DataTable
                rows={holidays}
                keyField={(h) => h.id}
                emptyTitle="No school holidays configured"
                emptySubtitle="Add public holidays or school closure days to block slots."
                mobileRender={(h) => (
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="font-semibold text-[13.5px] text-[#171717] truncate">
                        {h.name}
                      </div>
                      <div className="text-[12px] text-[#666666] mt-0.5 tabular-nums">
                        {formatDateIST(h.holiday_date)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge
                        status={h.is_closed ? "cancelled" : "active"}
                        label={h.is_closed ? "Closed" : "Open"}
                      />
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleDeleteHoliday(h.id)}
                          className={btnDanger + " !h-[40px] md:!h-8 !px-3 !text-[12px]"}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                )}
                columns={[
                  {
                    key: "date",
                    header: "Date",
                    render: (h) => formatDateIST(h.holiday_date),
                  },
                  { key: "name", header: "Holiday", render: (h) => h.name },
                  {
                    key: "closed",
                    header: "Booking Rule",
                    render: (h) => (
                      <StatusBadge
                        status={h.is_closed ? "cancelled" : "active"}
                        label={h.is_closed ? "Closed" : "Open"}
                      />
                    ),
                  },
                  {
                    key: "del",
                    header: "",
                    render: (h) =>
                      isAdmin ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteHoliday(h.id)}
                          className={btnDanger + " !h-8 !px-2.5 !text-[12px]"}
                        >
                          Remove
                        </button>
                      ) : null,
                  },
                ]}
              />
            </div>
          </div>

          <div className="space-y-4">
            {isStaff && (
              <form
                onSubmit={handleCreateClassroom}
                className="rounded-lg border border-[#EAE8E4] bg-white p-4 space-y-3"
              >
                <h3 className="text-[16.5px] font-semibold text-[#171717]">
                  Add Theory / Road Signs Classroom
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Room Code *</label>
                    <input
                      type="text"
                      required
                      value={classroomCode}
                      onChange={(e) => setClassroomCode(e.target.value)}
                      placeholder="FG-ROOM-03"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Room Name *</label>
                    <input
                      type="text"
                      required
                      value={classroomName}
                      onChange={(e) => setClassroomName(e.target.value)}
                      placeholder="Traffic Simulation Lab"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Seat Capacity *</label>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      required
                      value={classroomCap}
                      onChange={(e) => setClassroomCap(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Location</label>
                    <input
                      type="text"
                      value={classroomLoc}
                      onChange={(e) => setClassroomLoc(e.target.value)}
                      placeholder="Floor 2, Pune Flagship"
                      className={inputCls}
                    />
                  </div>
                </div>
                <button type="submit" className={btnPrimary}>
                  <Plus className="w-3.5 h-3.5" /> Add Classroom
                </button>
              </form>
            )}

            <div>
              <h3 className="text-[16.5px] font-semibold text-[#171717] mb-2">
                Configured Classrooms
              </h3>
              <DataTable
                rows={classrooms}
                keyField={(c) => c.id}
                emptyTitle="No classrooms configured"
                mobileRender={(c) => (
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="font-semibold text-[13.5px] text-[#171717] truncate">
                        {c.name}
                      </div>
                      <div className="text-[12px] text-[#666666] mt-0.5">
                        {c.code}
                        {c.location ? ` · ${c.location}` : ""}
                      </div>
                    </div>
                    <span className="text-[12px] font-medium text-[#171717] bg-[#F7F5F2] border border-[#EAE8E4] px-2 py-0.5 rounded-[5px] shrink-0 tabular-nums">
                      {c.capacity} seats
                    </span>
                  </div>
                )}
                columns={[
                  { key: "code", header: "Code", render: (c) => c.code },
                  { key: "name", header: "Classroom", render: (c) => c.name },
                  {
                    key: "cap",
                    header: "Capacity",
                    render: (c) => `${c.capacity} seats`,
                  },
                  {
                    key: "loc",
                    header: "Location",
                    render: (c) => c.location || "—",
                  },
                ]}
              />
            </div>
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
                  className="fg-btn fg-btn-secondary px-2.5 py-1 rounded-[5px] border border-[#E2DFDA] bg-white text-xs text-[#171717] hover:border-[#D94E34]/45 hover:bg-[#FCFBF9] cursor-pointer"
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
              <SelectBox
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
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Lesson Component *</label>
              <SelectBox
                required
                value={selectedCompId}
                onChange={(e) => setSelectedCompId(Number(e.target.value))}
                className={inputCls}
              >
                {enrCredits.length === 0 ? (
                  <option value="">
                    {selectedEnrId ? "Loading components..." : "Select enrolment first"}
                  </option>
                ) : (
                  enrCredits.map((c) => (
                    <option key={c.component_id} value={c.component_id}>
                      {c.label} ({c.available_to_book} bookable)
                    </option>
                  ))
                )}
              </SelectBox>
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
              <SelectBox
                value={genderPref}
                onChange={(e) => setGenderPref(e.target.value)}
                className={inputCls}
              >
                <option value="">Use Profile Default / Any</option>
                <option value="female">Woman Instructor</option>
                <option value="male">Male Instructor</option>
              </SelectBox>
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
                      className={`fg-btn px-3 py-1.5 rounded-[5px] text-xs font-medium border cursor-pointer ${
                        active
                          ? "bg-[#18181B] text-white border-[#18181B]"
                          : "bg-white text-[#57544F] border-[#EAE8E4] hover:border-[#D94E34]/45 hover:text-[#171717] hover:bg-[#FCFBF9]"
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
              <SelectBox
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
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>
                {selectedIsClassroom
                  ? "Classroom (Optional)"
                  : "Specific Vehicle (Optional)"}
              </label>
              {selectedIsClassroom ? (
                <SelectBox
                  value={prefClassroomId}
                  onChange={(e) => setPrefClassroomId(e.target.value)}
                  className={inputCls}
                >
                  <option value="">Auto-assign classroom</option>
                  {classrooms.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name} ({c.capacity} seats)
                    </option>
                  ))}
                </SelectBox>
              ) : (
                <SelectBox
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
                </SelectBox>
              )}
            </div>
          </div>

          {!selectedIsClassroom ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={pickupReq}
                  onChange={(e) => setPickupReq(e.target.checked)}
                />
                Home pickup required (+15 min travel buffer)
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
          ) : (
            <div className="rounded-[6px] border border-[#EAE8E4] bg-[#FAF9F7] px-3 py-2 text-xs text-[#57544F]">
              Classroom session: reserves a classroom seat and theory-qualified instructor (no vehicle assigned).
            </div>
          )}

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
                <span className="text-[#8A8884]">
                  {activeBooking.classroom_label ? "Classroom" : "Vehicle"}
                </span>
                <span className="font-medium">
                  {activeBooking.classroom_label ||
                    activeBooking.vehicle_label ||
                    "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Pickup</span>
                <span>
                  {activeBooking.pickup_required
                    ? `${activeBooking.pickup_address || "Required"} (${activeBooking.pickup_buffer_minutes || 15}m travel buffer)`
                    : "At School"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8884]">Credit Consumed</span>
                <span>{activeBooking.credit_consumed ? "Yes (1 credit)" : "No"}</span>
              </div>
            </div>

            {bookingContext && (
              <div className="rounded-md border border-[#EAE8E4] bg-[#FAF9F7] p-3.5 text-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#171717]">
                    Learner Prep Context
                  </span>
                  {bookingContext.student_id && (
                    <Link
                      to={`/students/${bookingContext.student_id}`}
                      className="inline-flex items-center min-h-[36px] px-2 -mr-2 rounded-[6px] text-[12px] font-medium text-[#9E3F2B] active:bg-[#FDF2EE] hover:underline"
                    >
                      Open Learner Profile →
                    </Link>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[12px]">
                  <div>
                    <span className="text-[#8A8884]">Contact: </span>
                    <span className="font-medium">
                      {bookingContext.student_phone || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8A8884]">Remaining Credits: </span>
                    <span className="font-semibold tabular-nums">
                      {bookingContext.remaining_component_credits ?? "—"}
                    </span>
                  </div>
                </div>
                {bookingContext.skill_summaries.length > 0 && (
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.04em] text-[#8A8884] font-semibold mb-1">
                      Prior Practised Skills
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {bookingContext.skill_summaries.map((sk) => (
                        <span
                          key={sk.skill_id}
                          className={`px-2 py-0.5 rounded border text-[11.5px] ${
                            sk.weak_area_flagged
                              ? "bg-[#FBF0ED] border-[#DFD2CE] text-[#9E3F2B]"
                              : "bg-white border-[#EAE8E4] text-[#44423E]"
                          }`}
                        >
                          {sk.skill_name}: {sk.latest_rating}/5 ({sk.sessions_practised}×)
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {bookingContext.recent_evaluations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase tracking-[0.04em] text-[#8A8884] font-semibold">
                      Recent Instructor Notes
                    </div>
                    {bookingContext.recent_evaluations.slice(0, 2).map((ev) => (
                      <div
                        key={ev.booking_id}
                        className="rounded border border-[#EAE8E4] bg-white p-2 text-[11.5px]"
                      >
                        <div className="flex justify-between font-medium text-[#171717]">
                          <span>{ev.booking_number || `Lesson #${ev.booking_id}`}</span>
                          <span>{ev.overall_rating}/5</span>
                        </div>
                        <div className="text-[#57544F] mt-0.5">{ev.summary_notes}</div>
                        {ev.recommended_next_practice && (
                          <div className="text-[#9E3F2B] mt-0.5">
                            Next Focus: {ev.recommended_next_practice}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {["scheduled", "rescheduled", "in_progress"].includes(
              activeBooking.status
            ) && (
              <>
                {(isStaff || isInstructor) && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={openCompleteModal}
                      className={btnPrimary + " w-full sm:w-auto"}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Complete Lesson & Record Progress
                    </button>
                    <button
                      type="button"
                      onClick={handleNoShow}
                      className={btnSecondary + " w-full sm:w-auto"}
                    >
                      Mark No-Show
                    </button>
                  </div>
                )}

                {isStaff &&
                  ["scheduled", "rescheduled"].includes(activeBooking.status) && (
                    <div className="border border-[#DFD2CE] bg-[#FAF9F7] rounded-md p-3.5 space-y-2.5">
                      <div className="text-xs font-semibold text-[#9E3F2B]">
                        Reassign Vehicle / Instructor / Slot
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className={labelCls}>Instructor</label>
                          <SelectBox
                            value={reassignInstId}
                            onChange={(e) => setReassignInstId(e.target.value)}
                            className={inputCls}
                          >
                            <option value="">Keep current / auto</option>
                            {instructors.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.full_name}
                              </option>
                            ))}
                          </SelectBox>
                        </div>
                        {activeBooking.session_type === "road_signs_class" ||
                        activeBooking.session_type === "theory_class" ? (
                          <div>
                            <label className={labelCls}>Replacement Classroom</label>
                            <SelectBox
                              value={reassignRoomId}
                              onChange={(e) => setReassignRoomId(e.target.value)}
                              className={inputCls}
                            >
                              <option value="">Select classroom...</option>
                              {classrooms.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.code} — {c.name}
                                </option>
                              ))}
                            </SelectBox>
                          </div>
                        ) : (
                          <div>
                            <label className={labelCls}>Replacement Available Vehicle</label>
                            <SelectBox
                              value={reassignVehId}
                              onChange={(e) => setReassignVehId(e.target.value)}
                              className={inputCls}
                            >
                              <option value="">Select available vehicle...</option>
                              {vehicles
                                .filter((v) => v.availability_status === "available")
                                .map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {v.registration_number} ({humanizeEnum(v.vehicle_type)})
                                  </option>
                                ))}
                            </SelectBox>
                          </div>
                        )}
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reassignKeepTime}
                          onChange={(e) => setReassignKeepTime(e.target.checked)}
                        />
                        Keep original lesson date & time (uses Reschedule inputs below if unchecked)
                      </label>
                      {!reassignKeepTime && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                      )}
                      <input
                        type="text"
                        value={reassignNotes}
                        onChange={(e) => setReassignNotes(e.target.value)}
                        placeholder="Reassignment reason"
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={handleReassign}
                        className={btnPrimary}
                      >
                        Apply Reassignment
                      </button>
                    </div>
                  )}

                {canBook &&
                  !activeBooking.is_trial &&
                  !["road_signs_class", "theory_class"].includes(
                    activeBooking.session_type
                  ) && (
                    <div className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2">
                      <div className="text-xs font-semibold text-[#171717]">
                        Pickup Preferences
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={drawerPickupReq}
                          onChange={(e) => setDrawerPickupReq(e.target.checked)}
                        />
                        Home pickup required (+15 min travel buffer)
                      </label>
                      {drawerPickupReq && (
                        <input
                          type="text"
                          value={drawerPickupAddr}
                          onChange={(e) => setDrawerPickupAddr(e.target.value)}
                          placeholder="Pickup address"
                          className={inputCls}
                        />
                      )}
                      <button
                        type="button"
                        onClick={handleUpdatePickup}
                        className={btnSecondary}
                      >
                        Update Pickup
                      </button>
                    </div>
                  )}

                {canBook && !activeBooking.is_trial && (
                  <div className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-[#171717]">
                      Reschedule Lesson
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
          <ErrorAlert message={evalErr} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 text-xs"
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

      <Modal
        open={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        title={editingShift ? "Edit Instructor Shift" : "Add Instructor Shift"}
      >
        <form onSubmit={handleSaveShift} className="space-y-3">
          <ErrorAlert message={shiftErr} />
          {!editingShift && (
            <div>
              <label className={labelCls}>Instructor *</label>
              <SelectBox
                required
                value={shiftInstId}
                onChange={(e) => setShiftInstId(Number(e.target.value))}
                className={inputCls}
              >
                <option value="">Select instructor...</option>
                {instructors.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.full_name}
                  </option>
                ))}
              </SelectBox>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Shift Type *</label>
              <SelectBox
                value={shiftType}
                onChange={(e) => {
                  const t = e.target.value as "morning" | "evening" | "custom";
                  setShiftType(t);
                  if (t === "morning") {
                    setShiftStart("06:00");
                    setShiftEnd("13:00");
                  } else if (t === "evening") {
                    setShiftStart("13:00");
                    setShiftEnd("20:00");
                  }
                }}
                className={inputCls}
              >
                <option value="morning">Morning (06:00–13:00)</option>
                <option value="evening">Evening (13:00–20:00)</option>
                <option value="custom">Custom Window</option>
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Recurring Day (or clear for date)</label>
              <SelectBox
                value={shiftDate ? "" : shiftDayOfWeek}
                onChange={(e) => {
                  setShiftDayOfWeek(e.target.value);
                  if (e.target.value !== "") setShiftDate("");
                }}
                className={inputCls}
              >
                <option value="">Specific Date Override</option>
                {DAY_SHORT.map((d, idx) => (
                  <option key={d} value={String(idx)}>
                    {d}
                  </option>
                ))}
              </SelectBox>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Specific Date (optional)</label>
              <input
                type="date"
                value={shiftDate}
                onChange={(e) => {
                  setShiftDate(e.target.value);
                  if (e.target.value) setShiftDayOfWeek("");
                }}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Start Time (IST) *</label>
              <input
                type="time"
                required
                value={shiftStart}
                onChange={(e) => setShiftStart(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>End Time (IST) *</label>
              <input
                type="time"
                required
                value={shiftEnd}
                onChange={(e) => setShiftEnd(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShiftModalOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              {editingShift ? "Save Shift" : "Create Shift"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
