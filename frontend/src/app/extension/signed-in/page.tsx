import Link from "next/link";
import { ResultCard, SmallPage } from "@/components/ResultCard";
import { buttonClass } from "@/components/ui";

/* Where a Google sign-in started in the extension ends (next=/extension/signed-in). The panel watches
   this tab: as soon as it lands here it closes it and returns the user to the tab they came from, so this page is
   only seen for a moment. If the panel isn't watching any more (closed, or the tab was left for 30 minutes), the
   text says what to do and the button goes on to the web app. */
export default function ExtensionSignedInPage() {
  return (
    <SmallPage>
      <ResultCard
        tone="done"
        title="You're signed in"
        action={
          <Link href="/dashboard" className={buttonClass("secondary", "lg", "w-full")}>
            Open my dashboard
          </Link>
        }
      >
        Taking you back to the page you came from. If nothing happens, close this tab and open ApplyAlter there again.
      </ResultCard>
    </SmallPage>
  );
}
