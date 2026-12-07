"use client";

import { AlertTriangle, Calculator, Check, Info, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Portal } from "@/components/Portal";
import { Button } from "@/components/ui";
import type { CoinConfig } from "@/lib/types";

export type PlanTarget = "c99" | "c199" | "c499" | "free";

const FALLBACK_COST_PER_COIN = 0.055; // Claude Haiku 5.5 baseline (~Rs 0.055 / coin)
const NUM_CLS =
  "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tabular-nums";

const rs = (n: number, d = 2) =>
  `₹${(Number.isFinite(n) ? n : 0).toLocaleString("en-IN", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;

function roundClean(coins: number, cleanStep: boolean): number {
  const safe = Math.max(1, Math.floor(coins));
  if (!cleanStep || safe < 50) return safe;
  return Math.max(50, Math.floor(safe / 50) * 50);
}

export function CoinCalculatorModal({
  open,
  onClose,
  packs,
  signupCoins,
  rates,
  economics,
  saving,
  onApply,
  onApplyAndSave,
}: {
  open: boolean;
  onClose: () => void;
  packs: { code: string; name: string; price_inr: number; coins: number }[];
  signupCoins: number;
  rates: { kind: string; coins: number }[];
  economics: CoinConfig["economics"];
  saving: boolean;
  onApply: (patch: { plan: PlanTarget; price_inr?: number; coins: number }) => void;
  onApplyAndSave: (patch: { plan: PlanTarget; price_inr?: number; coins: number }) => Promise<void>;
}) {
  if (!open) return null;
  return (
    <CoinCalculatorBody
      onClose={onClose}
      packs={packs}
      signupCoins={signupCoins}
      rates={rates}
      economics={economics}
      saving={saving}
      onApply={onApply}
      onApplyAndSave={onApplyAndSave}
    />
  );
}

function CoinCalculatorBody({
  onClose,
  packs,
  signupCoins,
  rates,
  economics,
  saving,
  onApply,
  onApplyAndSave,
}: Omit<Parameters<typeof CoinCalculatorModal>[0], "open">) {
  const defaultLiveCost = economics.avg_cost_per_coin_inr ?? FALLBACK_COST_PER_COIN;
  const gstDefault = economics.gst_rate ?? 0.18;
  const feeDefault = economics.razorpay_fee ?? 0.0236;

  const [plan, setPlan] = useState<PlanTarget>("c199");
  const [costPerCoin, setCostPerCoin] = useState<number>(() => Number(defaultLiveCost.toFixed(4)));
  const [includeGst, setIncludeGst] = useState(true);
  const [includeFee, setIncludeFee] = useState(true);

  const initialPack = packs.find((p) => p.code === "c199") ?? packs[0];
  const [paidMode, setPaidMode] = useState<"margin" | "manual">("margin");
  const [priceInr, setPriceInr] = useState<number>(initialPack?.price_inr ?? 199);
  const [targetMargin, setTargetMargin] = useState<number>(65);
  const [manualCoins, setManualCoins] = useState<number>(initialPack?.coins ?? 1000);
  const [roundTo50, setRoundTo50] = useState<boolean>(true);

  const [freeMode, setFreeMode] = useState<"budget" | "coins">("budget");
  const [monthlyBudget, setMonthlyBudget] = useState<number>(2000);
  const [expectedSignups, setExpectedSignups] = useState<number>(() =>
    Math.max(100, economics.monthly_signups || 250),
  );
  const [freeUsagePct, setFreeUsagePct] = useState<number>(65);
  const [manualFreeCoins, setManualFreeCoins] = useState<number>(signupCoins);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const packByCode = useMemo(
    () => Object.fromEntries(packs.map((p) => [p.code, p])),
    [packs],
  );

  // Full job workflow cost in coins: score + tailored resume + cover letter + HR email
  const fullAppCoins = useMemo(() => {
    const byKind = Object.fromEntries(rates.map((r) => [r.kind, r.coins]));
    return Math.max(1, (byKind.score ?? 1) + (byKind.resume ?? 3) + (byKind.cover_letter ?? 2) + (byKind.email ?? 1));
  }, [rates]);

  function selectPlan(next: PlanTarget) {
    setPlan(next);
    if (next === "free") {
      setManualFreeCoins(signupCoins);
      return;
    }
    const p = packByCode[next];
    if (p) {
      setPriceInr(p.price_inr);
      setManualCoins(p.coins);
    }
  }

  const safeCost = Math.max(0.001, costPerCoin || FALLBACK_COST_PER_COIN);
  const gstDivisor = includeGst ? 1 + gstDefault : 1;
  const feeMult = includeFee ? 1 - feeDefault : 1;

  // Paid plan calculations
  const paidCalc = useMemo(() => {
    const gross = Math.max(1, priceInr || 1);
    const afterGst = gross / gstDivisor;
    const gstAmount = gross - afterGst;
    const feeAmount = afterGst * (1 - feeMult);
    const netInHand = afterGst * feeMult;

    let coinsOut: number;
    if (paidMode === "margin") {
      const clampedMargin = Math.min(95, Math.max(-100, targetMargin));
      const allowedAiSpend = Math.max(0, netInHand * (1 - clampedMargin / 100));
      coinsOut = roundClean(allowedAiSpend / safeCost, roundTo50);
    } else {
      coinsOut = Math.max(1, Math.floor(manualCoins || 1));
    }

    const aiCost = coinsOut * safeCost;
    const profit = netInHand - aiCost;
    const marginPct = netInHand > 0 ? (profit / netInHand) * 100 : -100;
    const sellPerCoin = gross / coinsOut;
    const netPerCoin = netInHand / coinsOut;

    return {
      gross,
      gstAmount,
      feeAmount,
      netInHand,
      coinsOut,
      aiCost,
      profit,
      marginPct,
      sellPerCoin,
      netPerCoin,
      fullApps: Math.floor(coinsOut / fullAppCoins),
    };
  }, [priceInr, gstDivisor, feeMult, paidMode, targetMargin, manualCoins, roundTo50, safeCost, fullAppCoins]);

  // Free plan calculations (Revenue = ₹0; every used coin is acquisition loss / burn)
  const freeCalc = useMemo(() => {
    const signups = Math.max(1, Math.floor(expectedSignups || 1));
    const usageFrac = Math.min(1, Math.max(0.05, (freeUsagePct || 65) / 100));

    let freeCoins: number;
    if (freeMode === "budget") {
      const budget = Math.max(0, monthlyBudget || 0);
      const allowedPerUser = budget / signups;
      const raw = allowedPerUser / (safeCost * usageFrac);
      freeCoins = raw < 10 ? Math.max(0, Math.floor(raw)) : Math.floor(raw / 5) * 5;
    } else {
      freeCoins = Math.max(0, Math.floor(manualFreeCoins || 0));
    }

    const realisticLossPerUser = freeCoins * usageFrac * safeCost;
    const worstLossPerUser = freeCoins * safeCost;
    const monthlyRealisticBurn = realisticLossPerUser * signups;
    const monthlyWorstBurn = worstLossPerUser * signups;

    // Break-even vs Popular pack net profit
    const pop = packByCode.c199;
    const popNet = pop ? (pop.price_inr / gstDivisor) * feeMult : 199;
    const popProfit = pop ? Math.max(1, popNet - pop.coins * safeCost) : 100;
    const buyersNeeded = monthlyRealisticBurn > 0 ? Math.ceil(monthlyRealisticBurn / popProfit) : 0;
    const conversionNeededPct = monthlyRealisticBurn > 0 ? Math.min(100, (buyersNeeded / signups) * 100) : 0;

    return {
      freeCoins,
      realisticLossPerUser,
      worstLossPerUser,
      monthlyRealisticBurn,
      monthlyWorstBurn,
      buyersNeeded,
      conversionNeededPct,
      fullApps: Math.floor(freeCoins / fullAppCoins),
    };
  }, [expectedSignups, freeUsagePct, freeMode, monthlyBudget, manualFreeCoins, safeCost, packByCode, gstDivisor, feeMult, fullAppCoins]);

  const currentPatch =
    plan === "free"
      ? { plan, coins: freeCalc.freeCoins }
      : { plan, price_inr: Math.round(paidCalc.gross), coins: paidCalc.coinsOut };

  const activePlanName = plan === "free" ? "Free Signup" : packByCode[plan]?.name ?? plan;

  return (
    <Portal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-label="Spark pricing and profit calculator"
        onClick={onClose}
      >
        <div
          className="card max-h-[92vh] w-full max-w-2xl overflow-y-auto p-5 sm:p-6"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
                <Calculator className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold tracking-tight sm:text-lg">
                  Profit &amp; Spark Pricing Calculator
                </h2>
                <p className="text-xs text-muted">
                  Real AI cost, GST &amp; Razorpay fees ke hisaab se sparks aur free-tier loss calculate karein.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close calculator"
              className="focus-ring rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Plan Selector */}
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium text-muted uppercase">1. Choose plan / tier</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(["c99", "c199", "c499", "free"] as PlanTarget[]).map((id) => {
                const active = plan === id;
                const p = id === "free" ? null : packByCode[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectPlan(id)}
                    className={`focus-ring rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-surface hover:border-foreground/50"
                    }`}
                  >
                    <span className="block text-xs font-semibold">
                      {id === "free" ? "Free Signup" : p?.name ?? id}
                    </span>
                    <span className={`block text-[11px] tabular-nums ${active ? "opacity-80" : "text-muted"}`}>
                      {id === "free" ? `${signupCoins} free sparks` : `₹${p?.price_inr ?? 0} · ${p?.coins ?? 0} sparks`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Shared AI cost basis */}
          <div className="mt-4 rounded-xl border border-border bg-surface-2/60 p-3.5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="min-w-[180px] flex-1 text-xs">
                <span className="mb-1 flex items-center gap-1.5 font-medium">
                  AI cost per 1 spark (₹)
                  <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-normal text-muted">
                    {economics.avg_cost_per_coin_inr ? `30d live avg: ₹${economics.avg_cost_per_coin_inr}` : "Haiku estimate"}
                  </span>
                </span>
                <input
                  type="number"
                  step="0.005"
                  min={0.001}
                  className={NUM_CLS}
                  value={costPerCoin}
                  onChange={(e) => setCostPerCoin(Math.max(0.001, Number(e.target.value) || FALLBACK_COST_PER_COIN))}
                />
              </label>

              <div className="flex flex-wrap gap-1.5">
                {economics.avg_cost_per_coin_inr ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setCostPerCoin(Number(economics.avg_cost_per_coin_inr!.toFixed(4)))}
                  >
                    Use 30d avg (₹{economics.avg_cost_per_coin_inr.toFixed(3)})
                  </Button>
                ) : null}
                {economics.worst_cost_per_coin_inr ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setCostPerCoin(Number(economics.worst_cost_per_coin_inr!.toFixed(4)))}
                  >
                    Worst action (₹{economics.worst_cost_per_coin_inr.toFixed(3)})
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setCostPerCoin(FALLBACK_COST_PER_COIN)}
                  >
                    Reset Haiku (₹{FALLBACK_COST_PER_COIN})
                  </Button>
                )}
              </div>
            </div>
          </div>

          {plan !== "free" ? (
            /* ---------------- PAID PLAN CALCULATOR ---------------- */
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-border bg-surface-2/60 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setPaidMode("margin")}
                    className={`rounded-lg px-3 py-1.5 font-medium transition ${
                      paidMode === "margin" ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                    }`}
                  >
                    Target Profit % → Sparks
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaidMode("manual")}
                    className={`rounded-lg px-3 py-1.5 font-medium transition ${
                      paidMode === "manual" ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                    }`}
                  >
                    Set Sparks → Check Profit
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={includeGst}
                      onChange={(e) => setIncludeGst(e.target.checked)}
                    />
                    <span>18% GST</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={includeFee}
                      onChange={(e) => setIncludeFee(e.target.checked)}
                    />
                    <span>Razorpay 2.36%</span>
                  </label>
                  {paidMode === "margin" && (
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={roundTo50}
                        onChange={(e) => setRoundTo50(e.target.checked)}
                      />
                      <span>Round to 50</span>
                    </label>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs">
                  <span className="mb-1 block font-medium text-muted">Pack Price (₹)</span>
                  <input
                    type="number"
                    min={1}
                    className={NUM_CLS}
                    value={priceInr}
                    onChange={(e) => setPriceInr(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>

                {paidMode === "margin" ? (
                  <label className="text-xs">
                    <span className="mb-1 flex justify-between font-medium text-muted">
                      <span>Target Net Margin (%)</span>
                      <span className="font-mono text-foreground">{targetMargin}%</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={10}
                        max={90}
                        step={5}
                        value={targetMargin}
                        onChange={(e) => setTargetMargin(Number(e.target.value))}
                        className="w-full accent-foreground"
                      />
                      <input
                        type="number"
                        min={1}
                        max={95}
                        className="focus-ring h-10 w-20 shrink-0 rounded-xl border border-border bg-background px-2 text-center text-sm tabular-nums"
                        value={targetMargin}
                        onChange={(e) => setTargetMargin(Math.min(95, Math.max(1, Number(e.target.value) || 1)))}
                      />
                    </div>
                  </label>
                ) : (
                  <label className="text-xs">
                    <span className="mb-1 block font-medium text-muted">Sparks in Pack</span>
                    <input
                      type="number"
                      min={1}
                      className={NUM_CLS}
                      value={manualCoins}
                      onChange={(e) => setManualCoins(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </label>
                )}
              </div>

              {/* Result Metrics */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-foreground bg-surface p-3">
                  <p className="text-[11px] text-muted">Sparks to give</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{paidCalc.coinsOut.toLocaleString("en-IN")}</p>
                  <p className="text-[11px] text-muted">~{paidCalc.fullApps} full jobs</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <p className="text-[11px] text-muted">In-hand revenue</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{rs(paidCalc.netInHand)}</p>
                  <p className="text-[11px] text-muted">
                    -{rs(paidCalc.gstAmount + paidCalc.feeAmount, 1)} tax/fee
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <p className="text-[11px] text-muted">Est. AI cost</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{rs(paidCalc.aiCost)}</p>
                  <p className="text-[11px] text-muted">{rs(safeCost, 3)} / spark</p>
                </div>
                <div
                  className={`rounded-xl border p-3 ${
                    paidCalc.profit < 0
                      ? "border-red-500/50 bg-red-500/10"
                      : paidCalc.marginPct < 30
                        ? "border-amber-500/50 bg-amber-500/10"
                        : "border-border bg-surface"
                  }`}
                >
                  <p className="text-[11px] text-muted">Net Profit</p>
                  <p
                    className={`mt-1 text-lg font-bold tabular-nums ${
                      paidCalc.profit < 0 ? "text-red-600 dark:text-red-400" : ""
                    }`}
                  >
                    {rs(paidCalc.profit)}
                  </p>
                  <p className="text-[11px] font-medium tabular-nums">
                    {paidCalc.profit < 0 ? "LOSS! " : ""}
                    {Math.round(paidCalc.marginPct)}% margin
                  </p>
                </div>
              </div>

              {/* Transparent Formula */}
              <div className="rounded-xl border border-border bg-surface-2/50 px-3.5 py-2.5 font-mono text-[11px] text-muted">
                <p className="font-sans text-[11px] font-semibold text-foreground">Formula applied:</p>
                <p className="mt-1">
                  Net = ₹{paidCalc.gross}
                  {includeGst ? ` ÷ ${(1 + gstDefault).toFixed(2)}` : ""}
                  {includeFee ? ` × ${(1 - feeDefault).toFixed(4)}` : ""} = {rs(paidCalc.netInHand)}
                </p>
                <p>
                  {paidMode === "margin"
                    ? `Sparks = ⌊ (${rs(paidCalc.netInHand)} × ${(100 - targetMargin)}%) ÷ ${rs(safeCost, 3)} ⌋ = ${paidCalc.coinsOut} sparks`
                    : `Profit = ${rs(paidCalc.netInHand)} − (${paidCalc.coinsOut} × ${rs(safeCost, 3)}) = ${rs(paidCalc.profit)} (${Math.round(paidCalc.marginPct)}%)`}
                </p>
              </div>
            </div>
          ) : (
            /* ---------------- FREE SIGNUP LOSS CALCULATOR ---------------- */
            <div className="mt-4 space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <b>Free Signup = ₹0 revenue.</b> Yahan diye gaye sparks directly aapka monthly marketing / trial kharcha
                  (loss) bante hain — isliye budget &amp; break-even conversion ke hisaab se safe limit set karein.
                </span>
              </div>

              <div className="inline-flex rounded-xl border border-border bg-surface-2/60 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setFreeMode("budget")}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    freeMode === "budget" ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                  }`}
                >
                  Monthly Budget → Safe Free Sparks
                </button>
                <button
                  type="button"
                  onClick={() => setFreeMode("coins")}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    freeMode === "coins" ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
                  }`}
                >
                  Set Free Sparks → Check Monthly Loss
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {freeMode === "budget" ? (
                  <label className="text-xs">
                    <span className="mb-1 block font-medium text-muted">Max Monthly Free Budget (₹)</span>
                    <input
                      type="number"
                      min={0}
                      className={NUM_CLS}
                      value={monthlyBudget}
                      onChange={(e) => setMonthlyBudget(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </label>
                ) : (
                  <label className="text-xs">
                    <span className="mb-1 block font-medium text-muted">Free Sparks at Signup</span>
                    <input
                      type="number"
                      min={0}
                      className={NUM_CLS}
                      value={manualFreeCoins}
                      onChange={(e) => setManualFreeCoins(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </label>
                )}

                <label className="text-xs">
                  <span className="mb-1 block font-medium text-muted">
                    Expected Signups / month
                  </span>
                  <input
                    type="number"
                    min={1}
                    className={NUM_CLS}
                    value={expectedSignups}
                    onChange={(e) => setExpectedSignups(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>

                <label className="text-xs">
                  <span className="mb-1 block font-medium text-muted">
                    Avg Spark Usage Rate (%)
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    className={NUM_CLS}
                    value={freeUsagePct}
                    onChange={(e) => setFreeUsagePct(Math.min(100, Math.max(5, Number(e.target.value) || 5)))}
                  />
                </label>
              </div>

              {/* Free Tier Loss / Burn Metrics */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-foreground bg-surface p-3">
                  <p className="text-[11px] text-muted">Free Sparks / User</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{freeCalc.freeCoins}</p>
                  <p className="text-[11px] text-muted">~{freeCalc.fullApps} full jobs</p>
                </div>
                <div className="rounded-xl border border-red-500/35 bg-red-500/5 p-3">
                  <p className="text-[11px] text-muted">Loss / Free User</p>
                  <p className="mt-1 text-lg font-bold text-red-600 tabular-nums dark:text-red-400">
                    -{rs(freeCalc.realisticLossPerUser)}
                  </p>
                  <p className="text-[11px] text-muted">Max 100%: -{rs(freeCalc.worstLossPerUser)}</p>
                </div>
                <div className="rounded-xl border border-red-500/35 bg-red-500/5 p-3">
                  <p className="text-[11px] text-muted">Monthly Burn (Kharcha)</p>
                  <p className="mt-1 text-lg font-bold text-red-600 tabular-nums dark:text-red-400">
                    -{rs(freeCalc.monthlyRealisticBurn, 0)}
                  </p>
                  <p className="text-[11px] text-muted">Worst: -{rs(freeCalc.monthlyWorstBurn, 0)}/mo</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <p className="text-[11px] text-muted">Break-even Buyers</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    {freeCalc.buyersNeeded} <span className="text-xs font-normal text-muted">/ mo</span>
                  </p>
                  <p className="text-[11px] text-muted">
                    {freeCalc.conversionNeededPct.toFixed(1)}% Popular conv.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-2/50 px-3.5 py-2.5 font-mono text-[11px] text-muted">
                <p className="font-sans text-[11px] font-semibold text-foreground">Free Tier Burn Formula:</p>
                <p className="mt-1">
                  Cost/User = {freeCalc.freeCoins} sparks × {freeUsagePct}% used × {rs(safeCost, 3)} ={" "}
                  {rs(freeCalc.realisticLossPerUser)} (Worst-case: {rs(freeCalc.worstLossPerUser)})
                </p>
                <p>
                  Break-even = {rs(freeCalc.monthlyRealisticBurn, 0)} monthly burn ÷ Popular pack profit ≈{" "}
                  {freeCalc.buyersNeeded} paid users ({freeCalc.conversionNeededPct.toFixed(1)}% conversion)
                </p>
              </div>
            </div>
          )}

          {/* Margin Warning if loss */}
          {plan !== "free" && paidCalc.profit < 0 && (
            <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Loss alert: Is price aur spark count par AI cost aapki net income se zyada hai. Sparks kam karein ya price badhayein.
            </p>
          )}

          {/* Footer Actions */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <Button size="sm" variant="ghost" onClick={onClose}>
              Close
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  onApply(currentPatch);
                  onClose();
                }}
              >
                <Sparkles className="h-3.5 w-3.5" /> Apply to {activePlanName}
              </Button>
              <Button
                size="sm"
                variant="primary"
                loading={saving}
                onClick={async () => {
                  await onApplyAndSave(currentPatch);
                  onClose();
                }}
              >
                <Check className="h-3.5 w-3.5" /> Set &amp; Save {activePlanName}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
