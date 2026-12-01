// BTC 24h race bot for make.fun btc-race-24h-20261201-1800.
//
// Trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute, with
// $1,000 of paper money. Simulation only: nothing is traded for real.
//
// One leg: two-tranche momentum on the 90-bar return. Tranche 1 (half the
// cash) when the 90-bar return tops +0.1%, tranche 2 (the rest) when it
// tops +1.0%. The whole position exits when the 90-bar return falls under
// -2.0%, so it stays invested through chop and only steps aside on a real
// down-move. A $100 scalp overlay was tried on the dev window and dropped:
// with 1-minute volatility near 7 bps against a ~15 bp round-trip cost it
// lost about $8.80 over the window (157 trades, +$16.66) versus the core
// alone (24 trades, +$25.46), so the shipped bot is the core only.
//
// Deterministic: closes only, no clock, no randomness, no network, no
// files. No state changes until a fill is reported.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const USDC = 1_000_000n; // quote units per USDC
const BPS = 10_000n;
const MAX_SLIPPAGE_BPS = 100;

// --- core: 90-bar momentum, two tranches -------------------------------
const CORE_LOOKBACK = 90;
const CORE_IN1_BPS = 10; // +0.1%
const CORE_IN2_BPS = 100; // +1.0%
const CORE_OUT_BPS = 200; // -2.0% (as a positive magnitude)

// --- run state ----------------------------------------------------------
/** Latest close per batch seq (null when the batch carried no CBBTC bar). */
const closes: (bigint | null)[] = [];
/** Orders sent but not yet filled, by client id: which leg they belong to. */
const pending = new Map<string, 'core1' | 'core2' | 'coreExit'>();
/** Core tranches currently held (0, 1 or 2) and their quantity. */
let coreTranches = 0;
let coreQty = 0n;

/** Latest non-null close at or before index `i`, or null when there is none. */
function closeAt(i: number): bigint | null {
  for (let j = i; j >= 0; j--) {
    const c = closes[j];
    if (c !== null && c !== undefined) return c;
  }
  return null;
}

/** True when the close moved up more than `bps` over the lookback, exactly. */
function roseOver(now: bigint, then: bigint, bps: number): boolean {
  return now * BPS > then * (BPS + BigInt(bps));
}

/** True when the close fell more than `bps` over the lookback, exactly. */
function fellOver(now: bigint, then: bigint, bps: number): boolean {
  return now * BPS < then * (BPS - BigInt(bps));
}

/** Fold this batch's fills into the leg state; nothing else changes state. */
function applyFills(state: BarsState, batch: Batch): void {
  for (const fill of batch.fills) {
    const leg = pending.get(fill.client_id);
    if (leg === undefined) continue;
    pending.delete(fill.client_id);
    if (fill.status !== 'filled') continue;
    const qty = BigInt(fill.qty);
    if (leg === 'core1') {
      coreTranches = 1;
      coreQty += qty;
    } else if (leg === 'core2') {
      coreTranches = 2;
      coreQty += qty;
    } else if (leg === 'coreExit') {
      coreQty -= qty;
      if (coreQty <= 0n) {
        coreQty = 0n;
        coreTranches = 0;
      }
    }
  }
  // Safety net: a zero position means no leg holds anything.
  const held = state.positions.get(SYMBOL)?.qty ?? 0n;
  if (held === 0n) {
    coreTranches = 0;
    coreQty = 0n;
  }
}

await runBars({
  onBatch(state, batch) {
    closes.push(state.close(SYMBOL));
    applyFills(state, batch);
    if (state.warmingUp) return [];
    const seq = state.seq;
    const now = closeAt(seq);
    if (now === null) return [];

    const orders: OrderInput[] = [];
    const send = (leg: 'core1' | 'core2' | 'coreExit', order: OrderInput): void => {
      pending.set(`${leg}-${seq}`, leg);
      orders.push({ ...order, client_id: `${leg}-${seq}` });
    };

    // --- core: exit first, then entries (one order per batch at most) ---
    const then90 = closeAt(seq - CORE_LOOKBACK);
    const hasPendingCoreBuy = [...pending.values()].some((l) => l === 'core1' || l === 'core2');
    if (then90 !== null) {
      if (coreQty > 0n && fellOver(now, then90, CORE_OUT_BPS)) {
        send('coreExit', { side: 'sell', symbol: SYMBOL, qty: coreQty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        return orders;
      }
      if (!hasPendingCoreBuy) {
        const freeCash = state.cash;
        if (coreTranches === 0 && roseOver(now, then90, CORE_IN1_BPS) && freeCash > 0n) {
          const room = state.weightRoom(SYMBOL);
          let size = freeCash / 2n;
          if (size > room) size = room;
          if (size >= USDC) {
            send('core1', { side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS });
            return orders;
          }
        } else if (coreTranches === 1 && roseOver(now, then90, CORE_IN2_BPS) && freeCash > 0n) {
          const room = state.weightRoom(SYMBOL);
          let size = freeCash;
          if (size > room) size = room;
          if (size >= USDC) {
            send('core2', { side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS });
            return orders;
          }
        }
      }
    }
    return orders;
  },
});
