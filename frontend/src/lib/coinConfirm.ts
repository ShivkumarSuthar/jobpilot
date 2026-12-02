import { swalConfirm } from "@/components/Toast";
import { api } from "@/lib/api";
import type { CoinKind } from "@/lib/types";

const DEFAULT_COIN_COSTS: Record<CoinKind, number> = {
  score: 1,
  email: 1,
  linkedin_note: 1,
  social_post: 1,
  form_answer: 1,
  resume_bullet: 1,
  resume_summary: 1,
  resume_import: 1,
  cover_letter: 2,
  resume_review: 2,
  resume: 3,
  kit: 3,
  interview_prep: 3,
  people: 3,
  warm: 3,
  mock_interview: 8,
};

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
export async function confirmCoinAction({ kinds, action, isRedo = false, summary }: CoinConfirmOptions): Promise<boolean> {
  if (kinds.length === 0) return true;
  const user = await api.me().catch(() => null);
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

  const totalCoins = kinds.reduce((sum, k) => sum + (user?.coin_rates?.[k] ?? DEFAULT_COIN_COSTS[k] ?? 1), 0);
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

  const coinWord = totalCoins === 1 ? "1 coin" : `${totalCoins} coins`;
  let balanceNote = "";
  if (typeof user?.coins === "number") {
    const cur = user.coins.toLocaleString("en-IN");
    if (user.coins < totalCoins) {
      balanceNote = ` Current balance: ${cur} coins (insufficient coins).`;
    } else {
      const after = (user.coins - totalCoins).toLocaleString("en-IN");
      balanceNote = ` Current balance: ${cur} coins (${after} will remain).`;
    }
  }

  const prefix = summary ? `${summary} ` : "";
  if (isRedo) {
    return swalConfirm({
      title: `Run ${action} again?`,
      text: `${prefix}Doing this again will overwrite the existing result and deduct ${coinWord} from your balance.${balanceNote} Do you want to continue?`,
      confirmText: `Yes, use ${coinWord}`,
      cancelText: "Cancel",
      icon: "warning",
    });
  }

  return swalConfirm({
    title: `Use ${coinWord} for ${action}?`,
    text: `${prefix}This action will deduct ${coinWord} from your balance.${balanceNote} Do you want to continue?`,
    confirmText: `Yes, use ${coinWord}`,
    cancelText: "Cancel",
    icon: "question",
  });
}
