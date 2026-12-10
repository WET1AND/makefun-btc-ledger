// BTC Ledger bot: conservative, order-flow proxies + technical analysis.
// Score = final BTC * (1 - max drawdown), so capital preservation comes
// first: mostly hold BTC, trade rarely, small size, hard exits.

import { createInterface } from "node:readline";

type Candle = { open: number; high: number; low: number; close: number };

type AssetState = {
  candles: Candle[];
  clvs: number[];
  ema12: number;
  ema26: number;
  vwapProxy: number; // EMA20 of typical price
  long: boolean;
  entryPrice: number;
  entryIndex: number;
  cooldownUntil: number;
};

const assets = new Map<string, AssetState>();
let roundTrips = 0;
let tradeDecisions = 0;
let fallbackBought = false;
let fallbackSellPending = false;

function stateFor(asset: string): AssetState {
  let s = assets.get(asset);
  if (!s) {
    s = {
      candles: [],
      clvs: [],
      ema12: 0,
      ema26: 0,
      vwapProxy: 0,
      long: false,
      entryPrice: 0,
      entryIndex: -1,
      cooldownUntil: 0,
    };
    assets.set(asset, s);
  }
  return s;
}

function ema(prev: number, value: number, period: number, seeded: boolean): number {
  if (!seeded) return value;
  const k = 2 / (period + 1);
  return prev + k * (value - prev);
}

function rsi14(candles: Candle[]): number {
  if (candles.length < 15) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = candles.length - 14; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return gains === 0 ? 50 : 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

function atr14(candles: Candle[]): number {
  if (candles.length < 15) return 0;
  let sum = 0;
  for (let i = candles.length - 14; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose),
    );
    sum += tr;
  }
  return sum / 14;
}

function clv(c: Candle): number {
  const range = c.high - c.low;
  if (range <= 0) return 0;
  // Close-location value: where the close sits inside the range.
  // Near +1 = buyers controlled the candle, near -1 = sellers did.
  return ((c.close - c.low) - (c.high - c.close)) / range;
}

function bodyRatio(c: Candle): number {
  const range = c.high - c.low;
  if (range <= 0) return 0;
  // Signed body share of the range: order-flow conviction of the candle.
  return (c.close - c.open) / range;
}

function sumLast(values: number[], n: number): number {
  let sum = 0;
  for (let i = Math.max(0, values.length - n); i < values.length; i++) {
    sum += values[i];
  }
  return sum;
}

function anyLong(): boolean {
  for (const s of assets.values()) if (s.long) return true;
  return false;
}

function decide(asset: string, c: Candle): string {
  const s = stateFor(asset);
  const seeded = s.candles.length > 0;
  s.candles.push(c);
  s.clvs.push(clv(c));
  s.ema12 = ema(s.ema12, c.close, 12, seeded);
  s.ema26 = ema(s.ema26, c.close, 26, seeded);
  const typical = (c.high + c.low + c.close) / 3;
  s.vwapProxy = ema(s.vwapProxy, typical, 20, seeded);
  const idx = s.candles.length - 1;

  const hold = JSON.stringify({ action: "hold" });

  // Forced-trade fallback sell: close the minimal ETH position at once.
  if (fallbackSellPending && asset === "ETH" && s.long) {
    fallbackSellPending = false;
    s.long = false;
    roundTrips++;
    tradeDecisions++;
    return JSON.stringify({ action: "sell", pct: 100 });
  }

  // Exit rules first: protect capital, the drawdown term punishes holding.
  if (s.long) {
    const held = idx - s.entryIndex;
    const takeProfit = c.close >= s.entryPrice * 1.009;
    const stopLoss = c.close <= s.entryPrice * 0.994;
    const timeStop = held >= 24;
    const trendFlip = s.ema12 < s.ema26 && sumLast(s.clvs, 4) < 0;
    const endOfWindow = s.candles.length >= 282;
    if (takeProfit || stopLoss || timeStop || trendFlip || endOfWindow) {
      s.long = false;
      s.cooldownUntil = idx + 16;
      roundTrips++;
      tradeDecisions++;
      return JSON.stringify({ action: "sell", pct: 100 });
    }
    return hold;
  }

  // Forced-trade fallback: guarantee at least one filled trade.
  if (
    asset === "ETH" &&
    !fallbackBought &&
    tradeDecisions === 0 &&
    s.candles.length >= 240 &&
    !anyLong()
  ) {
    fallbackBought = true;
    fallbackSellPending = true;
    s.long = true;
    s.entryPrice = c.close;
    s.entryIndex = idx;
    tradeDecisions++;
    return JSON.stringify({ action: "buy", pct: 20 });
  }

  // Entry: flat, nothing else open, cooldown passed, enough history,
  // and the round-trip budget not spent.
  if (
    anyLong() ||
    idx < s.cooldownUntil ||
    s.candles.length < 32 ||
    roundTrips >= 4
  ) {
    return hold;
  }

  const momentum4 =
    c.close / s.candles[s.candles.length - 5].close - 1;
  const rsi = rsi14(s.candles);
  const atrRatio = c.close > 0 ? atr14(s.candles) / c.close : 1;
  const clvSum8 = sumLast(s.clvs, 8);

  // Confluence score out of 6: trend, location, momentum, order flow.
  let score = 0;
  if (s.ema12 > s.ema26) score++; // trend direction
  if (c.close > s.ema26) score++; // price above slow trend
  if (rsi >= 45 && rsi <= 65) score++; // strength without exhaustion
  if (momentum4 > 0) score++; // short-term momentum agrees
  if (clvSum8 > 1.2) score++; // net buying pressure (delta proxy)
  if (c.close > s.vwapProxy && atrRatio < 0.012) score++; // above value, calm

  const required = asset === "RAY" ? 6 : 5;
  // Never buy into a candle sellers just slammed shut.
  if (score >= required && bodyRatio(c) > -0.5) {
    s.long = true;
    s.entryPrice = c.close;
    s.entryIndex = idx;
    tradeDecisions++;
    return JSON.stringify({ action: "buy", pct: 20 });
  }
  return hold;
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line: string) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let answer = JSON.stringify({ action: "hold" });
  try {
    const msg = JSON.parse(trimmed);
    if (msg && typeof msg.asset === "string") {
      const candle: Candle = {
        open: Number(msg.open),
        high: Number(msg.high),
        low: Number(msg.low),
        close: Number(msg.close),
      };
      if (
        Number.isFinite(candle.open) &&
        Number.isFinite(candle.high) &&
        Number.isFinite(candle.low) &&
        Number.isFinite(candle.close) &&
        candle.close > 0
      ) {
        answer = decide(msg.asset, candle);
      }
    }
  } catch {
    // Malformed line: answer hold to stay in sync with the feed.
  }
  process.stdout.write(answer + "\n");
});
