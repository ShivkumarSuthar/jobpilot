"use client";

import { useCallback, useRef } from "react";

/* Field checks with our own red bubble instead of Chrome's grey one (which can't be styled). The form keeps its
   required/type/minLength rules; noValidate only turns Chrome's bubble off. On submit the first field that breaks a
   rule gets a red border and a bubble under it (it floats over the next field, nothing moves); typing in it or
   leaving it closes the bubble. Server answers (wrong password...) look the same: components/FormError.tsx.
   The extension has the same look and words (withFieldTips / fieldProblem in extension/panel.js): keep them in step.

   Usage: const tips = useFieldTips();  <div className="relative" ref={tips.host}><form ref={tips.form} noValidate ...>
   The bubble goes in the host div, next to the form, so React never meets a node it didn't make. */

export function fieldProblem(input: HTMLInputElement): [string, string] | null {
  const v = input.validity;
  if (v.valid) return null;
  const ac = input.getAttribute("autocomplete") || "";
  const isPass = /password/.test(ac);
  const isEmail = input.type === "email";
  if (v.valueMissing) {
    if (input.type === "checkbox") return ["Tick this box first", "To continue"];
    if (isEmail) return ["Add your email", "Like name@gmail.com"];
    if (isPass) return ["Add your password", ac === "new-password" ? "At least 8 characters" : ""];
    if (ac === "name") return ["Add your name", "Like Asha Sharma"];
    if (ac === "one-time-code") return ["Add the code", input.inputMode === "text" ? "One of your recovery codes" : "From your authenticator app"];
    return ["Fill this in", ""];
  }
  if (v.typeMismatch && isEmail) {
    const val = input.value.trim();
    if (!val.includes("@")) return ["Email needs an @", "Like name@gmail.com"];
    if (!/@[^@]+\.[^@]+$/.test(val)) return ["Email is missing its ending", "Like name@gmail.com"];
    return ["Check this email", "Like name@gmail.com"];
  }
  if (v.tooShort) return [`At least ${input.minLength} characters`, `You've typed ${input.value.length}`];
  if (v.tooLong) return [`At most ${input.maxLength} characters`, ""];
  return [input.validationMessage || "Check this", ""];
}

const ICON =
  '<svg width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#fff"/><path d="M12 6.8v6.4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17" r="1.5" fill="currentColor"/></svg>';

export function useFieldTips() {
  const hostRef = useRef<HTMLElement | null>(null);
  const close = useRef<() => void>(() => {});

  const host = useCallback((el: HTMLElement | null) => {
    hostRef.current = el;
  }, []);

  const form = useCallback((f: HTMLFormElement | null) => {
    if (!f) return;
    f.noValidate = true;
    let tip: { el: HTMLElement; input: HTMLInputElement } | null = null;
    const shut = () => {
      if (!tip) return;
      tip.input.classList.remove("ft-bad");
      tip.input.removeAttribute("aria-invalid");
      tip.input.removeAttribute("aria-describedby");
      tip.input.removeEventListener("input", shut);
      tip.input.removeEventListener("blur", shut);
      tip.el.remove();
      tip = null;
    };
    close.current = shut;
    // Capture on the form itself: runs before React's onSubmit (which listens at the root) and stops it.
    const onSubmit = (e: Event) => {
      shut();
      const bad = [...f.querySelectorAll("input")].find((el) => !el.validity.valid);
      const box = hostRef.current;
      if (!bad || !box) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const [title, hint] = fieldProblem(bad) ?? ["Check this", ""];
      const id = `ft-${Math.random().toString(36).slice(2, 8)}`;
      const el = document.createElement("div");
      el.className = "ft-tip";
      el.id = id;
      el.setAttribute("role", "alert");
      const ic = document.createElement("span");
      ic.className = "ft-ic";
      ic.setAttribute("aria-hidden", "true");
      ic.innerHTML = ICON;
      const text = document.createElement("span");
      const b = document.createElement("b");
      b.textContent = title;
      text.append(b);
      if (hint) {
        const s = document.createElement("span");
        s.textContent = hint;
        text.append(s);
      }
      el.append(ic, text);
      const hr = box.getBoundingClientRect();
      const ir = bad.getBoundingClientRect();
      el.style.top = `${ir.bottom - hr.top + 10}px`;
      el.style.left = `${ir.left - hr.left + 12}px`;
      el.style.maxWidth = `${Math.max(160, hr.right - ir.left - 24)}px`;
      box.append(el);
      bad.classList.add("ft-bad");
      bad.setAttribute("aria-invalid", "true");
      bad.setAttribute("aria-describedby", id);
      bad.addEventListener("input", shut);
      bad.addEventListener("blur", shut);
      tip = { el, input: bad };
      bad.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest" });
    };
    f.addEventListener("submit", onSubmit, true);
    return () => {
      shut();
      f.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  return { host, form, close: () => close.current() };
}
