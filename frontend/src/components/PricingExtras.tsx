import Link from "next/link";
import type { ApiPricing } from "@/lib/landingConfig";
import { sparks } from "@/lib/sparks";

/** Shared by the three public pricing sections (home, /chrome-extension, /pricing) so they all say the same
 * thing about what can really be bought today. Numbers come from the live billing config. */

/** "Your own amount": the same limits as the Buy popup and checkout (coins.custom_limits). */
export function CustomAmountStrip({
  custom,
  billingEnabled,
  className = "",
}: {
  custom: ApiPricing["custom"] | null;
  billingEnabled: boolean;
  className?: string;
}) {
  if (!custom) return null;
  return (
    <div
      className={`flex flex-col gap-4 rounded-[20px] border border-dashed border-[var(--line)] bg-[var(--surface)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 ${className}`}
    >
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <b className="text-[18px] font-bold">Your own amount</b>
          <span className="text-[15px] font-semibold tabular-nums">
            from ₹{custom.min_inr.toLocaleString("en-IN")}
          </span>
        </p>
        <p className="mt-1.5 max-w-[640px] text-[14px] leading-[1.55] text-body">
          Type how many sparks you want, from {custom.min_coins.toLocaleString("en-IN")} up to{" "}
          {custom.max_coins.toLocaleString("en-IN")}. The price follows the rate of the biggest pack your number
          reaches, and if a pack gives as many sparks for the same money, we show it before you pay.
        </p>
      </div>
      <Link
        href="/signup"
        className="focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] px-4 text-[15px] font-semibold whitespace-nowrap shadow-[inset_0_0_0_1.5px_var(--foreground)] transition hover:bg-[var(--mint)]"
      >
        {billingEnabled ? "Choose amount" : "Start free"}
      </Link>
    </div>
  );
}

/** Payments switched off (Admin -> Billing, or no Razorpay key): say so plainly instead of letting the packs
 * look buyable. Renders nothing while payments are on. */
export function PaymentsClosedNote({ billing, billingEnabled, className = "" }: {
  billing: ApiPricing;
  billingEnabled: boolean;
  className?: string;
}) {
  if (billingEnabled) return null;
  const daily = billing.daily_enabled && billing.daily_coins > 0 ? billing.daily_coins : 0;
  return (
    <p
      role="note"
      className={`rounded-[14px] border border-[var(--line)] bg-[var(--mint)]/60 px-4 py-3 text-[14px] leading-[1.55] text-[var(--foreground)] ${className}`}
    >
      <b>Buying sparks isn&apos;t open yet.</b> For now everyone uses free sparks: {sparks(billing.signup_coins)} when you
      sign up{daily > 0 ? <>, plus {sparks(daily)} every weekday</> : null}. The packs below show the prices that will
      apply.
    </p>
  );
}

/** The listed rates are what an action costs at least: a very long resume or job post can need a few more
 * sparks once the real AI cost is known (coins.settle_extra). */
export const STARTING_PRICE_NOTE =
  "These are starting prices: a very long resume or job post can use a few more sparks.";
