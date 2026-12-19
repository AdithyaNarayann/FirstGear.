import React, { useEffect, useState } from "react";
import { AlertTriangle, Car, Plus, Wrench } from "lucide-react";
import { ApiError } from "../api/client";
import { fleetApi } from "../api/services";
import type {
  BreakdownReportResponse,
  MaintenanceRecord,
  TrafficFine,
  Vehicle,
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
} from "../components/ui/FormControls";

export function FleetPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const isAdmin = user?.role === "admin";
  const isStaff = user?.role === "admin" || user?.role === "receptionist";

  const [tab, setTab] = useState("vehicles");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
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
        const [fList, eList, costSum, al] = await Promise.all([
          fleetApi.listFines(),
          fleetApi.listExpenses(),
          fleetApi.operatingCosts(),
          fleetApi.expiryAlerts(30),
        ]);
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
      setMaintList(await fleetApi.listMaintenance(v.id));
    } catch {
      setMaintList([]);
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

  const handleCompleteMaintenance = async (maintId: number) => {
    if (!selected) return;
    try {
      await fleetApi.completeMaintenance(maintId, {
        cost: "1500.00",
        mark_vehicle_available: true,
      });
      notify("Maintenance completed and vehicle restored to Available");
      await loadAll();
      setMaintList(await fleetApi.listMaintenance(selected.id));
    } catch (err) {
      setDrawerErr(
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
          isAdmin && (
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
          )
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
                },
              ]
            : []),
        ]}
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: "vehicles", label: "Vehicles", count: vehicles.length },
          ...(isStaff
            ? [
                { id: "fines", label: "Traffic Fines", count: fines.length },
                { id: "expenses", label: "Operating Expenses", count: expenses.length },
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

      {tab === "fines" && (
        <DataTable
          rows={fines}
          keyField={(f) => f.id}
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
          <div className="grid grid-cols-2 gap-3">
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
              <button type="submit" className={btnDanger}>
                <AlertTriangle className="w-3.5 h-3.5" />
                Report Breakdown
              </button>
              {brkResult && (
                <div className="text-xs text-[#171717] bg-white border border-[#EAE8E4] rounded p-2.5">
                  Affected bookings: {brkResult.affected_bookings_count} •
                  Auto-reassigned: {brkResult.reassigned_booking_ids.length} •
                  Needs rescheduling: {brkResult.unassigned_booking_ids.length}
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
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      value={fuelLitres}
                      onChange={(e) => setFuelLitres(e.target.value)}
                      placeholder="Litres"
                      className={inputCls}
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={fuelCost}
                      onChange={(e) => setFuelCost(e.target.value)}
                      placeholder="Cost INR"
                      className={inputCls}
                    />
                    <input
                      type="number"
                      value={fuelOdo}
                      onChange={(e) => setFuelOdo(Number(e.target.value))}
                      placeholder="Odometer km"
                      className={inputCls}
                    />
                  </div>
                  <button type="submit" className={btnSecondary}>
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
                  <div className="grid grid-cols-2 gap-2">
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
                  <button type="submit" className={btnSecondary}>
                    Record & Attribute Fine
                  </button>
                </form>
              </>
            )}

            <div>
              <h4 className="text-xs font-semibold text-[#171717] mb-2">
                Maintenance & Breakdown History
              </h4>
              <div className="space-y-2">
                {maintList.map((m) => (
                  <div
                    key={m.id}
                    className="border border-[#EAE8E4] rounded p-2.5 text-xs flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium text-[#171717]">
                        {humanizeEnum(m.maintenance_type)} — {m.description}
                      </div>
                      <div className="text-[#8A8884]">
                        {formatDateTimeIST(m.reported_at)} •{" "}
                        {formatINR(m.cost)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={m.status} />
                      {isStaff && m.status !== "completed" && (
                        <button
                          type="button"
                          onClick={() => handleCompleteMaintenance(m.id)}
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
    </div>
  );
}
