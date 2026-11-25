import type { AppConfig, Job, JobStatus, KeyStatus, RunState, Stats, User } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function goToLogin() {
  if (typeof window === "undefined") return;
  const here = window.location.pathname + window.location.search;
  if (!here.startsWith("/login") && !here.startsWith("/signup")) {
    window.location.href = `/login?next=${encodeURIComponent(here)}`;
  }
}

async function request<T>(path: string, init?: RequestInit, opts: { redirectOn401?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      credentials: "same-origin",
      headers:
        init?.body instanceof FormData
          ? init.headers
          : { "Content-Type": "application/json", ...init?.headers },
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Could not reach the server. Is the backend running?", 0);
  }
  if (res.status === 401 && opts.redirectOn401 !== false) {
    goToLogin();
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (Array.isArray(body.detail)) message = body.detail[0]?.msg ?? message;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  // auth
  signup: (name: string, email: string, password: string) =>
    request<User>("/auth/signup", json("POST", { name, email, password }), { redirectOn401: false }),
  login: (email: string, password: string) =>
    request<User>("/auth/login", json("POST", { email, password }), { redirectOn401: false }),
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  me: () => request<User>("/auth/me"),

  // keys
  keys: () => request<KeyStatus>("/keys"),
  saveKeys: (body: { anthropic_key?: string; gemini_key?: string; adzuna_app_id?: string; adzuna_app_key?: string }) =>
    request<KeyStatus>("/keys", json("PUT", body)),
  geminiModels: () =>
    request<{ models: string[]; auto_scoring: string | null; auto_writing: string | null }>("/models/gemini"),

  // dashboard + jobs
  stats: () => request<Stats>("/stats"),
  jobs: (params: { status?: JobStatus; minScore?: number } = {}) => {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    if (params.minScore !== undefined) q.set("min_score", String(params.minScore));
    const qs = q.toString();
    return request<Job[]>(`/jobs${qs ? `?${qs}` : ""}`);
  },
  job: (id: number) => request<Job>(`/jobs/${id}`),
  setStatus: (id: number, status: JobStatus, note = "") => request<Job>(`/jobs/${id}`, json("PATCH", { status, note })),
  generateKit: (id: number) =>
    request<{ kit: string; cost_usd: number; cost_summary: string }>(`/jobs/${id}/kit`, { method: "POST" }),

  // agent runs
  startRun: (useAi: boolean) => request<RunState>("/run", json("POST", { use_ai: useAi })),
  runStatus: () => request<RunState>("/run"),

  // settings
  config: () => request<AppConfig>("/config"),
  saveConfig: (cfg: AppConfig) => request<AppConfig>("/config", json("PUT", cfg)),
  resume: () => request<{ name: string | null; characters: number; preview: string }>("/resume"),
  uploadResume: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ saved_as: string; characters: number; preview: string }>("/resume", {
      method: "POST",
      body: form,
    });
  },
};
