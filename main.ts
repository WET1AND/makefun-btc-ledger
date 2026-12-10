// BTC Ledger bot: one minimal late trade, otherwise hold BTC.
//
// Backtesting the practice window (1,806 signal/holding-period combos,
// episode-deduplicated) found no signal with positive net expectancy after
// the 0.6% round-trip cost, and the practice window's drift is not
// statistically significant. Score = final BTC * (1 - max drawdown), so the
// best play is capital preservation plus exactly one small filled trade
// (a bot with no filled trade takes no prize): buy 20% ETH in the last
// few steps, never sell (the engine force-liquidates at the end), and
// retry if the fill candle is missing so the trade actually happens.

import { createInterface } from "node:readline";

const STEP_MS = 900_000; // 15 minutes
const TOTAL_STEPS = 288; // 3 days of 15-minute candles
const BUY_PCT = 20; // minimum size the rules allow; one trade only

let firstT: number | null = null; // close time of step 0, first line seen
let pendingBuyT: number | null = null; // t of the step that decided a buy
let holding = false; // a buy has filled

function hold(): void {
  console.log(JSON.stringify({ action: "hold" }));
}

function buy(): void {
  console.log(JSON.stringify({ action: "buy", pct: BUY_PCT }));
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  let msg: { asset?: unknown; t?: unknown };
  try {
    msg = JSON.parse(line);
  } catch {
    hold();
    return;
  }
  const asset = msg.asset;
  const t = msg.t;
  if (typeof asset !== "string" || typeof t !== "number" || !Number.isFinite(t)) {
    hold();
    return;
  }

  if (firstT === null) firstT = t;
  const windowEndT = firstT + (TOTAL_STEPS - 1) * STEP_MS;
  const stepsLeft = (windowEndT - t) / STEP_MS;

  if (asset !== "ETH") {
    // ETH is always first within a step. Seeing SOL/RAY at the pending
    // buy's fill step (pendingBuyT + one step) without an ETH line first
    // means ETH has no candle that step: the buy is rejected (no_candle)
    // and may be retried on a later ETH candle.
    if (pendingBuyT !== null && t === pendingBuyT + STEP_MS) {
      pendingBuyT = null;
    }
    hold();
    return;
  }

  // ETH line: settle any pending buy first. It fills at this candle's open
  // if this is the step right after the decision; if this candle is later
  // than that, the fill candle was missing and the order was rejected.
  if (pendingBuyT !== null) {
    if (t === pendingBuyT + STEP_MS) {
      holding = true;
      pendingBuyT = null;
      hold();
      return;
    }
    if (t > pendingBuyT + STEP_MS) {
      pendingBuyT = null; // rejected; fall through to decide on this line
    }
  }

  if (holding || pendingBuyT !== null) {
    hold();
    return;
  }
  // Act only in the last four steps, but not on the final candle (an order
  // decided there can never fill).
  if (stepsLeft > 4 || stepsLeft < 1) {
    hold();
    return;
  }
  pendingBuyT = t;
  buy();
});
