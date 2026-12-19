import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  Calendar,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  Plus,
  Shield,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { ApiError } from "../api/client";
import {
  analyticsApi,
  assessmentsApi,
  enrollmentsApi,
  enquiriesApi,
  financeApi,
  fleetApi,
  instructorsApi,
  lessonsApi,
  licensingApi,
  notificationsApi,
  schedulingApi,
  studentsApi,
} from "../api/services";
import type {
  CourseReview,
  CreditBalance,
  EnquiryMetrics,
  Enrollment,
  Invoice,
  Lead,
  LessonBooking,
  LicenceCase,
  NotificationItem,
  OwnerDashboardData,
  ReadinessAssessment,
  Shift,
  Student,
  StudentProgressReport,
  Vehicle,
} from "../types/api";
import {
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  formatTimeIST,
  humanizeEnum,
  todayLocalISO,
} from "../utils/format";
import { PageHeader } from "../components/ui/PageHeader";
import { KpiStrip } from "../components/ui/KpiStrip";
import { Tabs } from "../components/ui/Tabs";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import {
  ErrorAlert,
  btnPrimary,
  btnSecondary,
  inputCls,
} from "../components/ui/FormControls";

function shiftDateISO(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatShortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(dt);
}

function formatWeekdayDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(dt);
}

function toISTDateKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function shortInstructorName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return fullName;
  return `${parts[0]} ${parts[1][0]}`;
}

export function OverviewPage() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role === "admin") return <AdminOwnerOverview />;
  if (user.role === "receptionist") return <ReceptionOverview />;
  if (user.role === "instructor") return <InstructorOverview />;
  if (user.role === "student") return <StudentOverview />;
  return <ParentOverview />;
}

/* ============================================================================
 * LEDGERLINE-STYLE TREND SVG CHART
 * ========================================================================== */
function LessonTrendChart({
  bookings,
  centerDate,
}: {
  bookings: LessonBooking[];
  centerDate: string;
}) {
  const points = useMemo(() => {
    const countsByDay = new Map<string, number>();
    for (const b of bookings) {
      if (b.status.startsWith("cancelled")) continue;
      const k = toISTDateKey(b.start_time);
      countsByDay.set(k, (countsByDay.get(k) || 0) + 1);
    }
    const list: { iso: string; label: string; value: number }[] = [];
    for (let offset = -4; offset <= 2; offset++) {
      const iso = shiftDateISO(centerDate, offset);
      list.push({
        iso,
        label: formatShortDay(iso),
        value: countsByDay.get(iso) || 0,
      });
    }
    return list;
  }, [bookings, centerDate]);

  const maxVal = Math.max(4, ...points.map((p) => p.value));
  const w = 520;
  const h = 152;
  const padLeft = 30;
  const padRight = 14;
  const padTop = 12;
  const padBottom = 26;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;

  const coords = points.map((p, i) => {
    const x = padLeft + (i / Math.max(1, points.length - 1)) * plotW;
    const y = padTop + plotH - (p.value / maxVal) * plotH;
    return { ...p, x, y };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(
    padTop + plotH
  ).toFixed(1)} L${coords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

  const thresholdVal = Math.max(1, Math.round(maxVal * 0.4));
  const thresholdY = padTop + plotH - (thresholdVal / maxVal) * plotH;
  const yTicks = [0, Math.ceil(maxVal / 2), maxVal];

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-[156px] overflow-visible"
        role="img"
        aria-label="Daily lesson volume trend"
      >
        <defs>
          <linearGradient id="fgAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1C1C1B" stopOpacity="0.11" />
            <stop offset="100%" stopColor="#1C1C1B" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal Gridlines & Y Ticks */}
        {yTicks.map((t) => {
          const y = padTop + plotH - (t / maxVal) * plotH;
          return (
            <g key={t}>
              <line
                x1={padLeft}
                y1={y}
                x2={w - padRight}
                y2={y}
                stroke="#ECE9E3"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-[#8A8884] text-[10px]"
              >
                {t}
              </text>
            </g>
          );
        })}

        {/* Vertical axis */}
        <line
          x1={padLeft}
          y1={padTop}
          x2={padLeft}
          y2={padTop + plotH}
          stroke="#DEDAD3"
          strokeWidth="1"
        />

        {/* Target Benchmark Dashed Terracotta Line */}
        <line
          x1={padLeft}
          y1={thresholdY}
          x2={w - padRight}
          y2={thresholdY}
          stroke="#C9735B"
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />

        {/* Area & Line */}
        <path d={areaPath} fill="url(#fgAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="#1C1C1B"
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Point Markers & X-Axis Labels */}
        {coords.map((c, idx) => {
          const isPeakOrCenter = c.iso === centerDate || c.value > 0;
          return (
            <g key={c.iso}>
              {isPeakOrCenter && (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={c.iso === centerDate ? 3.5 : 2.5}
                  fill={c.iso === centerDate ? "#B5503A" : "#1C1C1B"}
                />
              )}
              {idx % 2 === 0 || idx === coords.length - 1 ? (
                <text
                  x={c.x}
                  y={h - 6}
                  textAnchor="middle"
                  className="fill-[#8A8884] text-[10px]"
                >
                  {c.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ============================================================================
 * 1. ADMIN / OWNER PANEL (Editorial Ledgerline Workspace + Admin Controls)
 * ========================================================================== */
function AdminOwnerOverview() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("overview");
  const [selectedDate, setSelectedDate] = useState(todayLocalISO());
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly" | "custom">(
    "monthly"
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [data, setData] = useState<OwnerDashboardData | null>(null);
  const [bookings, setBookings] = useState<LessonBooking[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [instRows, setInstRows] = useState<
    {
      instructor_id: number;
      employee_code: string;
      full_name: string;
      completed_lessons: number;
      teaching_hours: string;
    }[]
  >([]);
  const [vehRows, setVehRows] = useState<
    {
      vehicle_id: number;
      registration_number: string;
      vehicle_type: string;
      availability_status: string;
      completed_lessons: number;
      operating_cost: string;
      breakdown_count: number;
    }[]
  >([]);
  const [fleetAlerts, setFleetAlerts] = useState<
    {
      vehicle_id: number;
      registration_number: string;
      alerts: { label: string; due_date?: string; expired: boolean }[];
    }[]
  >([]);
  const [llAlerts, setLlAlerts] = useState<LicenceCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params =
        period === "custom" && startDate && endDate
          ? { period, start_date: startDate, end_date: endDate }
          : { period };
      const [
        dash,
        insts,
        vehs,
        fAlerts,
        lAlerts,
        bkgRes,
        vehList,
        notifRes,
        leadRes,
      ] = await Promise.all([
        analyticsApi.dashboard(params),
        analyticsApi.instructors(
          period === "custom" && startDate && endDate
            ? { start_date: startDate, end_date: endDate }
            : {}
        ),
        analyticsApi.vehicles(
          period === "custom" && startDate && endDate
            ? { start_date: startDate, end_date: endDate }
            : {}
        ),
        fleetApi.expiryAlerts(30),
        licensingApi.expiringAlerts(30),
        schedulingApi.listBookings({ page: 1, page_size: 50 }),
        fleetApi.listVehicles({ active_only: true, page_size: 50 }),
        notificationsApi.list({ page: 1, page_size: 8 }),
        enquiriesApi.list({ page: 1, page_size: 6 }),
      ]);
      setData(dash);
      setInstRows(insts);
      setVehRows(vehs);
      setFleetAlerts(fAlerts);
      setLlAlerts(lAlerts);
      setBookings(bkgRes.items);
      setVehicles(vehList.items);
      setNotifications(notifRes.items);
      setLeads(leadRes.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load admin overview");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [period]);

  const dayBookings = useMemo(
    () =>
      bookings.filter(
        (b) =>
          toISTDateKey(b.start_time) === selectedDate &&
          !b.status.startsWith("cancelled")
      ),
    [bookings, selectedDate]
  );

  const visibleTableLessons = useMemo(() => {
    if (dayBookings.length > 0) return dayBookings.slice(0, 6);
    return bookings
      .filter((b) =>
        ["scheduled", "rescheduled", "in_progress"].includes(b.status)
      )
      .slice(0, 6);
  }, [dayBookings, bookings]);

  const availableVehiclesCount = vehicles.filter(
    (v) => v.availability_status === "available"
  ).length;
  const totalAlerts = fleetAlerts.length + llAlerts.length;

  const recentFeed = useMemo(() => {
    if (notifications.length > 0) {
      return notifications.slice(0, 4).map((n) => ({
        id: `n-${n.id}`,
        kind: humanizeEnum(n.event_type),
        detail: n.subject || n.body,
        meta: n.channel.toUpperCase(),
        time: formatDateTimeIST(n.created_at),
      }));
    }
    return leads.slice(0, 4).map((l) => ({
      id: `l-${l.id}`,
      kind: "New enquiry",
      detail: `${l.full_name} (${l.phone})`,
      meta: humanizeEnum(l.source),
      time: formatDateTimeIST(l.created_at),
    }));
  }, [notifications, leads]);

  return (
    <div>
      {/* Clean Aligned Top Breadcrumb + Title + Role Navigation Tabs */}
      <div className="mb-6">
        <div className="flex items-center gap-2 text-xs text-[#8A8884] mb-1.5">
          <span>Admin</span>
          <span className="text-[#C5C0B8]">/</span>
          <span className="text-[#57544F] font-medium">FG-PUNE</span>
        </div>
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 mb-5">
          <div>
            <h1 className="text-[30px] font-semibold tracking-[-0.025em] leading-tight text-[#171717]">
              School Command Center
            </h1>
            <p className="text-[13px] text-[#6E6C68] mt-1">
              FG-PUNE · {data?.learners_and_enrolments.active_students ?? 0} active
              students · {data?.utilisation.active_instructors ?? 0} instructors ·{" "}
              {vehicles.length} vehicles
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={period}
              onChange={(e) =>
                setPeriod(
                  e.target.value as "daily" | "weekly" | "monthly" | "custom"
                )
              }
              className="h-9 rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-xs font-medium text-[#171717]"
            >
              <option value="daily">Today (Daily)</option>
              <option value="weekly">Last 7 Days</option>
              <option value="monthly">This Month</option>
              <option value="custom">Custom Range</option>
            </select>
            {period === "custom" && (
              <>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-9 rounded-[6px] border border-[#E2DFDA] bg-white px-2.5 text-xs text-[#171717]"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-9 rounded-[6px] border border-[#E2DFDA] bg-white px-2.5 text-xs text-[#171717]"
                />
                <button
                  type="button"
                  onClick={() => void load()}
                  className={btnSecondary}
                >
                  Apply
                </button>
              </>
            )}
          </div>
        </div>

        <Tabs
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Operations & Trend" },
            { id: "financials", label: "Revenue & GST" },
            {
              id: "instructors",
              label: "Instructor Utilisation",
              count: instRows.length,
            },
            { id: "fleet", label: "Fleet & Costs", count: vehRows.length },
            { id: "alerts", label: "Compliance Alerts", count: totalAlerts },
          ]}
        />
      </div>

      <ErrorAlert message={error} />

      {/* OVERVIEW TAB — Ledgerline Asymmetric 2-Column Editorial Layout */}
      {tab === "overview" && (
        <div className="flex flex-col xl:flex-row">
          {/* Left Main Column */}
          <div className="flex-1 min-w-0 xl:pr-6 space-y-8">
            {/* Hero Metric + Trend Chart */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pb-7 border-b border-[#EAE8E4] items-center">
              <div className="md:col-span-5">
                <div className="text-xs text-[#6E6C68] mb-2">
                  Net cash collected —
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[38px] font-medium tracking-[-0.03em] leading-none text-[#171717] tabular-nums">
                    {formatINR(
                      data?.financials.net_cash_collected_in_period ?? "0"
                    )}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-[5px] text-xs font-medium border ${
                      totalAlerts > 0
                        ? "bg-[#FBF0ED] text-[#B5503A] border-[#ECD1C9]"
                        : "bg-[#EEF5F0] text-[#2F6B45] border-[#D4E6DA]"
                    }`}
                  >
                    {totalAlerts > 0
                      ? `${totalAlerts} compliance alert(s)`
                      : "All compliance checks clear"}
                  </span>
                  <span className="text-xs text-[#8A8884] tabular-nums">
                    Receivables:{" "}
                    {formatINR(
                      data?.financials.outstanding_receivables_total ?? "0"
                    )}
                  </span>
                </div>
              </div>

              <div className="md:col-span-7">
                <LessonTrendChart
                  bookings={bookings}
                  centerDate={selectedDate}
                />
              </div>
            </div>

            {/* Flush Editorial Table matching Ledgerline "Orders at risk" */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-[#171717]">
                    {dayBookings.length > 0
                      ? `Lessons on ${formatWeekdayDay(selectedDate)}`
                      : "Upcoming scheduled lessons"}
                  </h2>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#EFECE7] text-[#57544F] font-medium tabular-nums">
                    {visibleTableLessons.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/scheduling")}
                  className="text-xs text-[#6E6C68] hover:text-[#171717] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Full schedule</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse table-auto">
                  <thead>
                    <tr className="border-b border-[#EAE8E4]">
                      <th className="py-2.5 pr-2 text-[11px] font-normal text-[#8A8884]">
                        Booking
                      </th>
                      <th className="py-2.5 px-2 text-[11px] font-normal text-[#8A8884]">
                        Learner
                      </th>
                      <th className="py-2.5 px-2 text-[11px] font-normal text-[#8A8884]">
                        Instructor & Vehicle
                      </th>
                      <th className="py-2.5 px-2 text-[11px] font-normal text-[#8A8884] text-right">
                        Time
                      </th>
                      <th className="py-2.5 pl-2 text-[11px] font-normal text-[#8A8884] text-right">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE8]">
                    {loading ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-6 text-xs text-[#8A8884] text-center"
                        >
                          Loading lessons...
                        </td>
                      </tr>
                    ) : visibleTableLessons.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-6 text-xs text-[#8A8884] text-center"
                        >
                          No active lessons scheduled for this selection.
                        </td>
                      </tr>
                    ) : (
                      visibleTableLessons.map((b) => (
                        <tr
                          key={b.id}
                          onClick={() => navigate("/scheduling")}
                          className="text-[12.5px] hover:bg-[#F5F3EF]/70 cursor-pointer transition-colors"
                        >
                          <td className="py-3 pr-2 font-mono text-xs font-medium text-[#171717] whitespace-nowrap">
                            {b.booking_number}
                          </td>
                          <td className="py-3 px-2 text-[#171717] max-w-[125px] truncate">
                            {b.student_name || b.lead_name || "Trial Lead"}
                          </td>
                          <td className="py-3 px-2 text-[#6E6C68] max-w-[165px] truncate">
                            {b.instructor_name
                              ? shortInstructorName(b.instructor_name)
                              : "Unassigned"}{" "}
                            <span className="text-[#B5B2AC]">·</span>{" "}
                            <span className="font-mono text-[11px]">
                              {b.vehicle_label?.split(" ")[0] || "—"}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-right tabular-nums text-[#171717] whitespace-nowrap">
                            {formatTimeIST(b.start_time)}
                          </td>
                          <td className="py-3 pl-2 text-right whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <StatusBadge status={b.status} />
                              <ArrowRight className="w-3.5 h-3.5 text-[#8A8884]" />
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Activity Strip matching Ledgerline "Recent movement" */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-[15px] font-semibold text-[#171717]">
                  Recent activity
                </h2>
                <button
                  type="button"
                  onClick={() => navigate("/notifications")}
                  className="text-xs text-[#6E6C68] hover:text-[#171717] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Notification outbox</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="divide-y divide-[#F0EDE8] border-t border-[#EAE8E4]">
                {recentFeed.length === 0 ? (
                  <div className="py-4 text-xs text-[#8A8884]">
                    No recent activity logged yet.
                  </div>
                ) : (
                  recentFeed.map((item) => (
                    <div
                      key={item.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-[#F3F1ED] flex items-center justify-center shrink-0">
                          <ArrowDown className="w-3 h-3 text-[#57544F]" />
                        </span>
                        <span className="font-medium text-[#171717] whitespace-nowrap">
                          {item.kind}
                        </span>
                        <span className="text-[#8A8884]">|</span>
                        <span className="text-[#57544F] truncate max-w-sm">
                          {item.detail}
                        </span>
                      </div>
                      <span className="text-xs text-[#8A8884] tabular-nums whitespace-nowrap">
                        {item.time}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right Admin Decision & Summary Rail */}
          <div className="w-full xl:w-[292px] shrink-0 xl:border-l xl:border-[#EAE8E4] xl:pl-6 mt-8 xl:mt-0">
            <h2 className="text-[16px] font-semibold text-[#171717] mb-4">
              Admin control panel
            </h2>

            {/* Recessed Date Stepper Card matching Ledgerline Quantity Box */}
            <div className="mb-5">
              <div className="text-xs text-[#6E6C68] mb-1.5">
                Schedule window
              </div>
              <div className="flex items-center justify-between h-11 px-3 rounded-[8px] border border-[#E2DFDA] bg-[#F7F6F4]">
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                  className="p-1 text-[#57544F] hover:text-[#171717] cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="text-center">
                  <span className="text-sm font-semibold text-[#171717] tabular-nums">
                    {formatWeekdayDay(selectedDate)}
                  </span>
                  <span className="text-xs text-[#8A8884] ml-1.5 tabular-nums">
                    ({dayBookings.length} lessons)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
                  className="p-1 text-[#57544F] hover:text-[#171717] cursor-pointer"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Clean Hairline Key-Value Metrics */}
            <dl className="divide-y divide-[#F0EDE8] text-[13px] border-t border-[#F0EDE8]">
              <div className="py-2.5 flex items-center justify-between">
                <dt className="text-[#6E6C68]">Active students</dt>
                <dd className="font-medium text-[#171717] tabular-nums">
                  {data?.learners_and_enrolments.active_students ?? 0} learners
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <dt className="text-[#6E6C68]">Available vehicles</dt>
                <dd className="font-medium text-[#171717] tabular-nums">
                  {availableVehiclesCount} / {vehicles.length} ready
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <dt className="text-[#6E6C68]">Enquiry conversion</dt>
                <dd className="font-medium text-[#171717] tabular-nums">
                  {data?.enquiries.conversion_rate_percent ?? 0}% (
                  {data?.enquiries.total_converted_all_time ?? 0}/
                  {data?.enquiries.total_enquiries ?? 0})
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <dt className="text-[#6E6C68]">Tracked op. margin</dt>
                <dd className="font-medium text-[#171717] tabular-nums">
                  {formatINR(
                    data?.costs_and_margin
                      .estimated_operating_margin_on_tracked_costs ?? "0"
                  )}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <dt className="text-[#6E6C68]">Instructor utilisation</dt>
                <dd className="font-medium text-[#171717] tabular-nums">
                  {data?.utilisation.instructor_utilisation_percent ?? 0}%
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <dt className="text-[#6E6C68]">Compliance alerts</dt>
                <dd
                  className={`font-medium tabular-nums ${
                    totalAlerts > 0 ? "text-[#B5503A]" : "text-[#2F6B45]"
                  }`}
                >
                  {totalAlerts > 0 ? `${totalAlerts} due` : "Clear"}
                </dd>
              </div>
            </dl>

            {/* Primary & Secondary Editorial Action Stack */}
            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => navigate("/scheduling")}
                className="w-full h-10 px-4 rounded-[6px] bg-[#1C1C1B] hover:bg-black text-white text-[13px] font-medium flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Open Lesson Schedule</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate("/enquiries")}
                className="w-full h-10 px-4 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#F5F3EF] text-[#171717] text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New Enquiry</span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/settings")}
                className="w-full h-9 px-4 rounded-[6px] border border-[#EAE8E4] bg-[#FAF9F7] hover:bg-[#F3F1ED] text-[#57544F] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Manage Users, Roles & Audit Logs</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FINANCIALS & GST TAB */}
      {data && tab === "financials" && (
        <div className="space-y-6">
          <KpiStrip
            items={[
              {
                label: "Net Cash Collected",
                value: formatINR(data.financials.net_cash_collected_in_period),
                icon: <Wallet className="w-4 h-4" />,
                hint: `Gross: ${formatINR(data.financials.payments_collected_in_period)}`,
              },
              {
                label: "Outstanding Receivables",
                value: formatINR(data.financials.outstanding_receivables_total),
                icon: <TrendingUp className="w-4 h-4" />,
              },
              {
                label: "Active Enrolments",
                value: data.learners_and_enrolments.active_enrolments,
                icon: <BookOpen className="w-4 h-4" />,
              },
              {
                label: "First-Try RTO Pass",
                value: `${data.licensing.first_attempt_pass_rate_percent}%`,
                icon: <Award className="w-4 h-4" />,
              },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#171717] mb-3">
                Billing & GST Breakdown (Period)
              </h3>
              <dl className="space-y-2.5 text-[13px]">
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">School Service Fees (Excl. Tax)</dt>
                  <dd className="font-medium tabular-nums">
                    {formatINR(data.financials.billed_school_service_fees)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">GST Tax Billed</dt>
                  <dd className="font-medium tabular-nums">
                    {formatINR(data.financials.billed_gst_tax)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">
                    Government RTO Fees (Exempt)
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatINR(data.financials.billed_govt_rto_fees)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-[#EAE8E4] pt-2.5">
                  <dt className="font-semibold text-[#171717]">Total Billed</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatINR(data.financials.total_billed)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#171717] mb-3">
                Tracked Costs & Operating Margin
              </h3>
              <dl className="space-y-2.5 text-[13px]">
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">
                    School Fees Billed (Excl. GST & Govt)
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatINR(
                      data.costs_and_margin.billed_school_fees_excl_gst_and_govt
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">Vehicle Operating Costs</dt>
                  <dd className="text-[#B5503A] tabular-nums">
                    − {formatINR(data.costs_and_margin.vehicle_operating_costs)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">Instructor Payroll Costs</dt>
                  <dd className="text-[#B5503A] tabular-nums">
                    − {formatINR(data.costs_and_margin.instructor_payroll_costs)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-[#EAE8E4] pt-2.5">
                  <dt className="font-semibold text-[#171717]">
                    Estimated Operating Margin
                  </dt>
                  <dd className="font-semibold tabular-nums text-[#2F6B45]">
                    {formatINR(
                      data.costs_and_margin
                        .estimated_operating_margin_on_tracked_costs
                    )}
                  </dd>
                </div>
              </dl>
              <p className="text-[11px] text-[#8A8884] mt-3 leading-relaxed">
                {data.costs_and_margin.accounting_note}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="text-sm font-semibold text-[#171717] mb-2">
                Revenue by Course
              </h3>
              <DataTable
                rows={data.financials.revenue_per_course}
                keyField={(r) => r.course_code}
                loading={loading}
                emptyTitle="No course billing in this period"
                columns={[
                  {
                    key: "course",
                    header: "Course",
                    render: (r) => (
                      <div>
                        <div className="font-medium text-[#171717]">
                          {r.course_name}
                        </div>
                        <div className="text-[11px] text-[#8A8884]">
                          {r.course_code}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "billed",
                    header: "Billed Total",
                    className: "text-right",
                    render: (r) => (
                      <span className="tabular-nums">
                        {formatINR(r.billed_total)}
                      </span>
                    ),
                  },
                  {
                    key: "collected",
                    header: "Net Collected",
                    className: "text-right",
                    render: (r) => (
                      <span className="font-medium tabular-nums">
                        {formatINR(r.net_collected)}
                      </span>
                    ),
                  },
                ]}
              />
            </div>

            <div>
              <h3 className="text-sm font-semibold text-[#171717] mb-2">
                Collections by Payment Method
              </h3>
              <DataTable
                rows={Object.entries(
                  data.financials.revenue_by_payment_method
                ).map(([method, amount]) => ({ method, amount }))}
                keyField={(r) => r.method}
                loading={loading}
                emptyTitle="No payments recorded in this period"
                columns={[
                  {
                    key: "method",
                    header: "Payment Method",
                    render: (r) => humanizeEnum(r.method),
                  },
                  {
                    key: "amount",
                    header: "Collected",
                    className: "text-right",
                    render: (r) => (
                      <span className="font-medium tabular-nums">
                        {formatINR(r.amount)}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        </div>
      )}

      {data && tab === "instructors" && (
        <div className="space-y-3">
          <div className="text-xs text-[#6E6C68]">
            Overall Instructor Utilisation:{" "}
            <strong className="text-[#171717]">
              {data.utilisation.instructor_utilisation_percent}%
            </strong>{" "}
            · Total Teaching Hours:{" "}
            <strong className="text-[#171717]">
              {data.lessons.total_teaching_hours_in_period} hrs
            </strong>
          </div>
          <DataTable
            rows={instRows}
            keyField={(r) => r.instructor_id}
            loading={loading}
            columns={[
              {
                key: "code",
                header: "Code",
                render: (r) => (
                  <span className="font-mono text-xs text-[#6E6C68]">
                    {r.employee_code}
                  </span>
                ),
              },
              {
                key: "name",
                header: "Instructor",
                render: (r) => (
                  <span className="font-medium text-[#171717]">
                    {r.full_name}
                  </span>
                ),
              },
              {
                key: "lessons",
                header: "Completed Lessons",
                className: "text-right",
                render: (r) => (
                  <span className="tabular-nums">{r.completed_lessons}</span>
                ),
              },
              {
                key: "hours",
                header: "Teaching Hours",
                className: "text-right",
                render: (r) => (
                  <span className="tabular-nums font-medium">
                    {r.teaching_hours} hrs
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}

      {data && tab === "fleet" && (
        <div className="space-y-3">
          <div className="text-xs text-[#6E6C68]">
            Fleet Utilisation:{" "}
            <strong className="text-[#171717]">
              {data.utilisation.vehicle_utilisation_percent}%
            </strong>{" "}
            · Breakdowns in Period:{" "}
            <strong className="text-[#171717]">
              {data.utilisation.vehicle_breakdowns_in_period}
            </strong>
          </div>
          <DataTable
            rows={vehRows}
            keyField={(r) => r.vehicle_id}
            loading={loading}
            columns={[
              {
                key: "reg",
                header: "Registration",
                render: (r) => (
                  <span className="font-mono font-medium text-[#171717]">
                    {r.registration_number}
                  </span>
                ),
              },
              {
                key: "type",
                header: "Category",
                render: (r) => humanizeEnum(r.vehicle_type),
              },
              {
                key: "status",
                header: "Status",
                render: (r) => <StatusBadge status={r.availability_status} />,
              },
              {
                key: "lessons",
                header: "Completed Lessons",
                className: "text-right",
                render: (r) => (
                  <span className="tabular-nums">{r.completed_lessons}</span>
                ),
              },
              {
                key: "breakdowns",
                header: "Breakdowns",
                className: "text-right",
                render: (r) => (
                  <span className="tabular-nums">{r.breakdown_count}</span>
                ),
              },
              {
                key: "cost",
                header: "Operating Cost",
                className: "text-right",
                render: (r) => (
                  <span className="font-medium tabular-nums">
                    {formatINR(r.operating_cost)}
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}

      {data && tab === "alerts" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#171717] mb-3 flex items-center gap-2">
              <Car className="w-4 h-4 text-[#8A8884]" />
              Vehicle Compliance & Service Due (Next 30 Days)
            </h3>
            {fleetAlerts.length === 0 ? (
              <p className="text-xs text-[#8A8884]">
                All fleet insurance, PUC, registration, and services are up to date.
              </p>
            ) : (
              <div className="space-y-2.5">
                {fleetAlerts.map((item) => (
                  <div
                    key={item.vehicle_id}
                    className="border border-[#EAE8E4] bg-[#FAF9F7] rounded-[6px] p-3 text-xs"
                  >
                    <div className="font-mono font-semibold text-[#171717]">
                      {item.registration_number}
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {item.alerts.map((a, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between text-[#57544F]"
                        >
                          <span>{a.label}</span>
                          <span className="text-[#B5503A] font-medium tabular-nums">
                            {a.due_date || "Odometer due"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#171717] mb-3 flex items-center gap-2">
              <Award className="w-4 h-4 text-[#8A8884]" />
              Expiring Learner's Licences (Next 30 Days)
            </h3>
            {llAlerts.length === 0 ? (
              <p className="text-xs text-[#8A8884]">
                No learner's licences expiring within 30 days.
              </p>
            ) : (
              <div className="space-y-2.5">
                {llAlerts.map((lc) => (
                  <div
                    key={lc.id}
                    className="border border-[#EAE8E4] bg-[#FAF9F7] rounded-[6px] p-3 text-xs flex justify-between items-center"
                  >
                    <div>
                      <div className="font-medium text-[#171717]">
                        Case #{lc.id} · {lc.ll_number || "Pending LL"}
                      </div>
                      <div className="text-[#6E6C68]">
                        Student #{lc.student_id} · {lc.rto_office}
                      </div>
                    </div>
                    <span className="text-[#B5503A] font-medium tabular-nums">
                      Expires {formatDateIST(lc.ll_expiry_date)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. RECEPTIONIST WORKSPACE (Same Ledgerline Editorial Architecture)
 * ========================================================================== */
function ReceptionOverview() {
  const navigate = useNavigate();
  const [selectedDate, setSelectedDate] = useState(todayLocalISO());
  const [metrics, setMetrics] = useState<EnquiryMetrics | null>(null);
  const [studentsTotal, setStudentsTotal] = useState(0);
  const [bookings, setBookings] = useState<LessonBooking[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      enquiriesApi.metrics(),
      studentsApi.list({ page: 1, page_size: 1 }),
      schedulingApi.listBookings({ page: 1, page_size: 50 }),
      fleetApi.listVehicles({ active_only: true, page_size: 50 }),
      enquiriesApi.list({ page: 1, page_size: 6 }),
      notificationsApi.list({ page: 1, page_size: 6 }),
    ])
      .then(([m, st, b, veh, ld, notif]) => {
        setMetrics(m);
        setStudentsTotal(st.total);
        setBookings(b.items);
        setVehicles(veh.items);
        setLeads(ld.items);
        setNotifications(notif.items);
      })
      .finally(() => setLoading(false));
  }, []);

  const dayBookings = useMemo(
    () =>
      bookings.filter(
        (b) =>
          toISTDateKey(b.start_time) === selectedDate &&
          !b.status.startsWith("cancelled")
      ),
    [bookings, selectedDate]
  );

  const visibleLessons = useMemo(() => {
    if (dayBookings.length > 0) return dayBookings.slice(0, 6);
    return bookings
      .filter((b) =>
        ["scheduled", "rescheduled", "in_progress"].includes(b.status)
      )
      .slice(0, 6);
  }, [dayBookings, bookings]);

  const availableVehiclesCount = vehicles.filter(
    (v) => v.availability_status === "available"
  ).length;

  return (
    <div className="flex flex-col xl:flex-row">
      {/* Main Editorial Area */}
      <div className="flex-1 min-w-0 xl:pr-6 space-y-8">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#8A8884] mb-1.5">
            <span>Front Desk</span>
            <span className="text-[#C5C0B8]">/</span>
            <span className="text-[#57544F] font-medium">Reception Operations</span>
          </div>
          <h1 className="text-[30px] font-semibold tracking-[-0.025em] leading-tight text-[#171717]">
            Operations Desk
          </h1>
          <p className="text-[13px] text-[#6E6C68] mt-1">
            Enquiries, trials, enrolments, lessons, and fee collection · Pune Flagship
          </p>
        </div>

        {/* Hero Metric + 7-Day Lesson Chart */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pb-7 border-b border-[#EAE8E4] items-center">
          <div className="md:col-span-5">
            <div className="text-xs text-[#6E6C68] mb-2">
              Enquiry conversion —
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[38px] font-medium tracking-[-0.03em] leading-none text-[#171717] tabular-nums">
                {metrics?.conversion_rate_percent ?? 0}%
              </span>
              <span className="text-sm text-[#6E6C68]">converted</span>
            </div>
            <div className="mt-3">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-[5px] text-xs font-medium bg-[#F5EBE7] text-[#9E4731] border border-[#ECD1C9] tabular-nums">
                {metrics?.converted_count ?? 0} of {metrics?.total_enquiries ?? 0}{" "}
                enquiries
              </span>
            </div>
          </div>
          <div className="md:col-span-7">
            <LessonTrendChart bookings={bookings} centerDate={selectedDate} />
          </div>
        </div>

        {/* Flush Lesson Table */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-[#171717]">
                {dayBookings.length > 0
                  ? `Lessons on ${formatWeekdayDay(selectedDate)}`
                  : "Upcoming lessons"}
              </h2>
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#EFECE7] text-[#57544F] font-medium tabular-nums">
                {visibleLessons.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate("/scheduling")}
              className="text-xs text-[#6E6C68] hover:text-[#171717] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>All lessons</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse table-auto">
              <thead>
                <tr className="border-b border-[#EAE8E4]">
                  <th className="py-2.5 pr-2 text-[11px] font-normal text-[#8A8884]">
                    Booking
                  </th>
                  <th className="py-2.5 px-2 text-[11px] font-normal text-[#8A8884]">
                    Learner
                  </th>
                  <th className="py-2.5 px-2 text-[11px] font-normal text-[#8A8884]">
                    Instructor & Vehicle
                  </th>
                  <th className="py-2.5 px-2 text-[11px] font-normal text-[#8A8884] text-right">
                    Time
                  </th>
                  <th className="py-2.5 pl-2 text-[11px] font-normal text-[#8A8884] text-right">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE8]">
                {loading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-xs text-[#8A8884] text-center"
                    >
                      Loading timetable...
                    </td>
                  </tr>
                ) : visibleLessons.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-xs text-[#8A8884] text-center"
                    >
                      No active bookings found.
                    </td>
                  </tr>
                ) : (
                  visibleLessons.map((b) => (
                    <tr
                      key={b.id}
                      onClick={() => navigate("/scheduling")}
                      className="text-[12.5px] hover:bg-[#F5F3EF]/70 cursor-pointer"
                    >
                      <td className="py-3 pr-2 font-mono text-xs font-medium text-[#171717] whitespace-nowrap">
                        {b.booking_number}
                      </td>
                      <td className="py-3 px-2 text-[#171717] max-w-[125px] truncate">
                        {b.student_name || b.lead_name || "Trial Lead"}
                      </td>
                      <td className="py-3 px-2 text-[#6E6C68] max-w-[165px] truncate">
                        {b.instructor_name
                          ? shortInstructorName(b.instructor_name)
                          : "Unassigned"}{" "}
                        ·{" "}
                        <span className="font-mono text-[11px]">
                          {b.vehicle_label?.split(" ")[0] || "—"}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right tabular-nums text-[#171717] whitespace-nowrap">
                        {formatTimeIST(b.start_time)}
                      </td>
                      <td className="py-3 pl-2 text-right whitespace-nowrap">
                        <StatusBadge status={b.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Enquiries / Notifications Feed */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[15px] font-semibold text-[#171717]">
              Recent desk activity
            </h2>
            <button
              type="button"
              onClick={() => navigate("/enquiries")}
              className="text-xs text-[#6E6C68] hover:text-[#171717] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>All enquiries</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#F0EDE8] border-t border-[#EAE8E4]">
            {(notifications.length > 0 ? notifications.slice(0, 4) : leads.slice(0, 4)).map(
              (item) => {
                const isNotif = "event_type" in item;
                return (
                  <div
                    key={`${isNotif ? "n" : "l"}-${item.id}`}
                    className="py-3 flex items-center justify-between gap-3 text-[13px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[#F3F1ED] flex items-center justify-center shrink-0">
                        <ArrowUpRight className="w-3 h-3 text-[#57544F]" />
                      </span>
                      <span className="font-medium text-[#171717] truncate">
                        {isNotif
                          ? (item as NotificationItem).subject ||
                            humanizeEnum((item as NotificationItem).event_type)
                          : (item as Lead).full_name}
                      </span>
                      <span className="text-[#8A8884]">|</span>
                      <span className="text-[#57544F] truncate">
                        {isNotif
                          ? (item as NotificationItem).body
                          : `${(item as Lead).phone} · ${humanizeEnum((item as Lead).status)}`}
                      </span>
                    </div>
                    <span className="text-xs text-[#8A8884] tabular-nums whitespace-nowrap">
                      {formatDateTimeIST(item.created_at)}
                    </span>
                  </div>
                );
              }
            )}
          </div>
        </div>
      </div>

      {/* Right Desk Decision Rail */}
      <div className="w-full xl:w-[292px] shrink-0 xl:border-l xl:border-[#EAE8E4] xl:pl-6 mt-8 xl:mt-0">
        <h2 className="text-[16px] font-semibold text-[#171717] mb-4">
          Daily dispatch
        </h2>

        <div className="mb-5">
          <div className="text-xs text-[#6E6C68] mb-1.5">Schedule date</div>
          <div className="flex items-center justify-between h-11 px-3 rounded-[8px] border border-[#E2DFDA] bg-[#F7F6F4]">
            <button
              type="button"
              onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
              className="p-1 text-[#57544F] hover:text-[#171717] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-center">
              <span className="text-sm font-semibold text-[#171717] tabular-nums">
                {formatWeekdayDay(selectedDate)}
              </span>
              <span className="text-xs text-[#8A8884] ml-1.5 tabular-nums">
                ({dayBookings.length} lessons)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
              className="p-1 text-[#57544F] hover:text-[#171717] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <dl className="divide-y divide-[#F0EDE8] text-[13px] border-t border-[#F0EDE8]">
          <div className="py-2.5 flex items-center justify-between">
            <dt className="text-[#6E6C68]">Active students</dt>
            <dd className="font-medium text-[#171717] tabular-nums">
              {studentsTotal}
            </dd>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <dt className="text-[#6E6C68]">Available fleet</dt>
            <dd className="font-medium text-[#171717] tabular-nums">
              {availableVehiclesCount} / {vehicles.length} vehicles
            </dd>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <dt className="text-[#6E6C68]">Open enquiries</dt>
            <dd className="font-medium text-[#171717] tabular-nums">
              {(metrics?.total_enquiries ?? 0) - (metrics?.converted_count ?? 0)}
            </dd>
          </div>
        </dl>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={() => navigate("/enquiries")}
            className="w-full h-10 px-4 rounded-[6px] bg-[#1C1C1B] hover:bg-black text-white text-[13px] font-medium flex items-center justify-between transition-colors cursor-pointer"
          >
            <span>New Enquiry</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate("/scheduling")}
            className="w-full h-10 px-4 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#F5F3EF] text-[#171717] text-[13px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Book / Reschedule Lesson</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/finance")}
            className="w-full h-9 px-4 rounded-[6px] border border-[#EAE8E4] bg-[#FAF9F7] hover:bg-[#F3F1ED] text-[#57544F] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Collect Fee Payment</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. INSTRUCTOR INTERFACE OVERVIEW
 * ========================================================================== */
function InstructorOverview() {
  const navigate = useNavigate();
  const [dash, setDash] = useState<{
    profile: { id: number; full_name: string; employee_code: string };
    teaching_summary: { completed_lessons: number; total_hours: string };
    shifts: Shift[];
    upcoming_lessons: LessonBooking[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    instructorsApi
      .me()
      .then((res) => setDash(res))
      .catch((err) =>
        setError(
          err instanceof ApiError
            ? err.detail
            : "Failed to load instructor dashboard"
        )
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <PageHeader
        breadcrumbs={["Overview", "Instructor Workspace"]}
        title={dash ? `Welcome, ${dash.profile.full_name}` : "Instructor Workspace"}
        subtitle={
          dash
            ? `${dash.profile.employee_code} · Today's assigned lessons, teaching hours, and vehicle status`
            : "Today's lessons, teaching hours, and vehicle status"
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate("/fleet")}
              className={btnSecondary}
            >
              Report Vehicle Issue
            </button>
            <button
              type="button"
              onClick={() => navigate("/scheduling")}
              className={btnPrimary}
            >
              Open Lesson Schedule
            </button>
          </>
        }
      />

      <ErrorAlert message={error} />

      {dash && (
        <KpiStrip
          items={[
            {
              label: "Upcoming Lessons",
              value: dash.upcoming_lessons.length,
              icon: <Calendar className="w-4 h-4" />,
            },
            {
              label: "Completed Lessons",
              value: dash.teaching_summary.completed_lessons,
              icon: <CheckCircle2 className="w-4 h-4" />,
            },
            {
              label: "Teaching Hours",
              value: `${dash.teaching_summary.total_hours} hrs`,
              icon: <Clock className="w-4 h-4" />,
            },
            {
              label: "Active Shifts",
              value: dash.shifts.length,
              icon: <Users className="w-4 h-4" />,
            },
          ]}
        />
      )}

      <h3 className="text-sm font-semibold text-[#171717] mb-3">
        Upcoming Assigned Lessons
      </h3>
      <DataTable
        rows={dash?.upcoming_lessons || []}
        keyField={(b) => b.id}
        loading={loading}
        emptyTitle="No upcoming lessons scheduled"
        onRowClick={() => navigate("/scheduling")}
        columns={[
          {
            key: "ref",
            header: "Reference",
            render: (b) => (
              <span className="font-medium text-[#171717]">
                {b.booking_number}
              </span>
            ),
          },
          {
            key: "learner",
            header: "Learner",
            render: (b) => b.student_name || b.lead_name || "Trial Learner",
          },
          {
            key: "vehicle",
            header: "Vehicle",
            render: (b) => (
              <span className="font-mono text-xs text-[#57544F]">
                {b.vehicle_label || "—"}
              </span>
            ),
          },
          {
            key: "pickup",
            header: "Pickup",
            render: (b) =>
              b.pickup_required ? b.pickup_address || "Required" : "At School",
          },
          {
            key: "time",
            header: "Start Time",
            className: "text-right",
            render: (b) => (
              <span className="tabular-nums">
                {formatDateTimeIST(b.start_time)}
              </span>
            ),
          },
          {
            key: "status",
            header: "Status",
            className: "text-right",
            render: (b) => <StatusBadge status={b.status} />,
          },
        ]}
      />
    </div>
  );
}

/* ============================================================================
 * 4. STUDENT PORTAL OVERVIEW
 * ========================================================================== */
function StudentOverview() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [student, setStudent] = useState<Student | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [credits, setCredits] = useState<CreditBalance[]>([]);
  const [bookings, setBookings] = useState<LessonBooking[]>([]);
  const [readiness, setReadiness] = useState<ReadinessAssessment | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [reviews, setReviews] = useState<CourseReview[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const sList = await studentsApi.list({ page: 1, page_size: 1 });
      const stu = sList.items[0] || null;
      setStudent(stu);
      if (stu) {
        const [enrs, bkgs, rdy, invs, revs] = await Promise.all([
          enrollmentsApi.list({ student_id: stu.id }),
          schedulingApi.listBookings({ student_id: stu.id, page: 1, page_size: 10 }),
          assessmentsApi.getReadiness(stu.id),
          financeApi.listInvoices({ student_id: stu.id }),
          lessonsApi.listReviews(stu.id),
        ]);
        setEnrollments(enrs.items);
        setBookings(bkgs.items);
        setReadiness(rdy);
        setInvoices(invs.items);
        setReviews(revs);
        const activeEnr =
          enrs.items.find((e) => e.status === "active") || enrs.items[0];
        if (activeEnr) {
          setCredits(await enrollmentsApi.credits(activeEnr.id));
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const totalRemainingLessons = credits
    .filter((c) => c.component_type === "driving_lesson")
    .reduce((acc, c) => acc + c.available_to_book, 0);

  const outstanding = invoices.reduce(
    (sum, inv) => sum + Number(inv.outstanding_balance || 0),
    0
  );

  const pendingReview = reviews.find((r) => r.status === "requested");

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingReview) return;
    try {
      await lessonsApi.submitReview(
        pendingReview.id,
        reviewRating,
        reviewComment.trim() || undefined
      );
      notify("Thank you for your course review!");
      void loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to submit review", "error");
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={["Overview", "Learner Portal"]}
        title={student ? `Hello, ${student.full_name}` : "Learner Portal"}
        subtitle="Track your driving lessons, credits, theory readiness, and licence milestones"
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate("/assessments")}
              className={btnSecondary}
            >
              Take Practice Test
            </button>
            <button
              type="button"
              onClick={() => navigate("/scheduling")}
              className={btnPrimary}
            >
              Book Lesson
            </button>
          </>
        }
      />

      {!loading && !student && (
        <div className="rounded-[8px] border border-[#EFE0C4] bg-[#FDF6EA] p-4 text-sm text-[#94611F] mb-5">
          Your login account is not yet linked to a student profile. Please ask FirstGear reception to link your profile.
        </div>
      )}

      {student && (
        <>
          <KpiStrip
            items={[
              {
                label: "Bookable Driving Credits",
                value: totalRemainingLessons,
                icon: <BookOpen className="w-4 h-4" />,
              },
              {
                label: "Upcoming Lessons",
                value: bookings.filter((b) =>
                  ["scheduled", "rescheduled"].includes(b.status)
                ).length,
                icon: <Calendar className="w-4 h-4" />,
              },
              {
                label: "Licence Status",
                value: humanizeEnum(student.licence_status),
                icon: <Award className="w-4 h-4" />,
              },
              {
                label: "Outstanding Balance",
                value: formatINR(outstanding),
                icon: <Wallet className="w-4 h-4" />,
              },
            ]}
          />

          {pendingReview && (
            <form
              onSubmit={handleSubmitReview}
              className="rounded-[8px] border border-[#ECD1C9] bg-[#FBF0ED]/60 p-4 mb-5 flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1">
                <div className="text-sm font-semibold text-[#171717]">
                  Course Completion Review Requested
                </div>
                <p className="text-xs text-[#57544F] mt-0.5 mb-2">
                  Congratulations! Share feedback on your training experience.
                </p>
                <div className="flex gap-2">
                  <select
                    value={reviewRating}
                    onChange={(e) => setReviewRating(Number(e.target.value))}
                    className="h-9 rounded-[6px] border border-[#E2DFDA] bg-white text-[#171717] px-2.5 text-xs"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} / 5 Stars
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Optional feedback comment..."
                    className={inputCls}
                  />
                </div>
              </div>
              <button type="submit" className={btnPrimary}>
                Submit Review
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="lg:col-span-2">
              <h3 className="text-sm font-semibold text-[#171717] mb-2">
                My Lesson Bookings
              </h3>
              <DataTable
                rows={bookings}
                keyField={(b) => b.id}
                loading={loading}
                emptyTitle="No lessons booked yet"
                onRowClick={() => navigate("/scheduling")}
                columns={[
                  {
                    key: "ref",
                    header: "Ref",
                    render: (b) => b.booking_number,
                  },
                  {
                    key: "when",
                    header: "Date & Time",
                    render: (b) => (
                      <span className="tabular-nums">
                        {formatDateTimeIST(b.start_time)}
                      </span>
                    ),
                  },
                  {
                    key: "inst",
                    header: "Instructor & Vehicle",
                    render: (b) => (
                      <div>
                        <div>{b.instructor_name || "Assigned"}</div>
                        <div className="text-[11px] text-[#8A8884]">
                          {b.vehicle_label || "—"}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "status",
                    header: "Status",
                    className: "text-right",
                    render: (b) => <StatusBadge status={b.status} />,
                  },
                ]}
              />
            </div>

            <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#171717]">
                Readiness & Enrolment
              </h3>
              {enrollments.map((e) => (
                <div
                  key={e.id}
                  className="text-xs border border-[#EAE8E4] bg-[#FAF9F7] rounded-[6px] p-3 flex justify-between items-center"
                >
                  <div>
                    <div className="font-medium text-[#171717]">
                      {e.course_name_snapshot}
                    </div>
                    <div className="text-[#8A8884]">{e.enrollment_number}</div>
                  </div>
                  <StatusBadge status={e.status} />
                </div>
              ))}
              {readiness && (
                <div className="border-t border-[#EAE8E4] pt-3 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#6E6C68]">Theory Passed</span>
                    <span className="font-medium text-[#171717] tabular-nums">
                      {readiness.theory_passed_count} /{" "}
                      {readiness.theory_attempts_count}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6E6C68]">Practical Avg Rating</span>
                    <span className="font-medium text-[#171717] tabular-nums">
                      {readiness.practical_average_rating ?? "—"} / 5
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[#6E6C68]">Driving Test Ready</span>
                    <StatusBadge
                      status={
                        readiness.is_ready_for_driving_test
                          ? "passed"
                          : "pending"
                      }
                      label={
                        readiness.is_ready_for_driving_test
                          ? "Ready"
                          : "In Progress"
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ============================================================================
 * 5. PARENT PROGRESS VIEW
 * ========================================================================== */
function ParentOverview() {
  const navigate = useNavigate();
  const [children, setChildren] = useState<Student[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [progress, setProgress] = useState<StudentProgressReport | null>(null);
  const [progressDenied, setProgressDenied] = useState<string | null>(null);
  const [bookings, setBookings] = useState<LessonBooking[]>([]);
  const [credits, setCredits] = useState<CreditBalance[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [licences, setLicences] = useState<LicenceCase[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    studentsApi
      .list({ page: 1, page_size: 50 })
      .then((res) => {
        setChildren(res.items);
        if (res.items.length > 0) setSelectedId(res.items[0].id);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    setProgress(null);
    setProgressDenied(null);

    Promise.allSettled([
      lessonsApi.studentProgress(selectedId),
      schedulingApi.listBookings({ student_id: selectedId, page: 1, page_size: 10 }),
      enrollmentsApi.list({ student_id: selectedId }),
      financeApi.listInvoices({ student_id: selectedId }),
      licensingApi.listCases(selectedId),
    ]).then(async ([progRes, bkgRes, enrRes, invRes, licRes]) => {
      if (progRes.status === "fulfilled") {
        setProgress(progRes.value);
      } else {
        const err = progRes.reason;
        setProgressDenied(
          err instanceof ApiError
            ? err.detail
            : "Progress viewing is disabled for this guardian"
        );
      }
      setBookings(bkgRes.status === "fulfilled" ? bkgRes.value.items : []);
      setInvoices(invRes.status === "fulfilled" ? invRes.value.items : []);
      setLicences(licRes.status === "fulfilled" ? licRes.value : []);
      if (enrRes.status === "fulfilled" && enrRes.value.items.length > 0) {
        const active =
          enrRes.value.items.find((e) => e.status === "active") ||
          enrRes.value.items[0];
        try {
          setCredits(await enrollmentsApi.credits(active.id));
        } catch {
          setCredits([]);
        }
      } else {
        setCredits([]);
      }
    });
  }, [selectedId]);

  const activeChild = children.find((c) => c.id === selectedId) || null;
  const remainingCredits = credits
    .filter((c) => c.component_type === "driving_lesson")
    .reduce((sum, c) => sum + c.balance, 0);
  const outstanding = invoices.reduce(
    (sum, i) => sum + Number(i.outstanding_balance || 0),
    0
  );

  return (
    <div>
      <PageHeader
        breadcrumbs={["Overview", "Parent Progress View"]}
        title="Guardian & Learner Progress"
        subtitle="Monitor linked learners' lesson schedules, feedback, credits, and licence milestones"
        actions={
          children.length > 0 && (
            <select
              value={selectedId || ""}
              onChange={(e) => setSelectedId(Number(e.target.value))}
              className="h-9 rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-xs font-medium text-[#171717]"
            >
              {children.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.full_name} ({ch.phone})
                </option>
              ))}
            </select>
          )
        }
      />

      {!loading && children.length === 0 && (
        <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-6 text-center text-sm text-[#6E6C68]">
          No students are currently linked to your guardian account.
        </div>
      )}

      {activeChild && (
        <>
          <KpiStrip
            items={[
              {
                label: "Remaining Driving Credits",
                value: remainingCredits,
                icon: <GraduationCap className="w-4 h-4" />,
              },
              {
                label: "Average Rating",
                value:
                  progress?.average_overall_rating !== null &&
                  progress?.average_overall_rating !== undefined
                    ? `${progress.average_overall_rating} / 5`
                    : "Restricted",
                icon: <TrendingUp className="w-4 h-4" />,
              },
              {
                label: "Licence Milestone",
                value: humanizeEnum(
                  licences[0]?.stage || activeChild.licence_status
                ),
                icon: <Award className="w-4 h-4" />,
              },
              {
                label: "Outstanding Fees",
                value: formatINR(outstanding),
                icon: <Wallet className="w-4 h-4" />,
              },
            ]}
          />

          {progressDenied && (
            <div className="rounded-[8px] border border-[#EFE0C4] bg-[#FDF6EA] p-3.5 text-xs text-[#94611F] mb-5">
              {progressDenied}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="text-sm font-semibold text-[#171717] mb-2">
                Recent Lesson Evaluations & Focus Areas
              </h3>
              <DataTable
                rows={progress?.evaluations || []}
                keyField={(ev) => ev.id}
                emptyTitle="No evaluations visible"
                emptySubtitle={
                  progressDenied
                    ? "Progress visibility permission is off."
                    : "Evaluations appear once lessons are completed."
                }
                columns={[
                  {
                    key: "date",
                    header: "Date",
                    render: (ev) => formatDateIST(ev.recorded_at),
                  },
                  {
                    key: "rating",
                    header: "Rating",
                    className: "text-right",
                    render: (ev) => (
                      <span className="font-medium tabular-nums">
                        {ev.overall_rating} / 5
                      </span>
                    ),
                  },
                  {
                    key: "notes",
                    header: "Instructor Feedback",
                    render: (ev) => (
                      <div>
                        <div className="text-[#171717]">{ev.summary_notes}</div>
                        {ev.weak_areas && (
                          <div className="text-[11px] text-[#B5503A] mt-0.5">
                            Focus: {ev.weak_areas}
                          </div>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </div>

            <div>
              <h3 className="text-sm font-semibold text-[#171717] mb-2">
                Scheduled & Recent Lessons
              </h3>
              <DataTable
                rows={bookings}
                keyField={(b) => b.id}
                onRowClick={() => navigate("/scheduling")}
                columns={[
                  {
                    key: "when",
                    header: "Date & Time",
                    render: (b) => (
                      <span className="tabular-nums">
                        {formatDateTimeIST(b.start_time)}
                      </span>
                    ),
                  },
                  {
                    key: "inst",
                    header: "Instructor",
                    render: (b) => b.instructor_name || "—",
                  },
                  {
                    key: "status",
                    header: "Status",
                    className: "text-right",
                    render: (b) => <StatusBadge status={b.status} />,
                  },
                ]}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
