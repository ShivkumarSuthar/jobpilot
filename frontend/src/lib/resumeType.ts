/**
 * The resume type system, copied from backend agent/pdf.py (TYPE, SPACE, COMPACT, MARGIN, FONT_SETS, FIT_STEPS)
 * so the website preview looks like the PDF the user downloads. Numbers are PDF points: CSS `pt` is the same unit
 * (A4 = 595pt = the 794px sheet), so they are used as-is. test_apply.py checks these match pdf.py.
 */
import type { CSSProperties } from "react";

export const RESUME_TYPE: Record<string, [number, number]> = {
  name: [22.0, 1.15],
  headline: [11.5, 1.3],
  contact: [9.0, 1.4],
  heading: [11.0, 1.2],
  title: [10.5, 1.3],
  meta: [9.5, 1.3],
  body: [10.0, 1.4],
};
export const RESUME_SPACE: Record<string, number> = {
  after_name: 4.0,
  after_headline: 6.0,
  before_heading: 14.0,
  under_heading: 3.0,
  after_heading: 6.0,
  between_items: 10.0,
  after_title: 2.0,
  after_meta: 4.0,
  between_bullets: 2.0,
};
export const RESUME_COMPACT = { size: -0.5, lead: -0.1, space: 0.75, x: 40.0, y: 36.0 };
export const RESUME_MARGIN = { x: 48.0, y: 44.0 };
export const RESUME_BULLET_INDENT = 14.0;
export const RESUME_MIN_BODY = 9.0;
/** (space, line height, text size) multipliers tried in order to fit a 2-page resume on 1 page. */
export const RESUME_FIT_STEPS: [number, number, number][] = [
  [0.8, 1.0, 1.0],
  [0.65, 0.95, 1.0],
  [0.55, 0.92, 0.97],
  [0.5, 0.9, 0.94],
  [0.45, 0.88, 0.9],
];
/** Each layout's font (pdf.py TEMPLATE_FONT) and that font's size factor (FONT_SETS). */
export const RESUME_TEMPLATE_FONT: Record<string, "newsreader" | "jakarta" | "geist"> = {
  classic: "newsreader",
  modern: "jakarta",
  compact: "geist",
  skills: "geist",
};
export const RESUME_FONT_FACTOR: Record<string, number> = { newsreader: 1.0, jakarta: 0.96, geist: 1.0 };

type Step = [number, number, number];
const NORMAL: Step = [1, 1, 1];

/** Fit step n (0 = normal size, 1.. = RESUME_FIT_STEPS[n-1]) is allowed only while body text stays >= MIN_BODY. */
export function fitStepAllowed(template: string, n: number): boolean {
  if (n <= 0) return true;
  const step = RESUME_FIT_STEPS[n - 1];
  if (!step) return false;
  const compact = template === "compact" || template === "skills";
  const body = RESUME_TYPE.body[0] + (compact ? RESUME_COMPACT.size : 0);
  return body * step[2] >= RESUME_MIN_BODY - 1e-6;
}

/** CSS variables for one layout + fit step, the same maths as pdf.py type_for(). */
export function resumeTypeVars(template: string, fitStep = 0): CSSProperties {
  const [spaceK, leadK, sizeK] = (fitStep > 0 && RESUME_FIT_STEPS[fitStep - 1]) || NORMAL;
  const compact = template === "compact" || template === "skills";
  const f = RESUME_FONT_FACTOR[RESUME_TEMPLATE_FONT[template] ?? "newsreader"] ?? 1;
  const v: Record<string, string> = {};
  for (const [role, [size0, lead0]] of Object.entries(RESUME_TYPE)) {
    const size = (size0 + (compact ? RESUME_COMPACT.size : 0)) * sizeK * f;
    const lead = Math.max(1.1, (lead0 + (compact && role !== "name" && role !== "heading" ? RESUME_COMPACT.lead : 0)) * leadK);
    v[`--${role}-fs`] = `${size.toFixed(3)}pt`;
    v[`--${role}-lh`] = `${(size * lead).toFixed(3)}pt`;
  }
  const sp = (compact ? RESUME_COMPACT.space : 1) * spaceK;
  for (const [k, n] of Object.entries(RESUME_SPACE)) v[`--${k.replace(/_/g, "-")}`] = `${(n * sp).toFixed(3)}pt`;
  v["--indent"] = `${RESUME_BULLET_INDENT * (compact ? 0.85 : 1)}pt`;
  v["--mx"] = `${compact ? RESUME_COMPACT.x : RESUME_MARGIN.x}pt`;
  v["--my"] = `${((compact ? RESUME_COMPACT.y : RESUME_MARGIN.y) * Math.max(0.8, spaceK)).toFixed(3)}pt`;
  return v as CSSProperties;
}
