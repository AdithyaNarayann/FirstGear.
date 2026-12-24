import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Award, CalendarCheck, IdCard, Plus } from "lucide-react";
import {
  coursesApi,
  documentsApi,
  enrollmentsApi,
  fleetApi,
  lessonsApi,
  licensingApi,
  studentsApi,
} from "../api/services";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { Tabs } from "../components/ui/Tabs";
import { KpiStrip } from "../components/ui/KpiStrip";
import { DataTable, type Column } from "../components/ui/DataTable";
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
import { formatDateIST, formatDateTimeIST, formatINR, humanizeEnum, todayLocalISO } from "../utils/format";
import type {
  CourseOffer,
  CourseReview,
  DocumentRecord,
  Enrollment,
  LicenceCase,
  RTOTestAttempt,
  Student,
  Vehicle,
} from "../types/api";

export function LicensingPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const isStaff = user?.role === "admin" || user?.role === "receptionist";

  const [tab, setTab] = useState("all");
  const [cases, setCases] = useState<LicenceCase[]>([]);
  const [expiring, setExpiring] = useState<LicenceCase[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected Case Drawer
  const [selectedCase, setSelectedCase] = useState<LicenceCase | null>(null);
  const [rtoTests, setRtoTests] = useState<RTOTestAttempt[]>([]);
  const [caseDocs, setCaseDocs] = useState<DocumentRecord[]>([]);
  const [caseOffers, setCaseOffers] = useState<CourseOffer[]>([]);
  const [caseReviews, setCaseReviews] = useState<CourseReview[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Create Case Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [studentEnrollments, setStudentEnrollments] = useState<Enrollment[]>([]);
  const [createForm, setCreateForm] = useState({
    student_id: "",
    enrollment_id: "",
    rto_office: "MH12 Pune RTO",
    vehicle_class: "LMV",
    documents_submitted: true,
    ll_application_number: "",
    ll_application_date: todayLocalISO(),
    notes: "",
  });

  // Record LL Modal
  const [llOpen, setLlOpen] = useState(false);
  const [llForm, setLlForm] = useState({
    ll_number: "",
    ll_issue_date: todayLocalISO(),
    documents_submitted: true,
    notes: "",
  });

  // Book RTO Test Modal
  const [rtoBookOpen, setRtoBookOpen] = useState(false);
  const [rtoBookForm, setRtoBookForm] = useState({
    test_date: `${todayLocalISO()}T10:00`,
    duration_minutes: 120,
    rto_office: "MH12 Pune RTO",
    vehicle_id: "",
    require_school_vehicle: true,
  });

  // Record Test Result Modal
  const [resultTarget, setResultTarget] = useState<RTOTestAttempt | null>(null);
  const [resultForm, setResultForm] = useState({
    outcome: "passed",
    failure_reason: "",
    retest_wait_days: 7,
  });

  // Record Final DL Modal
  const [dlOpen, setDlOpen] = useState(false);
  const [dlForm, setDlForm] = useState({
    dl_number: "",
    dl_issue_date: todayLocalISO(),
    dl_expiry_date: "",
    dl_application_number: "",
    notes: "",
  });

  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [caseList, studRes] = await Promise.all([
        licensingApi.listCases(),
        studentsApi.list({ page_size: 100 }),
      ]);
      setCases(caseList);
      setStudents(studRes.items);
      if (isStaff) {
        const [exp, vehRes] = await Promise.all([
          licensingApi.expiringAlerts(30),
          fleetApi.listVehicles({ page_size: 100 }),
        ]);
        setExpiring(exp);
        setVehicles(vehRes.items);
      }
      if (studRes.items.length > 0 && !createForm.student_id) {
        setCreateForm((f) => ({ ...f, student_id: String(studRes.items[0].id) }));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load licence cases");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!createForm.student_id || !createOpen) return;
    enrollmentsApi
      .list({ student_id: Number(createForm.student_id), page_size: 50 })
      .then((res) => setStudentEnrollments(res.items))
      .catch(() => setStudentEnrollments([]));
  }, [createForm.student_id, createOpen]);

  const openCaseDetail = async (c: LicenceCase) => {
    setSelectedCase(c);
    setDrawerLoading(true);
    try {
      const [tests, docs, offers, revs] = await Promise.all([
        licensingApi.listRTOTests(c.id),
        documentsApi.list({ student_id: c.student_id }).catch(() => [] as DocumentRecord[]),
        coursesApi.listOffers({ student_id: c.student_id }).catch(() => [] as CourseOffer[]),
        lessonsApi.listReviews(c.student_id).catch(() => [] as CourseReview[]),
      ]);
      setRtoTests(tests);
      setCaseDocs(docs);
      setCaseOffers(offers);
      setCaseReviews(revs);
    } catch {
      setRtoTests([]);
      setCaseDocs([]);
      setCaseOffers([]);
      setCaseReviews([]);
    } finally {
      setDrawerLoading(false);
    }
  };

  const refreshSelectedCase = async (caseId: number) => {
    const [allCases, tests] = await Promise.all([
      licensingApi.listCases(),
      licensingApi.listRTOTests(caseId),
    ]);
    setCases(allCases);
    const updated = allCases.find((item) => item.id === caseId) || null;
    setSelectedCase(updated);
    setRtoTests(tests);
    if (updated) {
      Promise.all([
        documentsApi.list({ student_id: updated.student_id }).catch(() => [] as DocumentRecord[]),
        coursesApi.listOffers({ student_id: updated.student_id }).catch(() => [] as CourseOffer[]),
        lessonsApi.listReviews(updated.student_id).catch(() => [] as CourseReview[]),
      ]).then(([docs, offers, revs]) => {
        setCaseDocs(docs);
        setCaseOffers(offers);
        setCaseReviews(revs);
      });
    }
    if (isStaff) {
      licensingApi.expiringAlerts(30).then(setExpiring).catch(() => {});
    }
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    try {
      const created = await licensingApi.createCase({
        student_id: Number(createForm.student_id),
        enrollment_id: createForm.enrollment_id
          ? Number(createForm.enrollment_id)
          : null,
        rto_office: createForm.rto_office,
        vehicle_class: createForm.vehicle_class,
        documents_submitted: createForm.documents_submitted,
        ll_application_number: createForm.ll_application_number || null,
        ll_application_date: createForm.ll_application_date || null,
        notes: createForm.notes || null,
      });
      notify("Licence case created", "success");
      setCreateOpen(false);
      await loadData();
      void openCaseDetail(created);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Failed to create licence case"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRecordLL = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSaving(true);
    setModalError(null);
    try {
      await licensingApi.recordLearnersLicence(selectedCase.id, llForm);
      notify(
        "Learner's Licence recorded. 30-day DL eligibility & 6-month expiry computed.",
        "success"
      );
      setLlOpen(false);
      await refreshSelectedCase(selectedCase.id);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Failed to record Learner's Licence"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleBookRTO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSaving(true);
    setModalError(null);
    try {
      await licensingApi.bookRTOTest(selectedCase.id, {
        test_date: new Date(rtoBookForm.test_date).toISOString(),
        duration_minutes: rtoBookForm.duration_minutes,
        rto_office: rtoBookForm.rto_office || selectedCase.rto_office,
        vehicle_id: rtoBookForm.vehicle_id ? Number(rtoBookForm.vehicle_id) : null,
        require_school_vehicle: rtoBookForm.require_school_vehicle,
      });
      notify("RTO driving test booked & school vehicle reserved", "success");
      setRtoBookOpen(false);
      await refreshSelectedCase(selectedCase.id);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Could not schedule RTO test"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRecordResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !resultTarget) return;
    setSaving(true);
    setModalError(null);
    try {
      await licensingApi.recordRTOResult(resultTarget.id, {
        outcome: resultForm.outcome,
        failure_reason:
          resultForm.outcome === "failed" ? resultForm.failure_reason || null : null,
        retest_wait_days: resultForm.retest_wait_days,
      });
      notify(
        resultForm.outcome === "passed"
          ? "Driving test passed! Review request generated."
          : `Test outcome recorded (${resultForm.outcome}).`,
        "success"
      );
      setResultTarget(null);
      await refreshSelectedCase(selectedCase.id);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Failed to record test result"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRecordDL = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSaving(true);
    setModalError(null);
    try {
      await licensingApi.recordFinalLicence(selectedCase.id, {
        dl_number: dlForm.dl_number,
        dl_issue_date: dlForm.dl_issue_date,
        dl_expiry_date: dlForm.dl_expiry_date || null,
        dl_application_number: dlForm.dl_application_number || null,
        notes: dlForm.notes || null,
      });
      notify("Final Driving Licence recorded!", "success");
      setDlOpen(false);
      await refreshSelectedCase(selectedCase.id);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.detail : "Failed to record final licence"
      );
    } finally {
      setSaving(false);
    }
  };

  const studentName = (id: number) =>
    students.find((s) => s.id === id)?.full_name || `Student #${id}`;

  const columns: Column<LicenceCase>[] = [
    {
      key: "id",
      header: "Case",
      render: (c) => <span className="font-mono font-medium">LIC-{c.id}</span>,
    },
    {
      key: "student",
      header: "Learner",
      render: (c) => (
        <div>
          <div className="font-medium text-[#171717]">
            {studentName(c.student_id)}
          </div>
          <div className="text-xs text-[#8A8884]">
            {c.rto_office} · Class {c.vehicle_class}
          </div>
        </div>
      ),
    },
    {
      key: "ll",
      header: "Learner's Licence",
      render: (c) =>
        c.ll_number ? (
          <div className="text-xs">
            <div className="font-mono font-medium text-[#171717]">
              {c.ll_number}
            </div>
            <div className="text-[#8A8884]">
              Eligible DL: {formatDateIST(c.dl_eligibility_date)}
            </div>
          </div>
        ) : (
          <span className="text-xs text-[#8A8884]">
            {c.ll_application_number
              ? `App ${c.ll_application_number}`
              : "Not issued"}
          </span>
        ),
    },
    {
      key: "expiry",
      header: "LL Expiry (6 mo)",
      render: (c) => (
        <span className="text-xs text-[#57544F]">
          {formatDateIST(c.ll_expiry_date)}
        </span>
      ),
    },
    {
      key: "dl",
      header: "Final DL",
      render: (c) =>
        c.dl_number ? (
          <span className="font-mono text-xs font-medium text-[#2F6B45]">
            {c.dl_number}
          </span>
        ) : (
          <span className="text-xs text-[#8A8884]">—</span>
        ),
    },
    {
      key: "stage",
      header: "Stage",
      render: (c) => <StatusBadge status={c.stage} />,
    },
  ];

  const rows = tab === "expiring" ? expiring : cases;

  return (
    <div>
      <PageHeader
        breadcrumbs={["Operations", "Licensing & RTO"]}
        title="Licence & RTO Workflow"
        subtitle="Enforces 30-day Learner's Licence waiting period, 6-month expiry tracking, practised test-day vehicle allocation, and retest scheduling."
        actions={
          isStaff && (
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setCreateOpen(true);
              }}
              className={btnPrimary}
            >
              <Plus className="w-4 h-4" /> New Licence Case
            </button>
          )
        }
      />

      <KpiStrip
        items={[
          {
            label: "Total Cases",
            value: cases.length,
            icon: <IdCard className="w-4 h-4" />,
          },
          {
            label: "LL Issued",
            value: cases.filter((c) => Boolean(c.ll_number)).length,
            icon: <IdCard className="w-4 h-4" />,
          },
          {
            label: "RTO Scheduled",
            value: cases.filter((c) => c.stage === "rto_test_scheduled").length,
            icon: <CalendarCheck className="w-4 h-4" />,
          },
          {
            label: "Final DL Issued",
            value: cases.filter((c) => Boolean(c.dl_number)).length,
            icon: <Award className="w-4 h-4" />,
          },
          ...(isStaff
            ? [
                {
                  label: "Expiring ≤ 30d",
                  value: expiring.length,
                  icon: <AlertTriangle className="w-4 h-4" />,
                },
              ]
            : []),
        ]}
      />

      {isStaff && (
        <div className="mt-4">
          <Tabs
            tabs={[
              { id: "all", label: "All Licence Cases", mobileLabel: "All Cases", count: cases.length },
              {
                id: "expiring",
                label: "Expiring Within 30 Days",
                mobileLabel: "Expiring ≤ 30d",
                count: expiring.length,
              },
            ]}
            activeTab={tab}
            onChange={setTab}
          />
        </div>
      )}

      {error && (
        <div className="my-4">
          <ErrorAlert message={error} />
        </div>
      )}

      <div className="mt-4">
        <DataTable
          columns={columns}
          rows={rows}
          keyField={(c) => c.id}
          loading={loading}
          onRowClick={(c) => void openCaseDetail(c)}
          emptyTitle="No licence cases found"
          emptySubtitle="Create a licence tracking case when a learner begins RTO paperwork."
          mobileRender={(c) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[14.5px] text-[#171717] truncate">
                    {studentName(c.student_id)}
                  </div>
                  <div className="text-[12px] text-[#6E6C68]">
                    <span className="font-mono">LIC-{c.id}</span> · {c.rto_office} ·{" "}
                    {c.vehicle_class}
                  </div>
                </div>
                <StatusBadge status={c.stage} />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px]">
                <span className="text-[#57544F] truncate font-mono">
                  {c.dl_number
                    ? `DL: ${c.dl_number}`
                    : c.ll_number
                    ? `LL: ${c.ll_number}`
                    : c.ll_application_number
                    ? `App: ${c.ll_application_number}`
                    : "Pending LL"}
                </span>
                {c.dl_eligibility_date && !c.dl_number && (
                  <span className="text-[#73706B] shrink-0">
                    DL Elig: {formatDateIST(c.dl_eligibility_date)}
                  </span>
                )}
              </div>
            </div>
          )}
        />
      </div>

      {/* Case Drawer */}
      <Drawer
        open={!!selectedCase}
        onClose={() => setSelectedCase(null)}
        title={selectedCase ? `Licence Case LIC-${selectedCase.id}` : ""}
        subtitle={
          selectedCase
            ? `${studentName(selectedCase.student_id)} · ${selectedCase.rto_office}`
            : ""
        }
        widthClass="max-w-xl"
      >
        {selectedCase && (
          <div className="space-y-5">
            <div className="flex items-center justify-between border border-[#EAE8E4] rounded-[6px] p-3 bg-[#FAF9F7]">
              <div>
                <div className="text-xs text-[#8A8884]">Current Stage</div>
                <div className="mt-1">
                  <StatusBadge status={selectedCase.stage} />
                </div>
              </div>
              <div className="text-right text-xs text-[#57544F]">
                <div>Class: {selectedCase.vehicle_class}</div>
                <div>
                  Docs Submitted:{" "}
                  <strong>{selectedCase.documents_submitted ? "Yes" : "No"}</strong>
                </div>
              </div>
            </div>

            {/* LL Section */}
            <div className="border border-[#EAE8E4] rounded-[6px] p-4 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h3 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#171717]">
                  1. Learner's Licence (LL)
                </h3>
                {isStaff && !selectedCase.ll_number && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalError(null);
                      setLlOpen(true);
                    }}
                    className={btnPrimary}
                  >
                    Record LL Issued
                  </button>
                )}
              </div>
              {selectedCase.ll_number ? (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[#8A8884] block">LL Number</span>
                    <span className="font-mono font-semibold text-[#171717]">
                      {selectedCase.ll_number}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8A8884] block">Issue Date</span>
                    <span className="text-[#171717]">
                      {formatDateIST(selectedCase.ll_issue_date)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8A8884] block">
                      DL Eligible From (+30d)
                    </span>
                    <span className="font-medium text-[#2F6B45]">
                      {formatDateIST(selectedCase.dl_eligibility_date)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8A8884] block">LL Expiry (6 mo)</span>
                    <span className="font-medium text-[#94611F]">
                      {formatDateIST(selectedCase.ll_expiry_date)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#8A8884]">
                  Application: {selectedCase.ll_application_number || "Pending"} (
                  {formatDateIST(selectedCase.ll_application_date)})
                </p>
              )}
              <div className="mt-3 pt-2.5 border-t border-[#F0EDE8] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-[#57544F]">
                  LL Document:{" "}
                  {(() => {
                    const llDoc = caseDocs.find((d) => d.document_type === "learners_licence");
                    return llDoc ? (
                      <span className="font-medium text-[#171717]">
                        {llDoc.original_filename} ({humanizeEnum(llDoc.verification_status)})
                      </span>
                    ) : (
                      <span className="text-[#8A8884]">Not uploaded yet</span>
                    );
                  })()}
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/documents")}
                  className="inline-flex items-center min-h-[40px] px-2 -mx-2 rounded-[6px] text-xs font-medium text-[#B5503A] active:bg-[#FDF2EE] hover:underline cursor-pointer"
                >
                  Upload / View LL Document →
                </button>
              </div>
            </div>

            {/* RTO Tests Section */}
            <div className="border border-[#EAE8E4] rounded-[6px] p-4 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#171717]">
                  2. RTO Driving Tests
                </h3>
                {isStaff && selectedCase.ll_number && !selectedCase.dl_number && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalError(null);
                      setRtoBookForm((f) => ({
                        ...f,
                        rto_office: selectedCase.rto_office,
                        test_date: `${
                          selectedCase.dl_eligibility_date &&
                          selectedCase.dl_eligibility_date > todayLocalISO()
                            ? selectedCase.dl_eligibility_date
                            : todayLocalISO()
                        }T10:00`,
                      }));
                      setRtoBookOpen(true);
                    }}
                    className={btnPrimary}
                  >
                    Book RTO Test
                  </button>
                )}
              </div>

              {drawerLoading ? (
                <div className="text-xs text-[#8A8884]">Loading test attempts...</div>
              ) : rtoTests.length === 0 ? (
                <div className="text-xs text-[#8A8884]">
                  No RTO driving tests booked yet. Learners become eligible 30 days after LL issue.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {rtoTests.map((t) => (
                    <div
                      key={t.id}
                      className="border border-[#EAE8E4] rounded-[4px] p-3 text-xs bg-[#FAF9F7]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#171717]">
                          Attempt #{t.attempt_number} ·{" "}
                          {formatDateTimeIST(t.test_date)}
                        </span>
                        <StatusBadge status={t.outcome} />
                      </div>
                      <div className="text-[#57544F] mt-1">
                        RTO: {t.rto_office}
                        {t.assigned_vehicle_id &&
                          ` · Assigned Vehicle #${t.assigned_vehicle_id}`}
                        {t.practised_vehicle_id &&
                          ` (Practised Vehicle #${t.practised_vehicle_id})`}
                      </div>
                      {t.failure_reason && (
                        <div className="text-[#B5503A] mt-1">
                          Failure reason: {t.failure_reason} · Retest eligible from{" "}
                          {formatDateIST(t.retest_eligible_from)}
                        </div>
                      )}
                      {t.outcome === "failed" && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCase(null);
                              navigate("/courses");
                            }}
                            className={btnSecondary + " !h-[40px] md:!h-7 !px-3 md:!px-2 !text-[12px] md:!text-[11px]"}
                          >
                            Arrange Additional Lessons →
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCase(null);
                              navigate("/scheduling");
                            }}
                            className={btnSecondary + " !h-[40px] md:!h-7 !px-3 md:!px-2 !text-[12px] md:!text-[11px]"}
                          >
                            Book Practice Slot →
                          </button>
                        </div>
                      )}
                      {isStaff && t.outcome === "scheduled" && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setModalError(null);
                              setResultTarget(t);
                              setResultForm({
                                outcome: "passed",
                                failure_reason: "",
                                retest_wait_days: 7,
                              });
                            }}
                            className={btnSecondary}
                          >
                            Record Test Result
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Final DL Section */}
            <div className="border border-[#EAE8E4] rounded-[6px] p-4 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h3 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#171717]">
                  3. Final Driving Licence (DL)
                </h3>
                {isStaff &&
                  !selectedCase.dl_number &&
                  selectedCase.ll_number && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalError(null);
                        setDlOpen(true);
                      }}
                      className={btnPrimary}
                    >
                      Record Final DL
                    </button>
                  )}
              </div>
              {selectedCase.dl_number ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[#8A8884] block">DL Number</span>
                    <span className="font-mono font-semibold text-[#2F6B45]">
                      {selectedCase.dl_number}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8A8884] block">Issued On</span>
                    <span className="text-[#171717]">
                      {formatDateIST(selectedCase.dl_issue_date)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8A8884] block">Expiry Date</span>
                    <span className="text-[#171717]">
                      {formatDateIST(selectedCase.dl_expiry_date)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#8A8884]">
                  Final licence details can be recorded after passing the RTO driving test.
                </p>
              )}
              {(caseReviews.length > 0 || caseOffers.length > 0) && (
                <div className="mt-3 pt-3 border-t border-[#F0EDE8] space-y-1.5 text-xs">
                  {caseReviews.map((rv) => (
                    <div key={rv.id} className="flex justify-between text-[#57544F]">
                      <span>Course Review #{rv.id}</span>
                      <StatusBadge status={rv.status} />
                    </div>
                  ))}
                  {caseOffers.map((of) => (
                    <div key={of.id} className="flex flex-wrap justify-between items-center gap-1 text-[#57544F]">
                      <span>
                        Next Course Offer: <strong>{of.recommended_course_name}</strong>
                        {of.recommended_course_price
                          ? ` (${formatINR(of.recommended_course_price)})`
                          : ""}
                      </span>
                      <StatusBadge status={of.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Licence Case Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Licence & RTO Case"
      >
        <form onSubmit={handleCreateCase} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>Student *</label>
            <SelectBox
              required
              value={createForm.student_id}
              onChange={(e) =>
                setCreateForm((f) => ({
                  ...f,
                  student_id: e.target.value,
                  enrollment_id: "",
                }))
              }
              className={inputCls}
            >
              <option value="">Select student</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.phone})
                </option>
              ))}
            </SelectBox>
          </div>
          <div>
            <label className={labelCls}>Linked Enrolment (Optional)</label>
            <SelectBox
              value={createForm.enrollment_id}
              onChange={(e) =>
                setCreateForm((f) => ({ ...f, enrollment_id: e.target.value }))
              }
              className={inputCls}
            >
              <option value="">None</option>
              {studentEnrollments.map((en) => (
                <option key={en.id} value={en.id}>
                  {en.enrollment_number} — {en.course_name_snapshot}
                </option>
              ))}
            </SelectBox>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>RTO Office *</label>
              <input
                required
                value={createForm.rto_office}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, rto_office: e.target.value }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Vehicle Class</label>
              <select
                value={createForm.vehicle_class}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, vehicle_class: e.target.value }))
                }
                className={inputCls}
              >
                <option value="LMV">LMV (Car)</option>
                <option value="MCWG">MCWG (Two-Wheeler)</option>
                <option value="MCWOG">MCWOG (Gearless Scooter)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>LL Application Number</label>
              <input
                value={createForm.ll_application_number}
                onChange={(e) =>
                  setCreateForm((f) => ({
                    ...f,
                    ll_application_number: e.target.value,
                  }))
                }
                placeholder="e.g. MH12-LL-2026-101"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>LL Application Date</label>
              <input
                type="date"
                value={createForm.ll_application_date}
                onChange={(e) =>
                  setCreateForm((f) => ({
                    ...f,
                    ll_application_date: e.target.value,
                  }))
                }
                className={inputCls}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#57544F]">
            <input
              type="checkbox"
              checked={createForm.documents_submitted}
              onChange={(e) =>
                setCreateForm((f) => ({
                  ...f,
                  documents_submitted: e.target.checked,
                }))
              }
            />
            Required RTO documents submitted
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Creating..." : "Create Case"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record LL Modal */}
      <Modal
        open={llOpen}
        onClose={() => setLlOpen(false)}
        title="Record Learner's Licence (LL)"
      >
        <form onSubmit={handleRecordLL} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>LL Number *</label>
            <input
              required
              value={llForm.ll_number}
              onChange={(e) =>
                setLlForm((f) => ({ ...f, ll_number: e.target.value }))
              }
              placeholder="e.g. MH1220260001234"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Issue Date *</label>
            <input
              required
              type="date"
              value={llForm.ll_issue_date}
              onChange={(e) =>
                setLlForm((f) => ({ ...f, ll_issue_date: e.target.value }))
              }
              className={inputCls}
            />
            <p className="text-[11px] text-[#8A8884] mt-1">
              System automatically sets DL eligibility (+30 days) and LL expiry (+6 months).
            </p>
          </div>
          <div>
            <label className={labelCls}>Notes</label>
            <input
              value={llForm.notes}
              onChange={(e) => setLlForm((f) => ({ ...f, notes: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLlOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Saving..." : "Record LL"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Book RTO Test Modal */}
      <Modal
        open={rtoBookOpen}
        onClose={() => setRtoBookOpen(false)}
        title="Book RTO Driving Test"
      >
        <form onSubmit={handleBookRTO} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>Test Date & Time *</label>
            <input
              required
              type="datetime-local"
              value={rtoBookForm.test_date}
              onChange={(e) =>
                setRtoBookForm((f) => ({ ...f, test_date: e.target.value }))
              }
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Duration (minutes)</label>
              <input
                type="number"
                min={30}
                max={360}
                value={rtoBookForm.duration_minutes}
                onChange={(e) =>
                  setRtoBookForm((f) => ({
                    ...f,
                    duration_minutes: Number(e.target.value),
                  }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Test-Day Vehicle</label>
              <select
                value={rtoBookForm.vehicle_id}
                onChange={(e) =>
                  setRtoBookForm((f) => ({ ...f, vehicle_id: e.target.value }))
                }
                className={inputCls}
              >
                <option value="">Auto (Prefer Practised Vehicle)</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration_number} ({v.brand} {v.model})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#57544F]">
            <input
              type="checkbox"
              checked={rtoBookForm.require_school_vehicle}
              onChange={(e) =>
                setRtoBookForm((f) => ({
                  ...f,
                  require_school_vehicle: e.target.checked,
                }))
              }
            />
            Reserve school vehicle on test day
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRtoBookOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Scheduling..." : "Confirm Test Booking"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Test Result Modal */}
      <Modal
        open={!!resultTarget}
        onClose={() => setResultTarget(null)}
        title={`Record Outcome — Attempt #${resultTarget?.attempt_number ?? ""}`}
      >
        <form onSubmit={handleRecordResult} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>Outcome *</label>
            <select
              value={resultForm.outcome}
              onChange={(e) =>
                setResultForm((f) => ({ ...f, outcome: e.target.value }))
              }
              className={inputCls}
            >
              <option value="passed">Passed</option>
              <option value="failed">Failed</option>
              <option value="absent">Absent</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          {resultForm.outcome === "failed" && (
            <>
              <div>
                <label className={labelCls}>Failure Reason</label>
                <input
                  value={resultForm.failure_reason}
                  onChange={(e) =>
                    setResultForm((f) => ({
                      ...f,
                      failure_reason: e.target.value,
                    }))
                  }
                  placeholder="e.g. Stalled on gradient test"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Retest Wait Days</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={resultForm.retest_wait_days}
                  onChange={(e) =>
                    setResultForm((f) => ({
                      ...f,
                      retest_wait_days: Number(e.target.value),
                    }))
                  }
                  className={inputCls}
                />
              </div>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setResultTarget(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Saving..." : "Save Outcome"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Final DL Modal */}
      <Modal
        open={dlOpen}
        onClose={() => setDlOpen(false)}
        title="Record Final Driving Licence (DL)"
      >
        <form onSubmit={handleRecordDL} className="space-y-3">
          {modalError && <ErrorAlert message={modalError} />}
          <div>
            <label className={labelCls}>DL Number *</label>
            <input
              required
              value={dlForm.dl_number}
              onChange={(e) =>
                setDlForm((f) => ({ ...f, dl_number: e.target.value }))
              }
              placeholder="e.g. MH1220269988776"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>DL Issue Date *</label>
              <input
                required
                type="date"
                value={dlForm.dl_issue_date}
                onChange={(e) =>
                  setDlForm((f) => ({ ...f, dl_issue_date: e.target.value }))
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>DL Expiry Date (Optional)</label>
              <input
                type="date"
                value={dlForm.dl_expiry_date}
                onChange={(e) =>
                  setDlForm((f) => ({ ...f, dl_expiry_date: e.target.value }))
                }
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDlOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? "Saving..." : "Issue Final DL Record"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
