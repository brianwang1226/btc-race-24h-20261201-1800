# BTC 24h Race Bot

A trading bot for the make.fun bounty
[Race a BTC trading bot live for 24 hours](https://make.fun/bounty/btc-race-24h-20261201-1800):
it trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute, with
$1,000 of paper money. Simulation only — no real money is traded.

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/brianwang1226/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/brianwang1226/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

## Strategy

One leg, two tranches (`main.ts`, Node 22, standard library only): momentum
on the 90-bar return of 1-minute closes, all in exact integer math.

- **Tranche 1** (half the cash) when the 90-bar return tops +0.1%.
- **Tranche 2** (the rest) when it tops +1.0%.
- **Exit** the whole position when the 90-bar return falls under −2.0%.

The bot waits in cash while the trend is flat or down, so it skipped the
dev window's early −1.8% dip and bought into the recovery instead of at the
open; it then stays invested through chop and only steps aside on a real
down-move. A $100 1-minute scalp overlay was tried on the dev window and
dropped: with 1-minute volatility near 7 bps against a ~15 bp round-trip
cost it lost about $8.80 (157 trades, +$16.66) versus the core alone
(2 trades, +$30.17).

Everything is deterministic: closes only, no clock, no randomness, no
network, no files. No state changes until a fill is reported.

## Dev backtest (kit's frozen 24-hour window, official grader)

- Net PnL: **+$30.17** (passes the dev gate, PnL > $0)
- Trades: **2** (bar: at least 1)
- Max drawdown: **1.94%** (limit 25%)
- Fees: $0.81, win rate 100%, exposure 87.6%

Parameter neighbourhood is flat: stricter entries (+0.2%/+1.5%) score
+$29.53, and the exit is identical from −2.0% to −3.0%, so the chosen
point is mid-region, not a knife-edge.

Run it with `node main.ts`. It speaks `agent-fun/bars-replay/v1` on stdin
and stdout: one JSON line per minute in, one reply out.
