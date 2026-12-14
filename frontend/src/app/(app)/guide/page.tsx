import { redirect } from "next/navigation";

/* The Daily guide page is gone: "Do these today" on the dashboard does the same with real data, and the
   fake-hiring tips are on the Jobs page. Old links (emails, the extension) land on the dashboard. */
export default function GuidePage() {
  redirect("/dashboard");
}
