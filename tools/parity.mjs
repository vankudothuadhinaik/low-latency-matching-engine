// Replays seeded random order flow through the JS port and the real C++ engine
// (tools/replay.cpp) and fails on any difference in trades, cancels or final book.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { MatchingEngine } = require("../site/engine.js");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(mkdtempSync(join(tmpdir(), "parity-")), "replay");
execFileSync(process.env.CXX || "g++", ["-std=c++20", "-O1", "-I", join(root, "include"),
  join(root, "tools/replay.cpp"), join(root, "src/MatchingEngine.cpp"),
  join(root, "src/OrderBook.cpp"), join(root, "src/OrderPool.cpp"), "-o", bin], { stdio: "inherit" });

function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

let checked = 0, trades = 0;
for (let seed = 1; seed <= 40; seed++) {
  const rand = rng(seed);
  const engine = new MatchingEngine();
  const input = [], expected = [];
  let nextId = 1;
  for (let i = 0; i < 400; i++) {
    const r = rand();
    if (r < 0.25 && nextId > 1) { // cancel (sometimes an unknown or repeated id)
      const id = 1 + Math.floor(rand() * nextId);
      input.push(`C ${id}`); expected.push(`C ${engine.cancel(id) ? 1 : 0}`);
    } else {
      const id = r > 0.97 && nextId > 1 ? 1 + Math.floor(rand() * (nextId - 1)) : nextId++; // occasional replayed id
      const side = rand() < 0.5 ? "B" : "S";
      const price = 9990 + Math.floor(rand() * 21) - (rand() < 0.02 ? 9990 : 0); // a few non-positive prices
      const qty = Math.floor(rand() * 12); // 0 is rejected by both engines
      input.push(`S ${id} ${side} ${price} ${qty}`);
      for (const t of engine.submitLimitOrder(id, side === "B" ? "buy" : "sell", price, qty))
        expected.push(`T ${t.aggressive} ${t.resting} ${t.price} ${t.quantity}`);
    }
  }
  expected.push(`BEST ${engine.bestBid() ?? 0} ${engine.bestAsk() ?? 0} ${engine.orders.size}`);
  trades += expected.filter((l) => l[0] === "T").length;
  const actual = execFileSync(bin, { input: input.join("\n") + "\n", encoding: "utf8" }).trim().split("\n");
  if (actual.length !== expected.length || actual.some((l, i) => l !== expected[i])) {
    const i = actual.findIndex((l, k) => l !== expected[k]);
    console.error(`MISMATCH seed ${seed} at output line ${i}:\n  C++ : ${actual[i]}\n  JS  : ${expected[i]}`);
    process.exit(1);
  }
  checked += input.length;
}
console.log(`parity OK: ${checked} commands across 40 seeded sessions, ${trades} trades, identical trades and final book`);
