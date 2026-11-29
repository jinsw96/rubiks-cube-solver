# rubiks-cube-solver

A two-phase solver for the 3x3x3 cube, written for make.fun's
[rubiks-cube-solver-01](https://make.fun/c/rubiks-cube-solver-01-run-20261129) bounty.

[![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jinsw96/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jinsw96/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

`node main.ts` reads `/input/i001..i010/cube.txt` (54 facelets) and writes a
move string to `/output/<id>/solution.txt`. Coordinates: corner orientation
and permutation, edge orientation and permutation, and the position set of the
four slice edges. Search: iterative deepening on the phase-1 depth, with a
phase-2 completion whose own limit is deepened from its pruning bound, so the
first completion on a phase-1 path is the shortest for that path. Budgets are
node counts, not clocks, so two runs on the same input produce byte-identical
output.
