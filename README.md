# Diff Faster

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/rdev3/diff-faster/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/rdev3/diff-faster/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's makefun-diff 1.0.0, for the make.fun bounty "Diff two texts faster, 27 November 2026". It returns exactly the same patch as makefun-diff on every case, in about half the CPU time.

## Quickstart

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## What it does

- Reads every case from `/input/cases.json`, answers each with `run` from `solve.js`, and writes `/output/answers.json`.
- `solve.js` is a fresh implementation of makefun-diff's own rule: lines cut after every `\n`, common prefix kept, then common suffix, then Myers's greedy search between them, each diagonal taking the furthest of a deletion or an insertion, the deletion when both reach the same point, never past either text's end, following every run of equal lines as far as it goes, the first path to reach both ends being the script. Hunks hold 3 kept lines of context, runs at most 6 kept lines apart share a hunk, deletions before insertions in a run.
- The speed comes from how the search is stored and compared. The reference keeps a linked list of path objects per diagonal, a fresh object per step. This keeps every depth's furthest points in one flat Int32Array, triangular offsets at d(d+1)/2, storing x + 1 so 0 means no path, and backtracks from the end through those depths, which is the same search with the same tie-break, in plain integer arithmetic. Lines are interned once into integer ids, so the search compares one integer per line instead of two strings.
- Deterministic: no clock, no randomness, the same work every run. Practice set: all 4 cases byte-identical to the oracle, about 2x faster than the house baseline.

## Entry

This is an entry for https://make.fun/bounty/diff-speed-01-run-20261126
