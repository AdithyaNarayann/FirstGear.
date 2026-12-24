import React, { useEffect, useState } from "react";
import { BookOpen, Edit3, Plus, Sparkles, Trash2 } from "lucide-react";
import { ApiError } from "../api/client";
import {
  coursesApi,
  enrollmentsApi,
  financeApi,
  schoolSettingsApi,
  studentsApi,
} from "../api/services";
import type {
  Course,
  CourseComponent,
  CourseComponentType,
  CourseOffer,
  CreditBalance,
  CreditLedgerEntry,
  Enrollment,
  ExtraLessonPurchase,
  SchoolSettings,
  Student,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { formatDateTimeIST, formatINR, humanizeEnum } from "../utils/format";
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

export function CoursesPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const isAdmin = user?.role === "admin";

  const [tab, setTab] = useState(isStaff ? "enrollments" : "catalogue");
  const [courses, setCourses] = useState<Course[]>([]);
  const [offers, setOffers] = useState<CourseOffer[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit Course & Component Modal (Admin)
  const [editCourse, setEditCourse] = useState<Course | null>(null);
  const [cEditForm, setCEditForm] = useState({
    name: "",
    description: "",
    price: "",
    included_govt_fee_amount: "0.00",
    is_active: true,
  });
  const [compForm, setCompForm] = useState({
    component_type: "driving_lesson" as CourseComponentType,
    label: "",
    quantity: 1,
    duration_minutes: 45,
    vehicle_type: "dual_control_car",
  });
  const [cEditErr, setCEditErr] = useState<string | null>(null);

  // Offer Follow-up / Respond Modal
  const [offerModal, setOfferModal] = useState<{
    mode: "follow_up" | "accept";
    offer: CourseOffer;
  } | null>(null);
  const [offerNotes, setOfferNotes] = useState("");
  const [offerConsentEnrol, setOfferConsentEnrol] = useState(false);
  const [offerErr, setOfferErr] = useState<string | null>(null);

  // Enrolment Drawer
  const [selectedEnr, setSelectedEnr] = useState<Enrollment | null>(null);
  const [credits, setCredits] = useState<CreditBalance[]>([]);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [extraPurchases, setExtraPurchases] = useState<ExtraLessonPurchase[]>([]);
  const [extraQty, setExtraQty] = useState(1);
  const [schoolConfig, setSchoolConfig] = useState<SchoolSettings | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [adjCompId, setAdjCompId] = useState<number | "">("");
  const [adjDelta, setAdjDelta] = useState(1);
  const [adjNotes, setAdjNotes] = useState("");
  const [drawerErr, setDrawerErr] = useState<string | null>(null);

  // New Enrolment Modal
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [newStudentId, setNewStudentId] = useState<number | "">("");
  const [newCourseId, setNewCourseId] = useState<number | "">("");
  const [newQty, setNewQty] = useState(1);
  const [modalErr, setModalErr] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [crs, enrs, ofList, cfg] = await Promise.all([
        coursesApi.list(false),
        enrollmentsApi.list({ page, page_size: 15 }),
        coursesApi.listOffers().catch(() => [] as CourseOffer[]),
        schoolSettingsApi.get().catch(() => null),
      ]);
      setCourses(crs);
      setEnrollments(enrs.items);
      setTotal(enrs.total);
      setOffers(ofList);
      if (cfg) setSchoolConfig(cfg);
      if (isStaff) {
        const stus = await studentsApi.list({ page: 1, page_size: 100 });
        setStudents(stus.items);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to load courses");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [page]);

  const openEditCourse = (c: Course) => {
    setEditCourse(c);
    setCEditErr(null);
    setCEditForm({
      name: c.name,
      description: c.description || "",
      price: c.price,
      included_govt_fee_amount: c.included_govt_fee_amount || "0.00",
      is_active: c.is_active,
    });
    setCompForm({
      component_type: "driving_lesson",
      label: "",
      quantity: 1,
      duration_minutes: 45,
      vehicle_type: "dual_control_car",
    });
  };

  const handleSaveCourseEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCourse) return;
    setCEditErr(null);
    try {
      const updated = await coursesApi.update(editCourse.id, {
        name: cEditForm.name.trim(),
        description: cEditForm.description.trim() || null,
        price: cEditForm.price,
        included_govt_fee_amount: cEditForm.included_govt_fee_amount || "0.00",
        is_active: cEditForm.is_active,
      });
      setEditCourse(updated);
      notify(`Updated ${updated.name} (existing enrolments keep their snapshots)`);
      await loadAll();
    } catch (err) {
      setCEditErr(err instanceof ApiError ? err.detail : "Failed to update course");
    }
  };

  const handleAddCourseComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCourse) return;
    setCEditErr(null);
    try {
      await coursesApi.addComponent(editCourse.id, {
        component_type: compForm.component_type,
        label: compForm.label.trim(),
        quantity: Number(compForm.quantity) || 1,
        duration_minutes: compForm.duration_minutes ? Number(compForm.duration_minutes) : null,
        vehicle_type: compForm.vehicle_type.trim() || null,
      });
      notify("Added component to course");
      setCompForm((prev) => ({ ...prev, label: "" }));
      const refreshed = await coursesApi.list(false);
      setCourses(refreshed);
      const found = refreshed.find((x) => x.id === editCourse.id);
      if (found) setEditCourse(found);
    } catch (err) {
      setCEditErr(err instanceof ApiError ? err.detail : "Failed to add component");
    }
  };

  const handleQuickEditComponent = async (comp: CourseComponent) => {
    if (!editCourse) return;
    const qtyStr = window.prompt(`Update quantity for "${comp.label}":`, String(comp.quantity));
    if (!qtyStr) return;
    const nextQty = Number(qtyStr);
    if (!Number.isFinite(nextQty) || nextQty <= 0) return;
    try {
      await coursesApi.updateComponent(editCourse.id, comp.id, { quantity: nextQty });
      notify("Updated component quantity");
      const refreshed = await coursesApi.list(false);
      setCourses(refreshed);
      const found = refreshed.find((x) => x.id === editCourse.id);
      if (found) setEditCourse(found);
    } catch (err) {
      setCEditErr(err instanceof ApiError ? err.detail : "Failed to update component");
    }
  };

  const handleDeleteComponent = async (compId: number) => {
    if (!editCourse) return;
    try {
      await coursesApi.deleteComponent(editCourse.id, compId);
      notify("Component removed");
      const refreshed = await coursesApi.list(false);
      setCourses(refreshed);
      const found = refreshed.find((x) => x.id === editCourse.id);
      if (found) setEditCourse(found);
    } catch (err) {
      setCEditErr(err instanceof ApiError ? err.detail : "Failed to remove component");
    }
  };

  const handleDeclineOffer = async (offer: CourseOffer) => {
    try {
      await coursesApi.respondOffer(offer.id, { accept: false });
      notify("Next-course offer marked declined");
      await loadAll();
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Could not decline offer", "error");
    }
  };

  const handleOfferModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerModal) return;
    setOfferErr(null);
    try {
      if (offerModal.mode === "accept") {
        await coursesApi.respondOffer(offerModal.offer.id, {
          accept: true,
          create_enrollment_consent: offerConsentEnrol,
          notes: offerNotes.trim() || undefined,
        });
        notify(
          offerConsentEnrol
            ? "Offer accepted & draft enrolment created with consent"
            : "Offer accepted (awaiting enrolment)"
        );
      } else {
        await coursesApi.followUpOffer(offerModal.offer.id, {
          staff_follow_up_notes: offerNotes.trim(),
        });
        notify("Follow-up note saved");
      }
      setOfferModal(null);
      await loadAll();
    } catch (err) {
      setOfferErr(err instanceof ApiError ? err.detail : "Offer update failed");
    }
  };

  const openEnrolmentDrawer = async (enr: Enrollment) => {
    setSelectedEnr(enr);
    setDrawerErr(null);
    try {
      const [c, l, ex] = await Promise.all([
        enrollmentsApi.credits(enr.id),
        enrollmentsApi.creditLedger(enr.id),
        enrollmentsApi.listExtraLessons(enr.id),
      ]);
      setCredits(c);
      setLedger(l);
      setExtraPurchases(ex);
      if (c.length > 0) setAdjCompId(c[0].component_id);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Failed to load credits");
    }
  };

  const handleCreateEnrolment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentId || !newCourseId) return;
    setModalErr(null);
    try {
      const enr = await enrollmentsApi.create({
        student_id: Number(newStudentId),
        course_id: Number(newCourseId),
        quantity: newQty,
      });
      notify(`Created enrolment ${enr.enrollment_number}`);
      setEnrolOpen(false);
      loadAll();
      openEnrolmentDrawer(enr);
    } catch (err) {
      setModalErr(err instanceof ApiError ? err.detail : "Could not enrol");
    }
  };

  const handleGenerateInvoice = async () => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const inv = await financeApi.createFromEnrollment(selectedEnr.id, {
        is_taxable: true,
      });
      notify(
        `Generated invoice ${inv.invoice_number} (${formatINR(inv.total_amount)}). Record payment in Accounting to activate.`
      );
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Invoice generation failed"
      );
    }
  };

  const handleActivate = async (withOverride: boolean) => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const updated = await enrollmentsApi.activate(
        selectedEnr.id,
        withOverride
          ? { override_payment_check: true, override_reason: overrideReason }
          : {}
      );
      notify("Enrolment activated and initial credits granted");
      await loadAll();
      await openEnrolmentDrawer(updated);
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Activation failed"
      );
    }
  };

  const handlePurchaseExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const purchase = await enrollmentsApi.purchaseExtraLessons(
        selectedEnr.id,
        extraQty
      );
      const inv = await financeApi.createFromExtraLesson(purchase.id, {
        is_taxable: true,
      });
      notify(
        `Extra lessons billed on ${inv.invoice_number}. Credits unlock once paid.`
      );
      await openEnrolmentDrawer(selectedEnr);
    } catch (err) {
      setDrawerErr(
        err instanceof ApiError ? err.detail : "Extra lesson request failed"
      );
    }
  };

  const handleCreditAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnr || !adjCompId) return;
    setDrawerErr(null);
    try {
      await enrollmentsApi.adjustCredits(selectedEnr.id, {
        enrollment_component_id: Number(adjCompId),
        delta: adjDelta,
        reason: "manual_adjustment",
        notes: adjNotes.trim(),
      });
      notify("Credit ledger adjusted");
      setAdjNotes("");
      await openEnrolmentDrawer(selectedEnr);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Adjustment rejected");
    }
  };

  const handleComplete = async () => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const updated = await enrollmentsApi.complete(selectedEnr.id);
      notify("Enrolment marked completed");
      await loadAll();
      await openEnrolmentDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Cannot complete");
    }
  };

  const handleCancelEnrolment = async () => {
    if (!selectedEnr) return;
    setDrawerErr(null);
    try {
      const updated = await enrollmentsApi.cancel(
        selectedEnr.id,
        "Cancelled via ERP"
      );
      notify("Enrolment cancelled");
      await loadAll();
      await openEnrolmentDrawer(updated);
    } catch (err) {
      setDrawerErr(err instanceof ApiError ? err.detail : "Cannot cancel");
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={["Training", "Courses & Enrolments"]}
        title="Courses & Enrolments"
        subtitle="Manage FirstGear training packages, immutable enrolment snapshots, and auditable lesson credits"
        actions={
          isStaff && (
            <button
              type="button"
              onClick={() => {
                setModalErr(null);
                setEnrolOpen(true);
              }}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              New Enrolment
            </button>
          )
        }
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: "enrollments", label: "Enrolments & Credits", mobileLabel: "Enrolments", count: total },
          { id: "catalogue", label: "Course Catalogue", mobileLabel: "Catalogue", count: courses.length },
          { id: "offers", label: "Next Course Offers", mobileLabel: "Offers", count: offers.length },
        ]}
      />

      <ErrorAlert message={error} />

      {tab === "enrollments" && (
        <DataTable
          rows={enrollments}
          keyField={(e) => e.id}
          loading={loading}
          page={page}
          pageSize={15}
          total={total}
          onPageChange={setPage}
          onRowClick={openEnrolmentDrawer}
          mobileRender={(e) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[14.5px] text-[#171717] truncate">
                    {e.student_name || `Student #${e.student_id}`}
                  </div>
                  <div className="text-[12px] text-[#6E6C68] font-mono">
                    {e.enrollment_number}
                  </div>
                </div>
                <StatusBadge status={e.status} />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12.5px]">
                <span className="text-[#57544F] truncate">
                  {e.course_name_snapshot} · ×{e.quantity}
                </span>
                <span className="font-semibold text-[#171717] tabular-nums shrink-0">
                  {formatINR(e.total_price)}
                </span>
              </div>
            </div>
          )}
          columns={[
            {
              key: "num",
              header: "Enrolment #",
              render: (e) => (
                <span className="font-medium text-[#171717]">
                  {e.enrollment_number}
                </span>
              ),
            },
            {
              key: "student",
              header: "Learner",
              render: (e) => e.student_name || `Student #${e.student_id}`,
            },
            {
              key: "course",
              header: "Package Snapshot",
              render: (e) => (
                <div>
                  <div className="font-medium text-[#171717]">
                    {e.course_name_snapshot}
                  </div>
                  <div className="text-[12.5px] text-[#73706B]">
                    Qty {e.quantity} • Unit {formatINR(e.unit_price_snapshot)}
                  </div>
                </div>
              ),
            },
            {
              key: "total",
              header: "Total Fee",
              render: (e) => (
                <span className="font-medium tabular-nums">
                  {formatINR(e.total_price)}
                </span>
              ),
            },
            {
              key: "created",
              header: "Created",
              render: (e) => formatDateTimeIST(e.created_at),
            },
            {
              key: "status",
              header: "Status",
              render: (e) => <StatusBadge status={e.status} />,
            },
          ]}
        />
      )}

      {tab === "catalogue" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {courses.map((course) => (
            <div
              key={course.id}
              className="group rounded-lg border border-[#EAE8E4] p-5 bg-white hover:border-[#C5C0B8] hover:shadow-xs hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between"
            >
              <div>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-mono tracking-[0.04em] uppercase text-[#8A8884]">
                      {course.code}
                    </div>
                    <h3 className="text-[16.5px] md:text-[17px] font-semibold tracking-[-0.015em] text-[#171717] mt-1 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#D94E34] shrink-0 group-hover:scale-110 transition-transform duration-200" />
                      <span>{course.name}</span>
                    </h3>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <div className="text-[20px] md:text-[22px] font-semibold tracking-[-0.025em] leading-tight text-[#171717] tabular-nums">
                      {formatINR(course.price)}
                    </div>
                    <div className="text-[12px] text-[#8A8884] mt-0.5">
                      {humanizeEnum(course.pricing_model)}
                    </div>
                    {Number(course.included_govt_fee_amount) > 0 && (
                      <div className="text-[11px] text-[#1D4ED8] font-medium mt-0.5">
                        Incl. {formatINR(course.included_govt_fee_amount)} Govt RTO Fee
                      </div>
                    )}
                  </div>
                </div>
                {course.description && (
                  <p className="text-[13px] text-[#6E6C68] mt-2.5 leading-relaxed">
                    {course.description}
                  </p>
                )}

                <div className="mt-4 border-t border-[#F0EDE8] pt-3 space-y-2">
                  {course.components.map((comp) => (
                    <div
                      key={comp.id}
                      className="flex items-center justify-between text-[13px] text-[#57544F]"
                    >
                      <span>{comp.label}</span>
                      <span className="text-[#8A8884] tabular-nums">
                        ×{comp.quantity}
                        {comp.duration_minutes
                          ? ` (${comp.duration_minutes}m)`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-[#F0EDE8] flex flex-wrap justify-between items-center gap-2">
                <StatusBadge
                  status={course.is_active ? "active" : "inactive"}
                />
                <div className="flex items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => openEditCourse(course)}
                      className={btnSecondary + " !px-3 !text-[13px]"}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  )}
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewCourseId(course.id);
                        setEnrolOpen(true);
                      }}
                      className={btnSecondary + " !px-3 !text-[13px]"}
                    >
                      Enrol Learner
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "offers" && (
        <div className="space-y-4">
          <div className="rounded-md border border-[#EAE8E4] border-l-[3px] border-l-[#2563EB] bg-white p-3.5 text-xs text-[#57544F] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>
              Post-licence course recommendations generated automatically upon passing the RTO driving test. Learners must explicitly consent before an enrolment is created.
            </span>
          </div>
          <DataTable
            rows={offers}
            keyField={(o) => o.id}
            emptyTitle="No next-course offers yet"
            emptySubtitle="Offers appear automatically when a learner passes their final RTO driving test."
            mobileRender={(o) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] truncate">
                      {o.student_name || `Student #${o.student_id}`}
                    </div>
                    <div className="text-[12.5px] text-[#57544F] truncate">
                      {o.recommended_course_name || `Course #${o.recommended_course_id}`}
                      {o.recommended_course_price
                        ? ` · ${formatINR(o.recommended_course_price)}`
                        : ""}
                    </div>
                  </div>
                  <StatusBadge status={o.status} />
                </div>
                {o.staff_follow_up_notes && (
                  <div className="text-[12px] text-[#6E6C68]">
                    {o.staff_follow_up_notes}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-[#F0EDE8]">
                  {o.status === "offered" && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setOfferErr(null);
                          setOfferNotes("");
                          setOfferConsentEnrol(false);
                          setOfferModal({ mode: "accept", offer: o });
                        }}
                        className={btnPrimary + " !h-8 !px-3 !text-[12px]"}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeclineOffer(o)}
                        className={btnSecondary + " !h-8 !px-3 !text-[12px]"}
                      >
                        Decline
                      </button>
                    </>
                  )}
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => {
                        setOfferErr(null);
                        setOfferNotes(o.staff_follow_up_notes || "");
                        setOfferModal({ mode: "follow_up", offer: o });
                      }}
                      className={btnSecondary + " !h-8 !px-3 !text-[12px]"}
                    >
                      Follow Up
                    </button>
                  )}
                  {isStaff && o.status === "accepted" && !o.converted_enrollment_id && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewStudentId(o.student_id);
                        setNewCourseId(o.recommended_course_id);
                        setEnrolOpen(true);
                      }}
                      className={btnPrimary + " !h-8 !px-3 !text-[12px]"}
                    >
                      Create Enrolment
                    </button>
                  )}
                </div>
              </div>
            )}
            columns={[
              {
                key: "student",
                header: "Learner",
                render: (o) => o.student_name || `Student #${o.student_id}`,
              },
              {
                key: "course",
                header: "Recommended Course",
                render: (o) => (
                  <div>
                    <div className="font-medium text-[#171717]">
                      {o.recommended_course_name || `Course #${o.recommended_course_id}`}
                    </div>
                    <div className="text-[12px] text-[#73706B]">
                      {o.recommended_course_price
                        ? formatINR(o.recommended_course_price)
                        : ""}
                      {o.offer_message ? ` • ${o.offer_message}` : ""}
                    </div>
                  </div>
                ),
              },
              {
                key: "notes",
                header: "Follow-Up / Status Notes",
                render: (o) => (
                  <div className="text-xs text-[#57544F] max-w-xs">
                    {o.staff_follow_up_notes || (
                      <span className="text-[#8A8884]">No follow-up logged</span>
                    )}
                    {o.converted_enrollment_id && (
                      <div className="text-[#2F6B45] font-medium mt-0.5">
                        Enrolment #{o.converted_enrollment_id} created
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: "status",
                header: "Offer Status",
                render: (o) => <StatusBadge status={o.status} />,
              },
              {
                key: "actions",
                header: "",
                render: (o) => (
                  <div className="flex flex-wrap gap-1.5">
                    {o.status === "offered" && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOfferErr(null);
                            setOfferNotes("");
                            setOfferConsentEnrol(false);
                            setOfferModal({ mode: "accept", offer: o });
                          }}
                          className={btnPrimary + " !h-8 !px-2.5 !text-[12px]"}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeclineOffer(o)}
                          className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
                        >
                          Decline
                        </button>
                      </>
                    )}
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => {
                          setOfferErr(null);
                          setOfferNotes(o.staff_follow_up_notes || "");
                          setOfferModal({ mode: "follow_up", offer: o });
                        }}
                        className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
                      >
                        Follow Up
                      </button>
                    )}
                    {isStaff && o.status === "accepted" && !o.converted_enrollment_id && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewStudentId(o.student_id);
                          setNewCourseId(o.recommended_course_id);
                          setEnrolOpen(true);
                        }}
                        className={btnPrimary + " !h-8 !px-2.5 !text-[12px]"}
                      >
                        Create Enrolment
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* New Enrolment Modal */}
      <Modal
        open={enrolOpen}
        onClose={() => setEnrolOpen(false)}
        title="Create Course Enrolment"
        subtitle="Snapshots current course price & included components"
      >
        <ErrorAlert message={modalErr} />
        <form onSubmit={handleCreateEnrolment} className="space-y-3.5">
          <div>
            <label className={labelCls}>Student *</label>
            <SelectBox
              required
              value={newStudentId}
              onChange={(e) => setNewStudentId(Number(e.target.value))}
              className={inputCls}
            >
              <option value="">Select learner...</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.phone})
                </option>
              ))}
            </SelectBox>
          </div>
          <div>
            <label className={labelCls}>Course *</label>
            <SelectBox
              required
              value={newCourseId}
              onChange={(e) => setNewCourseId(Number(e.target.value))}
              className={inputCls}
            >
              <option value="">Select course...</option>
              {courses
                .filter((c) => c.is_active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {formatINR(c.price)}
                  </option>
                ))}
            </SelectBox>
          </div>
          <div>
            <label className={labelCls}>Quantity</label>
            <input
              type="number"
              min={1}
              max={100}
              value={newQty}
              onChange={(e) => setNewQty(Number(e.target.value))}
              className={inputCls}
            />
          </div>
          {(() => {
            const c = courses.find((cr) => cr.id === Number(newCourseId));
            const st = students.find((s) => s.id === Number(newStudentId));
            if (!c || (c.code !== "REFRESHER" && c.pricing_model !== "per_lesson")) return null;
            const hasLic = st && (st.has_learner_license || st.licence_status !== "none");
            return (
              <div className="rounded-[6px] border border-[#E6B84D] bg-[#FFFBEB] px-3 py-2 text-xs text-[#784A0A]">
                {hasLic
                  ? `Refresher eligibility verified: learner has licence status "${humanizeEnum(st!.licence_status)}".`
                  : "Refresher course is designed for existing licence holders. Please confirm learner holds a valid driving licence before road lessons."}
              </div>
            );
          })()}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEnrolOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Create Enrolment
            </button>
          </div>
        </form>
      </Modal>

      {/* Enrolment Credit & Lifecycle Drawer */}
      <Drawer
        open={Boolean(selectedEnr)}
        onClose={() => setSelectedEnr(null)}
        title={selectedEnr?.enrollment_number || "Enrolment"}
        subtitle={
          selectedEnr
            ? `${selectedEnr.student_name || `Student #${selectedEnr.student_id}`} • ${selectedEnr.course_name_snapshot}`
            : ""
        }
      >
        {selectedEnr && (
          <div className="space-y-5">
            <ErrorAlert message={drawerErr} />

            <div className="border border-[#EAE8E4] rounded-md p-3.5 bg-[#FAF9F7] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="text-[#8A8884]">Status: </span>
                <StatusBadge status={selectedEnr.status} />
                <span className="ml-3 font-medium tabular-nums">
                  {formatINR(selectedEnr.total_price)}
                </span>
              </div>
              {isStaff && selectedEnr.status === "pending_payment" && (
                <button
                  type="button"
                  onClick={handleGenerateInvoice}
                  className={btnPrimary}
                >
                  Generate GST Invoice
                </button>
              )}
              {isStaff && selectedEnr.status === "active" && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleComplete}
                    className={btnSecondary}
                  >
                    Mark Completed
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelEnrolment}
                    className={btnDanger}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {isAdmin && selectedEnr.status === "pending_payment" && (
              <div className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-[#171717]">
                  Activation Controls (Payment-Gated by Default)
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleActivate(false)}
                    className={btnSecondary}
                  >
                    Activate (Verify ≥50% Paid)
                  </button>
                </div>
                <div className="border-t border-[#F0EDE8] pt-2.5 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Admin override reason (e.g. corporate billing)..."
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={!overrideReason.trim()}
                    onClick={() => handleActivate(true)}
                    className={btnSecondary + " shrink-0"}
                  >
                    Admin Override
                  </button>
                </div>
              </div>
            )}

            {/* Credit Balances */}
            <div>
              <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#171717] mb-2">
                Included Service Credits
              </h4>
              <DataTable
                rows={credits}
                keyField={(c) => c.component_id}
                mobileRender={(c) => (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#171717]">{c.label}</span>
                      <span className="text-[12.5px] font-semibold text-[#157347] tabular-nums">
                        {c.available_to_book} bookable
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11.5px] text-[#73706B] tabular-nums">
                      <span>Granted: {c.total_granted}</span>
                      <span>Used: {c.total_used}</span>
                      <span>Reserved: {c.reserved_for_upcoming}</span>
                    </div>
                  </div>
                )}
                columns={[
                  {
                    key: "label",
                    header: "Component",
                    render: (c) => (
                      <div>
                        <div className="font-medium text-[#171717]">
                          {c.label}
                        </div>
                        <div className="text-[12px] text-[#73706B]">
                          {c.duration_minutes ? `${c.duration_minutes}m` : ""}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "granted",
                    header: "Granted",
                    render: (c) => c.total_granted,
                  },
                  {
                    key: "used",
                    header: "Used",
                    render: (c) => c.total_used,
                  },
                  {
                    key: "res",
                    header: "Reserved",
                    render: (c) => c.reserved_for_upcoming,
                  },
                  {
                    key: "avail",
                    header: "Bookable",
                    render: (c) => (
                      <span className="font-semibold text-[#171717] tabular-nums">
                        {c.available_to_book}
                      </span>
                    ),
                  },
                ]}
              />
            </div>

            {/* Extra Lesson Purchase */}
            {isStaff && ["active", "completed"].includes(selectedEnr.status) && (
              <form
                onSubmit={handlePurchaseExtra}
                className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5"
              >
                <div className="text-xs font-semibold text-[#171717]">
                  Purchase Extra Lessons ({formatINR(schoolConfig?.extra_lesson_price ?? "450")}/lesson + GST)
                  {selectedEnr.status === "completed" ? " — Post-Completion Add-on" : ""}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={extraQty}
                    onChange={(e) => setExtraQty(Number(e.target.value))}
                    className="h-11 md:h-9 w-24 rounded-[6px] border border-[#E2DFDA] bg-white px-3 text-xs text-[#171717]"
                  />
                  <button type="submit" className={btnPrimary + " flex-1 sm:flex-none"}>
                    Create Purchase & Invoice
                  </button>
                </div>
                {extraPurchases.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {extraPurchases.map((ex) => (
                      <div
                        key={ex.id}
                        className="flex justify-between text-xs text-[#8A8884]"
                      >
                        <span>
                          Purchase #{ex.id}: {ex.quantity} lessons (
                          {formatINR(ex.total_price)})
                        </span>
                        <StatusBadge status={ex.status} />
                      </div>
                    ))}
                  </div>
                )}
              </form>
            )}

            {/* Admin Credit Adjustment */}
            {isAdmin && (
              <form
                onSubmit={handleCreditAdjust}
                className="border border-[#EAE8E4] rounded-md p-3.5 space-y-2.5"
              >
                <div className="text-xs font-semibold text-[#171717]">
                  Manual Credit Adjustment (Audited)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={adjCompId}
                    onChange={(e) => setAdjCompId(Number(e.target.value))}
                    className={inputCls}
                  >
                    {credits.map((c) => (
                      <option key={c.component_id} value={c.component_id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={adjDelta}
                    onChange={(e) => setAdjDelta(Number(e.target.value))}
                    className={inputCls}
                  />
                  <input
                    type="text"
                    required
                    value={adjNotes}
                    onChange={(e) => setAdjNotes(e.target.value)}
                    placeholder="Reason..."
                    className={inputCls}
                  />
                </div>
                <button type="submit" className={btnSecondary}>
                  Apply Credit Adjustment
                </button>
              </form>
            )}

            {/* Ledger Audit Trail */}
            <div>
              <h4 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#171717] mb-2">
                Credit Ledger History
              </h4>
              <div className="space-y-1.5">
                {ledger.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between text-[13px] border border-[#F0EDE8] rounded px-3 py-2"
                  >
                    <div>
                      <span className="font-medium text-[#171717]">
                        {humanizeEnum(item.reason)}
                      </span>
                      {item.notes && (
                        <span className="text-[#8A8884]"> — {item.notes}</span>
                      )}
                      <div className="text-[12px] text-[#73706B]">
                        {formatDateTimeIST(item.created_at)}
                      </div>
                    </div>
                    <span
                      className={`font-semibold tabular-nums ${
                        item.delta > 0 ? "text-[#2F6B45]" : "text-[#B5503A]"
                      }`}
                    >
                      {item.delta > 0 ? `+${item.delta}` : item.delta}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Edit Course & Fee Split Modal (Admin) */}
      <Modal
        open={Boolean(editCourse)}
        onClose={() => setEditCourse(null)}
        title={`Edit Course${editCourse ? `: ${editCourse.name}` : ""}`}
        subtitle="Changes apply to future enrolments only; past enrolment snapshots remain immutable"
        maxWidth="max-w-2xl"
      >
        <ErrorAlert message={cEditErr} />
        {editCourse && (
          <div className="space-y-5">
            <form onSubmit={handleSaveCourseEdit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Course Name *</label>
                  <input
                    type="text"
                    required
                    value={cEditForm.name}
                    onChange={(e) =>
                      setCEditForm({ ...cEditForm, name: e.target.value })
                    }
                    className={inputCls}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cEditForm.is_active}
                      onChange={(e) =>
                        setCEditForm({
                          ...cEditForm,
                          is_active: e.target.checked,
                        })
                      }
                    />
                    Active in catalogue
                  </label>
                </div>
                <div>
                  <label className={labelCls}>Course Fee (INR) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={cEditForm.price}
                    onChange={(e) =>
                      setCEditForm({ ...cEditForm, price: e.target.value })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    Included Govt / RTO Fee Allocation (INR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cEditForm.included_govt_fee_amount}
                    onChange={(e) =>
                      setCEditForm({
                        ...cEditForm,
                        included_govt_fee_amount: e.target.value,
                      })
                    }
                    className={inputCls}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Description</label>
                <textarea
                  rows={2}
                  value={cEditForm.description}
                  onChange={(e) =>
                    setCEditForm({ ...cEditForm, description: e.target.value })
                  }
                  className={inputCls}
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" className={btnPrimary}>
                  Save Course Pricing & Details
                </button>
              </div>
            </form>

            <div className="border-t border-[#EAE8E4] pt-4 space-y-3">
              <div className="text-xs font-semibold text-[#171717]">
                Included Course Components ({editCourse.components.length})
              </div>
              <div className="space-y-1.5">
                {editCourse.components.map((comp) => (
                  <div
                    key={comp.id}
                    className="flex items-center justify-between border border-[#EAE8E4] rounded px-3 py-2 text-xs bg-[#FAF9F7]"
                  >
                    <div>
                      <span className="font-medium text-[#171717]">
                        {comp.label}
                      </span>{" "}
                      <span className="text-[#8A8884]">
                        ({humanizeEnum(comp.component_type)} • ×{comp.quantity}
                        {comp.duration_minutes ? ` • ${comp.duration_minutes}m` : ""}
                        {comp.vehicle_type ? ` • ${humanizeEnum(comp.vehicle_type)}` : ""})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleQuickEditComponent(comp)}
                        className={btnSecondary + " !h-7 !px-2 !text-[11px]"}
                      >
                        Qty
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteComponent(comp.id)}
                        className={btnDanger + " !h-7 !px-2 !text-[11px]"}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddCourseComponent}
                className="border border-[#EAE8E4] rounded p-3 space-y-2.5 bg-white"
              >
                <div className="text-xs font-semibold text-[#171717]">
                  Add Component
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={compForm.component_type}
                    onChange={(e) =>
                      setCompForm({
                        ...compForm,
                        component_type: e.target.value as CourseComponentType,
                      })
                    }
                    className={inputCls}
                  >
                    <option value="driving_lesson">Driving Lesson</option>
                    <option value="simulator_session">Simulator Session</option>
                    <option value="road_signs_class">Road Signs Class</option>
                    <option value="theory_access">Theory Class</option>
                    <option value="pickup_service">Pickup Service</option>
                    <option value="licence_assistance">Licence Assistance</option>
                    <option value="rto_test_booking">RTO Test Booking</option>
                    <option value="test_day_vehicle">Test Day Vehicle</option>
                  </select>
                  <input
                    type="text"
                    required
                    minLength={2}
                    placeholder="Label (e.g. Simulator Practice)"
                    value={compForm.label}
                    onChange={(e) =>
                      setCompForm({ ...compForm, label: e.target.value })
                    }
                    className={inputCls}
                  />
                  <input
                    type="number"
                    min={1}
                    required
                    value={compForm.quantity}
                    onChange={(e) =>
                      setCompForm({
                        ...compForm,
                        quantity: Number(e.target.value),
                      })
                    }
                    placeholder="Qty"
                    className={inputCls}
                  />
                  <input
                    type="number"
                    min={15}
                    value={compForm.duration_minutes}
                    onChange={(e) =>
                      setCompForm({
                        ...compForm,
                        duration_minutes: Number(e.target.value),
                      })
                    }
                    placeholder="Minutes"
                    className={inputCls}
                  />
                </div>
                <button type="submit" className={btnSecondary}>
                  <Plus className="w-3.5 h-3.5" /> Add Component
                </button>
              </form>
            </div>
          </div>
        )}
      </Modal>

      {/* Offer Accept / Follow-Up Modal */}
      <Modal
        open={Boolean(offerModal)}
        onClose={() => setOfferModal(null)}
        title={
          offerModal?.mode === "accept"
            ? "Accept Recommended Next Course"
            : "Update Offer Follow-Up Notes"
        }
        subtitle={
          offerModal
            ? `${offerModal.offer.recommended_course_name || "Recommended Course"}`
            : undefined
        }
      >
        <ErrorAlert message={offerErr} />
        <form onSubmit={handleOfferModalSubmit} className="space-y-3">
          {offerModal?.mode === "accept" && (
            <label className="flex items-start gap-2.5 p-3 rounded border border-[#EAE8E4] bg-[#FAF9F7] text-xs text-[#44423E] cursor-pointer">
              <input
                type="checkbox"
                checked={offerConsentEnrol}
                onChange={(e) => setOfferConsentEnrol(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong>Explicit Consent:</strong> Also create a pending-payment course enrolment for{" "}
                {offerModal.offer.recommended_course_name} now (uncheck to accept offer interest only without creating an invoice yet).
              </span>
            </label>
          )}
          <div>
            <label className={labelCls}>
              {offerModal?.mode === "accept"
                ? "Notes (optional)"
                : "Staff Follow-Up Notes *"}
            </label>
            <textarea
              rows={3}
              required={offerModal?.mode === "follow_up"}
              value={offerNotes}
              onChange={(e) => setOfferNotes(e.target.value)}
              placeholder="Record learner interest, preferred batch timing, or callback summary..."
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOfferModal(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              {offerModal?.mode === "accept" ? "Confirm Response" : "Save Notes"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
