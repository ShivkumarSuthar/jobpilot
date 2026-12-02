import type { ResumeTemplateId, TailoredResume } from "./types";

const STORAGE_KEY = "applyalter:resume-preview";

export interface ResumePreviewSnapshot {
  resume: TailoredResume;
  template: ResumeTemplateId;
  isSample?: boolean;
  savedAt: number;
}

export function saveResumePreview(snapshot: Omit<ResumePreviewSnapshot, "savedAt">): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...snapshot, savedAt: Date.now() }));
  } catch {
    /* ignore storage quota errors */
  }
}

export function loadResumePreview(): ResumePreviewSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResumePreviewSnapshot;
    if (!parsed || typeof parsed !== "object" || !parsed.resume) return null;
    return parsed;
  } catch {
    return null;
  }
}
