/** Auto apply (backend agent/apply_ready, API /api/ar/*). The applying itself happens in the extension panel. */
export type SkillLevel = "strong" | "ok" | "weak";
export interface AutoRole { name: string; aliases: string[] }
export interface AutoSetup {
  mode: "auto" | "manual";
  cover_letter: boolean;
  daily_target: number;
  max_age_days: 1 | 3 | 7 | 14;
  years: number | null;
  cities: string[];
  remote_ok: boolean;
  roles: AutoRole[];
  skills: { skill: string; level: SkillLevel }[];
}
export interface AutoSetupAnswer {
  setup: AutoSetup | null;
  suggested: Pick<AutoSetup, "roles" | "skills" | "years" | "cities" | "remote_ok"> & { has_resume: boolean };
  catalog: AutoRole[];
}
/** What starting costs, and the session that is still open. */
export interface AutoSessionAnswer {
  session: { max_sparks: number } | null;
  per_job: number;
  max_sparks: number;
  rates: { form_answer: number };
  free: boolean;
}
export type AutoState = "open" | "skipped" | "waiting" | "preparing" | "failed" | "ready" | "applied";
export type AnswerSource = "profile" | "saved" | "ai" | "you";
export interface AutoItem {
  id: number;
  job_id: number | null;
  title: string;
  company: string;
  state: AutoState;
  error: string;
  mailed: boolean;
  replied: boolean;
  proof?: {
    application_id: number | null;
    answers: { question: string; answer: string; source: AnswerSource }[];
    confirmed_by: "page" | "user";
    at: string;
    resume: string | null;
    cover_letter: boolean;
  } | null;
}
export interface ReplyRate { applied: number; replied: number; rate: number | null }
export interface AutoReport {
  today: {
    session: { id: number; status: "running" | "paused" | "done" } | null;
    roles: { name: string; looked: boolean; seen: number; good: number; waiting: number; applied: number }[];
    jobs: AutoItem[];
    applied: number;
    target: number;
    sparks: number;
    left: string[];
    done: boolean;
  };
  learned: {
    days: number;
    total: ReplyRate;
    other: ReplyRate;
    by_role: (ReplyRate & { name: string })[];
    gaps: { skill: string; jobs: number; of: number; level: SkillLevel | null }[];
    order: string[] | null;
    min_applied: number;
  };
}
export interface AutoFollowup {
  id: number;
  title: string;
  company: string;
  mode: "auto" | "ask";
  due_at: string | null;
  body: string;
  error: string;
  status: "waiting" | "warned" | "asked" | "sending" | "stopped" | "failed" | "done";
}
