"use client";

import { Zap } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { AsyncButton } from "@/components/AsyncButton";
import { swalConfirm, useToast } from "@/components/Toast";
import { api } from "@/lib/api";
import { hasExtension, openAutoApply } from "@/lib/extensionBridge";
import { CHROME_STORE_URL } from "@/lib/site";
import { sparks } from "@/lib/sparks";

/* From the list to applying (user, 2026-12-27): we ask "Start auto apply?" by ourselves when the first list is ready
   (`ask`), and the button stays for later. The work is in the extension panel, so computers only. */

const HOW = "We take them best first: tailor your resume, write the cover letter and fill the company's form. You read it and press Submit yourself.";

export function StartAutoApply({ jobs, ask = false, className }: { jobs: number; ask?: boolean; className: string }) {
  const toast = useToast();
  const asked = useRef(false);

  const start = useCallback(async () => {
    const title = `Start auto apply with your ${jobs === 1 ? "job" : `${jobs} jobs`}?`;
    const [installed, info] = await Promise.all([hasExtension(), api.autoApply.session().catch(() => null)]);
    if (!installed) {
      const add = await swalConfirm({
        title,
        text: `${HOW} It runs in our Chrome extension: add it (or update it), then reload this page and press Start.`,
        confirmText: "Add to Chrome",
        cancelText: "Not now",
        icon: "question",
      });
      if (add) window.open(CHROME_STORE_URL, "_blank", "noopener");
      return;
    }
    const cost = !info || info.free ? "" : ` Each job uses up to ${sparks(info.per_job)}. We stop at ${sparks(info.session?.max_sparks ?? info.max_sparks)}.`;
    if (!(await swalConfirm({ title, text: HOW + cost, confirmText: "Start", cancelText: "Not now", icon: "question" }))) return;
    if (await openAutoApply()) toast("Auto apply started in the panel on the right.");
    else toast("Click the ApplyAlter icon at the top right of Chrome. Your jobs start there.", "info");
  }, [jobs, toast]);

  useEffect(() => {
    if (!ask || asked.current || !window.matchMedia("(min-width: 1024px)").matches) return;
    const t = setTimeout(() => {
      asked.current = true;
      void start();
    }, 1200); // the list is seen first, then the question about it
    return () => clearTimeout(t);
  }, [ask, start]);

  return (
    <AsyncButton type="button" onClick={start} className={`hidden lg:inline-flex ${className}`}>
      <Zap className="h-4 w-4" aria-hidden="true" /> Start auto apply
    </AsyncButton>
  );
}
