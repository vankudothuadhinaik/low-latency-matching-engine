// JavaScript port of the C++ matching core (src/OrderBook.cpp, src/MatchingEngine.cpp).
// Same rules: price-time priority, fixed-point integer ticks, order IDs are idempotency keys.
// tools/parity.mjs replays random order flow through this port and the real C++ engine
// and requires identical trades and book state.
(function (root) {
  "use strict";

  class MatchingEngine {
    constructor() {
      this.levels = { buy: new Map(), sell: new Map() }; // price -> [order, ...] in arrival order
      this.orders = new Map(); // id -> resting order
      this.seen = new Set(); // every accepted id, even after a full fill
      this.sequence = 1;
    }

    sortedPrices(side) {
      const prices = [...this.levels[side].keys()];
      return side === "buy" ? prices.sort((a, b) => b - a) : prices.sort((a, b) => a - b);
    }

    bestBid() { const p = this.sortedPrices("buy"); return p.length ? p[0] : null; }
    bestAsk() { const p = this.sortedPrices("sell"); return p.length ? p[0] : null; }

    submitLimitOrder(id, side, price, quantity) {
      if (!Number.isSafeInteger(price) || !Number.isSafeInteger(quantity) || !Number.isSafeInteger(id)) return [];
      if (price <= 0 || quantity <= 0 || this.orders.has(id) || this.seen.has(id)) return [];
      this.seen.add(id);

      const trades = [];
      let remaining = quantity;
      const opposite = side === "buy" ? "sell" : "buy";
      const book = this.levels[opposite];

      for (const level of this.sortedPrices(opposite)) {
        if (remaining === 0) break;
        const crosses = side === "buy" ? price >= level : price <= level;
        if (!crosses) break;
        const queue = book.get(level);
        while (queue.length && remaining > 0) {
          const resting = queue[0];
          const executed = Math.min(remaining, resting.remaining);
          trades.push({ aggressive: id, resting: resting.id, price: resting.price, quantity: executed });
          remaining -= executed;
          resting.remaining -= executed;
          if (resting.remaining === 0) {
            this.orders.delete(resting.id);
            queue.shift();
          }
        }
        if (queue.length === 0) book.delete(level);
      }

      if (remaining > 0) {
        const order = { id, side, price, remaining, sequence: this.sequence++ };
        this.orders.set(id, order);
        const own = this.levels[side];
        if (!own.has(price)) own.set(price, []);
        own.get(price).push(order);
      }
      return trades;
    }

    cancel(id) {
      const order = this.orders.get(id);
      if (!order) return false;
      const book = this.levels[order.side];
      const queue = book.get(order.price);
      queue.splice(queue.indexOf(order), 1);
      if (queue.length === 0) book.delete(order.price);
      this.orders.delete(id);
      return true;
    }

    // Depth snapshot: [[price, totalQty, orderCount], ...] best first.
    depth(side) {
      return this.sortedPrices(side).map((p) => {
        const q = this.levels[side].get(p);
        return [p, q.reduce((n, o) => n + o.remaining, 0), q.length];
      });
    }

    queue(side, price) {
      return (this.levels[side].get(price) || []).map((o) => ({ id: o.id, remaining: o.remaining }));
    }
  }

  const api = { MatchingEngine };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HftEngine = api;
})(typeof self !== "undefined" ? self : this);
