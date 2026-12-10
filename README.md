# Low-Latency Limit Order Book & Matching Engine

[![C++20 CI](https://github.com/vankudothuadhinaik/low-latency-matching-engine/actions/workflows/ci.yml/badge.svg)](https://github.com/vankudothuadhinaik/low-latency-matching-engine/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![C++20](https://img.shields.io/badge/C%2B%2B-20-00599C.svg)

A **C++20 limit order book and matching engine** with price-time priority, a bounded lock-free SPSC event pipeline and a reproducible benchmark suite. It is an educational project built to explore how exchange-style matching, deterministic execution and low-latency design fit together.

## Live demo

**[Try the order book in your browser](https://vankudothuadhinaik.github.io/low-latency-matching-engine/)**: submit limit orders, watch price-time priority fills, click a price level to see its queue and cancel orders. The page runs a JavaScript port of the matching core; `node tools/parity.mjs` (also run in CI) replays 16,000 seeded random commands through the port and the real C++ engine and requires identical trades and final book. Source: [`site/`](site/).

## Highlights

- **Price-time priority matching** with full and partial fills and order cancellation.
- **Fixed-point integer prices** (ticks), so there are no floating-point comparison bugs.
- **Fast cancellation:** an order-ID hash index and stored queue positions remove a resting order from its price-level FIFO without scanning the queue (price levels live in a `std::map`, so locating a level is O(log levels)).
- **Reusable order object pool** to avoid per-order allocation.
- **Bounded lock-free SPSC queue** separating the market-event producer from the single-threaded, deterministic matching core.
- **Verified in CI:** Release tests, a Debug build under AddressSanitizer and UndefinedBehaviorSanitizer, and a multi-workload benchmark with raw artifacts.

## Quick start

Requirements: a C++20 compiler (GCC or Clang) and CMake 3.16+.

```bash
git clone https://github.com/vankudothuadhinaik/low-latency-matching-engine.git
cd low-latency-matching-engine

cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build -j
./build/exchange_demo
```

The demo rests a sell order, crosses it with a smaller buy, rests a non-crossing buy and cancels it:

```text
Trade: aggressive=2 resting=1 price=100 quantity=3
Best bid: 99
Best ask: 100
Cancel order 3: success
```

### Run tests

```bash
ctest --test-dir build --output-on-failure
```

The test target keeps assertions enabled even in Release builds, so the `assert()` checks are not compiled out by `NDEBUG`. GitHub Actions runs the Release suite and a separate Debug suite under AddressSanitizer and UndefinedBehaviorSanitizer; see the [CI run history](https://github.com/vankudothuadhinaik/low-latency-matching-engine/actions).

The test suite covers matching behavior, partial fills, cancellation,
order-book operations, the SPSC queue, and concurrent producer/consumer
correctness.

## Architecture

![Matching engine architecture: producer and consumer around the bounded SPSC queue, with a deterministic single-threaded order book](docs/architecture.svg)

The matching engine itself is intentionally single-threaded. A bounded
single-producer/single-consumer queue connects the simulated market-event
producer and consumer. This separates the event transport path from the
deterministic matching logic while keeping the core engine simple.

## Benchmarks

### Matching engine benchmark

```bash
./build/engine_benchmark
```

This benchmark measures aggregate order-processing throughput for the matching
engine.

It also samples per-order latency at the configured interval and reports nearest-rank percentiles from the final run. Sampling starts with the first measured order; if a run contains no samples, latency percentile fields are reported as zero rather than indexing an empty collection. Percentiles describe sampled calls only and should not be compared across machines without recording compiler, build mode, CPU, and workload settings.

### Event pipeline benchmark

```bash
./build/event_simulator
```

The event simulator accepts optional event-count and run-count arguments:

```bash
./build/event_simulator 5000000 5
```

The benchmark measures the wall-clock time for a producer/consumer pipeline
that generates market events, transfers them through the bounded SPSC queue,
and processes them through the matching engine.

For one measured Windows/MSYS2 Release environment, 5 million events per run
across 5 runs produced:

- Median throughput: approximately 4.14 million events/sec
- Average throughput: approximately 4.14 million events/sec
- Minimum throughput: approximately 4.05 million events/sec
- Maximum throughput: approximately 4.19 million events/sec
- Coefficient of variation: 1.18%

These results are environment-dependent and can vary with CPU, compiler,
operating system, background load, and machine configuration. The throughput
figure is an aggregate pipeline measurement, not a per-order latency
distribution or a p50/p95/p99 latency measurement.

### Benchmark evidence and interpretation

The CI workflow runs several workload shapes, including mixed, marketable,
non-crossing, skewed-price, and cancellation-heavy traffic. It records raw
outputs and runner/compiler metadata as workflow artifacts so results can be
inspected rather than relying on a single headline number. See the detailed
[benchmark methodology and interpretation guide](docs/BENCHMARKING.md) and
[workflow artifacts](https://github.com/vankudothuadhinaik/low-latency-matching-engine/actions).

CI throughput numbers are measurements from a shared GitHub-hosted runner,
not guaranteed performance on another machine. Workloads with high run-to-run
variation should be treated as directional evidence, not a stable performance
claim. Compare results only with the same build mode, workload, compiler, and
machine context. The latest successful [default-branch CI run](https://github.com/vankudothuadhinaik/low-latency-matching-engine/actions/runs/47817401993)
also ran Release tests, Debug sanitizers, a cancellation-heavy smoke workload,
and the multi-workload benchmark artifact.

See [docs/BENCHMARKING.md](docs/BENCHMARKING.md) for the methodology and the CI run history.

## Design notes

### Price-time priority

For a buy order, the engine consumes the lowest available ask first. For a
sell order, it consumes the highest available bid first. Within one price
level, earlier orders are consumed first.

### Fixed-point prices

Prices use integer ticks rather than floating point:

```text
100.25 -> 10025
```

This avoids floating-point comparison issues in matching logic.

### Order lookup

The order book maintains an `unordered_map<OrderId, Order*>` so that order
IDs can be located without scanning every price level. The matching engine also
remembers every accepted order ID for its lifetime, so a fully filled or cancelled
order ID cannot be replayed to execute a second time. Resting orders also have
an indexed queue position, allowing cancellation to remove an order from its
price-level FIFO list without scanning that entire queue. The index is updated
when orders are cancelled or fully filled; tests exercise cancellation and FIFO
behavior across a 1,000-order workload.

### Object pool

Orders are allocated from a reusable pool. This reduces repeated allocation
and deallocation during order processing.

### SPSC queue

The event pipeline uses a bounded single-producer/single-consumer ring
buffer implemented with atomic head and tail indices. The queue avoids mutexes
and dynamic allocation in its push/pop operations. One slot distinguishes full
from empty, so a declared storage capacity of `N` provides `N - 1` usable items;
capacities below two are rejected at compile time.

## Limitations

This is a learning project, not production exchange infrastructure. It does
not implement production-grade networking, persistence, risk controls,
sequence recovery, market-data protocols, hardware timestamping, NUMA
placement, or kernel bypass.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
