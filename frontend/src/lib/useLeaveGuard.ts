"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { swalConfirm } from "@/components/Toast";

/** While `dirty`: leaving by a link in the app, or closing or reloading the tab, asks first. `inside` = addresses that are
 *  still this page (nothing is lost there); `onLeave` runs when the user leaves anyway. */
export function useLeaveGuard(dirty: boolean, where: string, inside: (pathname: string) => boolean, onLeave?: () => void) {
  const router = useRouter();
  const ref = useRef({ inside, onLeave });
  ref.current = { inside, onLeave };
  useEffect(() => {
    if (!dirty) return;
    const onClose = (e: BeforeUnloadEvent) => e.preventDefault();
    const onLink = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank") return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || ref.current.inside(url.pathname)) return;
      e.preventDefault();
      e.stopPropagation(); // before the link, and before the next page's skeleton (NavProgress)
      void swalConfirm({
        title: "Leave without saving?",
        text: `You changed something in ${where}. It is lost if you leave now.`,
        confirmText: "Leave",
        cancelText: "Stay here",
        icon: "warning",
      }).then((leave) => {
        if (!leave) return;
        ref.current.onLeave?.();
        router.push(url.pathname + url.search + url.hash);
      });
    };
    window.addEventListener("beforeunload", onClose);
    window.addEventListener("click", onLink, true);
    return () => {
      window.removeEventListener("beforeunload", onClose);
      window.removeEventListener("click", onLink, true);
    };
  }, [dirty, router, where]);
}
