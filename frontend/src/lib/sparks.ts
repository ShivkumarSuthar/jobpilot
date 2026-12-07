/* The name users see for the app's credits. Internally (API, database, code) they are still "coins"; only the
   words on screen say "sparks". To rename again, change these and search the UI text for "spark". */
export const SPARK = "spark";
export const SPARKS = "sparks";
export const SPARKS_TITLE = "Sparks";

/** "1 spark", "450 sparks" (Indian digit grouping). */
export function sparks(n: number): string {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? SPARK : SPARKS}`;
}
