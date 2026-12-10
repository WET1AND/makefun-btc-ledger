# Strategy: hold BTC, trade once, late and small

## Why not trade actively

The score is `final BTC * (1 - max drawdown)`, every trade costs 0.3%, and
the minimum position is 20% of holdings, so one round trip costs about
0.6% of the traded amount before any market move. We tested the practice
window hard: 258 signal variants (momentum, breakout, mean reversion,
order-flow proxies from candle shape, technical-analysis confluences)
across 7 holding periods — 1,806 combinations, 1,629 after deduplicating
overlapping episodes. Among combinations with at least 20 independent
samples, **zero** had positive net expectancy after costs; the best was
about -0.099% per trade. The strongest-looking raw signals (breakouts)
were one late-window rally counted many times: after episode dedup they
rested on 2 episodes. The practice window's upward drift is not
statistically significant either (t-statistics 1.10–1.74, all below 1.96),
so there is no basis to assume the final window rises.

An earlier version of this bot traded a 6-signal confluence up to 4 round
trips and scored 0.9868 on the practice window with 8 trades — the fees
and drawdown ate roughly 1.3 points. Block-bootstrap resampling showed a
single-trade fallback beating it in 83–93% of paths by 0.6–1.0 points,
with about a quarter of the variance.

## The play

- Hold BTC for almost the whole window. No position means no drawdown and
  no fees, which is exactly what the score rewards.
- In the last four steps, buy 20% ETH (the minimum size, the most liquid
  of the three assets against BTC) and never sell; the engine
  force-liquidates at the final close. Exactly one filled trade satisfies
  the "at least one trade" prize condition at minimum cost: one 0.3% fee
  on 20% of holdings (0.06% of equity), a few 15-minute candles of market
  exposure on a fifth of the stack, and negligible drawdown.
- On the practice window this scored 0.9992 (final 1.0004, max drawdown
  0.117%, exactly 1 trade).

## Mechanics that keep the one trade real

- **Hardcoded window end, not inferred.** The final window end close time
  (2026-12-14T12:00:00Z) is public rule information and is a constant in
  the code; `stepsLeft` is computed from each candle's `t` against it.
  Inferring the end from the first candle seen would be fatal: the rules
  allow each asset to miss up to 5 steps, so missing opening steps would
  shift the inferred end late, push the buy decision past the real window
  end, and leave zero filled trades (prize-ineligible) — simulated at a
  100% zero-fill rate when the opening 5 steps are missing. A side effect
  is accepted: on the practice window (Dec 1–4) `stepsLeft` is huge and
  the bot never trades there; practice grading is feedback only, and final
  window correctness is what counts. The 0.9992 practice figure above was
  measured with the same logic pointed at the practice window's end.
- **Missing-candle retry.** A buy fills at ETH's next candle open; if ETH
  has no candle that step the order is rejected. ETH is always first in a
  step, so seeing SOL/RAY at the fill step without ETH proves the candle
  is missing and clears the pending order for a retry on a later ETH
  candle still inside the last four steps. In 600 simulations randomly
  dropping 5 steps, the zero-filled-trade rate was 0.00%.
- **No balance math.** A single 20% buy can never exceed the BTC balance.
- **Deterministic and self-contained.** One file, no randomness, no
  network, no environment or file reads; exactly one JSON decision per
  input line (malformed lines answer `hold` to stay in sync), clean exit
  at EOF. Two runs on the same input produce byte-identical output.
