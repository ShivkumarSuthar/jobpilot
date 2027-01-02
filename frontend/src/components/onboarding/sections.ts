export type SectionId = "resume" | "roles" | "experience" | "skills" | "education" | "review";

/** The steps of setup, for the flow and for what shows while it loads. */
export const SECTIONS: { id: SectionId; num: number; label: string }[] = [
  { id: "resume", num: 1, label: "Upload resume" },
  { id: "roles", num: 2, label: "Target roles & cities" },
  { id: "experience", num: 3, label: "Experience & CTC" },
  { id: "skills", num: 4, label: "Skills & years" },
  { id: "education", num: 5, label: "Education & contact" },
  { id: "review", num: 6, label: "Verify & finish" },
];
