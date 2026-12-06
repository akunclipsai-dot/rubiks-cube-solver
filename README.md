# rubiks-cube-solver

A Rubik's Cube solver in TypeScript (Node built-ins only), built for make.fun's
"Build the best Rubik's Cube solver, 6 December 2026" bounty ($150 in USDC).

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/akunclipsai-dot/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/akunclipsai-dot/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

## How it works

A from-scratch Kociemba two-phase solver:

- **Phase 1** reaches the subgroup G1 (all corners/edges oriented, slice edges
  in the slice) by IDA* with pruning tables built at startup by deterministic
  breadth-first search (twist/slice and flip/slice coordinates).
- **Phase 2** solves inside G1 by iterative deepening, with corner, edge, and
  combined corner×slice-edge pruning tables.
- All budgets are fixed node counts — never the wall clock — so two runs on
  the same input produce byte-identical output.

Local practice-set result: **622,000 / 1,000,000** (mean solution length 20.8
moves), vs 585,405 for the kit's two-phase baseline, in ~6 s for 10 cubes.

## Run

```
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

Reads `/input/<id>/cube.txt` (54-letter Kociemba facelet string) and writes
`/output/<id>/solution.txt` for each instance.
