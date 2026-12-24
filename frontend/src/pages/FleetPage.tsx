import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Calendar, Car, Edit3, Plus, Wrench } from "lucide-react";
import { ApiError } from "../api/client";
import { documentsApi, fleetApi } from "../api/services";
import type {
  BreakdownReportResponse,
  DocumentRecord,
  MaintenanceRecord,
  TrafficFine,
  Vehicle,
  VehicleAvailabilityStatus,
  VehicleCategory,
  VehicleExpense,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  humanizeEnum,
  todayLocalISO,
} from "../utils/format";
import { PageHeader } from "../components/ui/PageHeader";
import { KpiStrip } from "../components/ui/KpiStrip";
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

export function FleetPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const isAdmin = user?.role === "admin";
  const isStaff = user?.role === "admin" || user?.role === "receptionist";

  const [tab, setTab] = useState("vehicles");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [allMaintenance, setAllMaintenance] = useState<MaintenanceRecord[]>([]);
  const [fines, setFines] = useState<TrafficFine[]>([]);
  const [expenses, setExpenses] = useState<VehicleExpense[]>([]);
  const [totalCost, setTotalCost] = useState("0.00");
  const [alertsCount, setAlertsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add Vehicle Modal
  const [addOpen, setAddOpen] = useState(false);
  const [vForm, setVForm] = useState({
    registration_number: "",
    vehicle_type: "dual_control_car" as VehicleCategory,
    brand: "",
    model: "",
    transmission_type: "manual",
    fuel_type: "petrol",
    is_dual_control: true,
    insurance_expiry: "",
    puc_expiry: "",
    service_due_date: "",
    odometer_km: 0,
  });
  const [modalErr, setModalErr] = useState<string | null>(null);

  // Edit Vehicle Modal
  const [editVeh, setEditVeh] = useState<Vehicle | null>(null);
  const [editVehForm, setEditVehForm] = useState({
    brand: "",
    model: "",
    availability_status: "available" as VehicleAvailabilityStatus,
    is_active: true,
    insurance_expiry: "",
    registration_expiry: "",
    puc_expiry: "",
    fitness_expiry: "",
    service_due_date: "",
    odometer_km: 0,
  });
  const [editVehErr, setEditVehErr] = useState<string | null>(null);

  // Schedule Maintenance Modal
  const [schedOpen, setSchedOpen] = useState(false);
  const [schedVehicleId, setSchedVehicleId] = useState<number | "">("");
  const [schedType, setSchedType] = useState("routine_service");
  const [schedDesc, setSchedDesc] = useState("");
  const [schedVendor, setSchedVendor] = useState("");
  const [schedEstCost, setSchedEstCost] = useState("0.00");
  const [schedStart, setSchedStart] = useState(`${todayLocalISO()}T10:00`);
  const [schedEnd, setSchedEnd] = useState(`${todayLocalISO()}T14:00`);
  const [schedMarkNow, setSchedMarkNow] = useState(true);
  const [schedResult, setSchedResult] = useState<MaintenanceRecord | null>(null);
  const [schedErr, setSchedErr] = useState<string | null>(null);

  // Complete Maintenance Modal
  const [compTarget, setCompTarget] = useState<MaintenanceRecord | null>(null);
  const [compCost, setCompCost] = useState("");
  const [compOdo, setCompOdo] = useState("");
  const [compVendor, setCompVendor] = useState("");
  const [compNextDate, setCompNextDate] = useState("");
  const [compNotes, setCompNotes] = useState("");
  const [compReceiptDocId, setCompReceiptDocId] = useState("");
  const [compMarkAvail, setCompMarkAvail] = useState(true);
  const [compErr, setCompErr] = useState<string | null>(null);

  // Vehicle Drawer
  const [selected, setSelected] = useState<Vehicle | null>(null);
  const [maintList, setMaintList] = useState<MaintenanceRecord[]>([]);
  const [brkDesc, setBrkDesc] = useState("");
  const [brkResult, setBrkResult] = useState<BreakdownReportResponse | null>(
    null
  );
  const [fuelLitres, setFuelLitres] = useState("20");
  const [fuelCost, setFuelCost] = useState("2000");
  const [fuelOdo, setFuelOdo] = useState(0);
  const [fineChallan, setFineChallan] = useState("");
  const [fineType, setFineType] = useState("Signal violation");
  const [fineAmount, setFineAmount] = useState("1000");
  const [fineTime, setFineTime] = useState(`${todayLocalISO()}T08:15`);
  const [vehDocs, setVehDocs] = useState<DocumentRecord[]>([]);
  const [drawerErr, setDrawerErr] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const vehRes = await fleetApi.listVehicles({
        active_only: false,
        page: 1,
        page_size: 50,
      });
      setVehicles(vehRes.items);

      if (isStaff) {
        const [mList, fList, eList, costSum, al] = await Promise.all([
          fleetApi.listAllMaintenance(),
          fleetApi.listFines(),
          fleetApi.listExpenses(),
          fleetApi.operatingCosts(),
          fleetApi.expiryAlerts(30),
        ]);
        setAllMaintenance(mList);
        setFines(fList);
        setExpenses(eList);
        setTotalCost(costSum.total_cost);
        setAlertsCount(al.length);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load fleet");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openVehicleDrawer = async (v: Vehicle) => {
    setSelected(v);
    setFuelOdo(v.odometer_km);
    setBrkResult(null);
    setDrawerErr(null);
    try {
      const [m, docs] = await Promise.all([
        fleetApi.listMaintenance(v.id),
        isStaff
          ? documentsApi.list({ owner_type: "vehicle" }).catch(() => [] as DocumentRecord[])
          : Promise.resolve([] as DocumentRecord[]),
      ]);
      setMaintList(m);
      setVehDocs(docs.filter((d) => d.owner_id === v.id));
    } catch {
      setMaintList([]);
      setVehDocs([]);
    }
  };

  const handleCreateVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErr(null);
    try {
      const payload: Record<string, unknown> = {
        registration_number: vForm.registration_number,
        vehicle_type: vForm.vehicle_type,
        brand: vForm.brand,
        model: vForm.model,
        transmission_type: vForm.transmission_type,
        fuel_type: vForm.fuel_type,
        is_dual_control: vForm.is_dual_control,
        odometer_km: vForm.odometer_km,
      };
      if (vForm.insurance_expiry)
        payload.insurance_expiry = vForm.insurance_expiry;
      if (vForm.puc_expiry) payload.puc_expiry = vForm.puc_expiry;
      if (vForm.service_due_date)
        payload.service_due_date = vForm.service_due_date;

      const created = await fleetApi.createVehicle(payload);
      notify(`Registered vehicle ${created.registration_number}`);
      setAddOpen(false);
      loadAll();
    } catch (err) {
      setModalErr(
        err instanceof ApiError ? err.detail : "Failed to register vehicle"
      );
    }
  };

  const handleBreakdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setDrawerErr(null);
    try {
      const res = await fleetApi.reportBreakdown(selected.id, {
        description: brkDesc.trim(),
        auto_reassign_upcoming: true,
      });
      setBrkResult(res);
      setBrkDesc("");
      notify(
        `Breakdown reported. Reassigned ${res.reassigned_booking_ids.length} booking(s); ${res.unassigned_booking_ids.length} need manual rescheduling.`
      );
      await loadAll();
      setMaintList(await fleetApi.listMaintenance(selected.id));
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Breakdown report failed"
      );
    }
  };

  const openEditVehicle = (v: Vehicle) => {
    setEditVeh(v);
    setEditVehErr(null);
    setEditVehForm({
      brand: v.brand,
      model: v.model,
      availability_status: v.availability_status,
      is_active: v.is_active,
      insurance_expiry: v.insurance_expiry || "",
      registration_expiry: v.registration_expiry || "",
      puc_expiry: v.puc_expiry || "",
      fitness_expiry: v.fitness_expiry || "",
      service_due_date: v.service_due_date || "",
      odometer_km: v.odometer_km,
    });
  };

  const handleSaveVehicleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editVeh) return;
    setEditVehErr(null);
    try {
      const payload: Record<string, unknown> = {
        brand: editVehForm.brand.trim(),
        model: editVehForm.model.trim(),
        availability_status: editVehForm.availability_status,
        is_active: editVehForm.is_active,
        odometer_km: Number(editVehForm.odometer_km) || 0,
      };
      if (editVehForm.insurance_expiry)
        payload.insurance_expiry = editVehForm.insurance_expiry;
      if (editVehForm.registration_expiry)
        payload.registration_expiry = editVehForm.registration_expiry;
      if (editVehForm.puc_expiry) payload.puc_expiry = editVehForm.puc_expiry;
      if (editVehForm.fitness_expiry)
        payload.fitness_expiry = editVehForm.fitness_expiry;
      if (editVehForm.service_due_date)
        payload.service_due_date = editVehForm.service_due_date;

      const updated = await fleetApi.updateVehicle(editVeh.id, payload);
      notify(`Updated ${updated.registration_number}`);
      if (selected?.id === updated.id) setSelected(updated);
      setEditVeh(null);
      await loadAll();
    } catch (err) {
      setEditVehErr(
        err instanceof ApiError ? err.detail : "Failed to update vehicle"
      );
    }
  };

  const openScheduleMaintenance = (vehicleId?: number) => {
    setSchedVehicleId(vehicleId ?? selected?.id ?? vehicles[0]?.id ?? "");
    setSchedType("routine_service");
    setSchedDesc("");
    setSchedVendor("");
    setSchedEstCost("0.00");
    setSchedStart(`${todayLocalISO()}T10:00`);
    setSchedEnd(`${todayLocalISO()}T14:00`);
    setSchedMarkNow(true);
    setSchedResult(null);
    setSchedErr(null);
    setSchedOpen(true);
  };

  const handleScheduleMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedVehicleId) {
      setSchedErr("Select a vehicle.");
      return;
    }
    setSchedErr(null);
    try {
      const payload: Record<string, unknown> = {
        maintenance_type: schedType,
        description: schedDesc.trim(),
        estimated_cost: schedEstCost || "0.00",
        mark_vehicle_in_maintenance: schedMarkNow,
      };
      if (schedVendor.trim()) payload.vendor_name = schedVendor.trim();
      if (schedStart && schedEnd) {
        payload.scheduled_start_at = `${schedStart}:00+05:30`;
        payload.scheduled_end_at = `${schedEnd}:00+05:30`;
      }
      const created = await fleetApi.scheduleMaintenance(
        Number(schedVehicleId),
        payload
      );
      setSchedResult(created);
      notify(
        created.affected_booking_ids.length > 0
          ? `Maintenance scheduled. ${created.affected_booking_ids.length} booking(s) need reassignment.`
          : "Maintenance scheduled cleanly"
      );
      await loadAll();
      if (selected?.id === Number(schedVehicleId)) {
        setMaintList(await fleetApi.listMaintenance(selected.id));
      }
      if (created.affected_booking_ids.length === 0) {
        setSchedOpen(false);
      }
    } catch (err) {
      setSchedErr(
        err instanceof ApiError ? err.detail : "Failed to schedule maintenance"
      );
    }
  };

  const openCompleteMaintenance = (m: MaintenanceRecord) => {
    setCompTarget(m);
    setCompCost(
      m.estimated_cost && Number(m.estimated_cost) > 0 ? m.estimated_cost : ""
    );
    setCompOdo(
      m.odometer_km != null
        ? String(m.odometer_km)
        : selected
        ? String(selected.odometer_km)
        : ""
    );
    setCompVendor(m.vendor_name || "");
    setCompNextDate("");
    setCompNotes("");
    setCompReceiptDocId("");
    setCompMarkAvail(true);
    setCompErr(null);
  };

  const handleConfirmCompleteMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compTarget) return;
    setCompErr(null);
    try {
      const payload: Record<string, unknown> = {
        cost: compCost || "0.00",
        mark_vehicle_available: compMarkAvail,
      };
      if (compOdo) payload.odometer_km = Number(compOdo);
      if (compVendor.trim()) payload.vendor_name = compVendor.trim();
      if (compNextDate) payload.next_service_due_date = compNextDate;
      if (compNotes.trim()) payload.notes = compNotes.trim();
      if (compReceiptDocId.trim())
        payload.receipt_document_id = Number(compReceiptDocId);

      await fleetApi.completeMaintenance(compTarget.id, payload);
      notify("Maintenance completed with actual cost & vehicle status updated");
      setCompTarget(null);
      await loadAll();
      if (selected) {
        setMaintList(await fleetApi.listMaintenance(selected.id));
      }
    } catch (err) {
      setCompErr(
        err instanceof ApiError ? err.detail : "Failed to complete maintenance"
      );
    }
  };

  const handleLogFuel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setDrawerErr(null);
    try {
      await fleetApi.logFuel(selected.id, {
        litres: fuelLitres,
        cost: fuelCost,
        odometer_km: fuelOdo,
      });
      notify("Fuel log & vehicle expense recorded");
      loadAll();
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Fuel log failed");
    }
  };

  const handleRecordFine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setDrawerErr(null);
    try {
      const fine = await fleetApi.recordFine(selected.id, {
        violation_at: `${fineTime}:00+05:30`,
        challan_number: fineChallan.trim() || undefined,
        violation_type: fineType,
        amount: fineAmount,
        status: "unpaid",
      });
      notify(
        fine.attributed_instructor_id
          ? `Fine attributed to Instructor #${fine.attributed_instructor_id} (Lesson #${fine.attributed_lesson_id})`
          : "Fine recorded (no matching lesson at violation timestamp)"
      );
      loadAll();
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Fine record failed");
    }
  };

  const handlePayFine = async (fineId: number) => {
    try {
      await fleetApi.payFine(fineId);
      notify("Traffic fine marked paid & added to vehicle expenses");
      loadAll();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Payment failed", "error");
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={["Operations", "Fleet & Maintenance"]}
        title="Fleet & Operating Costs"
        subtitle="Dual-control cars, scooters, breakdowns, maintenance, fuel logs, and driver-attributed fines"
        actions={
          <div className="flex items-center gap-2">
            {isStaff && (
              <button
                type="button"
                onClick={() => openScheduleMaintenance()}
                className={btnSecondary}
              >
                <Calendar className="w-3.5 h-3.5" />
                Schedule Maintenance
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setModalErr(null);
                  setAddOpen(true);
                }}
                className={btnPrimary}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Vehicle
              </button>
            )}
          </div>
        }
      />

      <KpiStrip
        items={[
          {
            label: "Total Fleet",
            value: vehicles.length,
            icon: <Car className="w-4 h-4" />,
          },
          {
            label: "Available",
            value: vehicles.filter(
              (v) => v.is_active && v.availability_status === "available"
            ).length,
            icon: <Car className="w-4 h-4" />,
          },
          {
            label: "In Maintenance / Breakdown",
            value: vehicles.filter((v) =>
              ["in_maintenance", "breakdown"].includes(v.availability_status)
            ).length,
            icon: <Wrench className="w-4 h-4" />,
          },
          ...(isStaff
            ? [
                {
                  label: "Compliance Alerts",
                  value: alertsCount,
                  icon: <AlertTriangle className="w-4 h-4" />,
                },
                {
                  label: "Tracked Operating Cost",
                  value: formatINR(totalCost),
                  icon: <Calendar className="w-4 h-4" />,
                },
              ]
            : []),
        ]}
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: "vehicles", label: "Vehicles", mobileLabel: "Fleet", count: vehicles.length },
          ...(isStaff
            ? [
                {
                  id: "maintenance",
                  label: "Maintenance",
                  mobileLabel: "Maint.",
                  count: allMaintenance.length,
                },
                { id: "fines", label: "Traffic Fines", mobileLabel: "Fines", count: fines.length },
                { id: "expenses", label: "Operating Expenses", mobileLabel: "Costs", count: expenses.length },
              ]
            : []),
        ]}
      />

      <ErrorAlert message={error} />

      {tab === "vehicles" && (
        <DataTable
          rows={vehicles}
          keyField={(v) => v.id}
          loading={loading}
          onRowClick={openVehicleDrawer}
          mobileRender={(v) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-[14.5px] text-[#171717]">
                    {v.registration_number}
                  </div>
                  <div className="text-[12.5px] text-[#6E6C68]">
                    {v.brand} {v.model} · {humanizeEnum(v.vehicle_type)}
                  </div>
                </div>
                <StatusBadge status={v.availability_status} />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px] text-[#73706B]">
                <span className="tabular-nums">
                  {v.odometer_km.toLocaleString()} km · {humanizeEnum(v.fuel_type)}
                </span>
                <span>Svc: {formatDateIST(v.service_due_date)}</span>
              </div>
            </div>
          )}
          columns={[
            {
              key: "reg",
              header: "Registration",
              render: (v) => (
                <div>
                  <div className="font-medium text-[#171717]">
                    {v.registration_number}
                  </div>
                  <div className="text-[12.5px] text-[#73706B]">
                    {v.brand} {v.model}
                  </div>
                </div>
              ),
            },
            {
              key: "type",
              header: "Type",
              render: (v) => (
                <div>
                  <div>{humanizeEnum(v.vehicle_type)}</div>
                  <div className="text-[12.5px] text-[#73706B]">
                    {humanizeEnum(v.transmission_type)} •{" "}
                    {humanizeEnum(v.fuel_type)}
                    {v.is_dual_control ? " • Dual Control" : ""}
                  </div>
                </div>
              ),
            },
            {
              key: "odo",
              header: "Odometer",
              render: (v) => (
                <span className="tabular-nums">
                  {v.odometer_km.toLocaleString()} km
                </span>
              ),
            },
            {
              key: "exp",
              header: "Insurance / Service Due",
              render: (v) => (
                <div className="text-xs">
                  <div>Ins: {formatDateIST(v.insurance_expiry)}</div>
                  <div className="text-[#8A8884]">
                    Svc: {formatDateIST(v.service_due_date)}
                  </div>
                </div>
              ),
            },
            {
              key: "status",
              header: "Availability",
              render: (v) => <StatusBadge status={v.availability_status} />,
            },
          ]}
        />
      )}

      {tab === "maintenance" && (
        <DataTable
          rows={allMaintenance}
          keyField={(m) => m.id}
          loading={loading}
          mobileRender={(m) => {
            const v = vehicles.find((x) => x.id === m.vehicle_id);
            return (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] truncate">
                      {v ? `${v.registration_number} · ${v.model}` : `Vehicle #${m.vehicle_id}`}
                    </div>
                    <div className="text-[12px] text-[#6E6C68]">
                      {humanizeEnum(m.maintenance_type)}
                      {m.vendor_name ? ` · ${m.vendor_name}` : ""}
                    </div>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
                <div className="text-[12.5px] text-[#57544F]">{m.description}</div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0EDE8] text-[12px]">
                  <span className="font-semibold text-[#171717] tabular-nums">
                    {formatINR(m.cost)}
                  </span>
                  {m.status !== "completed" ? (
                    <button
                      type="button"
                      onClick={() => openCompleteMaintenance(m)}
                      className={btnSecondary + " !h-[40px] !px-3.5 !text-[12.5px]"}
                    >
                      Complete
                    </button>
                  ) : (
                    <span className="text-[#73706B]">
                      {m.completed_at ? formatDateIST(m.completed_at) : "Closed"}
                    </span>
                  )}
                </div>
              </div>
            );
          }}
          columns={[
            {
              key: "veh",
              header: "Vehicle & Type",
              render: (m) => {
                const v = vehicles.find((x) => x.id === m.vehicle_id);
                return (
                  <div>
                    <div className="font-medium text-[#171717]">
                      {v ? `${v.registration_number} • ${v.model}` : `Vehicle #${m.vehicle_id}`}
                    </div>
                    <div className="text-[12.5px] text-[#73706B]">
                      {humanizeEnum(m.maintenance_type)}
                      {m.vendor_name ? ` • ${m.vendor_name}` : ""}
                    </div>
                  </div>
                );
              },
            },
            {
              key: "desc",
              header: "Scope / Window",
              render: (m) => (
                <div>
                  <div className="text-[#171717]">{m.description}</div>
                  <div className="text-[12.5px] text-[#73706B]">
                    {m.scheduled_start_at && m.scheduled_end_at
                      ? `${formatDateTimeIST(m.scheduled_start_at)} – ${formatDateTimeIST(m.scheduled_end_at)}`
                      : `Reported ${formatDateTimeIST(m.reported_at)}`}
                  </div>
                </div>
              ),
            },
            {
              key: "cost",
              header: "Est. / Actual Cost",
              render: (m) => (
                <div className="tabular-nums text-xs">
                  <div className="font-medium text-[#171717]">
                    {formatINR(m.cost)}
                  </div>
                  {Number(m.estimated_cost) > 0 && (
                    <div className="text-[#8A8884]">
                      Est: {formatINR(m.estimated_cost)}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (m) => <StatusBadge status={m.status} />,
            },
            {
              key: "act",
              header: "",
              render: (m) =>
                m.status !== "completed" ? (
                  <button
                    type="button"
                    onClick={() => openCompleteMaintenance(m)}
                    className={btnSecondary}
                  >
                    Complete
                  </button>
                ) : (
                  <span className="text-xs text-[#73706B]">
                    {m.completed_at ? formatDateIST(m.completed_at) : "Closed"}
                  </span>
                ),
            },
          ]}
        />
      )}

      {tab === "fines" && (
        <DataTable
          rows={fines}
          keyField={(f) => f.id}
          mobileRender={(f) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[#171717]">{f.violation_type}</div>
                  <div className="text-[12px] text-[#73706B]">
                    {f.challan_number || `Fine #${f.id}`} · {formatDateTimeIST(f.violation_at)}
                  </div>
                </div>
                <StatusBadge status={f.status} />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px]">
                <span className="text-[#6E6C68]">
                  {f.attributed_instructor_id
                    ? `Instructor #${f.attributed_instructor_id}`
                    : "Unattributed"}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-semibold text-[#171717] tabular-nums">
                    {formatINR(f.amount)}
                  </span>
                  {f.status === "unpaid" && (
                    <button
                      type="button"
                      onClick={() => handlePayFine(f.id)}
                      className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
                    >
                      Mark Paid
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          columns={[
            {
              key: "challan",
              header: "Challan / Violation",
              render: (f) => (
                <div>
                  <div className="font-medium text-[#171717]">
                    {f.violation_type}
                  </div>
                  <div className="text-[12.5px] text-[#73706B]">
                    {f.challan_number || `Fine #${f.id}`} •{" "}
                    {formatDateTimeIST(f.violation_at)}
                  </div>
                </div>
              ),
            },
            {
              key: "driver",
              header: "Attributed Driver / Lesson",
              render: (f) =>
                f.attributed_instructor_id ? (
                  <span className="text-xs text-[#171717]">
                    Instructor #{f.attributed_instructor_id} (Booking #
                    {f.attributed_lesson_id})
                  </span>
                ) : (
                  <span className="text-xs text-[#8A8884]">Unattributed</span>
                ),
            },
            {
              key: "amt",
              header: "Amount",
              render: (f) => (
                <span className="font-medium tabular-nums">
                  {formatINR(f.amount)}
                </span>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (f) => <StatusBadge status={f.status} />,
            },
            {
              key: "act",
              header: "",
              render: (f) =>
                f.status === "unpaid" ? (
                  <button
                    type="button"
                    onClick={() => handlePayFine(f.id)}
                    className={btnSecondary}
                  >
                    Mark Paid
                  </button>
                ) : null,
            },
          ]}
        />
      )}

      {tab === "expenses" && (
        <DataTable
          rows={expenses}
          keyField={(e) => e.id}
          mobileRender={(e) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[#171717] truncate">
                    {e.description}
                  </div>
                  <div className="text-[12px] text-[#73706B]">
                    {vehicles.find((v) => v.id === e.vehicle_id)
                      ?.registration_number || `#${e.vehicle_id}`}{" "}
                    · {formatDateIST(e.incurred_on)}
                  </div>
                </div>
                <StatusBadge status={e.category} />
              </div>
              <div className="text-right font-semibold text-[#171717] tabular-nums text-[13.5px]">
                {formatINR(e.amount)}
              </div>
            </div>
          )}
          columns={[
            {
              key: "date",
              header: "Incurred On",
              render: (e) => formatDateIST(e.incurred_on),
            },
            {
              key: "veh",
              header: "Vehicle",
              render: (e) =>
                vehicles.find((v) => v.id === e.vehicle_id)
                  ?.registration_number || `#${e.vehicle_id}`,
            },
            {
              key: "cat",
              header: "Category",
              render: (e) => <StatusBadge status={e.category} />,
            },
            {
              key: "desc",
              header: "Description",
              render: (e) => e.description,
            },
            {
              key: "amt",
              header: "Amount",
              render: (e) => (
                <span className="font-medium tabular-nums">
                  {formatINR(e.amount)}
                </span>
              ),
            },
          ]}
        />
      )}

      {/* Add Vehicle Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Register Vehicle"
        maxWidth="max-w-xl"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleCreateVehicle} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Registration Number *</label>
              <input
                type="text"
                required
                value={vForm.registration_number}
                onChange={(e) =>
                  setVForm({ ...vForm, registration_number: e.target.value })
                }
                placeholder="MH12FG1005"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Category *</label>
              <select
                value={vForm.vehicle_type}
                onChange={(e) =>
                  setVForm({
                    ...vForm,
                    vehicle_type: e.target.value as VehicleCategory,
                  })
                }
                className={inputCls}
              >
                <option value="dual_control_car">Dual-Control Car</option>
                <option value="scooter">Scooter</option>
                <option value="simulator">Simulator</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Brand *</label>
              <input
                type="text"
                required
                value={vForm.brand}
                onChange={(e) => setVForm({ ...vForm, brand: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Model *</label>
              <input
                type="text"
                required
                value={vForm.model}
                onChange={(e) => setVForm({ ...vForm, model: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Insurance Expiry</label>
              <input
                type="date"
                value={vForm.insurance_expiry}
                onChange={(e) =>
                  setVForm({ ...vForm, insurance_expiry: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Service Due Date</label>
              <input
                type="date"
                value={vForm.service_due_date}
                onChange={(e) =>
                  setVForm({ ...vForm, service_due_date: e.target.value })
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Register Vehicle
            </button>
          </div>
        </form>
      </Modal>

      {/* Vehicle Operations Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.registration_number || "Vehicle"}
        subtitle={
          selected
            ? `${selected.brand} ${selected.model} • ${humanizeEnum(
                selected.availability_status
              )}`
            : ""
        }
      >
        {selected && (
          <div className="space-y-5">
            <ErrorAlert message={drawerErr} />

            {isStaff && (
              <div className="flex flex-wrap gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => openEditVehicle(selected)}
                    className={btnSecondary}
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit Vehicle
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openScheduleMaintenance(selected.id)}
                  className={btnSecondary}
                >
                  <Calendar className="w-3.5 h-3.5" /> Schedule Maintenance
                </button>
              </div>
            )}

            {/* Breakdown Form */}
            <form
              onSubmit={handleBreakdown}
              className="border border-[#DFD2CE] bg-[#FAF9F7] rounded-[6px] p-4 space-y-2.5"
            >
              <div className="text-[13px] font-semibold text-[#9E3F2B]">
                Report Breakdown (Marks Unavailable & Auto-Reassigns Lessons)
              </div>
              <input
                type="text"
                required
                minLength={2}
                value={brkDesc}
                onChange={(e) => setBrkDesc(e.target.value)}
                placeholder="Describe issue (e.g. Starter motor failed at 6:15 AM)..."
                className={inputCls}
              />
              <button type="submit" className={btnDanger + " w-full sm:w-auto"}>
                <AlertTriangle className="w-3.5 h-3.5" />
                Report Breakdown
              </button>
              {brkResult && (
                <div className="text-xs text-[#171717] bg-white border border-[#EAE8E4] rounded p-2.5 space-y-2">
                  <div>
                    Affected bookings: {brkResult.affected_bookings_count} •
                    Auto-reassigned: {brkResult.reassigned_booking_ids.length} •
                    Needs manual reassignment: {brkResult.unassigned_booking_ids.length}
                  </div>
                  {brkResult.unassigned_booking_ids.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(null);
                        navigate("/scheduling?needs_reassignment=true");
                      }}
                      className={btnPrimary + " !h-7 !px-2.5 !text-[11.5px]"}
                    >
                      Reassign {brkResult.unassigned_booking_ids.length} Affected Lesson(s) →
                    </button>
                  )}
                </div>
              )}
            </form>

            {isStaff && (
              <>
                <form
                  onSubmit={handleLogFuel}
                  className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-[#171717]">
                    Log Fuel Fill
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className={labelCls}>Fuel (Litres)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={fuelLitres}
                        onChange={(e) => setFuelLitres(e.target.value)}
                        placeholder="Litres"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Cost (INR)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={fuelCost}
                        onChange={(e) => setFuelCost(e.target.value)}
                        placeholder="Cost INR"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Odometer (km)</label>
                      <input
                        type="number"
                        value={fuelOdo}
                        onChange={(e) => setFuelOdo(Number(e.target.value))}
                        placeholder="Odometer km"
                        className={inputCls}
                      />
                    </div>
                  </div>
                  <button type="submit" className={btnSecondary + " w-full sm:w-auto"}>
                    Save Fuel Log
                  </button>
                </form>

                <form
                  onSubmit={handleRecordFine}
                  className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-[#171717]">
                    Record Traffic Fine (Auto-Attributes Driver at Violation Time)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="datetime-local"
                      value={fineTime}
                      onChange={(e) => setFineTime(e.target.value)}
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={fineChallan}
                      onChange={(e) => setFineChallan(e.target.value)}
                      placeholder="Challan #"
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={fineType}
                      onChange={(e) => setFineType(e.target.value)}
                      placeholder="Violation"
                      className={inputCls}
                    />
                    <input
                      type="number"
                      value={fineAmount}
                      onChange={(e) => setFineAmount(e.target.value)}
                      placeholder="Amount"
                      className={inputCls}
                    />
                  </div>
                  <button type="submit" className={btnSecondary + " w-full sm:w-auto"}>
                    Record & Attribute Fine
                  </button>
                </form>
              </>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h4 className="text-xs font-semibold text-[#171717]">
                  Vehicle Documents (RC / Insurance / PUC)
                </h4>
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => navigate("/documents")}
                    className="inline-flex items-center min-h-[36px] text-xs font-medium text-[#B5503A] hover:underline cursor-pointer"
                  >
                    Upload / Verify Paper →
                  </button>
                )}
              </div>
              {vehDocs.length === 0 ? (
                <div className="text-xs text-[#8A8884] border border-[#EAE8E4] rounded p-2.5">
                  No uploaded papers attached to this vehicle yet.
                </div>
              ) : (
                <div className="space-y-1.5 mb-4">
                  {vehDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="border border-[#EAE8E4] rounded p-2 text-xs flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[#171717]">
                          {humanizeEnum(doc.document_type)}
                        </span>
                        <span className="text-[#8A8884] ml-2 break-all">
                          {doc.original_filename}
                          {doc.expiry_date ? ` · Exp ${formatDateIST(doc.expiry_date)}` : ""}
                        </span>
                      </div>
                      <StatusBadge status={doc.verification_status} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#171717] mb-2">
                Maintenance & Breakdown History
              </h4>
              <div className="space-y-2">
                {maintList.map((m) => (
                  <div
                    key={m.id}
                    className="border border-[#EAE8E4] rounded p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium text-[#171717]">
                        {humanizeEnum(m.maintenance_type)} — {m.description}
                      </div>
                      <div className="text-[#8A8884]">
                        {m.scheduled_start_at && m.scheduled_end_at
                          ? `${formatDateTimeIST(m.scheduled_start_at)} – ${formatDateTimeIST(m.scheduled_end_at)}`
                          : formatDateTimeIST(m.reported_at)}{" "}
                        • {formatINR(m.cost)}
                        {m.vendor_name ? ` • ${m.vendor_name}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={m.status} />
                      {isStaff && m.status !== "completed" && (
                        <button
                          type="button"
                          onClick={() => openCompleteMaintenance(m)}
                          className={btnSecondary}
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Edit Vehicle Modal */}
      <Modal
        open={Boolean(editVeh)}
        onClose={() => setEditVeh(null)}
        title={`Edit Vehicle${editVeh ? `: ${editVeh.registration_number}` : ""}`}
        maxWidth="max-w-xl"
      >
        <ErrorAlert message={editVehErr} />
        <form onSubmit={handleSaveVehicleEdit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Brand *</label>
              <input
                type="text"
                required
                value={editVehForm.brand}
                onChange={(e) =>
                  setEditVehForm({ ...editVehForm, brand: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Model *</label>
              <input
                type="text"
                required
                value={editVehForm.model}
                onChange={(e) =>
                  setEditVehForm({ ...editVehForm, model: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Availability Status *</label>
              <select
                value={editVehForm.availability_status}
                onChange={(e) =>
                  setEditVehForm({
                    ...editVehForm,
                    availability_status: e.target
                      .value as VehicleAvailabilityStatus,
                  })
                }
                className={inputCls}
              >
                <option value="available">Available</option>
                <option value="in_maintenance">In Maintenance</option>
                <option value="breakdown">Breakdown</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Odometer (km)</label>
              <input
                type="number"
                min={0}
                value={editVehForm.odometer_km}
                onChange={(e) =>
                  setEditVehForm({
                    ...editVehForm,
                    odometer_km: Number(e.target.value),
                  })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Insurance Expiry</label>
              <input
                type="date"
                value={editVehForm.insurance_expiry}
                onChange={(e) =>
                  setEditVehForm({
                    ...editVehForm,
                    insurance_expiry: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Registration Expiry</label>
              <input
                type="date"
                value={editVehForm.registration_expiry}
                onChange={(e) =>
                  setEditVehForm({
                    ...editVehForm,
                    registration_expiry: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>PUC Expiry</label>
              <input
                type="date"
                value={editVehForm.puc_expiry}
                onChange={(e) =>
                  setEditVehForm({ ...editVehForm, puc_expiry: e.target.value })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Service Due Date</label>
              <input
                type="date"
                value={editVehForm.service_due_date}
                onChange={(e) =>
                  setEditVehForm({
                    ...editVehForm,
                    service_due_date: e.target.value,
                  })
                }
                className={inputCls}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
            <input
              type="checkbox"
              checked={editVehForm.is_active}
              onChange={(e) =>
                setEditVehForm({ ...editVehForm, is_active: e.target.checked })
              }
            />
            Vehicle active in fleet
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditVeh(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Vehicle
            </button>
          </div>
        </form>
      </Modal>

      {/* Schedule Maintenance Modal */}
      <Modal
        open={schedOpen}
        onClose={() => setSchedOpen(false)}
        title="Schedule Vehicle Maintenance"
        subtitle="Blocks the vehicle over the maintenance window and flags conflicting bookings"
        maxWidth="max-w-xl"
      >
        <ErrorAlert message={schedErr} />
        <form onSubmit={handleScheduleMaintenance} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Vehicle *</label>
              <SelectBox
                required
                value={schedVehicleId}
                onChange={(e) => setSchedVehicleId(Number(e.target.value))}
                className={inputCls}
              >
                <option value="">Select vehicle...</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration_number} • {v.brand} {v.model}
                  </option>
                ))}
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Maintenance Type *</label>
              <SelectBox
                value={schedType}
                onChange={(e) => setSchedType(e.target.value)}
                className={inputCls}
              >
                <option value="routine_service">Routine Service</option>
                <option value="repair">Repair</option>
                <option value="inspection">Inspection / Fitness</option>
                <option value="tyre_battery">Tyre / Battery</option>
                <option value="other">Other</option>
              </SelectBox>
            </div>
            <div>
              <label className={labelCls}>Vendor / Service Centre</label>
              <input
                type="text"
                value={schedVendor}
                onChange={(e) => setSchedVendor(e.target.value)}
                placeholder="e.g. Pune Maruti Service"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Estimated Cost (INR)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={schedEstCost}
                onChange={(e) => setSchedEstCost(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Window Start (IST)</label>
              <input
                type="datetime-local"
                value={schedStart}
                onChange={(e) => setSchedStart(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Window End (IST)</label>
              <input
                type="datetime-local"
                value={schedEnd}
                onChange={(e) => setSchedEnd(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Work Description *</label>
            <textarea
              rows={2}
              required
              minLength={2}
              value={schedDesc}
              onChange={(e) => setSchedDesc(e.target.value)}
              placeholder="e.g. 20,000 km periodic service, clutch plate check, alignment"
              className={inputCls}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
            <input
              type="checkbox"
              checked={schedMarkNow}
              onChange={(e) => setSchedMarkNow(e.target.checked)}
            />
            Mark vehicle status as In Maintenance when window starts immediately
          </label>

          {schedResult && schedResult.affected_booking_ids.length > 0 && (
            <div className="rounded-md border border-[#E6B84D] bg-[#FFFBEB] p-3 text-xs text-[#784A0A] space-y-2">
              <div className="font-semibold">
                {schedResult.affected_booking_ids.length} booking(s) overlap with
                this maintenance window (IDs:{" "}
                {schedResult.affected_booking_ids.join(", ")})
              </div>
              <button
                type="button"
                onClick={() => {
                  setSchedOpen(false);
                  navigate("/scheduling?needs_reassignment=true");
                }}
                className={btnPrimary + " !h-7 !px-2.5 !text-[11.5px]"}
              >
                Reassign Conflicting Lessons →
              </button>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSchedOpen(false)}
              className={btnSecondary}
            >
              Close
            </button>
            <button type="submit" className={btnPrimary}>
              Schedule Maintenance
            </button>
          </div>
        </form>
      </Modal>

      {/* Complete Maintenance Modal (Real Cost & Receipt) */}
      <Modal
        open={Boolean(compTarget)}
        onClose={() => setCompTarget(null)}
        title="Complete Maintenance Record"
        subtitle={
          compTarget
            ? `${humanizeEnum(compTarget.maintenance_type)} • ${compTarget.description}`
            : undefined
        }
        maxWidth="max-w-lg"
      >
        <ErrorAlert message={compErr} />
        <form onSubmit={handleConfirmCompleteMaintenance} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Actual Cost (INR) *</label>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={compCost}
                onChange={(e) => setCompCost(e.target.value)}
                placeholder="Enter actual invoice cost"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Odometer Reading (km)</label>
              <input
                type="number"
                min={0}
                value={compOdo}
                onChange={(e) => setCompOdo(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Vendor / Service Centre</label>
              <input
                type="text"
                value={compVendor}
                onChange={(e) => setCompVendor(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Next Service Due Date</label>
              <input
                type="date"
                value={compNextDate}
                onChange={(e) => setCompNextDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Receipt Document ID (optional)</label>
              <input
                type="number"
                min={1}
                value={compReceiptDocId}
                onChange={(e) => setCompReceiptDocId(e.target.value)}
                placeholder="Linked uploaded receipt ID"
                className={inputCls}
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={compMarkAvail}
                  onChange={(e) => setCompMarkAvail(e.target.checked)}
                />
                Restore vehicle to Available
              </label>
            </div>
          </div>
          <div>
            <label className={labelCls}>Completion Notes</label>
            <textarea
              rows={2}
              value={compNotes}
              onChange={(e) => setCompNotes(e.target.value)}
              placeholder="Parts replaced, inspection findings, mechanic remarks..."
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCompTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Complete Maintenance
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
