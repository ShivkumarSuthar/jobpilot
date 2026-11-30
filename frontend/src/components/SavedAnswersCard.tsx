"use client";

import { Check, MessageSquareText, Pencil, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { SavedAnswer } from "@/lib/types";
import { swalConfirm, useToast } from "./Toast";
import { Button, Card, ErrorBox, Skeleton } from "./ui";

/* Answers the user gave to other questions on application forms ("Are you open to night shifts?"). The extension
   fills them again when the same question comes up (outlined in blue). Saved when a form is submitted, if this is
   on. An answer that names a company is used for that company only. Free. */

const inputCls =
  "focus-ring w-full rounded-xl border border-border bg-background px-3 py-2 text-sm transition placeholder:text-muted/70 focus:border-accent";

export function SavedAnswersCard() {
  const [rows, setRows] = useState<SavedAnswer[] | null>(null);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const [busy, setBusy] = useState<number | "all" | null>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .savedAnswers()
      .then((d) => {
        setRows(d.answers);
        setRemember(d.remember_answers);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load your saved answers"));
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows || []).filter((r) => !needle || r.question.toLowerCase().includes(needle) || r.answer.toLowerCase().includes(needle));
  }, [rows, q]);

  async function toggle(on: boolean) {
    setRemember(on);
    try {
      await api.setRememberAnswers(on);
      toast(on ? "ApplyAlter will remember your answers" : "New answers won't be saved");
    } catch (e) {
      setRemember(!on);
      toast(e instanceof Error ? e.message : "Couldn't change it", "error");
    }
  }

  async function save() {
    if (!editing) return;
    setBusy(editing.id);
    try {
      await api.editSavedAnswer(editing.id, editing.text);
      setRows((r) => (r ? r.map((x) => (x.id === editing.id ? { ...x, answer: editing.text.trim() } : x)) : r));
      setEditing(null);
      toast("Answer saved");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: number) {
    setBusy(id);
    try {
      await api.deleteSavedAnswer(id);
      setRows((r) => (r ? r.filter((x) => x.id !== id) : r));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't delete", "error");
    } finally {
      setBusy(null);
    }
  }

  async function removeAll() {
    const ok = await swalConfirm({ title: "Delete all saved answers?", text: "The extension won't fill them any more. This can't be undone.", confirmText: "Delete all" });
    if (!ok) return;
    setBusy("all");
    try {
      await api.deleteAllSavedAnswers();
      setRows([]);
      toast("All saved answers deleted");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't delete", "error");
    } finally {
      setBusy(null);
    }
  }

  if (error && !rows) return <ErrorBox message={error} />;
  if (!rows) return <Skeleton className="h-48 !rounded-2xl" />;

  return (
    <Card>
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <MessageSquareText className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Saved answers</h2>
          <p className="text-sm text-muted">
            Answers you gave to other questions on application forms. The extension fills them again when the same
            question comes up, outlined in blue. An answer that names a company is used for that company only.
          </p>
        </div>
      </div>

      <label className="mb-4 flex items-center gap-2.5 text-sm">
        <input type="checkbox" checked={remember} onChange={(e) => toggle(e.target.checked)} className="h-4 w-4" />
        Remember my answers when I submit a form
      </label>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">
          Nothing saved yet. When you submit a form filled with the extension, the answers you typed yourself are saved
          here. Personal questions (gender, category, birth date...), consent boxes and ID numbers are never saved.
        </p>
      ) : (
        <>
          {rows.length > 6 && (
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions and answers" className={`${inputCls} pl-9`} />
            </div>
          )}
          <ul className="divide-y divide-border rounded-xl border border-border">
            {shown.map((r) => (
              <li key={r.id} className="space-y-1.5 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium">{r.question}</p>
                  <div className="flex shrink-0 gap-1">
                    {editing?.id !== r.id && (
                      <button
                        type="button"
                        onClick={() => setEditing({ id: r.id, text: r.answer })}
                        className="focus-ring rounded-lg p-1.5 text-muted hover:text-foreground"
                        aria-label="Edit answer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => remove(r.id)}
                      disabled={busy === r.id}
                      className="focus-ring rounded-lg p-1.5 text-muted hover:text-foreground disabled:opacity-50"
                      aria-label="Delete answer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {editing?.id === r.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={editing.text}
                      onChange={(e) => setEditing({ id: r.id, text: e.target.value })}
                      rows={Math.min(8, Math.max(2, Math.ceil(editing.text.length / 70)))}
                      className={inputCls}
                      aria-label="Answer"
                    />
                    <div className="flex gap-2">
                      <Button size="sm" variant="primary" onClick={save} loading={busy === r.id} disabled={!editing.text.trim()}>
                        <Check className="h-3.5 w-3.5" /> Save
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                        <X className="h-3.5 w-3.5" /> Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm whitespace-pre-line text-foreground/85">{r.answer}</p>
                )}
                <p className="text-xs text-muted">
                  {r.company ? `For ${r.company} only` : "Any job"}
                  {r.uses ? ` · filled ${r.uses} time${r.uses === 1 ? "" : "s"}` : ""}
                </p>
              </li>
            ))}
            {shown.length === 0 && <li className="p-3.5 text-sm text-muted">No saved answer matches “{q}”.</li>}
          </ul>
          <div className="mt-3 flex justify-end">
            <Button size="sm" variant="secondary" onClick={removeAll} loading={busy === "all"}>
              <Trash2 className="h-3.5 w-3.5" /> Delete all
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
