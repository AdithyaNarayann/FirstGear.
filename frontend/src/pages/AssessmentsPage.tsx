import { useEffect, useState } from "react";
import { Award, CheckCircle2, ClipboardCheck, Plus, XCircle } from "lucide-react";
import { assessmentsApi, studentsApi } from "../api/services";
import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { PageHeader } from "../components/ui/PageHeader";
import { Tabs } from "../components/ui/Tabs";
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
} from "../components/ui/FormControls";
import { formatDateTimeIST, humanizeEnum } from "../utils/format";
import type {
  AttemptResult,
  AttemptStart,
  QuestionCategory,
  ReadinessAssessment,
  Student,
} from "../types/api";

interface AdminQuestion {
  id: number;
  category_id: number;
  prompt: string;
  options: { key: string; text: string }[];
  correct_option: string;
  explanation: string | null;
  difficulty: "easy" | "medium" | "hard";
  is_active: boolean;
}

export function AssessmentsPage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const isAdmin = user?.role === "admin";
  const isStaff = user?.role === "admin" || user?.role === "receptionist";
  const [tab, setTab] = useState("practice");

  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [categories, setCategories] = useState<QuestionCategory[]>([]);
  const [readiness, setReadiness] = useState<ReadinessAssessment | null>(null);
  const [attempts, setAttempts] = useState<AttemptResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active test attempt state
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("");
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [startingTest, setStartingTest] = useState(false);
  const [activeAttempt, setActiveAttempt] = useState<AttemptStart | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, string>>({});
  const [submittingAttempt, setSubmittingAttempt] = useState(false);
  const [latestResult, setLatestResult] = useState<AttemptResult | null>(null);

  // Admin question bank state
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [qModalOpen, setQModalOpen] = useState(false);
  const [qForm, setQForm] = useState({
    category_id: "",
    prompt: "",
    optA: "",
    optB: "",
    optC: "",
    optD: "",
    correct_option: "A",
    explanation: "",
    difficulty: "medium",
  });
  const [qSaving, setQSaving] = useState(false);
  const [qError, setQError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      assessmentsApi.listCategories(),
      studentsApi.list({ page_size: 100 }),
    ])
      .then(([cats, studs]) => {
        if (!active) return;
        setCategories(cats);
        setStudents(studs.items);
        if (cats.length > 0) {
          setQForm((f) => ({ ...f, category_id: String(cats[0].id) }));
        }
        if (studs.items.length > 0) {
          setSelectedStudentId(studs.items[0].id);
        } else {
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.detail : "Failed to load assessments");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadStudentAssessmentData = async (studentId: number) => {
    setLoading(true);
    setError(null);
    try {
      const [rd, atts] = await Promise.all([
        assessmentsApi.getReadiness(studentId),
        assessmentsApi.listStudentAttempts(studentId),
      ]);
      setReadiness(rd);
      setAttempts(atts);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : "Failed to load student assessments"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedStudentId) {
      void loadStudentAssessmentData(selectedStudentId);
    }
  }, [selectedStudentId]);

  const loadAdminQuestions = async () => {
    if (!isAdmin) return;
    try {
      const res = await assessmentsApi.listQuestionsAdmin();
      setQuestions(res as unknown as AdminQuestion[]);
    } catch (err) {
      notify(
        err instanceof ApiError ? err.detail : "Failed to load question bank",
        "error"
      );
    }
  };

  useEffect(() => {
    if (tab === "bank" && isAdmin) {
      void loadAdminQuestions();
    }
  }, [tab, isAdmin]);

  const handleStartTest = async () => {
    if (!selectedStudentId) {
      notify("Select a student first", "error");
      return;
    }
    setStartingTest(true);
    setLatestResult(null);
    try {
      const started = await assessmentsApi.startAttempt({
        student_id: isStaff ? selectedStudentId : undefined,
        category_id: selectedCategoryId ? Number(selectedCategoryId) : undefined,
        question_count: questionCount,
      });
      setActiveAttempt(started);
      setSelectedAnswers({});
    } catch (err) {
      notify(
        err instanceof ApiError ? err.detail : "Could not start practice test",
        "error"
      );
    } finally {
      setStartingTest(false);
    }
  };

  const handleSubmitAttempt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAttempt || !selectedStudentId) return;
    setSubmittingAttempt(true);
    try {
      const answers = activeAttempt.questions.map((q) => ({
        question_id: q.id,
        selected_option: selectedAnswers[q.id] || "",
      })).filter((a) => a.selected_option !== "");

      const res = await assessmentsApi.submitAttempt(activeAttempt.attempt_id, answers);
      setLatestResult(res);
      setActiveAttempt(null);
      notify(
        res.passed
          ? `Passed with ${res.score_percentage}%!`
          : `Submitted: scored ${res.score_percentage}%`,
        res.passed ? "success" : "info"
      );
      await loadStudentAssessmentData(selectedStudentId);
    } catch (err) {
      notify(
        err instanceof ApiError ? err.detail : "Failed to submit practice test",
        "error"
      );
    } finally {
      setSubmittingAttempt(false);
    }
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setQSaving(true);
    setQError(null);
    try {
      const options = [
        { key: "A", text: qForm.optA },
        { key: "B", text: qForm.optB },
        ...(qForm.optC.trim() ? [{ key: "C", text: qForm.optC }] : []),
        ...(qForm.optD.trim() ? [{ key: "D", text: qForm.optD }] : []),
      ];
      await assessmentsApi.createQuestion({
        category_id: Number(qForm.category_id),
        prompt: qForm.prompt,
        options,
        correct_option: qForm.correct_option,
        explanation: qForm.explanation || null,
        difficulty: qForm.difficulty,
      });
      notify("Question added to bank", "success");
      setQModalOpen(false);
      setQForm((f) => ({
        ...f,
        prompt: "",
        optA: "",
        optB: "",
        optC: "",
        optD: "",
        explanation: "",
      }));
      await loadAdminQuestions();
    } catch (err) {
      setQError(err instanceof ApiError ? err.detail : "Failed to save question");
    } finally {
      setQSaving(false);
    }
  };

  const attemptCols: Column<AttemptResult>[] = [
    {
      key: "id",
      header: "Attempt",
      render: (r) => <span className="font-mono font-medium">#{r.attempt_id}</span>,
    },
    {
      key: "score",
      header: "Score",
      render: (r) =>
        r.status === "submitted" ? (
          <span className="tabular-nums font-medium">
            {r.score_count}/{r.total_questions} ({r.score_percentage}%)
          </span>
        ) : (
          <span className="text-[#8A8884]">In progress</span>
        ),
    },
    {
      key: "passed",
      header: "Outcome",
      render: (r) =>
        r.status !== "submitted" ? (
          <StatusBadge status="in_progress" />
        ) : r.passed ? (
          <StatusBadge status="passed" />
        ) : (
          <StatusBadge status="failed" />
        ),
    },
    {
      key: "date",
      header: "Submitted At",
      render: (r) => (
        <span className="text-xs text-[#8A8884]">
          {formatDateTimeIST(r.submitted_at || r.started_at)}
        </span>
      ),
    },
    {
      key: "action",
      header: "",
      className: "text-right",
      render: (r) =>
        r.status === "submitted" ? (
          <button
            type="button"
            onClick={() => setLatestResult(r)}
            className="text-xs font-medium text-[#B5503A] hover:underline"
          >
            Inspect Answers
          </button>
        ) : null,
    },
  ];

  const questionCols: Column<AdminQuestion>[] = [
    {
      key: "id",
      header: "ID",
      render: (q) => <span className="font-mono text-xs">#{q.id}</span>,
    },
    {
      key: "prompt",
      header: "Question",
      render: (q) => (
        <div className="max-w-lg">
          <div className="font-medium text-[#171717]">{q.prompt}</div>
          <div className="text-xs text-[#8A8884] mt-0.5">
            Correct: <strong className="text-[#2F6B45]">{q.correct_option}</strong>{" "}
            {q.explanation ? `· ${q.explanation}` : ""}
          </div>
        </div>
      ),
    },
    {
      key: "cat",
      header: "Category",
      render: (q) => {
        const cat = categories.find((c) => c.id === q.category_id);
        return <span className="text-xs">{cat?.name || q.category_id}</span>;
      },
    },
    {
      key: "diff",
      header: "Difficulty",
      render: (q) => <span className="text-xs">{humanizeEnum(q.difficulty)}</span>,
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumbs={["Assessments", "Theory & Practice Tests"]}
        title="Road Signs & Traffic Theory"
        subtitle="Practice tests randomize questions without exposing answers prior to submission."
        actions={
          <div className="flex items-center gap-2">
            {isStaff && students.length > 0 && (
              <select
                value={selectedStudentId ?? ""}
                onChange={(e) => {
                  setActiveAttempt(null);
                  setLatestResult(null);
                  setSelectedStudentId(Number(e.target.value));
                }}
                className="h-10 px-3.5 text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.phone})
                  </option>
                ))}
              </select>
            )}
            {isAdmin && tab === "bank" && (
              <button
                type="button"
                onClick={() => setQModalOpen(true)}
                className={btnPrimary}
              >
                <Plus className="w-4 h-4" /> Add Question
              </button>
            )}
          </div>
        }
      />

      {isAdmin && (
        <Tabs
          tabs={[
            { id: "practice", label: "Practice Tests & Readiness" },
            { id: "bank", label: "Question Bank (Admin)", count: questions.length || undefined },
          ]}
          activeTab={tab}
          onChange={setTab}
        />
      )}

      {error && (
        <div className="mb-4">
          <ErrorAlert message={error} />
        </div>
      )}

      {tab === "practice" && (
        <>
          {readiness && (
            <KpiStrip
              items={[
                {
                  label: "Theory Attempts",
                  value: readiness.theory_attempts_count,
                  icon: <ClipboardCheck className="w-4 h-4" />,
                },
                {
                  label: "Best Score",
                  value: readiness.best_theory_score_percent
                    ? `${readiness.best_theory_score_percent}%`
                    : "—",
                  icon: <Award className="w-4 h-4" />,
                },
                {
                  label: "LL Test Readiness",
                  value: readiness.is_ready_for_learners_test ? "Ready" : "Not Yet",
                  hint: `${readiness.theory_passed_count} passed test(s)`,
                },
                {
                  label: "Driving Test Readiness",
                  value: readiness.is_ready_for_driving_test ? "Ready" : "In Training",
                  hint:
                    readiness.practical_average_rating !== null
                      ? `Practical avg ${readiness.practical_average_rating.toFixed(1)}/5`
                      : "Pending evaluations",
                },
              ]}
            />
          )}

          {readiness && readiness.readiness_notes.length > 0 && (
            <div className="mt-4 border border-[#EAE8E4] rounded-[6px] p-3 bg-[#FAF9F7] text-xs text-[#57544F]">
              <span className="font-semibold text-[#171717]">Readiness Notes: </span>
              {readiness.readiness_notes.join(" · ")}
            </div>
          )}

          {!activeAttempt && (
            <div className="mt-5 border border-[#EAE8E4] rounded-[6px] p-5 bg-white">
              <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                Start New Practice Assessment
              </h2>
              <p className="text-[13px] text-[#73706B] mt-1 mb-4">
                Pass threshold is 70%. Answers and explanations remain hidden until you submit.
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className={labelCls}>Category</label>
                  <select
                    value={selectedCategoryId}
                    onChange={(e) => setSelectedCategoryId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">All Categories (Mixed)</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Questions</label>
                  <select
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className={inputCls}
                  >
                    <option value={5}>5 Questions</option>
                    <option value={10}>10 Questions</option>
                    <option value={15}>15 Questions</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={startingTest || !selectedStudentId}
                  onClick={handleStartTest}
                  className={btnPrimary}
                >
                  {startingTest ? "Generating Quiz..." : "Start Practice Test"}
                </button>
              </div>
            </div>
          )}

          {activeAttempt && (
            <form
              onSubmit={handleSubmitAttempt}
              className="mt-5 border border-[#E2DFDA] rounded-[6px] p-5 bg-white space-y-5"
            >
              <div className="flex items-center justify-between border-b border-[#EAE8E4] pb-3">
                <div>
                  <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                    Active Attempt #{activeAttempt.attempt_id}
                  </h2>
                  <p className="text-[12.5px] text-[#73706B] mt-0.5">
                    {activeAttempt.total_questions} randomized questions · Pass mark{" "}
                    {activeAttempt.pass_percentage}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveAttempt(null)}
                  className={btnSecondary}
                >
                  Cancel View
                </button>
              </div>

              <div className="space-y-4">
                {activeAttempt.questions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="border border-[#EAE8E4] rounded-[6px] p-4 bg-[#FAF9F7]"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-sm font-medium text-[#171717]">
                        {idx + 1}. {q.prompt}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-[4px] bg-[#F3F1ED] text-[#57544F]">
                        {humanizeEnum(q.difficulty)}
                      </span>
                    </div>
                    <div className="space-y-2 mt-2">
                      {q.options.map((opt) => (
                        <label
                          key={opt.key}
                          className={`flex items-center gap-2.5 p-2.5 rounded-[6px] border cursor-pointer text-sm transition-all duration-150 active:scale-[0.995] ${
                            selectedAnswers[q.id] === opt.key
                              ? "border-[#1C1C1B] bg-[#FAF9F7] text-[#171717] font-medium shadow-2xs"
                              : "border-[#EAE8E4] bg-white text-[#57544F] hover:bg-[#FAF9F7] hover:border-[#C5C0B8]"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q-${q.id}`}
                            value={opt.key}
                            checked={selectedAnswers[q.id] === opt.key}
                            onChange={() =>
                              setSelectedAnswers((prev) => ({
                                ...prev,
                                [q.id]: opt.key,
                              }))
                            }
                          />
                          <span className="font-mono text-xs font-semibold">
                            {opt.key}.
                          </span>
                          <span>{opt.text}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submittingAttempt}
                  className={btnPrimary}
                >
                  {submittingAttempt ? "Grading..." : "Submit Answers & Grade"}
                </button>
              </div>
            </form>
          )}

          {latestResult && latestResult.status === "submitted" && (
            <div className="mt-5 border border-[#EAE8E4] rounded-[6px] p-5 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EAE8E4]">
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-semibold text-[#171717]">
                    Attempt #{latestResult.attempt_id} Review
                  </span>
                  <StatusBadge status={latestResult.passed ? "passed" : "failed"} />
                  <span className="text-sm font-medium text-[#171717] tabular-nums">
                    {latestResult.score_count}/{latestResult.total_questions} (
                    {latestResult.score_percentage}%)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLatestResult(null)}
                  className="text-xs text-[#8A8884] hover:text-[#171717]"
                >
                  Close Review
                </button>
              </div>
              <div className="space-y-3 mt-4">
                {latestResult.breakdown.map((b, i) => (
                  <div
                    key={b.question_id}
                    className={`border rounded-[6px] p-3.5 text-sm ${
                      b.is_correct
                        ? "border-[#E4E1DB] bg-[#FAF9F7]"
                        : "border-[#DFD2CE] bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium text-[#171717]">
                        {i + 1}. {b.prompt}
                      </div>
                      {b.is_correct ? (
                        <CheckCircle2 className="w-4 h-4 text-[#44423E] shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#9E3F2B] shrink-0" />
                      )}
                    </div>
                    <div className="text-xs mt-1.5 text-[#57544F] flex flex-wrap gap-4">
                      <span>
                        Your Answer:{" "}
                        <strong>{b.selected_option || "Skipped"}</strong>
                      </span>
                      <span>
                        Correct Answer: <strong>{b.correct_option}</strong>
                      </span>
                    </div>
                    {b.explanation && (
                      <div className="text-xs text-[#57544F] mt-1">
                        Explanation: {b.explanation}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6">
            <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717] mb-3">
              Past Test Attempts
            </h2>
            <DataTable
              columns={attemptCols}
              rows={attempts}
              keyField={(r) => r.attempt_id}
              loading={loading}
              emptyTitle="No test attempts yet"
              emptySubtitle="Start a practice test above to assess traffic rule readiness."
            />
          </div>
        </>
      )}

      {tab === "bank" && isAdmin && (
        <DataTable
          columns={questionCols}
          rows={questions}
          keyField={(q) => q.id}
          emptyTitle="No questions found"
        />
      )}

      <Modal
        open={qModalOpen}
        onClose={() => setQModalOpen(false)}
        title="Add Road Sign / Theory Question"
      >
        <form onSubmit={handleCreateQuestion} className="space-y-3">
          {qError && <ErrorAlert message={qError} />}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Category</label>
              <select
                value={qForm.category_id}
                onChange={(e) =>
                  setQForm((f) => ({ ...f, category_id: e.target.value }))
                }
                className={inputCls}
                required
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Difficulty</label>
              <select
                value={qForm.difficulty}
                onChange={(e) =>
                  setQForm((f) => ({ ...f, difficulty: e.target.value }))
                }
                className={inputCls}
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Question Prompt</label>
            <textarea
              required
              rows={2}
              value={qForm.prompt}
              onChange={(e) => setQForm((f) => ({ ...f, prompt: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Option A *</label>
              <input
                required
                value={qForm.optA}
                onChange={(e) => setQForm((f) => ({ ...f, optA: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Option B *</label>
              <input
                required
                value={qForm.optB}
                onChange={(e) => setQForm((f) => ({ ...f, optB: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Option C</label>
              <input
                value={qForm.optC}
                onChange={(e) => setQForm((f) => ({ ...f, optC: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Option D</label>
              <input
                value={qForm.optD}
                onChange={(e) => setQForm((f) => ({ ...f, optD: e.target.value }))}
                className={inputCls}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Correct Option Key</label>
            <select
              value={qForm.correct_option}
              onChange={(e) =>
                setQForm((f) => ({ ...f, correct_option: e.target.value }))
              }
              className={inputCls}
            >
              <option value="A">A</option>
              <option value="B">B</option>
              <option value="C">C</option>
              <option value="D">D</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Explanation</label>
            <input
              value={qForm.explanation}
              onChange={(e) =>
                setQForm((f) => ({ ...f, explanation: e.target.value }))
              }
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQModalOpen(false)}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={qSaving} className={btnPrimary}>
              {qSaving ? "Saving..." : "Save Question"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
