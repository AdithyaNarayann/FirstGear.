import { useEffect, useState } from "react";
import { Award, CheckCircle2, ClipboardCheck, Edit3, Plus, XCircle } from "lucide-react";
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
  SelectBox,
} from "../components/ui/FormControls";
import { formatDateTimeIST, humanizeEnum } from "../utils/format";
import type {
  AttemptResult,
  AttemptStart,
  QuestionBankAvailability,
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
  const canViewCohort = isStaff || user?.role === "instructor";
  const canStartQuiz = isStaff || user?.role === "student";
  const [tab, setTab] = useState("practice");

  const [students, setStudents] = useState<Student[]>([]);
  const [cohortRows, setCohortRows] = useState<ReadinessAssessment[]>([]);
  const [cohortReadyOnly, setCohortReadyOnly] = useState<"all" | "ready" | "prep">("all");
  const [cohortLoading, setCohortLoading] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [categories, setCategories] = useState<QuestionCategory[]>([]);
  const [readiness, setReadiness] = useState<ReadinessAssessment | null>(null);
  const [attempts, setAttempts] = useState<AttemptResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active test attempt state
  const [availability, setAvailability] = useState<QuestionBankAvailability | null>(null);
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
  const [editingQuestion, setEditingQuestion] = useState<AdminQuestion | null>(null);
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
    is_active: true,
  });
  const [qSaving, setQSaving] = useState(false);
  const [qError, setQError] = useState<string | null>(null);

  const refreshAvailability = () => {
    assessmentsApi
      .availability()
      .then((av) => setAvailability(av))
      .catch(() => null);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      assessmentsApi.listCategories(),
      studentsApi.list({ page_size: 100 }),
      assessmentsApi.availability().catch(() => null),
    ])
      .then(([cats, studs, av]) => {
        if (!active) return;
        setCategories(cats);
        setStudents(studs.items);
        if (av) setAvailability(av);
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
      const res = await assessmentsApi.listQuestionsAdmin(undefined, false);
      setQuestions(res as unknown as AdminQuestion[]);
      refreshAvailability();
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
    if (tab === "cohort" && canViewCohort) {
      setCohortLoading(true);
      assessmentsApi
        .getReadinessCohort({
          ready_only:
            cohortReadyOnly === "ready"
              ? true
              : cohortReadyOnly === "prep"
              ? false
              : undefined,
          limit: 150,
        })
        .then(setCohortRows)
        .catch(() => {})
        .finally(() => setCohortLoading(false));
    }
  }, [tab, isAdmin, canViewCohort, cohortReadyOnly]);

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

  const openCreateQuestion = () => {
    setEditingQuestion(null);
    setQError(null);
    setQForm({
      category_id: categories[0] ? String(categories[0].id) : "",
      prompt: "",
      optA: "",
      optB: "",
      optC: "",
      optD: "",
      correct_option: "A",
      explanation: "",
      difficulty: "medium",
      is_active: true,
    });
    setQModalOpen(true);
  };

  const openEditQuestion = (q: AdminQuestion) => {
    setEditingQuestion(q);
    setQError(null);
    const byKey = new Map(q.options.map((o) => [o.key, o.text]));
    setQForm({
      category_id: String(q.category_id),
      prompt: q.prompt,
      optA: byKey.get("A") || "",
      optB: byKey.get("B") || "",
      optC: byKey.get("C") || "",
      optD: byKey.get("D") || "",
      correct_option: q.correct_option,
      explanation: q.explanation || "",
      difficulty: q.difficulty,
      is_active: q.is_active,
    });
    setQModalOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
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
      if (editingQuestion) {
        await assessmentsApi.updateQuestion(editingQuestion.id, {
          category_id: Number(qForm.category_id),
          prompt: qForm.prompt,
          options,
          correct_option: qForm.correct_option,
          explanation: qForm.explanation || null,
          difficulty: qForm.difficulty,
          is_active: qForm.is_active,
        });
        notify("Question updated in bank", "success");
      } else {
        await assessmentsApi.createQuestion({
          category_id: Number(qForm.category_id),
          prompt: qForm.prompt,
          options,
          correct_option: qForm.correct_option,
          explanation: qForm.explanation || null,
          difficulty: qForm.difficulty,
        });
        notify("Question added to bank", "success");
      }
      setQModalOpen(false);
      setEditingQuestion(null);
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
            className="fg-press text-xs font-medium text-[#D94E34] hover:underline cursor-pointer"
          >
            Inspect Answers
          </button>
        ) : null,
    },
  ];

  const eligibleQuestionCount = availability
    ? selectedCategoryId
      ? availability.by_category.find(
          (c) => String(c.category_id) === selectedCategoryId
        )?.active_count ?? 0
      : availability.total_active_questions
    : 0;

  const availableCountOptions = (() => {
    if (eligibleQuestionCount <= 0) return [];
    const presets = [5, 10, 15, 20].filter((n) => n <= eligibleQuestionCount);
    if (presets.length === 0) return [eligibleQuestionCount];
    return presets;
  })();

  useEffect(() => {
    if (availableCountOptions.length === 0) return;
    if (!availableCountOptions.includes(questionCount)) {
      setQuestionCount(availableCountOptions[availableCountOptions.length - 1]);
    }
  }, [eligibleQuestionCount]);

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
    {
      key: "status",
      header: "Status",
      render: (q) => (
        <StatusBadge status={q.is_active ? "active" : "inactive"} />
      ),
    },
    {
      key: "act",
      header: "",
      render: (q) => (
        <button
          type="button"
          onClick={() => openEditQuestion(q)}
          className={btnSecondary + " !h-8 !px-2.5 !text-[12px]"}
        >
          <Edit3 className="w-3 h-3" /> Edit
        </button>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumbs={["Assessments", "Theory & Practice Tests"]}
        title="Road Signs & Traffic Theory"
        subtitle="Practice tests randomize questions without exposing answers prior to submission."
        actions={
          (isStaff || user?.role === "instructor") &&
          students.length > 0 && (
            <SelectBox
              value={selectedStudentId ?? ""}
              onChange={(e) => {
                setActiveAttempt(null);
                setLatestResult(null);
                setSelectedStudentId(Number(e.target.value));
              }}
              className="h-11 md:h-10 w-full sm:w-auto sm:min-w-[220px] sm:max-w-[320px] max-w-full px-3.5 text-[15px] md:text-[13.5px] font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.phone})
                </option>
              ))}
            </SelectBox>
          )
        }
      />

      {(isAdmin || canViewCohort) && (
        <Tabs
          tabs={[
            {
              id: "practice",
              label: "Practice Tests & Readiness",
              mobileLabel: "Practice",
            },
            ...(canViewCohort
              ? [
                  {
                    id: "cohort",
                    label: "Real-Test Readiness Cohort",
                    mobileLabel: "Cohort",
                    count: cohortRows.length || undefined,
                  },
                ]
              : []),
            ...(isAdmin
              ? [
                  {
                    id: "bank",
                    label: "Question Bank (Admin)",
                    mobileLabel: "Question Bank",
                    count: questions.length || undefined,
                  },
                ]
              : []),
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
                  icon: <CheckCircle2 className="w-4 h-4" />,
                  hint: `${readiness.theory_passed_count} passed test(s)`,
                },
                {
                  label: "Driving Test Readiness",
                  value: readiness.is_ready_for_driving_test ? "Ready" : "In Training",
                  icon: <Award className="w-4 h-4" />,
                  hint:
                    readiness.practical_average_rating !== null
                      ? `Practical avg ${readiness.practical_average_rating.toFixed(1)}/5`
                      : "Pending evaluations",
                },
              ]}
            />
          )}

          {readiness && readiness.readiness_notes.length > 0 && (
            <div className="mt-4 border border-[#EAE8E4] rounded-[6px] p-3 bg-[#FAF9F7] text-xs text-[#57544F] leading-relaxed">
              <span className="font-semibold text-[#171717]">Readiness Notes: </span>
              {readiness.readiness_notes.join(" · ")}
            </div>
          )}

          {canStartQuiz && !activeAttempt && (
            <div className="mt-5 border border-[#EAE8E4] rounded-[6px] p-4 md:p-5 bg-white">
              <h2 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
                Start New Practice Assessment
              </h2>
              <p className="text-[13px] text-[#73706B] mt-1 mb-4">
                Configurable school practice quiz (70% pass mark; distinct from official Sarathi/RTO exam sets). Answers remain hidden until submission.
              </p>
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3">
                <div className="w-full sm:w-auto sm:min-w-[220px]">
                  <label className={labelCls}>Category</label>
                  <SelectBox
                    value={selectedCategoryId}
                    onChange={(e) => setSelectedCategoryId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">
                      All Categories ({availability?.total_active_questions ?? 0} active)
                    </option>
                    {categories.map((c) => {
                      const catAvail = availability?.by_category.find(
                        (x) => x.category_id === c.id
                      )?.active_count;
                      return (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {catAvail !== undefined ? ` (${catAvail})` : ""}
                        </option>
                      );
                    })}
                  </SelectBox>
                </div>
                <div className="w-full sm:w-auto sm:min-w-[160px]">
                  <label className={labelCls}>Questions</label>
                  <SelectBox
                    disabled={availableCountOptions.length === 0}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className={inputCls}
                  >
                    {availableCountOptions.length === 0 ? (
                      <option value={0}>No active questions available</option>
                    ) : (
                      availableCountOptions.map((cnt) => (
                        <option key={cnt} value={cnt}>
                          {cnt} Question{cnt > 1 ? "s" : ""}
                        </option>
                      ))
                    )}
                  </SelectBox>
                </div>
                <button
                  type="button"
                  disabled={
                    startingTest ||
                    !selectedStudentId ||
                    availableCountOptions.length === 0
                  }
                  onClick={handleStartTest}
                  className={btnPrimary + " w-full sm:w-auto"}
                >
                  {startingTest ? "Generating Quiz..." : "Start Practice Test"}
                </button>
              </div>
              <div className="text-xs text-[#73706B] mt-3">
                {eligibleQuestionCount > 0 ? (
                  <span>
                    {eligibleQuestionCount} active practice question(s) eligible in this category; selectable test lengths are bounded by bank size.
                  </span>
                ) : (
                  <span className="text-[#9E3F2B]">
                    This category currently has 0 active questions. Choose another category or ask an admin to add questions to the bank.
                  </span>
                )}
              </div>
            </div>
          )}

          {activeAttempt && (
            <form
              onSubmit={handleSubmitAttempt}
              className="mt-5 border border-[#E2DFDA] rounded-[6px] p-4 md:p-5 bg-white space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE8E4] pb-3">
                <div>
                  <h2 className="text-[16px] md:text-[16.5px] font-semibold tracking-[-0.015em] text-[#171717]">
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
                    className="border border-[#EAE8E4] rounded-[6px] p-3.5 md:p-4 bg-[#FAF9F7]"
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className="text-sm font-medium text-[#171717] leading-snug">
                        {idx + 1}. {q.prompt}
                      </span>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          q.difficulty === "easy"
                            ? "text-[#157347]"
                            : q.difficulty === "hard"
                            ? "text-[#C23B2B]"
                            : "text-[#B45309]"
                        }`}
                      >
                        {humanizeEnum(q.difficulty)}
                      </span>
                    </div>
                    <div className="space-y-2 mt-2">
                      {q.options.map((opt) => (
                        <label
                          key={opt.key}
                          className={`fg-press flex items-center gap-2.5 p-3 md:p-2.5 rounded-[6px] border cursor-pointer text-sm transition-all duration-150 min-h-[44px] ${
                            selectedAnswers[q.id] === opt.key
                              ? "border-[#D94E34] bg-[#FDF2EE]/55 text-[#171717] font-medium shadow-2xs"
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
                  className={btnPrimary + " w-full sm:w-auto"}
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
              mobileRender={(r) => (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] flex items-center gap-2">
                      <span className="font-mono text-[13px]">#{r.attempt_id}</span>
                      {r.status === "submitted" && (
                        <span className="tabular-nums text-[13.5px] font-semibold">
                          {r.score_count}/{r.total_questions} ({r.score_percentage}%)
                        </span>
                      )}
                    </div>
                    <div className="text-[11.5px] text-[#8A8884]">
                      {formatDateTimeIST(r.submitted_at || r.started_at)}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {r.status !== "submitted" ? (
                      <StatusBadge status="in_progress" />
                    ) : r.passed ? (
                      <StatusBadge status="passed" />
                    ) : (
                      <StatusBadge status="failed" />
                    )}
                    {r.status === "submitted" && (
                      <button
                        type="button"
                        onClick={() => setLatestResult(r)}
                        className="fg-press text-[12px] font-medium text-[#D94E34] cursor-pointer"
                      >
                        Inspect →
                      </button>
                    )}
                  </div>
                </div>
              )}
            />
          </div>
        </>
      )}

      {tab === "cohort" && canViewCohort && (
        <div className="space-y-4 fg-animate-fade">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#6E6C68]">
              Identifies learners ready for their real RTO theory (LL) and driving tests across theory pass scores and practical instructor ratings.
            </div>
            <SelectBox
              value={cohortReadyOnly}
              onChange={(e) =>
                setCohortReadyOnly(e.target.value as "all" | "ready" | "prep")
              }
              className="h-11 md:h-9 w-full sm:w-auto sm:min-w-[210px] px-3 text-[14px] md:text-xs font-medium border border-[#E2DFDA] rounded-[6px] bg-white text-[#171717]"
            >
              <option value="all">All Active Learners</option>
              <option value="ready">Ready for Real RTO Driving Test</option>
              <option value="prep">Still In Preparation</option>
            </SelectBox>
          </div>
          <DataTable
            rows={cohortRows}
            keyField={(r) => r.student_id}
            loading={cohortLoading}
            emptyTitle="No learners matching filter"
            mobileRender={(r) => (
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[#171717] truncate">
                      {r.student_name || `Student #${r.student_id}`}
                    </div>
                    <div className="text-[12px] text-[#73706B]">
                      Theory: {r.theory_passed_count}/{r.theory_attempts_count} · Best{" "}
                      {r.best_theory_score_percent ? `${r.best_theory_score_percent}%` : "—"}
                    </div>
                  </div>
                  <StatusBadge
                    status={r.is_ready_for_driving_test ? "passed" : "pending"}
                    label={r.is_ready_for_driving_test ? "DL Ready" : "Training"}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px] text-[#6E6C68]">
                  <span>
                    Practical:{" "}
                    {r.practical_average_rating !== null
                      ? `${r.practical_average_rating.toFixed(1)}/5`
                      : "Pending"}
                  </span>
                  <StatusBadge
                    status={r.is_ready_for_learners_test ? "passed" : "pending"}
                    label={r.is_ready_for_learners_test ? "LL Ready" : "LL Prep"}
                    className="!text-[11.5px]"
                  />
                </div>
              </div>
            )}
            columns={[
              {
                key: "learner",
                header: "Learner",
                render: (r) => (
                  <div>
                    <div className="font-medium text-[#171717]">
                      {r.student_name || `Student #${r.student_id}`}
                    </div>
                    <div className="text-xs text-[#8A8884]">
                      {r.student_phone || ""}
                      {r.licence_status ? ` · ${humanizeEnum(r.licence_status)}` : ""}
                    </div>
                  </div>
                ),
              },
              {
                key: "theory",
                header: "Theory Passed",
                render: (r) => (
                  <span className="tabular-nums text-xs">
                    {r.theory_passed_count} / {r.theory_attempts_count} (Best:{" "}
                    {r.best_theory_score_percent ? `${r.best_theory_score_percent}%` : "—"})
                  </span>
                ),
              },
              {
                key: "practical",
                header: "Practical Rating",
                render: (r) => (
                  <span className="tabular-nums text-xs">
                    {r.practical_average_rating !== null
                      ? `${r.practical_average_rating.toFixed(1)} / 5 (${r.practical_evaluations_count})`
                      : "Pending evals"}
                  </span>
                ),
              },
              {
                key: "ll_ready",
                header: "LL Ready",
                render: (r) => (
                  <StatusBadge
                    status={r.is_ready_for_learners_test ? "passed" : "pending"}
                    label={r.is_ready_for_learners_test ? "Ready" : "Not Yet"}
                  />
                ),
              },
              {
                key: "dl_ready",
                header: "Driving Test Ready",
                render: (r) => (
                  <StatusBadge
                    status={r.is_ready_for_driving_test ? "passed" : "pending"}
                    label={r.is_ready_for_driving_test ? "Ready" : "Training"}
                  />
                ),
              },
            ]}
          />
        </div>
      )}

      {tab === "bank" && isAdmin && (
        <div className="space-y-3 fg-animate-fade">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openCreateQuestion}
              className={btnPrimary + " w-full sm:w-auto"}
            >
              <Plus className="w-4 h-4" /> Add Question
            </button>
          </div>
          <DataTable
            columns={questionCols}
            rows={questions}
            keyField={(q) => q.id}
            emptyTitle="No questions found"
            emptySubtitle="Add theory or road-sign questions to the active bank."
            mobileRender={(q) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[13.5px] font-medium text-[#171717] min-w-0">
                    <span className="font-mono text-xs text-[#8A8884] mr-1.5">#{q.id}</span>
                    {q.prompt}
                  </div>
                  <StatusBadge status={q.is_active ? "active" : "inactive"} />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F0EDE8] text-[12px]">
                  <span className="text-[#57544F]">
                    Ans: <strong className="text-[#2F6B45]">{q.correct_option}</strong> ·{" "}
                    {humanizeEnum(q.difficulty)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditQuestion(q)}
                    className={btnSecondary + " !h-[40px] md:!h-8 !px-3 !text-[12px]"}
                  >
                    <Edit3 className="w-3 h-3" /> Edit
                  </button>
                </div>
              </div>
            )}
          />
        </div>
      )}

      <Modal
        open={qModalOpen}
        onClose={() => {
          setQModalOpen(false);
          setEditingQuestion(null);
        }}
        title={
          editingQuestion
            ? `Edit Question #${editingQuestion.id}`
            : "Add Road Sign / Theory Question"
        }
      >
        <form onSubmit={handleSaveQuestion} className="space-y-3">
          {qError && <ErrorAlert message={qError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          {editingQuestion && (
            <label className="flex items-center gap-2 text-xs text-[#57544F] cursor-pointer">
              <input
                type="checkbox"
                checked={qForm.is_active}
                onChange={(e) =>
                  setQForm((f) => ({ ...f, is_active: e.target.checked }))
                }
              />
              Question active in practice test pool
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setQModalOpen(false);
                setEditingQuestion(null);
              }}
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
