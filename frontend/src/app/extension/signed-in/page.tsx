import { CheckCircle2 } from "lucide-react";
import Link from "next/link";

/* Where a Google / LinkedIn sign-in started in the extension ends (next=/extension/signed-in). The panel watches
   this tab: as soon as it lands here it closes it and returns the user to the tab they came from, so this page is
   only seen for a moment. If the panel isn't watching any more (closed, or the tab was left for 30 minutes), the
   text says what to do and the link goes on to the web app. */
export default function ExtensionSignedInPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
      <CheckCircle2 className="h-12 w-12 text-success" aria-hidden="true" />
      <h1 className="text-xl font-semibold">You&apos;re signed in</h1>
      <p className="text-sm text-muted">Taking you back to where you were… If nothing happens, close this tab and open the ApplyAlter panel.</p>
      <Link href="/dashboard" className="text-sm underline">
        Go to ApplyAlter instead
      </Link>
    </main>
  );
}
