"use client";

import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  Clock,
  Flag,
  Globe,
  Lightbulb,
  MessagesSquare,
  MessageSquare,
  Send,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Swords,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { confirmCoinAction } from "@/lib/coinConfirm";
import { useTask } from "@/lib/tasks";
import type {
  InterviewPrepPack,
  InterviewPrompts,
  MockFinalReport,
  MockSession,
  MockStepResponse,
  MockTurnFeedback,
} from "@/lib/types";
import { useToast } from "./Toast";
import { LiveProgress } from "./LiveProgress";
import { Button, ErrorBox, Skeleton } from "./ui";
import { Select } from "@/components/Select";

const ASSISTANTS = [
  { name: "Gemini", href: "https://gemini.google.com/app" },
  { name: "ChatGPT", href: "https://chatgpt.com/" },
  { name: "Claude", href: "https://claude.ai/new" },
];

type Round = "mixed" | "technical" | "hr";
type Mode = "prep" | "mock";

interface MockTurn {
  question: string;
  answer: string;
  skipped?: boolean;
  feedback?: MockTurnFeedback | null;
}

type InterviewPrepProps = {
  jobId: number;
  initialPrep?: InterviewPrepPack | null;
  initialMockHistory?: MockSession[];
  onPrepSaved?: (prep: InterviewPrepPack) => void;
  onMockSaved?: (sessions: MockSession[]) => void;
};

export function InterviewPrep({ enabled = false, ...props }: InterviewPrepProps & { enabled?: boolean }) {
  if (!enabled) return <InterviewPrepComingSoon />;
  return <LiveInterviewPrep {...props} />;
}

function InterviewPrepComingSoon() {
  return (
    <div className="flex flex-col items-center py-8 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-[16px] border border-border bg-surface-2 text-foreground">
        <MessagesSquare className="h-6 w-6" />
      </div>

      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1 text-xs font-medium text-muted">
        <Clock className="h-3.5 w-3.5" /> Coming soon
      </span>

      <h3 className="mt-3 text-base font-semibold text-foreground">
        Interview preparation is coming soon
      </h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">
        We&apos;re upgrading our interview coach and mock interviewer so every session is faster, deeper, and tailored cleanly to your target role.
      </p>

      <div className="mt-6 grid w-full max-w-xl gap-3 text-left sm:grid-cols-2">
        <div className="rounded-[12px] border border-border bg-surface-2/60 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Sparkles className="h-4 w-4 text-muted" /> Tailored prep pack
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Likely round-by-round questions with answer outlines from your resume, weak-spot checks, and smart questions to ask the interviewer.
          </p>
        </div>
        <div className="rounded-[12px] border border-border bg-surface-2/60 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Swords className="h-4 w-4 text-muted" /> Live mock interview
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Interactive technical, HR, and mixed practice rounds with instant feedback on every answer and a final score report.
          </p>
        </div>
      </div>

      <p className="mt-5 text-xs text-muted">
        Meanwhile, check the <b>Overview</b> match gaps and your <b>Tailored resume</b> to prepare your talking points.
      </p>
    </div>
  );
}

function LiveInterviewPrep({
  jobId,
  initialPrep = null,
  initialMockHistory = [],
  onPrepSaved,
  onMockSaved,
}: InterviewPrepProps) {
  const [mode, setMode] = useState<Mode>("prep");
  const [round, setRound] = useState<Round>("mixed");
  const [totalQuestions, setTotalQuestions] = useState(5);
  const [prompts, setPrompts] = useState<InterviewPrompts | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);

  // In-app AI Prep Pack state (initialized from saved job document if present)
  const [prep, setPrep] = useState<InterviewPrepPack | null>(initialPrep);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [openQ, setOpenQ] = useState<number | null>(0);

  // Interactive Mock Interview state (latest saved session loaded automatically)
  const [sessions, setSessions] = useState<MockSession[]>(initialMockHistory);
  const [sessionId, setSessionId] = useState<string | null>(initialMockHistory[0]?.id ?? null);
  const [turns, setTurns] = useState<MockTurn[]>(initialMockHistory[0]?.turns ?? []);
  const [currentQuestion, setCurrentQuestion] = useState<string | null>(initialMockHistory[0]?.current_question ?? null);
  const [answerInput, setAnswerInput] = useState("");
  const [mockError, setMockError] = useState<string | null>(null);
  const [finalReport, setFinalReport] = useState<MockFinalReport | null>(initialMockHistory[0]?.final_report ?? null);
  const toast = useToast();

  useEffect(() => {
    if (initialPrep) setPrep(initialPrep);
  }, [initialPrep]);

  useEffect(() => {
    if (initialMockHistory.length > 0 && sessions.length === 0) {
      setSessions(initialMockHistory);
      const latest = initialMockHistory[0];
      setSessionId(latest.id);
      setTurns(latest.turns);
      setCurrentQuestion(latest.current_question);
      setFinalReport(latest.final_report);
    }
  }, [initialMockHistory, sessions.length]);

  function loadSession(s: MockSession) {
    setSessionId(s.id);
    setRound(s.round);
    setTotalQuestions(s.total_questions);
    setTurns(s.turns);
    setCurrentQuestion(s.current_question);
    setFinalReport(s.final_report);
    setAnswerInput("");
    setMockError(null);
  }

  const loadPrompts = useCallback(() => {
    api
      .interviewPrompts(jobId, round, totalQuestions)
      .then((d) => (setPrompts(d), setPromptError(null)))
      .catch((e) => setPromptError(e instanceof Error ? e.message : "Failed to load"));
  }, [jobId, round, totalQuestions]);

  useEffect(loadPrompts, [loadPrompts]);

  /* Background tasks (lib/tasks.ts): the prep pack and each mock-interview turn keep going if the user leaves
     the page; coming back shows them running, or their result. */
  const prepTask = useTask<{ prep: InterviewPrepPack }>(`job:${jobId}:interview-prep`, {
    onDone: (res, late) => {
      setPrep(res.prep);
      onPrepSaved?.(res.prep);
      setOpenQ(0);
      if (!late) toast("Interview prep pack saved to this job");
    },
    onError: (message, status) => {
      if (status !== 402) setPrepError(message);
    },
  });
  const prepLoading = prepTask.running;

  type MockCtx = { action: "start" | "answer" | "skip" | "finish"; question: string | null; answer: string };
  const mockTask = useTask<{ res: MockStepResponse; ctx: MockCtx }>(`job:${jobId}:mock`, {
    onDone: ({ res, ctx }, late) => {
      if (res.mock_history) {
        setSessions(res.mock_history);
        onMockSaved?.(res.mock_history);
      }
      if (late) {
        // The user left during this turn: show the session as the server saved it.
        const saved = res.mock_history?.find((m) => m.id === res.session_id) ?? res.mock_history?.[0];
        if (saved) loadSession(saved);
        return;
      }
      if (res.session_id) setSessionId(res.session_id);
      if (ctx.action === "start") {
        setCurrentQuestion(res.next_question);
        setAnswerInput("");
        return;
      }
      if (ctx.question && ctx.action !== "finish") {
        setTurns((prev) => [
          ...prev,
          {
            question: ctx.question!,
            answer: ctx.action === "skip" ? "(Skipped)" : ctx.answer,
            skipped: ctx.action === "skip",
            feedback: res.feedback,
          },
        ]);
      }
      setAnswerInput("");
      if (res.finished) {
        setCurrentQuestion(null);
        setFinalReport(res.final_report);
      } else {
        setCurrentQuestion(res.next_question);
      }
    },
    onError: (message, status, late) => {
      if (status !== 402 && !late) setMockError(message);
    },
  });
  const mockBusy = mockTask.running;

  async function generatePrep() {
    const ok = await confirmCoinAction({
      kinds: ["interview_prep"],
      action: "interview prep pack",
      isRedo: !!prep,
    });
    if (!ok) return;
    setPrepError(null);
    prepTask.run(() => api.createInterviewPrep(jobId), {
      label: "interview prep pack",
      doneMessage: "Your interview prep pack is ready",
      href: `/jobs/${jobId}?tab=interview`,
    });
  }

  const mockMeta = {
    label: "mock interview reply",
    doneMessage: "Your mock interviewer has replied",
    href: `/jobs/${jobId}?tab=interview`,
  };

  async function startMock() {
    const ok = await confirmCoinAction({
      kinds: ["mock_interview"],
      action: "live mock interview",
      isRedo: sessions.length > 0,
    });
    if (!ok) return;
    setMockError(null);
    setTurns([]);
    setFinalReport(null);
    setCurrentQuestion(null);
    setSessionId(null);
    const r = round;
    const n = totalQuestions;
    mockTask.run(async () => {
      const res = await api.mockInterviewStep(jobId, { round: r, total_questions: n, history: [], action: "start" });
      return { res, ctx: { action: "start" as const, question: null, answer: "" } };
    }, { ...mockMeta, label: "mock interview" , doneMessage: "Your mock interview is ready to start" });
  }

  function submitMock(action: "answer" | "skip" | "finish") {
    if (action === "answer" && !answerInput.trim()) return;
    setMockError(null);

    const answer = answerInput.trim();
    const question = currentQuestion;
    const historyForApi = [
      ...turns.map((t) => ({ question: t.question, answer: t.skipped ? "" : t.answer })),
      ...(question && action !== "finish" ? [{ question, answer: action === "skip" ? "" : answer }] : []),
    ];
    const body = {
      round,
      total_questions: totalQuestions,
      history: historyForApi,
      action,
      user_answer: action === "answer" ? answer : "",
      session_id: sessionId,
    };
    mockTask.run(async () => ({ res: await api.mockInterviewStep(jobId, body), ctx: { action, question, answer } }), mockMeta);
  }

  if (promptError) return <p className="text-sm text-muted">{promptError}</p>;
  if (!prompts) return <Skeleton className="h-64 !rounded-[12px]" />;

  const mockActive = currentQuestion !== null || turns.length > 0 || finalReport !== null;

  return (
    <div className="space-y-6">
      {!prompts.has_resume && (
        <div className="flex gap-3 rounded-[12px] border border-dashed border-foreground p-4 text-sm">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Upload your resume on the{" "}
            <Link href="/score" className="font-semibold underline">
              Resume page
            </Link>{" "}
            to generate a tailored prep pack or run a live mock interview.
          </p>
        </div>
      )}

      {/* Mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-[12px] border border-border bg-surface-2/60 p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => setMode("prep")}
            className={`flex items-center gap-2 rounded-[8px] px-3.5 py-1.5 transition ${
              mode === "prep" ? "bg-surface-2 font-semibold text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            <Lightbulb className="h-4 w-4" /> Prep pack
          </button>
          <button
            type="button"
            onClick={() => setMode("mock")}
            className={`flex items-center gap-2 rounded-[8px] px-3.5 py-1.5 transition ${
              mode === "mock" ? "bg-surface-2 font-semibold text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            <Swords className="h-4 w-4" /> Live mock interview
          </button>
        </div>
      </div>

      {/* Mode 1: In-app AI Prep Pack */}
      {mode === "prep" && (
        <div className="space-y-6">
          <ErrorBox message={prepError} />

          {prepLoading ? (
            <div className="space-y-3 py-4">
              <LiveProgress
                active
                title="Building your interview prep pack"
                steps={[
                  "Analyzing job description & key skills",
                  "Mapping stories from your resume",
                  "Drafting likely questions & STAR outlines",
                  "Identifying weak spots to revise",
                ]}
                intervalMs={3200}
              />
              <Skeleton className="h-24 !rounded-[12px]" />
              <Skeleton className="h-24 !rounded-[12px]" />
            </div>
          ) : !prep ? (
            <div className="flex flex-col items-center rounded-[16px] border border-border bg-surface-2/40 px-6 py-10 text-center">
              <div className="gradient-accent mb-4 flex h-12 w-12 items-center justify-center rounded-[16px] text-white">
                <Lightbulb className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold">Tailored interview prep pack</h3>
              <p className="mt-1.5 max-w-md text-sm text-muted">
                Generate likely technical, resume, and behavioral questions with STAR answer outlines built strictly from
                your real experience, plus weak spots to revise.
              </p>
              <Button
                variant="primary"
                size="md"
                className="mt-5"
                disabled={!prompts.has_resume}
                onClick={generatePrep}
              >
                <Sparkles className="h-4 w-4" /> Generate prep pack
              </Button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted">
                  Predicted from this job post and your resume ({prep.questions.length} questions).
                </p>
                <Button size="sm" variant="secondary" onClick={generatePrep} loading={prepLoading}>
                  Regenerate
                </Button>
              </div>

              <div className="divide-y divide-border rounded-[16px] border border-border">
                {prep.questions.map((q, idx) => {
                  const isOpen = openQ === idx;
                  return (
                    <div key={idx} className="p-4">
                      <button
                        type="button"
                        onClick={() => setOpenQ(isOpen ? null : idx)}
                        className="focus-ring flex w-full items-start justify-between gap-3 text-left"
                        aria-expanded={isOpen}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="mb-1 inline-block rounded-[8px] bg-surface-2 px-2 py-0.5 text-[11px] font-medium uppercase text-muted">
                            {q.category}
                          </span>
                          <p className="text-sm font-semibold leading-snug">{q.question}</p>
                        </div>
                        <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-muted transition ${isOpen ? "rotate-180" : ""}`} />
                      </button>
                      {isOpen && (
                        <div className="mt-3 space-y-2.5 border-t border-border pt-3 text-sm">
                          {q.why_likely && (
                            <p className="text-xs text-muted">
                              <b className="text-foreground">Why likely:</b> {q.why_likely}
                            </p>
                          )}
                          {q.what_they_test && (
                            <p className="text-xs text-muted">
                              <b className="text-foreground">What they&apos;re checking:</b> {q.what_they_test}
                            </p>
                          )}
                          {q.star_outline && (
                            <div className="rounded-[12px] bg-surface-2/70 p-3 text-xs leading-relaxed whitespace-pre-line">
                              <b className="mb-1 block text-foreground">Answer outline (from your resume)</b>
                              {q.star_outline}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {prep.weak_spots.length > 0 && (
                <div>
                  <h4 className="mb-2.5 text-xs font-semibold tracking-wide text-muted uppercase">Skill gaps &amp; prep plan</h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {prep.weak_spots.map((w, i) => (
                      <div key={i} className="rounded-[12px] border border-border p-3.5 text-xs space-y-1.5">
                        <p className="text-sm font-semibold">{w.topic}</p>
                        <p className="text-muted">
                          <b className="text-foreground">How to answer honestly:</b> {w.honest_angle}
                        </p>
                        <p className="text-muted">
                          <b className="text-foreground">Revise:</b> {w.study_plan}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                {prep.questions_to_ask.length > 0 && (
                  <div className="rounded-[12px] border border-border p-4">
                    <h4 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Questions you can ask</h4>
                    <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                      {prep.questions_to_ask.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {prep.research_checklist.length > 0 && (
                  <div className="rounded-[12px] border border-border p-4">
                    <h4 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Company research checklist</h4>
                    <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                      {prep.research_checklist.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Interactive In-App Mock Interview */}
      {mode === "mock" && (
        <div className="space-y-5">
          <ErrorBox message={mockError} />

          {!mockActive && !mockBusy ? (
            <div className="rounded-[16px] border border-border bg-surface-2/40 p-6">
              <div className="flex items-start gap-3.5">
                <div className="gradient-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] text-white">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold">Interactive mock interview</h3>
                  <p className="mt-1 text-sm text-muted">
                    Practice answering one question at a time. Get an immediate score (/10), honest feedback, a stronger
                    sample answer from your resume, and a final report.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <Select
                      value={round}
                      onChange={(e) => setRound(e.target.value as Round)}
                      className="focus-ring h-9 rounded-[12px] border border-border bg-surface px-3 text-sm"
                      aria-label="Interview round"
                    >
                      <option value="mixed">Mixed round</option>
                      <option value="technical">Technical round</option>
                      <option value="hr">HR round</option>
                    </Select>
                    <Select
                      value={totalQuestions}
                      onChange={(e) => setTotalQuestions(Number(e.target.value))}
                      className="focus-ring h-9 rounded-[12px] border border-border bg-surface px-3 text-sm"
                      aria-label="Number of questions"
                    >
                      {[3, 5, 8].map((n) => (
                        <option key={n} value={n}>
                          {n} questions
                        </option>
                      ))}
                    </Select>
                    <Button variant="primary" size="sm" disabled={!prompts.has_resume} onClick={startMock}>
                      Start mock interview <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Progress header */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border bg-surface-2/50 px-4 py-2.5 text-xs">
                <span className="font-medium capitalize">
                  {round} round ·{" "}
                  {finalReport
                    ? "Completed"
                    : `Question ${Math.min(turns.length + 1, totalQuestions)} of ${totalQuestions}`}
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  {sessions.length > 1 && (
                    <Select
                      value={sessionId ?? ""}
                      onChange={(e) => {
                        const found = sessions.find((s) => s.id === e.target.value);
                        if (found) loadSession(found);
                      }}
                      aria-label="Past mock sessions"
                      className="focus-ring rounded-[8px] border border-border bg-surface px-2 py-1 text-xs"
                    >
                      {sessions.map((s, idx) => (
                        <option key={s.id} value={s.id}>
                          Attempt #{sessions.length - idx} ({s.round}
                          {s.final_report ? ` · ${s.final_report.overall_score}/10` : " · in progress"})
                        </option>
                      ))}
                    </Select>
                  )}
                  {currentQuestion && !finalReport && (
                    <button
                      type="button"
                      disabled={mockBusy}
                      onClick={() => submitMock("finish")}
                      className="font-medium text-muted hover:text-foreground"
                    >
                      End &amp; get report
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={mockBusy}
                    onClick={startMock}
                    className="font-medium text-muted underline hover:text-foreground"
                  >
                    New session
                  </button>
                </div>
              </div>

              {/* Completed turns */}
              {turns.map((t, i) => (
                <div key={i} className="space-y-3 rounded-[16px] border border-border p-4">
                  <p className="text-xs font-semibold text-muted uppercase">Question {i + 1}</p>
                  <p className="text-sm font-semibold">{t.question}</p>
                  <div className="rounded-[12px] bg-surface-2 px-3.5 py-2.5 text-sm">
                    <span className="mb-0.5 block text-[11px] font-medium text-muted uppercase">Your answer</span>
                    {t.answer}
                  </div>
                  {t.feedback && (
                    <div className="space-y-2 border-t border-border pt-3 text-xs leading-relaxed">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">Interviewer feedback</span>
                        <span className="rounded-full bg-foreground px-2.5 py-0.5 font-bold text-background tabular-nums">
                          {t.feedback.score}/10
                        </span>
                      </div>
                      {t.feedback.good && (
                        <p>
                          <b>Worked well:</b> {t.feedback.good}
                        </p>
                      )}
                      {t.feedback.missing && (
                        <p className="text-muted">
                          <b className="text-foreground">What to add:</b> {t.feedback.missing}
                        </p>
                      )}
                      {t.feedback.better_answer && (
                        <div className="rounded-[12px] border border-border bg-surface-2/40 p-3">
                          <b className="mb-1 block">Stronger sample answer</b>
                          {t.feedback.better_answer}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* Active question */}
              {currentQuestion && !finalReport && (
                <div className="rounded-[16px] border-2 border-foreground p-4 sm:p-5 space-y-3">
                  <p className="text-xs font-semibold uppercase text-muted">
                    Question {turns.length + 1} of {totalQuestions}
                  </p>
                  <p className="text-[15px] font-semibold leading-snug">{currentQuestion}</p>
                  <textarea
                    value={answerInput}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    rows={4}
                    disabled={mockBusy}
                    placeholder="Type your answer here (bullet points or conversational)..."
                    className="focus-ring w-full rounded-[12px] border border-border bg-background p-3 text-sm leading-relaxed"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={mockBusy}
                      onClick={() => submitMock("skip")}
                    >
                      <SkipForward className="h-3.5 w-3.5" /> Skip question
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={mockBusy}
                      disabled={!answerInput.trim()}
                      onClick={() => submitMock("answer")}
                    >
                      <Send className="h-3.5 w-3.5" /> Submit answer
                    </Button>
                  </div>
                  <LiveProgress
                    active={mockBusy}
                    compact
                    title="Evaluating your answer"
                    steps={[
                      "Scoring clarity & depth",
                      "Checking examples against your resume",
                      "Preparing next question",
                    ]}
                    intervalMs={2200}
                  />
                </div>
              )}

              {mockBusy && !currentQuestion && !finalReport && (
                <LiveProgress
                  active
                  title={turns.length > 0 ? "Preparing final mock interview report" : "Starting mock interview"}
                  steps={
                    turns.length > 0
                      ? [
                          "Summarizing your answers across turns",
                          "Calculating overall readiness score",
                          "Building focused practice plan",
                        ]
                      : [
                          "Reviewing role & seniority",
                          "Checking your resume highlights",
                          "Preparing opening interview question",
                        ]
                  }
                  intervalMs={2400}
                />
              )}

              {/* Final Report */}
              {finalReport && (
                <div className="rounded-[16px] border-2 border-foreground p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Flag className="h-5 w-5" />
                      <h3 className="text-base font-semibold">Mock interview report</h3>
                    </div>
                    <span className="rounded-full bg-foreground px-3 py-1 text-sm font-bold text-background tabular-nums">
                      Overall: {finalReport.overall_score}/10
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-muted">{finalReport.summary}</p>
                  <div className="grid gap-4 sm:grid-cols-2 text-xs">
                    <div className="rounded-[12px] bg-surface-2/60 p-3.5 space-y-1.5">
                      <p className="font-semibold uppercase text-muted">Strengths</p>
                      <ul className="space-y-1">
                        {finalReport.strengths.map((s, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-[12px] bg-surface-2/60 p-3.5 space-y-1.5">
                      <p className="font-semibold uppercase text-muted">Areas to improve</p>
                      <ul className="list-disc space-y-1 pl-4">
                        {finalReport.improvements.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  {finalReport.practice_plan && (
                    <div className="rounded-[12px] border border-border p-3.5 text-xs leading-relaxed">
                      <b className="mb-1 block">What to practice before the real interview</b>
                      {finalReport.practice_plan}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Optional external AI prompt export (collapsed by default) */}
      <details className="rounded-[16px] border border-border">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-medium text-muted hover:text-foreground">
          <span>Prefer running prompts in ChatGPT, Gemini, or Claude? (Optional export)</span>
          <ChevronDown className="h-3.5 w-3.5" />
        </summary>
        <div className="space-y-4 border-t border-border p-4">
          {prompts.prep && (
            <PromptBlock
              step={1}
              icon={<Lightbulb className="h-4 w-4" />}
              title="Interview prep prompt"
              body="Paste into any AI assistant to generate a 15-question prep pack."
              prompt={prompts.prep}
            />
          )}
          {prompts.mock && (
            <PromptBlock
              step={2}
              icon={<Swords className="h-4 w-4" />}
              title="Mock interview prompt"
              body="Paste into any AI assistant (great for voice mode on mobile)."
              prompt={prompts.mock}
            />
          )}
          <PromptBlock
            step={prompts.has_resume ? 3 : 1}
            icon={<Globe className="h-4 w-4" />}
            title="Real interview experiences (web search)"
            body="Searches Glassdoor, AmbitionBox, LeetCode Discuss, and Reddit for candidate reports."
            prompt={prompts.experiences}
          />
        </div>
      </details>
    </div>
  );
}

export function PromptBlock({
  step,
  icon,
  title,
  body,
  note,
  prompt,
  options,
  tip,
  bare = false,
}: {
  step?: number;
  icon?: ReactNode;
  /** Inside a card already: no box and no number of its own. */
  bare?: boolean;
  title: string;
  body: string;
  note?: string;
  prompt: string;
  options?: ReactNode;
  tip?: ReactNode;
}) {
  const toast = useToast();
  const [text, setText] = useState(prompt);
  const [open, setOpen] = useState(false);
  useEffect(() => setText(prompt), [prompt]);

  function copy(openUrl?: string, name?: string) {
    if (openUrl) window.open(openUrl, "_blank", "noopener,noreferrer");
    navigator.clipboard.writeText(text).then(
      () => toast(name ? `Prompt copied. Paste it in ${name} (Ctrl+V)` : "Prompt copied", "success"),
      () => toast("Couldn't copy. Open “See / edit the prompt” and copy it by hand.", "error"),
    );
  }

  return (
    <section className={bare ? "" : "rounded-[16px] border border-border p-5"}>
      <div className="flex items-start gap-3">
        {!bare && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">
          {step}
        </span>}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[15px] font-semibold">
            {icon} {title}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>
          {note && <p className="mt-1 text-xs text-muted italic">{note}</p>}
        </div>
      </div>

      {options && <div className="mt-4">{options}</div>}

      <div className="mt-4 flex flex-wrap gap-2">
        {ASSISTANTS.map((a) => (
          <Button key={a.name} size="sm" variant="soft" onClick={() => copy(a.href, a.name)}>
            Copy &amp; open {a.name} <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
        ))}
        <Button size="sm" onClick={() => copy()}>
          <ClipboardCopy className="h-3.5 w-3.5" /> Copy only
        </Button>
      </div>
      {tip && <p className="mt-3 text-xs text-muted">{tip}</p>}

      <button
        onClick={() => setOpen((v) => !v)}
        className="focus-ring mt-4 inline-flex items-center gap-1 rounded text-xs font-medium text-muted hover:text-foreground"
        aria-expanded={open}
      >
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} /> See / edit the prompt
      </button>
      {open && (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={14}
          className="focus-ring mt-2 w-full rounded-[12px] border border-border bg-background p-3 font-mono text-xs leading-relaxed"
          aria-label={`${title} prompt`}
        />
      )}
    </section>
  );
}

export const interviewTabHref = (jobId: number) => `/jobs/${jobId}?tab=interview`;
