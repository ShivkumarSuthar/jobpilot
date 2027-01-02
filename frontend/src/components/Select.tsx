"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

type Opt = { value: string; label: ReactNode; text: string; disabled: boolean };

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

/** Reads <option> children (through arrays and fragments) the same way a native <select> would. */
function readOptions(children: ReactNode, out: Opt[] = []): Opt[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ children?: ReactNode; value?: string | number; disabled?: boolean }>;
    if (el.type === Fragment) return void readOptions(el.props.children, out);
    if (el.type === "option") {
      const text = textOf(el.props.children);
      out.push({
        value: el.props.value != null ? String(el.props.value) : text,
        label: el.props.children,
        text,
        disabled: !!el.props.disabled,
      });
    }
  });
  return out;
}

type SelectProps = {
  value?: string | number | null;
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
  id?: string;
  name?: string;
  title?: string;
  required?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
};

/**
 * Drop-in replacement for a native <select>: same <option> children and the same
 * `onChange(e => e.target.value)` contract, but the open list matches the app design
 * instead of the OS menu. The list renders in a portal so it is never clipped.
 */
export function Select({ value, onChange, children, className = "", style, disabled, id, name, title, ...aria }: SelectProps) {
  const options = readOptions(children);
  const current = value == null ? "" : String(value);
  const selected = options.find((o) => o.value === current) ?? options[0];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const maxH = 300;
    const below = window.innerHeight - r.bottom - 8;
    const up = below < Math.min(maxH, options.length * 38 + 12) && r.top > below;
    setPos({
      position: "fixed",
      left: Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8),
      minWidth: r.width,
      maxHeight: Math.min(maxH, (up ? r.top : below) - 8),
      ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function pick(o: Opt) {
    if (o.disabled) return;
    setOpen(false);
    btnRef.current?.focus();
    if (o.value === current) return;
    const target = { value: o.value, name: name ?? "" };
    onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
  }

  function openList() {
    if (disabled) return;
    setActive(Math.max(0, options.indexOf(selected!)));
    setOpen(true);
  }

  function step(from: number, dir: 1 | -1) {
    for (let i = 1; i <= options.length; i++) {
      const n = (from + dir * i + options.length) % options.length;
      if (!options[n].disabled) return n;
    }
    return from;
  }

  function onKey(e: React.KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === "Escape" || e.key === "Tab") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => step(a, e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive(step(e.key === "Home" ? -1 : 0, e.key === "Home" ? 1 : -1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (options[active]) pick(options[active]);
    } else if (e.key.length === 1) {
      const k = e.key.toLowerCase();
      const n = options.findIndex((o, i) => i > active && !o.disabled && o.text.toLowerCase().startsWith(k));
      const m = n >= 0 ? n : options.findIndex((o) => !o.disabled && o.text.toLowerCase().startsWith(k));
      if (m >= 0) setActive(m);
    }
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        id={id}
        title={title}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={aria["aria-label"]}
        aria-describedby={aria["aria-describedby"]}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        style={style}
        className={`inline-flex min-w-0 items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      >
        <span className="min-w-0 truncate">{selected?.label}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {name && <input type="hidden" name={name} value={current} />}
      {open &&
        pos &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={aria["aria-label"]}
            style={{ ...pos, boxShadow: "var(--shadow-lg)" }}
            className="z-[1000] overflow-y-auto rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-1.5 text-[13px] text-[var(--ink)]"
          >
            {options.map((o, i) => {
              const isSel = o.value === selected?.value;
              return (
                <li
                  key={`${o.value}-${i}`}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  onMouseEnter={() => !o.disabled && setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                  className={`flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-[8px] px-2.5 py-1.5 whitespace-nowrap ${
                    o.disabled ? "cursor-not-allowed opacity-45" : ""
                  } ${i === active && !o.disabled ? "bg-[var(--mint)]" : ""} ${isSel ? "font-semibold" : "font-medium"}`}
                >
                  <span>{o.label}</span>
                  {isSel && <Check className="h-4 w-4 shrink-0 text-[var(--green,currentColor)]" aria-hidden="true" />}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </>
  );
}
