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

const HOW = "We get your best 5 ready, open them one after another and fill the company's form. You read it and press Submit yourself.";

export function StartAutoApply({ jobs, ask = false, className }: { jobs: number; ask?: boolean; className: string }) {
  const toast = useToast();
  const asked = useRef(false);

  const start = useCallback(async () => {
    const title = `Start auto apply with your ${jobs === 1 ? "job" : `${jobs} jobs`}?`;
    const [installed, info] = await Promise.all([hasExtension(), api.autoApply.session().catch(() => null)]);
    if (!installed) {
      // The store's extension only knows the live site: on a developer's computer it can never answer.
      const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
      const add = await swalConfirm({
        title: "Auto apply needs the newest extension",
        text: local
          ? "The Chrome Web Store version doesn't work with localhost. Open chrome://extensions, turn on Developer mode, press Load unpacked and choose the folder frontend/extension. Then press Start auto apply again."
          : "It runs in the ApplyAlter Chrome extension. Not added yet? Add it. Already added? Yours is an older version: open chrome://extensions, turn on Developer mode and press Update. Then press Start auto apply again.",
        confirmText: local ? "OK" : "Open Chrome Web Store",
        cancelText: "Not now",
        icon: "info",
      });
      if (add && !local) window.open(CHROME_STORE_URL, "_blank", "noopener");
      return;
    }
    const cost = !info || info.free ? "" : ` Each job uses up to ${sparks(info.per_job)}, plus ${sparks(info.rates.form_answer)} for each form question AI answers. Preparing stops at ${sparks(info.session?.max_sparks ?? info.max_sparks)}.`;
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
