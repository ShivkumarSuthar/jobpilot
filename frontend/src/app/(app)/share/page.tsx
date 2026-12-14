import { redirect } from "next/navigation";

/* "Get found" is a tab on the Resume page now (one job, one place); old links and bookmarks land there. */
export default function SharePage() {
  redirect("/score?tab=found");
}
