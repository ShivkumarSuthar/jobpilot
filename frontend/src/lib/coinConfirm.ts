import { cachedUser } from "@/components/Nav";
import { swalConfirm } from "@/components/Toast";
import { api, openBuyCoins } from "@/lib/api";
import { trackMoment } from "@/lib/activity";
import { sparks } from "@/lib/sparks";
import type { CoinKind, User } from "@/lib/types";

const DEFAULT_COIN_COSTS: Record<CoinKind, number> = {
  score: 1,
  email: 1,
  linkedin_note: 1,
  social_post: 1,
  form_answer: 1,
  resume_bullet: 1,
  resume_update: 1,
  resume_summary: 1,
  resume_import: 1,
  cover_letter: 2,
  resume_review: 2,
  resume: 3,
  kit: 3,
  interview_prep: 3,
  people: 3,
  warm: 3,
  email_find: 1,
  profile_rewrite: 1,
  mock_interview: 8,
};

/** Sparks an action costs this user, or null when it is free for them (admins not acting as a user). */
export function sparkCost(user: User | null | undefined, kinds: CoinKind[]): number | null {
  if (!user || (user.role === "admin" && !user.act_as_user)) return null;
  return kinds.reduce((sum, k) => sum + (user.coin_rates?.[k] ?? DEFAULT_COIN_COSTS[k] ?? 1), 0);
}

/* No costLabel: buttons never show prices or a low balance (user, 2026-12-19). The confirm dialog
   (confirmCoinAction) states the cost, and when the balance can't cover it the click opens the buy popup. */



export interface CoinConfirmOptions {
  /** Coin action(s) triggered by this click. */
  kinds: CoinKind[];
  /** Human-readable action name, e.g. "tailored resume". */
  action: string;
  /** Set true when regenerating/replacing an existing result. */
  isRedo?: boolean;
  /** Optional short context line shown before the coin notice. */
  summary?: string;
}

/**
 * Ask the user to confirm before running a coin-deducting or re-generation AI action.
 * Shows live coin cost, current balance, and balance remaining after deduction.
 */
/** How long the dialog waits for fresh coin numbers before opening without them. */
const FRESH_WAIT_MS = 300;

export async function confirmCoinAction({ kinds, action, isRedo = false, summary }: CoinConfirmOptions): Promise<boolean> {
  if (kinds.length === 0) return true;
  // Never keep the click waiting on the server: fresh numbers if they arrive within FRESH_WAIT_MS, otherwise
  // the user already loaded for this page (its rates; its balance may be old, so it isn't shown), otherwise a
  // plain "this uses coins" with no number.
  const fresh = api.me().catch(() => null);
  const quick = await Promise.race([fresh, new Promise<null>((r) => setTimeout(() => r(null), FRESH_WAIT_MS))]);
  const cached = quick ? null : await Promise.race([cachedUser().catch(() => null), Promise.resolve(null)]);
  const user = quick ?? cached;
  const exact = !!quick; // balance is only shown from a fresh answer
  const isFreeAdmin = user?.role === "admin" && !user?.act_as_user;

  if (isFreeAdmin) {
    if (!isRedo) return true;
    return swalConfirm({
      title: `Run ${action} again?`,
      text: `${summary ? `${summary} ` : ""}Doing this again will replace the existing result. Do you want to continue?`,
      confirmText: "Yes, run again",
      cancelText: "Cancel",
      icon: "question",
    });
  }

  // no user at all yet: say it costs coins, without a number we'd have to guess
  if (!user) {
    return swalConfirm({
      title: isRedo ? `Run ${action} again?` : `Create ${action}?`,
      text: `${summary ? `${summary} ` : ""}${isRedo ? "This replaces the existing result and uses sparks." : "This uses sparks from your balance."} Do you want to continue?`,
      confirmText: "Yes, continue",
      cancelText: "Cancel",
      icon: "question",
    });
  }

  const totalCoins = kinds.reduce((sum, k) => sum + (user.coin_rates?.[k] ?? DEFAULT_COIN_COSTS[k] ?? 1), 0);
  if (totalCoins <= 0) {
    if (!isRedo) return true;
    return swalConfirm({
      title: `Run ${action} again?`,
      text: `${summary ? `${summary} ` : ""}Doing this again will replace the existing result.`,
      confirmText: "Yes, run again",
      cancelText: "Cancel",
      icon: "question",
    });
  }

  // Not enough: no "continue?" that can only fail. One question, then the usual buy popup (packs + own amount,
  // nothing preset: the user picks how many, user 2026-12-19); they press the button again after paying.
  if (exact && typeof user.coins === "number" && user.coins < totalCoins) {
    const add = await swalConfirm({
      title: "Not enough sparks",
      text: `This ${action} needs ${sparks(totalCoins)} and you have ${user.coins.toLocaleString("en-IN")}. Add more to keep going?`,
      confirmText: "Add sparks",
      cancelText: "Not now",
      icon: "info",
    });
    trackMoment("not_enough_sparks", `${action}: ${add ? "add sparks" : "not now"}`); // Admin -> Users -> Activity
    if (add) openBuyCoins();
    return false;
  }

  const coinWord = sparks(totalCoins);
  let balanceNote = "";
  if (exact && typeof user.coins === "number") {
    const cur = sparks(user.coins);
    if (user.coins < totalCoins) {
      balanceNote = ` Current balance: ${cur} (insufficient sparks).`;
    } else {
      const after = (user.coins - totalCoins).toLocaleString("en-IN");
      balanceNote = ` Current balance: ${cur} (${after} will remain).`;
    }
  }

  const prefix = summary ? `${summary} ` : "";
  if (isRedo) {
    return asked(action, swalConfirm({
      title: `Run ${action} again?`,
      text: `${prefix}Doing this again will overwrite the existing result and deduct ${coinWord} from your balance.${balanceNote} Do you want to continue?`,
      confirmText: `Yes, use ${coinWord}`,
      cancelText: "Cancel",
      icon: "warning",
    }));
  }

  return asked(action, swalConfirm({
    title: `Use ${coinWord} for ${action}?`,
    text: `${prefix}This action will deduct ${coinWord} from your balance.${balanceNote} Do you want to continue?`,
    confirmText: `Yes, use ${coinWord}`,
    cancelText: "Cancel",
    icon: "question",
  }));
}

/** The person saw a spark price and answered: kept for Admin -> Users -> Activity ("cancel" = stopped at the price). */
async function asked(action: string, answer: Promise<boolean>): Promise<boolean> {
  const yes = await answer;
  trackMoment("spark_prompt", `${action}: ${yes ? "yes" : "cancel"}`);
  return yes;
}
