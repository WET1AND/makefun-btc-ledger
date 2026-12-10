# Strategy: Hold BTC, Trade Rarely

## Philosophy

The score is final BTC multiplied by (1 − max drawdown), every trade
costs 0.3%, and the minimum trade size is 20% of holdings. That math
punishes activity: each round trip starts about 0.6% underwater on the
traded slice, and any drawdown is charged twice — once in the final
balance and once in the drawdown factor. So this bot's default state
is holding BTC, and it only trades when several independent signals
agree that a short, calm uptrend is already underway. Capital
preservation first; the goal is to finish near or slightly above
1 BTC with a near-zero drawdown while more aggressive bots pay fees
and drawdowns.

## Order-flow proxies (volume is always zero in this feed)

Real order flow needs volume, which this feed does not carry, so the
bot reconstructs buying/selling pressure from candle shape:

- **Close-location value (CLV)** — where the close sits inside the
  candle's range, from −1 (sellers controlled the candle) to +1
  (buyers did). This is the classic accumulation/distribution input.
- **Cumulative delta proxy** — the sum of CLV over the last 8
  candles. A sum above +1.2 means closes have persistently landed in
  the upper part of their ranges: net buying pressure, not one lucky
  candle. The 4-candle sum turning negative helps trigger exits.
- **Body ratio** — signed body share of the range, (close − open) /
  (high − low). The bot refuses to buy a candle sellers just slammed
  shut (body ratio below −0.5), whatever the other signals say.
- **VWAP proxy** — an EMA20 of typical price (high + low + close) / 3
  stands in for the volume-weighted average price. Entries require
  price above it: buying with the flow of value, not against it.

## Technical-analysis confluence

An entry needs a confluence score of at least 5 out of 6 (6 out of 6
for RAY, the most volatile of the three assets), after at least 32
candles of history for that asset:

1. EMA12 above EMA26 — trend direction is up.
2. Close above EMA26 — price is above the slow trend, not just
   crossing it.
3. RSI14 between 45 and 65 — strength without exhaustion; no chasing
   overbought moves, no catching falling knives.
4. 4-candle momentum positive — the last hour agrees with the trend.
5. 8-candle CLV sum above 1.2 — order flow confirms (see above).
6. Close above the VWAP proxy **and** ATR14/close below 1.2% —
   above value, and volatility low enough that a 20% position cannot
   carve a deep drawdown quickly.

## Risk controls

- **Size**: every buy is the minimum 20% of holdings; sells are 100%
  of the position. One position at a time across all three assets.
- **Take-profit** at +0.9% from the entry decision close — bank the
  move before it can round-trip; that clears the 0.6% round-trip fee
  drag on the slice with room to spare.
- **Stop-loss** at −0.6% — the drawdown factor makes deep losses
  doubly expensive, so losers are cut fast.
- **Time stop** after 24 candles (6 hours) — a thesis that has not
  paid by then is not working.
- **Trend-flip exit** when EMA12 falls below EMA26 and the 4-candle
  CLV sum is negative — trend and order flow both rolled over.
- **Cooldown** of 16 candles per asset after any exit, and a hard cap
  of 4 round trips for the whole window. Fees are a slow bleed; the
  cap bounds total fee drag to a fraction of a percent.
- **End of window**: any open position is sold once its asset has
  seen 282 candles, rather than relying on the forced final sale.
- **Forced minimal trade**: an entry with no filled trade takes no
  prize, so if nothing has traded by the time ETH has seen 240
  candles, the bot buys 20% ETH once and sells it on the next ETH
  candle — one filled round trip with the smallest possible exposure
  window, guaranteeing eligibility at minimal cost.

## Score awareness

Everything above follows from score = final BTC × (1 − max
drawdown). A bot that never trades scores exactly 1 but is
ineligible; a bot that trades constantly pays 0.3% per trade and
risks a drawdown that is charged twice. This bot aims for the narrow
middle: a handful of high-confluence, small, short trades with hard
exits, keeping the equity curve as flat as possible while still
giving the final balance a chance to finish above 1.
