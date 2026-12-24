import { useEffect, useState } from "react";
import { Award, CheckCircle2, Star } from "lucide-react";
import { Link } from "react-router-dom";
import { lessonsApi, studentsApi } from "../api/services";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { KpiStrip } from "../components/ui/KpiStrip";
import { DataTable, type Column } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Modal } from "../components/ui/Modal";
import {
  btnPrimary,
  btnSecondary,
  ErrorAlert,
  inputCls,
  labelCls,
  SelectBox,
} from "../components/ui/FormControls";
import { formatDateTimeIST } from "../utils/format";
import type {
  CourseReview,
  Student,
  StudentProgressReport,
} from "../types/api";

export function ProgressPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [report, setReport] = useState<StudentProgressReport | null>(null);
  const [reviews, setReviews] = useState<CourseReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeReview, setActiveReview] = useState<CourseReview | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  const isParent = user?.role === "parent";
  const isStudent = user?.role === "student";
  const isInstructor = user?.role === "instructor";

  useEffect(() => {
    let active = true;
    setLoading(true);
    studentsApi
      .list({ page_size: 100 })
      .then((res) => {
        if (!active) return;
        setStudents(res.items);
        if (res.items.length > 0) {
          setSelectedStudentId(res.items[0].id);
        } else {
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.detail : "Failed to load learner profiles"
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadStudentProgress = async (studentId: number) => {
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      const progressRes = await lessonsApi.studentProgress(studentId);
      setReport(progressRes);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 403) {
          setError(
            "You do not have guardian permission (can_view_progress) to view this learner's progress report. Contact school reception to update guardian permissions."
          );
        } else {
          setError(err.detail);
        }
      } else {
        setError("Failed to load progress report");
      }
    }

    if (!isParent && !isInstructor) {
      try {
        const rev = await lessonsApi.listReviews(studentId);
        setReviews(rev);
      } catch {
        setReviews([]);
      }
    } else {
      setReviews([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (selectedStudentId) {
      void loadStudentProgress(selectedStudentId);
    }
  }, [selectedStudentId]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReview || !selectedStudentId) return;
    setSubmittingReview(true);
    try {
      await lessonsApi.submitReview(
        activeReview.id,
        reviewRating,
        reviewComment.trim() || undefined
      );
      notify("Thank you! Course review submitted.", "success");
      setActiveReview(null);
      setReviewComment("");
      await loadStudentProgress(selectedStudentId);
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : "Failed to submit review", "error");
    } finally {
      setSubmittingReview(false);
    }
  };

  type SkillRow = StudentProgressReport["skill_summary"][number];
  const skillCols: Column<SkillRow>[] = [
    {
      key: "skill",
      header: "Driving Skill",
      render: (r) => (
        <div>
          <div className="font-medium text-[#171717]">{r.skill_name}</div>
          <div className="text-xs text-[#8A8884] font-mono">{r.skill_code}</div>
        </div>
      ),
    },
    {
      key: "attempts",
      header: "Evaluations",
      render: (r) => <span className="tabular-nums">{r.attempts}</span>,
    },
    {
      key: "latest",
      header: "Latest Rating",
      render: (r) => (
        <span className="tabular-nums font-medium">{r.latest_rating} / 5</span>
      ),
    },
    {
      key: "trend",
      header: "Progression",
      render: (r) => {
        const delta =
          r.improvement_delta !== undefined
            ? r.improvement_delta
            : r.first_rating !== undefined
            ? r.latest_rating - r.first_rating
            : 0;
        const first = r.first_rating ?? r.latest_rating;
        return (
          <span className="tabular-nums text-xs">
            {first}/5 → {r.latest_rating}/5{" "}
            {delta > 0 ? (
              <strong className="text-[#2F6B45]">(+{delta})</strong>
            ) : delta < 0 ? (
              <strong className="text-[#9E3F2B]">({delta})</strong>
            ) : (
              <span className="text-[#8A8884]">(steady)</span>
            )}
          </span>
        );
      },
    },
    {
      key: "average",
      header: "Average",
      render: (r) => (
        <span className="tabular-nums">{r.average_rating.toFixed(1)} / 5</span>
      ),
    },
    {
      key: "status",
      header: "Focus Area",
      render: (r) =>
        r.weak_area_flagged ? (
          <StatusBadge status="pending" label="Needs Practice" />
        ) : (
          <StatusBadge status="verified" label="On Track" />
        ),
    },
  ];

  const selectedStudent = students.find((s) => s.id === selectedStudentId) || null;

  return (
    <div>
      <PageHeader
        breadcrumbs={[isParent ? "Parent Portal" : "Learning", "Progress & Feedback"]}
        title={isParent ? "Linked Learner Progress" : "Driving Progress & Skills"}
        subtitle="Track practical skill ratings, instructor feedback, weak areas, and post-course reviews."
        actions={
          students.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {students.length > 1 && (
                <SelectBox
                  value={selectedStudentId ?? ""}
                  onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                  className="h-11 md:h-9 w-full sm:w-auto sm:min-w-[220px] sm:max-w-[300px] max-w-full px-3 text-[15px] md:text-xs font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.phone})
                    </option>
                  ))}
                </SelectBox>
              )}
              {selectedStudent && (
                <Link
                  to={`/students/${selectedStudent.id}`}
                  className={btnSecondary + " w-full sm:w-auto"}
                >
                  Open Full Profile
                </Link>
              )}
            </div>
          )
        }
      />

      {students.length === 0 && !loading && (
        <div className="border border-[#EAE8E4] rounded-[6px] p-6 bg-[#FAF9F7] text-sm text-[#57544F]">
          No learner profile is currently linked to your account. Contact FirstGear reception to link your student or guardian record.
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorAlert message={error} />
        </div>
      )}

      {report && (
        <>
          <KpiStrip
            items={[
              {
                label: "Completed Evaluations",
                value: report.total_evaluations,
                icon: <CheckCircle2 className="w-4 h-4" />,
              },
              {
                label: "Average Practical Rating",
                value:
                  report.average_overall_rating !== null
                    ? `${report.average_overall_rating.toFixed(1)} / 5`
                    : "—",
                icon: <Award className="w-4 h-4" />,
              },
              {
                label: "Flagged Focus Skills",
                value: report.flagged_weak_skills.length,
                hint:
                  report.flagged_weak_skills.length > 0
                    ? report.flagged_weak_skills.join(", ")
                    : "No weak skills flagged",
              },
              {
                label: "Skills Assessed",
                value: report.skill_summary.length,
              },
            ]}
          />

          <div className="mt-6 space-y-6">
            <div>
              <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-3">
                Skill Matrix Across Instructors
              </h2>
              <DataTable
                columns={skillCols}
                rows={report.skill_summary}
                keyField={(r) => r.skill_id}
                loading={loading}
                emptyTitle="No skill ratings yet"
                emptySubtitle="Instructor evaluations will populate this matrix after your first completed lesson."
                mobileRender={(r) => {
                  const delta =
                    r.improvement_delta !== undefined
                      ? r.improvement_delta
                      : r.first_rating !== undefined
                      ? r.latest_rating - r.first_rating
                      : 0;
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium text-[#171717]">
                          {r.skill_name}
                        </div>
                        {r.weak_area_flagged ? (
                          <StatusBadge status="pending" label="Needs Practice" />
                        ) : (
                          <StatusBadge status="verified" label="On Track" />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[12px] text-[#57544F] tabular-nums pt-1 border-t border-[#F0EDE8]">
                        <span>
                          Latest: <strong className="text-[#171717]">{r.latest_rating}/5</strong>
                          {delta > 0 ? (
                            <span className="text-[#2F6B45] ml-1">(+{delta})</span>
                          ) : delta < 0 ? (
                            <span className="text-[#9E3F2B] ml-1">({delta})</span>
                          ) : null}
                        </span>
                        <span>
                          Avg {r.average_rating.toFixed(1)}/5 · {r.attempts} evals
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
            </div>

            {!isParent && reviews.length > 0 && (
              <div>
                <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-3">
                  Course Completion Reviews
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="border border-[#EAE8E4] rounded-[6px] p-4 bg-white flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4"
                    >
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm font-medium text-[#171717]">
                            Review #{rev.id}
                          </span>
                          <StatusBadge status={rev.status} />
                        </div>
                        <div className="text-xs text-[#8A8884]">
                          Requested: {formatDateTimeIST(rev.requested_at)}
                        </div>
                        {rev.status === "submitted" && (
                          <div className="mt-2 text-sm text-[#171717]">
                            <span className="font-medium">
                              Rating: {rev.rating}/5
                            </span>
                            {rev.comment && (
                              <p className="text-xs text-[#57544F] mt-1">
                                "{rev.comment}"
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      {isStudent && rev.status === "requested" && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveReview(rev);
                            setReviewRating(5);
                            setReviewComment("");
                          }}
                          className={btnPrimary}
                        >
                          <Star className="w-3.5 h-3.5" /> Submit Review
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-3">
                Chronological Lesson Feedback History
              </h2>
              {report.evaluations.length === 0 ? (
                <div className="border border-[#EAE8E4] rounded-[6px] p-6 text-sm text-[#8A8884]">
                  No lesson feedback recorded yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {report.evaluations.map((ev) => (
                    <div
                      key={ev.id}
                      className="border border-[#EAE8E4] rounded-[6px] p-4 bg-white"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#F0EDE8]">
                        <div className="text-sm font-medium text-[#171717]">
                          {ev.booking_number || `Booking #${ev.booking_id}`} — Overall Rating:{" "}
                          <span className="text-[#D94E34] tabular-nums">
                            {ev.overall_rating}/5
                          </span>
                          {ev.instructor_name && (
                            <span className="text-xs font-normal text-[#6E6C68] ml-2">
                              by {ev.instructor_name}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#8A8884]">
                          Recorded {formatDateTimeIST(ev.recorded_at)}
                        </div>
                      </div>
                      <p className="text-sm text-[#171717] mt-2">
                        {ev.summary_notes}
                      </p>
                      {(ev.weak_areas || ev.improvement_areas || ev.recommended_next_practice) && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3 pt-3 border-t border-[#F0EDE8] text-[13px]">
                          {ev.weak_areas && (
                            <div>
                              <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#C23B2B] block mb-0.5">
                                Focus Areas
                              </span>
                              <span className="text-[#57544F]">{ev.weak_areas}</span>
                            </div>
                          )}
                          {ev.improvement_areas && (
                            <div>
                              <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#B45309] block mb-0.5">
                                Improvement Notes
                              </span>
                              <span className="text-[#57544F]">
                                {ev.improvement_areas}
                              </span>
                            </div>
                          )}
                          {ev.recommended_next_practice && (
                            <div>
                              <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#1D4ED8] block mb-0.5">
                                Next Practice
                              </span>
                              <span className="text-[#57544F]">
                                {ev.recommended_next_practice}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                      {ev.skills.length > 0 && (
                        <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 pt-2.5 border-t border-[#F0EDE8] text-[12.5px]">
                          {ev.skills.map((sk) => (
                            <span
                              key={sk.id}
                              className={
                                sk.weak_area_flagged
                                  ? "text-[#C23B2B] font-medium"
                                  : "text-[#57544F]"
                              }
                            >
                              {sk.skill_name}{" "}
                              <strong className="tabular-nums text-[#171717]">
                                {sk.rating}/5
                              </strong>
                              {sk.weak_area_flagged ? " · Focus" : ""}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <Modal
        open={!!activeReview}
        onClose={() => setActiveReview(null)}
        title="Submit Course Review"
        subtitle="Share feedback on your FirstGear driving training experience."
      >
        <form onSubmit={handleReviewSubmit} className="space-y-4">
          <div>
            <label className={labelCls}>Rating (1 to 5)</label>
            <select
              value={reviewRating}
              onChange={(e) => setReviewRating(Number(e.target.value))}
              className={inputCls}
            >
              <option value={5}>5 — Excellent</option>
              <option value={4}>4 — Good</option>
              <option value={3}>3 — Satisfactory</option>
              <option value={2}>2 — Needs Improvement</option>
              <option value={1}>1 — Poor</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Comments (Optional)</label>
            <textarea
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="How were your instructor, vehicle, and scheduling experience?"
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setActiveReview(null)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingReview}
              className={btnPrimary}
            >
              {submittingReview ? "Submitting..." : "Submit Review"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
