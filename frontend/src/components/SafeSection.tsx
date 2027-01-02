"use client";

import { RotateCcw, X } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "@/lib/reportError";
import { ReportProblem } from "./ReportProblem";

/* Keeps one broken part from taking the whole page down. If anything inside throws while rendering, only this
   part shows a short note with "Try again"; the rest of the page keeps working. The error is reported to the
   admin (Admin -> Errors), like a page crash.

   <SafeSection name="Coin history">...</SafeSection>          a card-sized note
   <SafeSection name="Sidebar" quiet>...</SafeSection>          nothing at all (navigation, banners, popups)

   `resetKey`: when it changes (e.g. the page path), a broken part tries again by itself. */
type Props = {
  name: string;
  children: ReactNode;
  quiet?: boolean;
  resetKey?: unknown;
};
type State = { error: Error | null; key: unknown; dismissed: boolean };

export class SafeSection extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey, dismissed: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error, dismissed: false };
  }

  static getDerivedStateFromProps(
    props: Props,
    state: State,
  ): Partial<State> | null {
    return props.resetKey !== state.key
      ? { error: null, key: props.resetKey, dismissed: false }
      : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const where = new Error(`[${this.props.name}] ${error.message}`);
    where.stack = `${error.stack ?? ""}\n${info.componentStack ?? ""}`;
    reportError(where);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.quiet || this.state.dismissed) return null;
    return (
      <div
        role="alert"
        className="flex items-start justify-between gap-3 rounded-[16px] border border-border bg-surface px-5 py-4 text-sm"
      >
        <div className="min-w-0 flex-1">
          <p className="font-medium">{this.props.name} couldn&apos;t load.</p>
          <p className="mt-0.5 text-muted">
            It has been reported. The rest of the page still works.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ error: null, dismissed: false })}
            className="focus-ring mt-3 inline-flex items-center gap-1.5 rounded-[8px] border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface-2"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Try again
          </button>
          <ReportProblem message={`${this.props.name} couldn't load: ${this.state.error.message}`.slice(0, 500)} compact />
        </div>
        <button
          type="button"
          onClick={() => this.setState({ dismissed: true })}
          aria-label="Dismiss error"
          title="Dismiss"
          className="focus-ring -mr-1 shrink-0 rounded-[8px] p-1 text-muted transition hover:bg-surface-2 hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
}
