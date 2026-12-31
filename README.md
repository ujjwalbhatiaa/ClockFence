# ClockFence

**Can clock skew explain a stale read?** ClockFence helps distributed systems engineers debug a short register trace. It finds the smallest constant clock correction per client that permits a legal execution, then replays the operations in that order.

In this five-operation example, adding 4 ms of uncertainty to each end of each call appears to fix the trace. **No constant offset per client can do it.** The same clock would have to move in opposite directions.

![Clock conflict trace with five reads and writes](conflict.svg)

**Try it offline** · [Download the project ZIP](https://github.com/ujjwalbhatiaa/ClockFence/archive/refs/heads/main.zip), unzip it and open `index.html`. Switch from **Clock conflict** to **Alternate order**. Removing one read changes the verdict to ±6 ms. Step through the replay to see why. No installation or network connection is needed.

## Reproduce from the command line

Use Node.js 20+ from the repository root. There are no npm dependencies.

```sh
node cli.js                     # analyze the five-operation conflict
node cli.js "Stale read"        # show a valid offset certificate
node --test test.js             # differential, edge, CLI and UI logic tests
node experiment.js              # recompute the seeded comparison and timings
node build.js                   # rebuild the self-contained explorer
```

Try a trace of your own with `node cli.js trace.json` or pipe it to stdin.

```sh
echo '[{"client":"A","kind":"write","value":1,"start":1,"end":2},
       {"client":"B","kind":"read","value":0,"start":10,"end":11}]' | node cli.js -
```

The fixed model returns offsets A = +4 and B = −4. The read can take effect at 6 ms immediately before the write at the same timestamp. Smaller offsets cannot close the eight-millisecond gap.

### Trace contract

- One linearizable integer register initially holds 0. Writes succeed. A read must return the last preceding write or the initial value. All calls are complete.
- Each client is one sequential stream in array order. Interleave streams freely. Calls from one client may touch but cannot overlap. The array index identifies each call. Client names use 1–16 ASCII letters, digits, underscores or hyphens.
- Times are integer milliseconds from 0 through 10⁹. Rebase long timestamps using one common origin. Values must be JavaScript safe integers. Intervals are closed. When points tie, witness order breaks the tie.
- Up to 48 operations and 8 clients. The CLI explores at most 100,000 states per model by default. Pass a second argument to change the limit, for example `node cli.js trace.json 200000`. The explorer uses 15,000.

| Result | Meaning |
|---|---|
| `optimal` | The minimum integer radius is proved. Inspect the ordered steps, point times and, for fixed clocks, client offsets. |
| `impossible` | Every candidate order was ruled out under this model. |
| `unknown` | Search budget reached. Any witness is a feasible upper bound. Optimality remains open. |

CLI exits 0 for completed analysis, 1 for invalid input and 2 for an incomplete search. Replay verification checks feasibility only. Search establishes optimality.

## How the contradiction works

In [the first trace](cases.json), B reads 0 before A writes 1 in any legal order. So B’s adjusted start at 10 must precede or equal A’s adjusted end at 2. That requires **offset B − offset A ≤ −8**.

B then reads 1 before writing 2. This forces A’s write ahead of B’s write. A’s final read of 1 therefore has to precede B’s write of 2. Comparing 22 and 14 yields **offset B − offset A ≥ 8**. There is no solution.

Remove B’s read of 1 and another order becomes legal. B can write 2 first and A can overwrite it with 1. Moving B back 5 ms and A ahead 6 ms suffices. The explorer shows both examples.

## Algorithm

[solver.js](solver.js) searches interleavings of the client queues. At each step it can take a write or a read matching the current value. The two timing models share those semantics.

**Fixed clocks.** For any earlier operation i and later operation j in a proposed order, a necessary condition is

```text
start[i] + offset[client i] ≤ end[j] + offset[client j]
```

It is sufficient too. Place each operation at the running maximum of adjusted starts. The inequalities guarantee that each point still falls inside its interval. Only the latest consumed start from each client needs checking because each stream is locally ordered.

Represent the constraint as a directed edge from client j to client i with weight `end[j] − start[i]`. A negative cycle rules out that prefix. Keep the shortest-path matrix D closed. Adding edge (u, v, w) takes O(C²) by trying the path through the new edge once for each pair. A negative return cycle is detected before updating.

**Minimum radius.** Let M be the magnitude of the most negative entry of D, including the zero diagonal. A bound R on each absolute offset requires 2R ≥ M. Choosing `R = ceil(M / 2)` and `offset[j] = R + min_i D[i,j]` meets every constraint by the triangle inequality and puts every offset in [−R, R]. Thus each prefix has an exact lower bound for pruning. No search over possible millisecond values is needed.

**Independent windows.** Expand every interval to [start − R, end + R] while retaining client order. The largest positive gap between an earlier start and a later end, divided by two and rounded up, gives the minimum radius for that order. This relaxation can hide incompatible shifts.

**Cost.** With C clients there are at most C next operations. Each candidate adds up to C edges. An expanded state costs O(C⁴) in the worst case. Search can still be exponential in trace length. Memoization includes queue positions, register value and the entire constraint closure for fixed clocks. Identical completed operations alone do not determine feasible future offsets.

## Reproducible experiment

[experiment.js](experiment.js) independently enumerates legal permutations and brute-forces integer offsets relative to one pinned client. A span of (C − 1) times the trace duration in either direction suffices because a shortest simple path has at most C − 1 edges. The oracle also tries every relevant independent radius. Use it on tiny traces only.

| Seed 314159 · 1,000 synthetic traces | Count |
|---|---:|
| Fixed clocks, zero correction | 359 |
| Fixed clocks, positive minimum | 165 |
| Impossible with fixed clocks | 476 |
| Of those impossible, accepted by independent windows | 4 |
| Feasible with both, smaller radius under independent windows | 1 |

The solver agreed with exhaustive search on **2,000 model verdicts and minima**. Every returned witness was replayed. The corpus alternates between two and three clients with two operations each, values 0–2 and a 60% write probability. These counts describe this generator alone.

[Raw measurements](measurements.json) record Node 26.3.1 on macOS (x64 Node process). After one warm-up, seven alternating-order trials gave median times of 26.85 ms for both solver modes together versus 49.82 ms for the oracle per 1,000 traces. Input generation and correctness checks were outside the timer. This comparison measures the cost of a simple exhaustive reference and says nothing about performance against production checkers.

## Scope and prior work

[Porcupine](https://github.com/anishathalye/porcupine) checks and visualizes histories against a sequential model. [Fan et al.](https://cs.uwaterloo.ca/~bernard/p810-fan.pdf) discuss time-based consistency measurements using Γ. ClockFence focuses on comparing one shared correction per client against independent window expansion and returning a replayable offset assignment. The checker and viewer are original implementations.

An explanation under a model cannot recover physical clock offsets. Drift, network traces with incomplete calls, multiple keys, crashes and concurrent requests on a single client are outside this model. An impossible trace might also reflect a logging error.

Created with OpenAI Codex assistance for the design, implementation, tests and documentation. All example traces are synthetic. No third-party source, dependencies or trace data are bundled.
