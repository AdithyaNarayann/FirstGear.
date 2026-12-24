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
  Download,
  Edit3,
  FileSignature,
  GraduationCap,
  Plus,
  Share2,
  Shield,
  Sparkles,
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
  coursesApi,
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
  CourseOffer,
  CourseReview,
  CreditBalance,
  EnquiryMetrics,
  Enrollment,
  GenderPreference,
  GuardianLink,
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
import { Modal } from "../components/ui/Modal";
import { SignaturePadModal } from "../components/common/SignaturePadModal";
import {
  ErrorAlert,
  btnPrimary,
  btnSecondary,
  inputCls,
  labelCls,
  SelectBox,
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
  onSelectDate,
}: {
  bookings: LessonBooking[];
  centerDate: string;
  onSelectDate?: (iso: string) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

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
  const padTop = 16;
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
  const colWidth = plotW / Math.max(1, coords.length - 1);
  const hoveredPoint = hoveredIdx !== null ? coords[hoveredIdx] : null;

  return (
    <div className="w-full" onMouseLeave={() => setHoveredIdx(null)}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-[108px] md:h-[156px] overflow-visible select-none"
        role="img"
        aria-label="Daily lesson volume trend"
      >
        <defs>
          <linearGradient id="fgAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563EB" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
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

        {/* Target Benchmark Dashed Vermilion Line */}
        <line
          x1={padLeft}
          y1={thresholdY}
          x2={w - padRight}
          y2={thresholdY}
          stroke="#D94E34"
          strokeOpacity="0.7"
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />

        {/* Area & Line */}
        <path d={areaPath} fill="url(#fgAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="#2563EB"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Active Hover Crosshair Guide */}
        {hoveredPoint && (
          <line
            x1={hoveredPoint.x}
            y1={padTop}
            x2={hoveredPoint.x}
            y2={padTop + plotH}
            stroke="#D94E34"
            strokeOpacity="0.45"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}

        {/* Point Markers, X-Axis Labels & Interactive Hit Columns */}
        {coords.map((c, idx) => {
          const isHovered = hoveredIdx === idx;
          const isSelected = c.iso === centerDate;
          const showDot = isHovered || isSelected || c.value > 0;
          return (
            <g key={c.iso}>
              {isHovered && (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={9}
                  fill="#D94E34"
                  fillOpacity="0.16"
                />
              )}
              {showDot && (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isHovered ? 4.5 : isSelected ? 3.5 : 2.5}
                  fill={isSelected || isHovered ? "#D94E34" : "#2563EB"}
                  className="transition-all duration-150"
                />
              )}
              {idx % 2 === 0 || idx === coords.length - 1 || isHovered ? (
                <text
                  x={c.x}
                  y={h - 6}
                  textAnchor="middle"
                  className={`text-[10px] transition-colors ${
                    isHovered || isSelected
                      ? "fill-[#171717] font-medium"
                      : "fill-[#8A8884]"
                  }`}
                >
                  {c.label}
                </text>
              ) : null}
              <rect
                x={Math.max(padLeft - 8, c.x - colWidth / 2)}
                y={0}
                width={colWidth}
                height={h}
                fill="transparent"
                className={onSelectDate ? "cursor-pointer" : "cursor-default"}
                onMouseEnter={() => setHoveredIdx(idx)}
                onClick={() => onSelectDate?.(c.iso)}
              >
                <title>
                  {c.label}: {c.value} lesson{c.value === 1 ? "" : "s"}
                  {onSelectDate ? " (click to inspect day)" : ""}
                </title>
              </rect>
            </g>
          );
        })}

        {/* Floating Minimal SVG Tooltip on Hover */}
        {hoveredPoint && (() => {
          const tipText = `${hoveredPoint.label} · ${hoveredPoint.value} lesson${
            hoveredPoint.value === 1 ? "" : "s"
          }`;
          const tipW = 122;
          const tipH = 22;
          const tipX = Math.max(
            padLeft,
            Math.min(w - padRight - tipW, hoveredPoint.x - tipW / 2)
          );
          const tipY =
            hoveredPoint.y < 36 ? hoveredPoint.y + 10 : hoveredPoint.y - 30;
          return (
            <g className="pointer-events-none">
              <rect
                x={tipX}
                y={tipY}
                width={tipW}
                height={tipH}
                rx={5}
                fill="#171717"
              />
              <text
                x={tipX + tipW / 2}
                y={tipY + 14}
                textAnchor="middle"
                className="fill-white text-[10.5px] font-medium"
              >
                {tipText}
              </text>
            </g>
          );
        })()}
      </svg>
    </div>
  );
}

/* ============================================================================
 * 1. ADMIN / OWNER PANEL (Editorial Ledgerline Workspace + Admin Controls)
 * ========================================================================== */
function AdminOwnerOverview() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [tab, setTab] = useState("overview");
  const [selectedDate, setSelectedDate] = useState(todayLocalISO());
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly" | "custom">(
    "monthly"
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [data, setData] = useState<OwnerDashboardData | null>(null);
  const [incomeWindows, setIncomeWindows] = useState<{
    dailyCash: string;
    dailyBilled: string;
    weeklyCash: string;
    weeklyBilled: string;
    monthlyCash: string;
    monthlyBilled: string;
  } | null>(null);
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
        dDash,
        wDash,
        mDash,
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
        schedulingApi.listBookings({
          start_date: shiftDateISO(selectedDate, -6),
          end_date: shiftDateISO(selectedDate, 1),
          page: 1,
          page_size: 200,
        }),
        fleetApi.listVehicles({ active_only: true, page_size: 50 }),
        notificationsApi.list({ page: 1, page_size: 8 }),
        enquiriesApi.list({ page: 1, page_size: 6 }),
        analyticsApi.dashboard({ period: "daily" }).catch(() => null),
        analyticsApi.dashboard({ period: "weekly" }).catch(() => null),
        analyticsApi.dashboard({ period: "monthly" }).catch(() => null),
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
      setIncomeWindows({
        dailyCash: dDash?.financials.net_cash_collected_in_period ?? "0",
        dailyBilled: dDash?.financials.total_billed ?? "0",
        weeklyCash: wDash?.financials.net_cash_collected_in_period ?? "0",
        weeklyBilled: wDash?.financials.total_billed ?? "0",
        monthlyCash: mDash?.financials.net_cash_collected_in_period ?? "0",
        monthlyBilled: mDash?.financials.total_billed ?? "0",
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load admin overview");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [period, selectedDate]);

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
      return notifications.slice(0, 4).map((n) => {
        const et = (n.event_type || "").toLowerCase();
        const route =
          et.includes("payment") || et.includes("invoice")
            ? "/finance"
            : et.includes("licence") || et.includes("test")
            ? "/licensing"
            : et.includes("vehicle") || et.includes("service")
            ? "/fleet"
            : et.includes("enquir")
            ? "/enquiries"
            : "/scheduling";
        return {
          id: `n-${n.id}`,
          kind: humanizeEnum(n.event_type),
          detail: n.subject || n.body,
          meta: n.channel.toUpperCase(),
          time: formatDateTimeIST(n.created_at),
          route,
        };
      });
    }
    return leads.slice(0, 4).map((l) => ({
      id: `l-${l.id}`,
      kind: "New enquiry",
      detail: `${l.full_name} (${l.phone})`,
      meta: humanizeEnum(l.source),
      time: formatDateTimeIST(l.created_at),
      route: "/enquiries",
    }));
  }, [notifications, leads]);

  return (
    <div>
      {/* Clean Aligned Top Breadcrumb + Title + Role Navigation Tabs */}
      <div className="mb-4 md:mb-7">
        <div className="hidden md:flex items-center gap-2 text-[12.5px] text-[#8A8884] mb-1.5">
          <span>Admin</span>
          <span className="text-[#C5C0B8]">/</span>
          <span className="text-[#57544F] font-medium">FG-PUNE</span>
        </div>
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 mb-4 md:mb-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[22px] md:text-[32px] font-semibold tracking-[-0.025em] md:tracking-[-0.03em] leading-[1.2] md:leading-[1.15] text-[#171717]">
                School Command Center
              </h1>
              <p className="text-[12.5px] md:text-[14.5px] text-[#6E6C68] mt-1 md:mt-1.5 leading-snug md:leading-relaxed">
                <span className="md:hidden">
                  FG-PUNE · {data?.learners_and_enrolments.active_students ?? 0} learners ·{" "}
                  {data?.utilisation.active_instructors ?? 0} instructors · {vehicles.length} fleet
                </span>
                <span className="hidden md:inline">
                  FG-PUNE · {data?.learners_and_enrolments.active_students ?? 0} active
                  students · {data?.utilisation.active_instructors ?? 0} instructors ·{" "}
                  {vehicles.length} vehicles
                </span>
              </p>
            </div>

            {/* Blended Mobile Quick Export/Share Icon Pill Group */}
            <div className="flex md:hidden items-center gap-1.5 shrink-0 pt-0.5">
              <button
                type="button"
                onClick={async () => {
                  if (!data) return;
                  const summary = [
                    `FirstGear Driving School Report (${data.start_date} to ${data.end_date})`,
                    `Today Net Collected: ${formatINR(incomeWindows?.dailyCash ?? "0")} | Week: ${formatINR(incomeWindows?.weeklyCash ?? "0")} | Month: ${formatINR(incomeWindows?.monthlyCash ?? "0")}`,
                    `Period Net Cash: ${formatINR(data.financials.net_cash_collected_in_period)} | Billed Total: ${formatINR(data.financials.total_billed)}`,
                    `School Fees: ${formatINR(data.financials.billed_school_service_fees)} | GST: ${formatINR(data.financials.billed_gst_tax)} | Govt RTO Fees: ${formatINR(data.financials.billed_govt_rto_fees)}`,
                    `Extra Lessons: ${formatINR(data.financials.extra_lesson_revenue_billed)} | Licence Services: ${formatINR(data.financials.licence_service_revenue_billed)} | Refresher: ${formatINR(data.financials.refresher_lesson_revenue_billed)}`,
                    `Outstanding Receivables: ${formatINR(data.financials.outstanding_receivables_total)}`,
                    `Enquiry Conversion: ${data.enquiries.conversion_rate_percent}% | First-Attempt RTO Pass Rate: ${data.licensing.first_attempt_pass_rate_percent}%`,
                  ].join("\n");
                  try {
                    await navigator.clipboard.writeText(summary);
                    notify("Owner report summary copied for sharing");
                  } catch {
                    notify("Report summary prepared — export CSV for full records", "info");
                  }
                }}
                aria-label="Share summary"
                className="fg-press h-[38px] w-[38px] rounded-[9px] border border-[#E2DFDA] bg-white active:bg-[#F3F1ED] flex items-center justify-center text-[#57544F] cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const exportParams =
                    period === "custom" && startDate && endDate
                      ? { period, start_date: startDate, end_date: endDate }
                      : { period };
                  void analyticsApi.exportCsv(exportParams).catch((err) =>
                    setError(
                      err instanceof ApiError ? err.detail : "Analytics export failed"
                    )
                  );
                }}
                aria-label="Export CSV"
                className="fg-press h-[38px] w-[38px] rounded-[9px] border border-[#E2DFDA] bg-white active:bg-[#F3F1ED] flex items-center justify-center text-[#57544F] cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Native Mobile Blended Segmented Period Capsule (< 768px) */}
          <div className="md:hidden space-y-2">
            <div className="grid grid-cols-4 p-1 rounded-[10px] bg-[#EFECE7]/85 border border-[#E6E2DA] gap-1">
              {(
                [
                  { id: "daily", label: "Today" },
                  { id: "weekly", label: "7 Days" },
                  { id: "monthly", label: "Month" },
                  { id: "custom", label: "Custom" },
                ] as const
              ).map((opt) => {
                const active = period === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriod(opt.id)}
                    className={`fg-press h-[34px] rounded-[7px] text-[12.5px] font-medium transition-all duration-200 cursor-pointer ${
                      active
                        ? "bg-white text-[#171717] font-semibold shadow-xs"
                        : "text-[#6E6C68] active:text-[#171717]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {period === "custom" && (
              <div className="fg-animate-fade grid grid-cols-2 gap-2 rounded-[10px] border border-[#EAE8E4] bg-white p-2.5">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputCls}
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => void load()}
                  className={btnPrimary + " col-span-2"}
                >
                  Apply Date Range
                </button>
              </div>
            )}
          </div>

          {/* Desktop Controls (Unchanged >= 768px) */}
          <div className="hidden md:flex flex-wrap items-center gap-2">
            <select
              value={period}
              onChange={(e) =>
                setPeriod(
                  e.target.value as "daily" | "weekly" | "monthly" | "custom"
                )
              }
              className="h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[13.5px] font-medium text-[#171717] min-w-[140px]"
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
                  className="h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-[13.5px] text-[#171717]"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-10 rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-[13.5px] text-[#171717]"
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
            <button
              type="button"
              onClick={async () => {
                if (!data) return;
                const summary = [
                  `FirstGear Driving School Report (${data.start_date} to ${data.end_date})`,
                  `Today Net Collected: ${formatINR(incomeWindows?.dailyCash ?? "0")} | Week: ${formatINR(incomeWindows?.weeklyCash ?? "0")} | Month: ${formatINR(incomeWindows?.monthlyCash ?? "0")}`,
                  `Period Net Cash: ${formatINR(data.financials.net_cash_collected_in_period)} | Billed Total: ${formatINR(data.financials.total_billed)}`,
                  `School Fees: ${formatINR(data.financials.billed_school_service_fees)} | GST: ${formatINR(data.financials.billed_gst_tax)} | Govt RTO Fees: ${formatINR(data.financials.billed_govt_rto_fees)}`,
                  `Extra Lessons: ${formatINR(data.financials.extra_lesson_revenue_billed)} | Licence Services: ${formatINR(data.financials.licence_service_revenue_billed)} | Refresher: ${formatINR(data.financials.refresher_lesson_revenue_billed)}`,
                  `Outstanding Receivables: ${formatINR(data.financials.outstanding_receivables_total)}`,
                  `Enquiry Conversion: ${data.enquiries.conversion_rate_percent}% | First-Attempt RTO Pass Rate: ${data.licensing.first_attempt_pass_rate_percent}%`,
                ].join("\n");
                try {
                  await navigator.clipboard.writeText(summary);
                  notify("Owner report summary copied for sharing");
                } catch {
                  notify("Report summary prepared — export CSV for full records", "info");
                }
              }}
              className={btnSecondary}
              title="Share Summary"
            >
              <Share2 className="w-4 h-4" />
              <span>Share Summary</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const exportParams =
                  period === "custom" && startDate && endDate
                    ? { period, start_date: startDate, end_date: endDate }
                    : { period };
                void analyticsApi.exportCsv(exportParams).catch((err) =>
                  setError(
                    err instanceof ApiError ? err.detail : "Analytics export failed"
                  )
                );
              }}
              className={btnSecondary}
              title="Export CSV"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <Tabs
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Operations & Trend", mobileLabel: "Pulse" },
            { id: "financials", label: "Revenue & GST", mobileLabel: "Revenue & GST" },
            {
              id: "instructors",
              label: "Instructor Utilisation",
              mobileLabel: "Instructors",
              count: instRows.length,
            },
            {
              id: "fleet",
              label: "Fleet & Costs",
              mobileLabel: "Fleet",
              count: vehRows.length,
            },
            {
              id: "alerts",
              label: "Compliance Alerts",
              mobileLabel: "Alerts",
              count: totalAlerts,
            },
          ]}
        />
      </div>

      <ErrorAlert message={error} />

      {/* OVERVIEW TAB — Curated Mobile Experience + Desktop Editorial Layout */}
      {tab === "overview" && (
        <>
          {/* Mobile-Built Owner Command View (<768px) */}
          <div className="md:hidden space-y-4 fg-animate-fade">
            {/* Hero Cash & Trend Card */}
            <div className="rounded-[12px] border border-[#EAE8E4] bg-white p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11.5px] font-medium text-[#73706B]">
                    Net cash collected
                  </div>
                  <div className="text-[30px] font-semibold tracking-[-0.03em] leading-tight text-[#171717] tabular-nums mt-0.5">
                    {formatINR(
                      data?.financials.net_cash_collected_in_period ?? "0"
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab("alerts")}
                  className={`fg-press min-h-[36px] px-3 inline-flex items-center rounded-full text-[12px] font-medium shrink-0 cursor-pointer ${
                    totalAlerts > 0
                      ? "bg-[#FEF5F4] text-[#C23B2B] border border-[#EBD5D2]"
                      : "bg-[#F2FBF6] text-[#157347] border border-[#D5E6DC]"
                  }`}
                >
                  {totalAlerts > 0 ? `${totalAlerts} Alert${totalAlerts > 1 ? "s" : ""}` : "All Clear"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => navigate("/finance")}
                className="fg-press flex items-center justify-between w-full min-h-[42px] text-[13px] text-[#6E6C68] pt-2 pb-0.5 border-t border-[#F0EDE8] cursor-pointer"
              >
                <span>Outstanding receivables</span>
                <span className="font-semibold text-[#171717] tabular-nums inline-flex items-center gap-1">
                  {formatINR(
                    data?.financials.outstanding_receivables_total ?? "0"
                  )}
                  <ChevronRight className="w-3.5 h-3.5 text-[#8A8884]" />
                </span>
              </button>

              <div className="pt-1">
                <LessonTrendChart
                  bookings={bookings}
                  centerDate={selectedDate}
                  onSelectDate={setSelectedDate}
                />
              </div>
            </div>

            {/* 2x2 Essential Business Pulse */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => navigate("/students")}
                className="fg-press text-left rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 cursor-pointer"
              >
                <div className="text-[11.5px] text-[#73706B]">Active students</div>
                <div className="text-[18px] font-semibold text-[#171717] tabular-nums mt-1">
                  {data?.learners_and_enrolments.active_students ?? 0}
                </div>
              </button>
              <button
                type="button"
                onClick={() => navigate("/fleet")}
                className="fg-press text-left rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 cursor-pointer"
              >
                <div className="text-[11.5px] text-[#73706B]">Fleet ready</div>
                <div className="text-[18px] font-semibold text-[#171717] tabular-nums mt-1">
                  {availableVehiclesCount} / {vehicles.length}
                </div>
              </button>
              <button
                type="button"
                onClick={() => navigate("/enquiries")}
                className="fg-press text-left rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 cursor-pointer"
              >
                <div className="text-[11.5px] text-[#73706B]">Enquiry conversion</div>
                <div className="text-[18px] font-semibold text-[#171717] tabular-nums mt-1">
                  {data?.enquiries.conversion_rate_percent ?? 0}%
                </div>
              </button>
              <button
                type="button"
                onClick={() => setTab("financials")}
                className="fg-press text-left rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 cursor-pointer"
              >
                <div className="text-[11.5px] text-[#73706B]">Op. margin</div>
                <div className="text-[18px] font-semibold text-[#157347] tabular-nums mt-1 truncate">
                  {formatINR(
                    data?.costs_and_margin
                      .estimated_operating_margin_on_tracked_costs ?? "0"
                  )}
                </div>
              </button>
            </div>

            {/* Quick Primary Actions */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => navigate("/scheduling")}
                className={btnPrimary + " w-full !text-[13px]"}
              >
                <span>Timetable</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => navigate("/enquiries")}
                className={btnSecondary + " w-full !text-[13px]"}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Enquiry</span>
              </button>
            </div>

            {/* Schedule Window Stepper + Mobile Lesson Cards */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between h-12 px-1.5 rounded-[10px] border border-[#E2DFDA] bg-white">
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                  className="fg-press w-[40px] h-[40px] flex items-center justify-center rounded-[8px] text-[#57544F] active:bg-[#F3F1ED] cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="text-center">
                  <span className="text-[13.5px] font-semibold text-[#171717] tabular-nums">
                    {formatWeekdayDay(selectedDate)}
                  </span>
                  <span className="text-[12px] text-[#8A8884] ml-1.5 tabular-nums">
                    · {dayBookings.length} lesson{dayBookings.length === 1 ? "" : "s"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
                  className="fg-press w-[40px] h-[40px] flex items-center justify-center rounded-[8px] text-[#57544F] active:bg-[#F3F1ED] cursor-pointer"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {loading ? (
                <div className="rounded-[10px] border border-[#EAE8E4] bg-white py-6 text-center text-[13px] text-[#8A8884]">
                  Loading lessons...
                </div>
              ) : visibleTableLessons.length === 0 ? (
                <div className="rounded-[10px] border border-[#EAE8E4] bg-white py-6 text-center text-[13px] text-[#8A8884]">
                  No active lessons scheduled for this day.
                </div>
              ) : (
                <div className="space-y-2">
                  {visibleTableLessons.map((b) => (
                    <button
                      type="button"
                      key={b.id}
                      onClick={() => navigate("/scheduling")}
                      className="fg-press w-full text-left rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 active:bg-[#FAF9F7] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-[#D94E34] tabular-nums">
                          {formatTimeIST(b.start_time)}
                        </span>
                        <StatusBadge status={b.status} />
                      </div>
                      <div className="text-[14.5px] font-medium text-[#171717] mt-1 truncate">
                        {b.student_name || b.lead_name || "Trial Lead"}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6C68] mt-1">
                        <span className="truncate">
                          {b.instructor_name
                            ? shortInstructorName(b.instructor_name)
                            : "Unassigned"}{" "}
                          · {b.vehicle_label?.split(" ")[0] || "—"}
                        </span>
                        <span className="font-mono text-[11px] text-[#8A8884] shrink-0">
                          {b.booking_number}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Desktop Ledgerline Asymmetric 2-Column Editorial Layout (Unchanged >=768px) */}
          <div className="hidden md:flex flex-col xl:flex-row fg-animate-fade">
          {/* Left Main Column */}
          <div className="flex-1 min-w-0 xl:pr-6 space-y-8">
            {/* Hero Metric + Trend Chart */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pb-7 border-b border-[#EAE8E4] items-center">
              <div className="md:col-span-5">
                <div className="text-[13px] font-medium text-[#73706B] mb-2">
                  Net cash collected —
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[46px] font-semibold tracking-[-0.035em] leading-none text-[#171717] tabular-nums">
                    {formatINR(
                      data?.financials.net_cash_collected_in_period ?? "0"
                    )}
                  </span>
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setTab("alerts")}
                    className={`fg-press inline-flex items-center gap-1.5 text-[13px] font-medium hover:underline underline-offset-4 transition-colors cursor-pointer ${
                      totalAlerts > 0 ? "text-[#C23B2B]" : "text-[#157347]"
                    }`}
                  >
                    <span>
                      {totalAlerts > 0
                        ? `${totalAlerts} compliance alert(s)`
                        : "All compliance checks clear"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("/finance")}
                    className="fg-press text-[13px] text-[#73706B] hover:text-[#2563EB] hover:underline underline-offset-4 transition-colors tabular-nums cursor-pointer"
                  >
                    Receivables:{" "}
                    {formatINR(
                      data?.financials.outstanding_receivables_total ?? "0"
                    )}
                  </button>
                </div>
              </div>

              <div className="md:col-span-7">
                <LessonTrendChart
                  bookings={bookings}
                  centerDate={selectedDate}
                  onSelectDate={setSelectedDate}
                />
              </div>
            </div>

            {/* Flush Editorial Table matching Ledgerline "Orders at risk" */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#171717]">
                    {dayBookings.length > 0
                      ? `Lessons on ${formatWeekdayDay(selectedDate)}`
                      : "Upcoming scheduled lessons"}
                  </h2>
                  <span className="text-[13px] text-[#8A8884] font-medium tabular-nums">
                    · {visibleTableLessons.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/scheduling")}
                  className="fg-press text-[13px] font-medium text-[#6E6C68] hover:text-[#D94E34] inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <span>Full schedule</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse table-auto">
                  <thead>
                    <tr className="border-b border-[#EAE8E4]">
                      <th className="py-2.5 pl-2.5 pr-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] whitespace-nowrap">
                        Booking
                      </th>
                      <th className="py-2.5 px-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] whitespace-nowrap">
                        Learner
                      </th>
                      <th className="py-2.5 px-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] whitespace-nowrap">
                        Assigned
                      </th>
                      <th className="py-2.5 px-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] text-right whitespace-nowrap">
                        Time
                      </th>
                      <th className="py-2.5 pl-1.5 pr-3 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] text-right whitespace-nowrap">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE8]">
                    {loading ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-6 text-[13px] text-[#8A8884] text-center"
                        >
                          Loading lessons...
                        </td>
                      </tr>
                    ) : visibleTableLessons.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-6 text-[13px] text-[#8A8884] text-center"
                        >
                          No active lessons scheduled for this selection.
                        </td>
                      </tr>
                    ) : (
                      visibleTableLessons.map((b) => (
                        <tr
                          key={b.id}
                          onClick={() => navigate("/scheduling")}
                          className="group text-[13.5px] hover:bg-[#F5F3EF]/80 cursor-pointer transition-colors duration-150"
                        >
                          <td className="py-3.5 pl-2.5 pr-1.5 font-mono text-[12px] font-medium text-[#171717] whitespace-nowrap">
                            {b.booking_number}
                          </td>
                          <td className="py-3.5 px-1.5 font-medium text-[14px] text-[#171717] max-w-[125px] truncate">
                            {b.student_name || b.lead_name || "Trial Lead"}
                          </td>
                          <td className="py-3.5 px-1.5 text-[13px] text-[#6E6C68] max-w-[160px] truncate">
                            {b.instructor_name
                              ? shortInstructorName(b.instructor_name)
                              : "Unassigned"}{" "}
                            <span className="text-[#B5B2AC]">·</span>{" "}
                            <span className="font-mono text-[12px]">
                              {b.vehicle_label?.split(" ")[0] || "—"}
                            </span>
                          </td>
                          <td className="py-3.5 px-1.5 text-right tabular-nums text-[#171717] whitespace-nowrap">
                            {formatTimeIST(b.start_time)}
                          </td>
                          <td className="py-3.5 pl-1.5 pr-3 text-right whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <StatusBadge status={b.status} />
                              <ArrowRight className="w-3.5 h-3.5 text-[#8A8884] group-hover:text-[#D94E34] group-hover:translate-x-0.5 transition-all" />
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Activity Strip */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#171717]">
                  Recent activity
                </h2>
              </div>
              <div className="divide-y divide-[#F0EDE8] border-t border-[#EAE8E4]">
                {recentFeed.length === 0 ? (
                  <div className="py-4 text-[13px] text-[#8A8884]">
                    No recent activity logged yet.
                  </div>
                ) : (
                  recentFeed.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => navigate(item.route)}
                      className="fg-press group w-full text-left py-3.5 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF]/80 flex flex-wrap items-center justify-between gap-3 text-[13.5px] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-[#F3F1ED] group-hover:bg-[#FDF2EE] flex items-center justify-center shrink-0 transition-colors">
                          <ArrowDown className="w-3.5 h-3.5 text-[#57544F] group-hover:text-[#D94E34] transition-colors" />
                        </span>
                        <span className="font-medium text-[#171717] whitespace-nowrap">
                          {item.kind}
                        </span>
                        <span className="text-[#8A8884]">|</span>
                        <span className="text-[#57544F] truncate max-w-sm">
                          {item.detail}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[#8A8884] tabular-nums whitespace-nowrap">
                        <span>{item.time}</span>
                        <ChevronRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-hover:text-[#D94E34] transition-all" />
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right Admin Decision & Summary Rail */}
          <div className="w-full xl:w-[296px] shrink-0 xl:border-l xl:border-[#EAE8E4] xl:pl-6 mt-8 xl:mt-0">
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#171717] mb-4">
              Admin control panel
            </h2>

            {/* Recessed Date Stepper Card */}
            <div className="mb-5">
              <div className="text-[13px] text-[#6E6C68] mb-2">
                Schedule window
              </div>
              <div className="flex items-center justify-between h-12 px-3 rounded-[8px] border border-[#E2DFDA] hover:border-[#C5C0B8] bg-[#F7F6F4] transition-colors">
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
                  className="fg-press p-1.5 rounded-[5px] text-[#57544F] hover:text-[#D94E34] hover:bg-[#EAE7E1] cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="text-center">
                  <span className="text-[14px] font-semibold text-[#171717] tabular-nums">
                    {formatWeekdayDay(selectedDate)}
                  </span>
                  <span className="text-[12.5px] text-[#8A8884] ml-1.5 tabular-nums">
                    ({dayBookings.length} lessons)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
                  className="fg-press p-1.5 rounded-[5px] text-[#57544F] hover:text-[#D94E34] hover:bg-[#EAE7E1] cursor-pointer"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Interactive Hairline Key-Value Drilldowns */}
            <div className="divide-y divide-[#F0EDE8] text-[13.5px] border-t border-[#F0EDE8]">
              <button
                type="button"
                onClick={() => navigate("/students")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Active students
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#171717] tabular-nums">
                  {data?.learners_and_enrolments.active_students ?? 0} learners
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/fleet")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Available vehicles
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#171717] tabular-nums">
                  {availableVehiclesCount} / {vehicles.length} ready
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/enquiries")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Enquiry conversion
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#171717] tabular-nums">
                  {data?.enquiries.conversion_rate_percent ?? 0}% (
                  {data?.enquiries.total_converted_all_time ?? 0}/
                  {data?.enquiries.total_enquiries ?? 0})
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab("financials")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Tracked op. margin
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#157347] tabular-nums">
                  {formatINR(
                    data?.costs_and_margin
                      .estimated_operating_margin_on_tracked_costs ?? "0"
                  )}
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab("instructors")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Instructor utilisation
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#171717] tabular-nums">
                  {data?.utilisation.instructor_utilisation_percent ?? 0}%
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab("alerts")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Compliance alerts
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                    totalAlerts > 0 ? "text-[#C23B2B]" : "text-[#157347]"
                  }`}
                >
                  {totalAlerts > 0 ? `${totalAlerts} due` : "Clear"}
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
            </div>

            {/* Primary & Secondary Editorial Action Stack */}
            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => navigate("/scheduling")}
                className="fg-btn fg-btn-primary w-full h-10 px-4 rounded-[6px] bg-[#18181B] hover:bg-[#111113] text-white text-[13px] font-medium flex items-center justify-between cursor-pointer"
              >
                <span>Open Lesson Schedule</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate("/enquiries")}
                className="fg-btn fg-btn-secondary w-full h-10 px-4 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#FCFBF9] hover:border-[#D94E34]/45 text-[#171717] text-[13px] font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New Enquiry</span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/settings")}
                className="fg-btn fg-btn-secondary w-full h-9 px-4 rounded-[6px] border border-[#EAE8E4] bg-[#FAF9F7] hover:bg-white hover:border-[#D94E34]/40 text-[#57544F] hover:text-[#171717] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Manage Users, Roles & Audit Logs</span>
              </button>
            </div>
          </div>
          </div>
        </>
      )}

      {/* FINANCIALS & GST TAB */}
      {data && tab === "financials" && (
        <div className="space-y-5 md:space-y-6 fg-animate-fade">
          {incomeWindows && (
            <>
              <div className="md:hidden rounded-[10px] border border-[#EAE8E4] bg-white divide-y divide-[#F0EDE8]">
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7A7772]">
                      Today&apos;s Collected
                    </div>
                    <div className="text-[11.5px] text-[#73706B] tabular-nums">
                      Billed: {formatINR(incomeWindows.dailyBilled)}
                    </div>
                  </div>
                  <div className="text-[18px] font-semibold text-[#171717] tabular-nums">
                    {formatINR(incomeWindows.dailyCash)}
                  </div>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7A7772]">
                      This Week&apos;s Collected
                    </div>
                    <div className="text-[11.5px] text-[#73706B] tabular-nums">
                      Billed 7d: {formatINR(incomeWindows.weeklyBilled)}
                    </div>
                  </div>
                  <div className="text-[18px] font-semibold text-[#171717] tabular-nums">
                    {formatINR(incomeWindows.weeklyCash)}
                  </div>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7A7772]">
                      This Month&apos;s Collected
                    </div>
                    <div className="text-[11.5px] text-[#73706B] tabular-nums">
                      Billed: {formatINR(incomeWindows.monthlyBilled)}
                    </div>
                  </div>
                  <div className="text-[18px] font-semibold text-[#171717] tabular-nums">
                    {formatINR(incomeWindows.monthlyCash)}
                  </div>
                </div>
              </div>

              <div className="hidden md:grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-4">
                <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7A7772]">
                  Today&apos;s Income (Collected)
                </div>
                <div className="text-[22px] font-semibold text-[#171717] tabular-nums mt-1">
                  {formatINR(incomeWindows.dailyCash)}
                </div>
                <div className="text-[12px] text-[#73706B] mt-0.5 tabular-nums">
                  Billed today: {formatINR(incomeWindows.dailyBilled)}
                </div>
              </div>
              <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-4">
                <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7A7772]">
                  This Week&apos;s Income (Collected)
                </div>
                <div className="text-[22px] font-semibold text-[#171717] tabular-nums mt-1">
                  {formatINR(incomeWindows.weeklyCash)}
                </div>
                <div className="text-[12px] text-[#73706B] mt-0.5 tabular-nums">
                  Billed last 7d: {formatINR(incomeWindows.weeklyBilled)}
                </div>
              </div>
              <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-4">
                <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7A7772]">
                  This Month&apos;s Income (Collected)
                </div>
                <div className="text-[22px] font-semibold text-[#171717] tabular-nums mt-1">
                  {formatINR(incomeWindows.monthlyCash)}
                </div>
                <div className="text-[12px] text-[#73706B] mt-0.5 tabular-nums">
                  Billed this month: {formatINR(incomeWindows.monthlyBilled)}
                </div>
              </div>
              </div>
            </>
          )}

          <KpiStrip
            items={[
              {
                label: "Net Cash Collected",
                value: formatINR(data.financials.net_cash_collected_in_period),
                icon: <Wallet className="w-4 h-4" />,
                hint: `Gross: ${formatINR(data.financials.payments_collected_in_period)}`,
                onClick: () => navigate("/finance"),
              },
              {
                label: "Outstanding Receivables",
                value: formatINR(data.financials.outstanding_receivables_total),
                icon: <TrendingUp className="w-4 h-4" />,
                onClick: () => navigate("/finance"),
              },
              {
                label: "Active Enrolments",
                value: data.learners_and_enrolments.active_enrolments,
                icon: <BookOpen className="w-4 h-4" />,
                onClick: () => navigate("/courses"),
              },
              {
                label: "First-Try RTO Pass",
                value: `${data.licensing.first_attempt_pass_rate_percent}%`,
                icon: <Award className="w-4 h-4" />,
                onClick: () => navigate("/licensing"),
              },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-[8px] border border-[#EAE8E4] hover:border-[#C5C0B8] bg-white p-5 transition-all duration-200">
              <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[#171717] mb-3.5">
                Billing & GST Breakdown (Period)
              </h3>
              <dl className="space-y-2.5 text-[13.5px]">
                <div className="flex justify-between hover:text-[#171717] transition-colors">
                  <dt className="text-[#6E6C68]">School Service Fees (Excl. Tax)</dt>
                  <dd className="font-medium tabular-nums">
                    {formatINR(data.financials.billed_school_service_fees)}
                  </dd>
                </div>
                <div className="flex justify-between hover:text-[#171717] transition-colors">
                  <dt className="text-[#6E6C68]">GST Tax Billed</dt>
                  <dd className="font-medium tabular-nums">
                    {formatINR(data.financials.billed_gst_tax)}
                  </dd>
                </div>
                <div className="flex justify-between hover:text-[#171717] transition-colors">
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
                <div className="border-t border-[#F0EDE8] pt-2.5 space-y-1.5 text-[12.5px]">
                  <div className="flex justify-between text-[#6E6C68]">
                    <span>Extra Lesson Revenue Billed</span>
                    <span className="font-medium text-[#171717] tabular-nums">
                      {formatINR(data.financials.extra_lesson_revenue_billed)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#6E6C68]">
                    <span>Licence Assistance Revenue Billed</span>
                    <span className="font-medium text-[#171717] tabular-nums">
                      {formatINR(data.financials.licence_service_revenue_billed)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#6E6C68]">
                    <span>Refresher Lesson Revenue Billed</span>
                    <span className="font-medium text-[#171717] tabular-nums">
                      {formatINR(data.financials.refresher_lesson_revenue_billed)}
                    </span>
                  </div>
                </div>
              </dl>
            </div>

            <div className="rounded-[8px] border border-[#EAE8E4] hover:border-[#C5C0B8] bg-white p-5 transition-all duration-200">
              <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[#171717] mb-3.5">
                Tracked Costs & Operating Margin
              </h3>
              <dl className="space-y-2.5 text-[13.5px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#6E6C68]">
                    School Fees Billed (Excl. GST & Govt)
                  </dt>
                  <dd className="font-medium tabular-nums shrink-0">
                    {formatINR(
                      data.costs_and_margin.billed_school_fees_excl_gst_and_govt
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">Vehicle Operating Costs</dt>
                  <dd className="text-[#C23B2B] tabular-nums">
                    − {formatINR(data.costs_and_margin.vehicle_operating_costs)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6E6C68]">Instructor Payroll Costs</dt>
                  <dd className="text-[#C23B2B] tabular-nums">
                    − {formatINR(data.costs_and_margin.instructor_payroll_costs)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-[#EAE8E4] pt-2.5">
                  <dt className="font-semibold text-[#171717]">
                    Estimated Operating Margin
                  </dt>
                  <dd className="font-semibold tabular-nums text-[#157347]">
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
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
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
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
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
        <div className="space-y-3 fg-animate-fade">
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
            mobileRender={(r) => (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-[#171717] truncate">
                    {r.full_name}
                  </div>
                  <div className="text-[12px] text-[#73706B] font-mono">
                    {r.employee_code} · {r.completed_lessons}{" "}
                    {r.completed_lessons === 1 ? "lesson" : "lessons"}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[15px] font-semibold text-[#171717] tabular-nums">
                    {r.teaching_hours} hrs
                  </div>
                </div>
              </div>
            )}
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
        <div className="space-y-3 fg-animate-fade">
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
            mobileRender={(r) => (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[#171717]">
                    {r.registration_number}
                  </span>
                  <StatusBadge status={r.availability_status} />
                </div>
                <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6C68]">
                  <span>
                    {humanizeEnum(r.vehicle_type)} · {r.completed_lessons}{" "}
                    {r.completed_lessons === 1 ? "ride" : "rides"}
                    {r.breakdown_count > 0 ? ` · ${r.breakdown_count} brk` : ""}
                  </span>
                  <span className="font-medium text-[#171717] tabular-nums">
                    {formatINR(r.operating_cost)}
                  </span>
                </div>
              </div>
            )}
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
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 fg-animate-fade">
          <div className="rounded-[8px] border border-[#EAE8E4] hover:border-[#C5C0B8] bg-white p-5 transition-all duration-200">
            <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[#171717] mb-3.5 flex items-center gap-2">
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
                  <button
                    type="button"
                    key={item.vehicle_id}
                    onClick={() => navigate("/fleet")}
                    className="fg-press group w-full text-left border border-[#EAE8E4] hover:border-[#D94E34]/45 bg-[#FAF9F7] hover:bg-white rounded-[6px] p-3 text-xs transition-all duration-150 cursor-pointer"
                  >
                    <div className="font-mono font-semibold text-[#171717] flex items-center justify-between">
                      <span>{item.registration_number}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 transition-all" />
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {item.alerts.map((a, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between text-[#57544F]"
                        >
                          <span>{a.label}</span>
                          <span className="text-[#C23B2B] font-medium tabular-nums">
                            {a.due_date || "Odometer due"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-[8px] border border-[#EAE8E4] hover:border-[#C5C0B8] bg-white p-5 transition-all duration-200">
            <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[#171717] mb-3.5 flex items-center gap-2">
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
                  <button
                    type="button"
                    key={lc.id}
                    onClick={() => navigate("/licensing")}
                    className="fg-press group w-full text-left border border-[#EAE8E4] hover:border-[#D94E34]/45 bg-[#FAF9F7] hover:bg-white rounded-[6px] p-3 text-xs flex justify-between items-center transition-all duration-150 cursor-pointer"
                  >
                    <div>
                      <div className="font-medium text-[#171717]">
                        Case #{lc.id} · {lc.ll_number || "Pending LL"}
                      </div>
                      <div className="text-[#6E6C68]">
                        Student #{lc.student_id} · {lc.rto_office}
                      </div>
                    </div>
                    <span className="text-[#C23B2B] font-medium tabular-nums inline-flex items-center gap-1">
                      <span>Expires {formatDateIST(lc.ll_expiry_date)}</span>
                      <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                    </span>
                  </button>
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
      studentsApi.list({ page: 1, page_size: 20 }),
      schedulingApi.listBookings({
        start_date: shiftDateISO(selectedDate, -6),
        end_date: shiftDateISO(selectedDate, 1),
        page: 1,
        page_size: 200,
      }),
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
  }, [selectedDate]);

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
    <>
      {/* Native Mobile Front-Desk View (<768px) */}
      <div className="md:hidden space-y-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] leading-[1.2] text-[#171717]">
            Operations Desk
          </h1>
          <p className="text-[13px] text-[#6E6C68] mt-1">
            Enquiries, trials, lessons, and fee collection
          </p>
        </div>

        {/* Front-Desk Quick Action Strip */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => navigate("/enquiries")}
            className="fg-press rounded-[10px] bg-[#18181B] text-white py-2.5 px-2 text-[12.5px] font-medium flex flex-col items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Enquiry</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/scheduling")}
            className="fg-press rounded-[10px] border border-[#E2DFDA] bg-white text-[#171717] py-2.5 px-2 text-[12.5px] font-medium flex flex-col items-center justify-center gap-1 cursor-pointer"
          >
            <Calendar className="w-4 h-4 text-[#2563EB]" />
            <span>Timetable</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/finance")}
            className="fg-press rounded-[10px] border border-[#E2DFDA] bg-white text-[#171717] py-2.5 px-2 text-[12.5px] font-medium flex flex-col items-center justify-center gap-1 cursor-pointer"
          >
            <Wallet className="w-4 h-4 text-[#D94E34]" />
            <span>Collect Fee</span>
          </button>
        </div>

        {/* Conversion & Live Counts */}
        <div className="rounded-[12px] border border-[#EAE8E4] bg-white p-4 space-y-3">
          {loading && !metrics ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-3 w-28 rounded bg-[#F3F1ED]" />
              <div className="h-7 w-20 rounded bg-[#F3F1ED]" />
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#F0EDE8]">
                <div className="h-12 rounded-[8px] bg-[#FAF9F7]" />
                <div className="h-12 rounded-[8px] bg-[#FAF9F7]" />
                <div className="h-12 rounded-[8px] bg-[#FAF9F7]" />
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div className="text-[11.5px] text-[#73706B]">Enquiry conversion</div>
                  <div className="text-[28px] font-semibold tracking-[-0.03em] text-[#171717] tabular-nums leading-tight mt-0.5">
                    {Number(metrics?.conversion_rate_percent ?? 0)
                      .toFixed(1)
                      .replace(/\.0$/, "")}
                    %
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/enquiries")}
                  className="fg-press min-h-[36px] inline-flex items-center text-[12.5px] font-medium text-[#2563EB] cursor-pointer"
                >
                  {metrics?.converted_count ?? 0} of {metrics?.total_enquiries ?? 0} →
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#F0EDE8] text-center">
                <button
                  type="button"
                  onClick={() => navigate("/students")}
                  className="fg-press rounded-[8px] bg-[#FAF9F7] py-2 px-1 cursor-pointer"
                >
                  <div className="text-[16px] font-semibold text-[#171717] tabular-nums">
                    {studentsTotal}
                  </div>
                  <div className="text-[11px] text-[#73706B]">Students</div>
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/fleet")}
                  className="fg-press rounded-[8px] bg-[#FAF9F7] py-2 px-1 cursor-pointer"
                >
                  <div className="text-[16px] font-semibold text-[#171717] tabular-nums">
                    {availableVehiclesCount}/{vehicles.length}
                  </div>
                  <div className="text-[11px] text-[#73706B]">Fleet Ready</div>
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/enquiries")}
                  className="fg-press rounded-[8px] bg-[#FAF9F7] py-2 px-1 cursor-pointer"
                >
                  <div className="text-[16px] font-semibold text-[#171717] tabular-nums">
                    {(metrics?.total_enquiries ?? 0) - (metrics?.converted_count ?? 0)}
                  </div>
                  <div className="text-[11px] text-[#73706B]">Open Leads</div>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Date Stepper & Day Lessons */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between h-12 px-1.5 rounded-[10px] border border-[#E2DFDA] bg-white">
            <button
              type="button"
              onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
              className="fg-press w-[40px] h-[40px] flex items-center justify-center rounded-[8px] text-[#57544F] active:bg-[#F3F1ED] cursor-pointer"
              aria-label="Previous day"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-center">
              <span className="text-[13.5px] font-semibold text-[#171717] tabular-nums">
                {formatWeekdayDay(selectedDate)}
              </span>
              <span className="text-[12px] text-[#8A8884] ml-1.5 tabular-nums">
                · {dayBookings.length} lesson{dayBookings.length === 1 ? "" : "s"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
              className="fg-press w-[40px] h-[40px] flex items-center justify-center rounded-[8px] text-[#57544F] active:bg-[#F3F1ED] cursor-pointer"
              aria-label="Next day"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {loading ? (
            <div className="rounded-[10px] border border-[#EAE8E4] bg-white py-6 text-center text-[13px] text-[#8A8884]">
              Loading timetable...
            </div>
          ) : visibleLessons.length === 0 ? (
            <div className="rounded-[10px] border border-[#EAE8E4] bg-white py-6 text-center text-[13px] text-[#8A8884]">
              No active bookings found.
            </div>
          ) : (
            <div className="space-y-2">
              {visibleLessons.map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => navigate("/scheduling")}
                  className="fg-press w-full text-left rounded-[10px] border border-[#EAE8E4] bg-white p-3.5 active:bg-[#FAF9F7] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[#D94E34] tabular-nums">
                      {formatTimeIST(b.start_time)}
                    </span>
                    <StatusBadge status={b.status} />
                  </div>
                  <div className="text-[14.5px] font-medium text-[#171717] mt-1 truncate">
                    {b.student_name || b.lead_name || "Trial Lead"}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6C68] mt-1">
                    <span className="truncate">
                      {b.instructor_name
                        ? shortInstructorName(b.instructor_name)
                        : "Unassigned"}{" "}
                      · {b.vehicle_label?.split(" ")[0] || "—"}
                    </span>
                    <span className="font-mono text-[11px] text-[#8A8884] shrink-0">
                      {b.booking_number}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Desktop Receptionist View (Unchanged >=768px) */}
      <div className="hidden md:flex flex-col xl:flex-row">
      {/* Main Editorial Area */}
      <div className="flex-1 min-w-0 xl:pr-6 space-y-8">
        <div>
          <div className="flex items-center gap-2 text-[12.5px] text-[#8A8884] mb-1.5">
            <span>Front Desk</span>
            <span className="text-[#C5C0B8]">/</span>
            <span className="text-[#57544F] font-medium">Reception Operations</span>
          </div>
          <h1 className="text-[32px] font-semibold tracking-[-0.03em] leading-[1.15] text-[#171717]">
            Operations Desk
          </h1>
          <p className="text-[14.5px] text-[#6E6C68] mt-1.5 leading-relaxed">
            Enquiries, trials, enrolments, lessons, and fee collection
          </p>
        </div>

        {/* Hero Metric + 7-Day Lesson Chart */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pb-7 border-b border-[#EAE8E4] items-center">
          <div className="md:col-span-5">
            <div className="text-[13px] font-medium text-[#73706B] mb-2">
              Enquiry conversion —
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-[46px] font-semibold tracking-[-0.035em] leading-none text-[#171717] tabular-nums">
                {metrics?.conversion_rate_percent ?? 0}%
              </span>
              <span className="text-[15px] text-[#73706B]">converted</span>
            </div>
            <div className="mt-3.5">
              <button
                type="button"
                onClick={() => navigate("/enquiries")}
                className="fg-press text-[13px] font-medium text-[#2563EB] hover:text-[#D94E34] hover:underline underline-offset-4 tabular-nums transition-colors cursor-pointer"
              >
                {metrics?.converted_count ?? 0} of {metrics?.total_enquiries ?? 0}{" "}
                enquiries
              </button>
            </div>
          </div>
          <div className="md:col-span-7">
            <LessonTrendChart
              bookings={bookings}
              centerDate={selectedDate}
              onSelectDate={setSelectedDate}
            />
          </div>
        </div>

        {/* Flush Lesson Table */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#171717]">
                {dayBookings.length > 0
                  ? `Lessons on ${formatWeekdayDay(selectedDate)}`
                  : "Upcoming lessons"}
              </h2>
              <span className="text-[13px] text-[#8A8884] font-medium tabular-nums">
                · {visibleLessons.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate("/scheduling")}
              className="fg-press text-[13px] font-medium text-[#6E6C68] hover:text-[#D94E34] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>All lessons</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse table-auto">
              <thead>
                <tr className="border-b border-[#EAE8E4]">
                  <th className="py-2.5 pl-2.5 pr-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] whitespace-nowrap">
                    Booking
                  </th>
                  <th className="py-2.5 px-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] whitespace-nowrap">
                    Learner
                  </th>
                  <th className="py-2.5 px-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] whitespace-nowrap">
                    Assigned
                  </th>
                  <th className="py-2.5 px-1.5 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] text-right whitespace-nowrap">
                    Time
                  </th>
                  <th className="py-2.5 pl-1.5 pr-3 text-[11.5px] uppercase tracking-[0.06em] font-semibold text-[#7A7772] text-right whitespace-nowrap">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EDE8]">
                {loading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-[13px] text-[#8A8884] text-center"
                    >
                      Loading timetable...
                    </td>
                  </tr>
                ) : visibleLessons.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 text-[13px] text-[#8A8884] text-center"
                    >
                      No active bookings found.
                    </td>
                  </tr>
                ) : (
                  visibleLessons.map((b) => (
                    <tr
                      key={b.id}
                      onClick={() => navigate("/scheduling")}
                      className="group text-[13.5px] hover:bg-[#F5F3EF]/80 cursor-pointer transition-colors duration-150"
                    >
                      <td className="py-3.5 pl-2.5 pr-1.5 font-mono text-[12px] font-medium text-[#171717] whitespace-nowrap">
                        {b.booking_number}
                      </td>
                      <td className="py-3.5 px-1.5 font-medium text-[14px] text-[#171717] max-w-[125px] truncate">
                        {b.student_name || b.lead_name || "Trial Lead"}
                      </td>
                      <td className="py-3.5 px-1.5 text-[13px] text-[#6E6C68] max-w-[160px] truncate">
                        {b.instructor_name
                          ? shortInstructorName(b.instructor_name)
                          : "Unassigned"}{" "}
                        ·{" "}
                        <span className="font-mono text-[12px]">
                          {b.vehicle_label?.split(" ")[0] || "—"}
                        </span>
                      </td>
                      <td className="py-3.5 px-1.5 text-right tabular-nums text-[#171717] whitespace-nowrap">
                        {formatTimeIST(b.start_time)}
                      </td>
                      <td className="py-3.5 pl-1.5 pr-3 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <StatusBadge status={b.status} />
                          <ArrowRight className="w-3.5 h-3.5 text-[#8A8884] opacity-0 group-hover:opacity-100 group-hover:text-[#D94E34] group-hover:translate-x-0.5 transition-all" />
                        </span>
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
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#171717]">
              Recent desk activity
            </h2>
            <button
              type="button"
              onClick={() => navigate("/enquiries")}
              className="text-[13px] font-medium text-[#6E6C68] hover:text-[#171717] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>All enquiries</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#F0EDE8] border-t border-[#EAE8E4]">
            {(notifications.length > 0 ? notifications.slice(0, 4) : leads.slice(0, 4)).map(
              (item) => {
                const isNotif = "event_type" in item;
                const route = isNotif ? "/notifications" : "/enquiries";
                return (
                  <button
                    type="button"
                    key={`${isNotif ? "n" : "l"}-${item.id}`}
                    onClick={() => navigate(route)}
                    className="group w-full text-left py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF]/80 flex items-center justify-between gap-3 text-[13px] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[#F3F1ED] group-hover:bg-[#EAE6DF] flex items-center justify-center shrink-0 transition-colors">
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
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8884] tabular-nums whitespace-nowrap">
                      <span>{formatDateTimeIST(item.created_at)}</span>
                      <ChevronRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-hover:text-[#171717] transition-all" />
                    </span>
                  </button>
                );
              }
            )}
          </div>
        </div>
      </div>

      {/* Right Desk Decision Rail */}
      <div className="w-full xl:w-[296px] shrink-0 xl:border-l xl:border-[#EAE8E4] xl:pl-6 mt-8 xl:mt-0">
        <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#171717] mb-4">
          Daily dispatch
        </h2>

        <div className="mb-5">
          <div className="text-[13px] text-[#6E6C68] mb-2">Schedule date</div>
          <div className="flex items-center justify-between h-12 px-3 rounded-[8px] border border-[#E2DFDA] hover:border-[#C5C0B8] bg-[#F7F6F4] transition-colors">
            <button
              type="button"
              onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
              className="fg-press p-1.5 rounded-[5px] text-[#57544F] hover:text-[#D94E34] hover:bg-[#EAE7E1] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-center">
              <span className="text-[14px] font-semibold text-[#171717] tabular-nums">
                {formatWeekdayDay(selectedDate)}
              </span>
              <span className="text-[12.5px] text-[#8A8884] ml-1.5 tabular-nums">
                ({dayBookings.length} lessons)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
              className="fg-press p-1.5 rounded-[5px] text-[#57544F] hover:text-[#D94E34] hover:bg-[#EAE7E1] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

            {/* Interactive Hairline Desk Drilldowns */}
            <div className="divide-y divide-[#F0EDE8] text-[13.5px] border-t border-[#F0EDE8]">
              <button
                type="button"
                onClick={() => navigate("/students")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Active students
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#171717] tabular-nums">
                  {studentsTotal}
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/fleet")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Available fleet
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#171717] tabular-nums">
                  {availableVehiclesCount} / {vehicles.length} vehicles
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/enquiries")}
                className="fg-press group w-full py-3 px-2 -mx-2 rounded-[6px] hover:bg-[#F5F3EF] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="text-[#6E6C68] group-hover:text-[#171717] transition-colors">
                  Open enquiries
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[#171717] tabular-nums">
                  {(metrics?.total_enquiries ?? 0) - (metrics?.converted_count ?? 0)}
                  <ChevronRight className="w-3.5 h-3.5 text-[#D94E34] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
            </div>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={() => navigate("/enquiries")}
            className="fg-btn fg-btn-primary w-full h-10 px-4 rounded-[6px] bg-[#18181B] hover:bg-[#111113] text-white text-[13px] font-medium flex items-center justify-between cursor-pointer"
          >
            <span>New Enquiry</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate("/scheduling")}
            className="fg-btn fg-btn-secondary w-full h-10 px-4 rounded-[6px] border border-[#E2DFDA] bg-white hover:bg-[#FCFBF9] hover:border-[#D94E34]/45 text-[#171717] text-[13px] font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Book / Reschedule Lesson</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/finance")}
            className="fg-btn fg-btn-secondary w-full h-9 px-4 rounded-[6px] border border-[#EAE8E4] bg-[#FAF9F7] hover:bg-white hover:border-[#D94E34]/40 text-[#57544F] hover:text-[#171717] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Collect Fee Payment</span>
          </button>
        </div>
      </div>
      </div>
    </>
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
          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => navigate("/fleet")}
              className={btnSecondary + " w-full sm:w-auto !px-3 md:!px-4"}
            >
              <span className="md:hidden">Report Issue</span>
              <span className="hidden md:inline">Report Vehicle Issue</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/scheduling")}
              className={btnPrimary + " w-full sm:w-auto !px-3 md:!px-4"}
            >
              <span className="md:hidden">My Schedule</span>
              <span className="hidden md:inline">Open Lesson Schedule</span>
            </button>
          </div>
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
              onClick: () => navigate("/scheduling"),
            },
            {
              label: "Completed Lessons",
              value: dash.teaching_summary.completed_lessons,
              icon: <CheckCircle2 className="w-4 h-4" />,
              onClick: () => navigate("/scheduling"),
            },
            {
              label: "Teaching Hours",
              value: `${dash.teaching_summary.total_hours} hrs`,
              icon: <Clock className="w-4 h-4" />,
              onClick: () => navigate("/finance"),
            },
            {
              label: "Active Shifts",
              value: dash.shifts.length,
              icon: <Users className="w-4 h-4" />,
              onClick: () => navigate("/scheduling"),
            },
          ]}
        />
      )}

      <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-3">
        Upcoming Assigned Lessons
      </h3>
      <DataTable
        rows={dash?.upcoming_lessons || []}
        keyField={(b) => b.id}
        loading={loading}
        emptyTitle="No upcoming lessons scheduled"
        onRowClick={() => navigate("/scheduling")}
        mobileRender={(b) => (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-[#D94E34] tabular-nums">
                {formatDateTimeIST(b.start_time)}
              </span>
              <StatusBadge status={b.status} />
            </div>
            <div className="text-[14.5px] font-medium text-[#171717] truncate">
              {b.student_name || b.lead_name || "Trial Learner"}
            </div>
            {b.vehicle_label && (
              <div className="text-[12px] text-[#57544F] leading-snug">
                {b.vehicle_label}
              </div>
            )}
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px] text-[#6E6C68]">
              <span
                className={
                  b.pickup_required
                    ? "text-[#B45309] font-medium leading-snug min-w-0"
                    : "min-w-0"
                }
              >
                {b.pickup_required
                  ? `Pickup: ${b.pickup_address || "Required"}`
                  : "At School"}
              </span>
              <span className="font-mono text-[11px] text-[#8A8884] shrink-0">
                {b.booking_number}
              </span>
            </div>
          </div>
        )}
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
  const [offers, setOffers] = useState<CourseOffer[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [signEnrollmentId, setSignEnrollmentId] = useState<number | null>(null);
  const [selfEditOpen, setSelfEditOpen] = useState(false);
  const [selfEditErr, setSelfEditErr] = useState<string | null>(null);
  const [selfForm, setSelfForm] = useState({
    phone: "",
    address: "",
    pickup_address: "",
    requires_pickup: false,
    preferred_instructor_gender: "any" as GenderPreference,
    emergency_contact_name: "",
    emergency_contact_phone: "",
  });
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const sList = await studentsApi.list({ page: 1, page_size: 20 });
      const stu = sList.items[0] || null;
      setStudent(stu);
      if (stu) {
        const [enrs, bkgs, rdy, invs, revs, ofs] = await Promise.all([
          enrollmentsApi.list({ student_id: stu.id }),
          schedulingApi.listBookings({ student_id: stu.id, page: 1, page_size: 10 }),
          assessmentsApi.getReadiness(stu.id),
          financeApi.listInvoices({ student_id: stu.id }),
          lessonsApi.listReviews(stu.id),
          coursesApi.listOffers({ student_id: stu.id }).catch(() => [] as CourseOffer[]),
        ]);
        setEnrollments(enrs.items);
        setBookings(bkgs.items);
        setReadiness(rdy);
        setInvoices(invs.items);
        setReviews(revs);
        setOffers(ofs);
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
  const activeOffer = offers.find((o) => o.status === "offered");

  const openSelfEdit = () => {
    if (!student) return;
    setSelfEditErr(null);
    setSelfForm({
      phone: student.phone,
      address: student.address || "",
      pickup_address: student.pickup_address || "",
      requires_pickup: student.requires_pickup,
      preferred_instructor_gender: student.preferred_instructor_gender,
      emergency_contact_name: student.emergency_contact_name || "",
      emergency_contact_phone: student.emergency_contact_phone || "",
    });
    setSelfEditOpen(true);
  };

  const handleSaveSelfEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSelfEditErr(null);
    try {
      await studentsApi.updateSelf({
        phone: selfForm.phone.trim(),
        address: selfForm.address.trim() || null,
        pickup_address: selfForm.pickup_address.trim() || null,
        requires_pickup: selfForm.requires_pickup,
        preferred_instructor_gender: selfForm.preferred_instructor_gender,
        emergency_contact_name: selfForm.emergency_contact_name.trim() || null,
        emergency_contact_phone: selfForm.emergency_contact_phone.trim() || null,
      });
      notify("Contact and pickup preferences updated");
      setSelfEditOpen(false);
      void loadAll();
    } catch (err) {
      setSelfEditErr(
        err instanceof ApiError ? err.detail : "Could not update profile"
      );
    }
  };

  const handleRespondOffer = async (offer: CourseOffer, accept: boolean, createEnrolment = false) => {
    try {
      await coursesApi.respondOffer(offer.id, {
        accept,
        create_enrollment_consent: createEnrolment,
      });
      notify(
        accept
          ? createEnrolment
            ? "Course offer accepted & pending enrolment created"
            : "Course offer accepted — reception will confirm payment details"
          : "Course offer declined"
      );
      void loadAll();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Offer response failed", "error");
    }
  };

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
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
            <div className="grid grid-cols-2 sm:flex gap-2 w-full sm:w-auto">
              {student && (
                <button
                  type="button"
                  onClick={openSelfEdit}
                  className={btnSecondary + " w-full sm:w-auto !px-3 md:!px-4"}
                >
                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                  <span className="md:hidden">Contact & Pickup</span>
                  <span className="hidden md:inline">Edit Contact & Pickup</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate("/assessments")}
                className={btnSecondary + " w-full sm:w-auto !px-3 md:!px-4"}
              >
                <span className="md:hidden">Practice Test</span>
                <span className="hidden md:inline">Take Practice Test</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => navigate("/scheduling")}
              className={btnPrimary + " w-full sm:w-auto"}
            >
              Book Lesson
            </button>
          </div>
        }
      />

      {loading && !student && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="rounded-[10px] border border-[#EAE8E4] bg-white px-3.5 py-3 min-h-[78px] space-y-2 animate-pulse"
            >
              <div className="h-3 w-20 bg-[#F3F1ED] rounded" />
              <div className="h-5 w-12 bg-[#F3F1ED] rounded" />
            </div>
          ))}
        </div>
      )}

      {!loading && !student && (
        <div className="rounded-[8px] border border-[#E2DFDA] bg-[#FAF9F7] p-4 text-sm text-[#44423E] mb-5">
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
                onClick: () => navigate("/courses"),
              },
              {
                label: "Upcoming Lessons",
                value: bookings.filter((b) =>
                  ["scheduled", "rescheduled"].includes(b.status)
                ).length,
                icon: <Calendar className="w-4 h-4" />,
                onClick: () => navigate("/scheduling"),
              },
              {
                label: "Licence Status",
                value: humanizeEnum(student.licence_status),
                icon: <Award className="w-4 h-4" />,
                onClick: () => navigate("/licensing"),
              },
              {
                label: "Outstanding Balance",
                value: formatINR(outstanding),
                icon: <Wallet className="w-4 h-4" />,
                onClick: () => navigate("/finance"),
              },
            ]}
          />

          {activeOffer && (
            <div className="rounded-[8px] border border-[#E2DFDA] border-l-[3px] border-l-[#2563EB] bg-white p-4 mb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#171717]">
                    Recommended Next Course: {activeOffer.recommended_course_name}
                    {activeOffer.recommended_course_price
                      ? ` (${formatINR(activeOffer.recommended_course_price)})`
                      : ""}
                  </div>
                  <p className="text-xs text-[#57544F] mt-0.5">
                    {activeOffer.offer_message ||
                      "Congratulations on passing your driving test! Interested in continuing with a Refresher or advanced course?"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRespondOffer(activeOffer, true, false)}
                  className={btnSecondary}
                >
                  Express Interest
                </button>
                <button
                  type="button"
                  onClick={() => void handleRespondOffer(activeOffer, true, true)}
                  className={btnPrimary}
                >
                  Accept & Enrol
                </button>
                <button
                  type="button"
                  onClick={() => void handleRespondOffer(activeOffer, false, false)}
                  className={btnSecondary}
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          {pendingReview && (
            <form
              onSubmit={handleSubmitReview}
              className="rounded-[8px] border border-[#E2DFDA] bg-white p-4 mb-5 flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-[#171717]">
                  Course Completion Review Requested
                </div>
                <p className="text-[13px] text-[#57544F] mt-0.5 mb-2">
                  Congratulations! Share feedback on your training experience.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={reviewRating}
                    onChange={(e) => setReviewRating(Number(e.target.value))}
                    className="h-11 md:h-10 rounded-[6px] border border-[#E2DFDA] bg-white text-[#171717] px-3 text-[13.5px]"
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
              <button type="submit" className={btnPrimary + " w-full sm:w-auto"}>
                Submit Review
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="lg:col-span-2">
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
                My Lesson Bookings
              </h3>
              <DataTable
                rows={bookings}
                keyField={(b) => b.id}
                loading={loading}
                emptyTitle="No lessons booked yet"
                onRowClick={() => navigate("/scheduling")}
                mobileRender={(b) => (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[#D94E34] tabular-nums">
                        {formatDateTimeIST(b.start_time)}
                      </span>
                      <StatusBadge status={b.status} />
                    </div>
                    <div className="text-[14px] font-medium text-[#171717]">
                      {b.instructor_name || "Instructor Assigned"}
                    </div>
                    <div className="text-[12px] text-[#57544F] leading-snug">
                      {b.vehicle_label || "School Vehicle"}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[11.5px] text-[#73706B]">
                      <span>{humanizeEnum(b.session_type)}</span>
                      <span className="font-mono shrink-0">{b.booking_number}</span>
                    </div>
                  </div>
                )}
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

            <div className="rounded-[8px] border border-[#EAE8E4] bg-white p-4 md:p-5 space-y-3">
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                Readiness & Enrolment
              </h3>
              {enrollments.map((e) => (
                <div
                  key={e.id}
                  className="text-[13px] border border-[#EAE8E4] bg-[#FAF9F7] rounded-[6px] p-3 flex flex-wrap justify-between items-center gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] truncate">
                      {e.course_name_snapshot}
                    </div>
                    <div className="text-[12px] text-[#73706B]">{e.enrollment_number}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSignEnrollmentId(e.id)}
                      className={btnSecondary + " !h-[40px] md:!h-7 !px-3 md:!px-2 !text-[12px] md:!text-[11px]"}
                    >
                      <FileSignature className="w-3 h-3" /> Sign Form
                    </button>
                    <StatusBadge status={e.status} />
                  </div>
                </div>
              ))}
              {readiness && (
                <div className="border-t border-[#EAE8E4] pt-3 text-[13px] space-y-2">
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

      <Modal
        open={selfEditOpen}
        onClose={() => setSelfEditOpen(false)}
        title="Update Contact & Pickup Preferences"
        maxWidth="max-w-lg"
      >
        <ErrorAlert message={selfEditErr} />
        <form onSubmit={handleSaveSelfEdit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Phone *</label>
              <input
                type="text"
                required
                value={selfForm.phone}
                onChange={(e) =>
                  setSelfForm({ ...selfForm, phone: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Preferred Instructor</label>
              <select
                value={selfForm.preferred_instructor_gender}
                onChange={(e) =>
                  setSelfForm({
                    ...selfForm,
                    preferred_instructor_gender: e.target
                      .value as GenderPreference,
                  })
                }
                className={inputCls}
              >
                <option value="any">Any Instructor</option>
                <option value="female">Woman Instructor Preferred</option>
                <option value="male">Male Instructor Preferred</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Residential Address</label>
              <input
                type="text"
                value={selfForm.address}
                onChange={(e) =>
                  setSelfForm({ ...selfForm, address: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Pickup Address</label>
              <input
                type="text"
                value={selfForm.pickup_address}
                onChange={(e) =>
                  setSelfForm({ ...selfForm, pickup_address: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Emergency Contact Name</label>
              <input
                type="text"
                value={selfForm.emergency_contact_name}
                onChange={(e) =>
                  setSelfForm({
                    ...selfForm,
                    emergency_contact_name: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Emergency Contact Phone</label>
              <input
                type="text"
                value={selfForm.emergency_contact_phone}
                onChange={(e) =>
                  setSelfForm({
                    ...selfForm,
                    emergency_contact_phone: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
            <input
              type="checkbox"
              checked={selfForm.requires_pickup}
              onChange={(e) =>
                setSelfForm({ ...selfForm, requires_pickup: e.target.checked })
              }
            />
            Request home pickup for driving lessons when eligible
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSelfEditOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Preferences
            </button>
          </div>
        </form>
      </Modal>

      <SignaturePadModal
        open={Boolean(signEnrollmentId)}
        enrollmentId={signEnrollmentId}
        isStaffKiosk={false}
        defaultSignerName={student?.full_name || ""}
        onClose={() => setSignEnrollmentId(null)}
        onSigned={() => {
          notify("Enrolment agreement signed and recorded");
          void loadAll();
        }}
      />
    </div>
  );
}

/* ============================================================================
 * 5. PARENT PROGRESS VIEW
 * ========================================================================== */
function ParentOverview() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [children, setChildren] = useState<Student[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [guardianLink, setGuardianLink] = useState<GuardianLink | null>(null);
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
    setGuardianLink(null);

    Promise.allSettled([
      lessonsApi.studentProgress(selectedId),
      schedulingApi.listBookings({ student_id: selectedId, page: 1, page_size: 10 }),
      enrollmentsApi.list({ student_id: selectedId }),
      financeApi.listInvoices({ student_id: selectedId }),
      licensingApi.listCases(selectedId),
      studentsApi.listGuardians(selectedId),
    ]).then(async ([progRes, bkgRes, enrRes, invRes, licRes, guardRes]) => {
      if (guardRes.status === "fulfilled") {
        const mine =
          guardRes.value.find((g) => g.user_id === user?.id) || null;
        setGuardianLink(mine);
      }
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
  }, [selectedId, user?.id]);

  const activeChild = children.find((c) => c.id === selectedId) || null;
  const canViewPayments = guardianLink ? guardianLink.can_view_payments : true;
  const canViewBookings = guardianLink ? guardianLink.can_view_bookings : true;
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
            <SelectBox
              value={selectedId || ""}
              onChange={(e) => setSelectedId(Number(e.target.value))}
              className="h-11 md:h-10 w-full sm:w-auto sm:min-w-[220px] sm:max-w-[320px] max-w-full rounded-[6px] border border-[#E2DFDA] bg-white px-3.5 text-[15px] md:text-[13.5px] font-medium text-[#171717]"
            >
              {children.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.full_name} ({ch.phone})
                </option>
              ))}
            </SelectBox>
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
                onClick: () => navigate("/courses"),
              },
              {
                label: "Average Rating",
                value:
                  progress?.average_overall_rating !== null &&
                  progress?.average_overall_rating !== undefined
                    ? `${progress.average_overall_rating} / 5`
                    : "Restricted",
                icon: <TrendingUp className="w-4 h-4" />,
                onClick: () => navigate("/progress"),
              },
              {
                label: "Licence Milestone",
                value: humanizeEnum(
                  licences[0]?.stage || activeChild.licence_status
                ),
                icon: <Award className="w-4 h-4" />,
                onClick: () => navigate("/licensing"),
              },
              {
                label: "Outstanding Fees",
                value: canViewPayments ? formatINR(outstanding) : "Restricted",
                icon: <Wallet className="w-4 h-4" />,
                onClick: canViewPayments ? () => navigate("/finance") : undefined,
              },
            ]}
          />

          {progressDenied && (
            <div className="rounded-[8px] border border-[#E2DFDA] bg-[#FAF9F7] p-4 text-[13px] text-[#44423E] mb-5">
              {progressDenied}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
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
                mobileRender={(ev) => (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] text-[#8A8884]">
                        {formatDateIST(ev.recorded_at)}
                      </span>
                      <span className="font-semibold text-[#D94E34] tabular-nums text-[13px]">
                        {ev.overall_rating} / 5
                      </span>
                    </div>
                    <div className="text-[13.5px] text-[#171717]">
                      {ev.summary_notes}
                    </div>
                    {ev.weak_areas && (
                      <div className="text-[11.5px] text-[#C23B2B]">
                        Focus: {ev.weak_areas}
                      </div>
                    )}
                  </div>
                )}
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
                          <div className="text-[11px] text-[#C23B2B] mt-0.5">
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
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-2.5">
                Scheduled & Recent Lessons
              </h3>
              <DataTable
                rows={bookings}
                keyField={(b) => b.id}
                emptyTitle={
                  canViewBookings
                    ? "No lessons scheduled yet"
                    : "Booking visibility restricted"
                }
                emptySubtitle={
                  canViewBookings
                    ? "Scheduled and completed driving lessons appear here."
                    : "Permission to view lesson bookings is disabled for this guardian."
                }
                onRowClick={canViewBookings ? () => navigate("/scheduling") : undefined}
                mobileRender={(b) => (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#171717] tabular-nums">
                        {formatDateTimeIST(b.start_time)}
                      </div>
                      <div className="text-[12px] text-[#6E6C68] truncate">
                        {b.instructor_name || "Instructor TBD"}
                      </div>
                    </div>
                    <StatusBadge status={b.status} />
                  </div>
                )}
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
