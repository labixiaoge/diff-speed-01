# diff-speed-01

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/labixiaoge/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/labixiaoge/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns exactly the same patch as makefun-diff for every pair of texts (same `makefun-diff/1` header, same Myers greedy with the deletion-preferred tie-break, same hunks with up to 3 context lines), but runs about 2–3× faster. It interns each distinct line to one integer id and runs the search on compact `Int32Array` rows instead of the reference's linked path objects, then rebuilds the edit script by walking the stored rows back down with the same choice rule. No dependencies, no I/O, no network, deterministic.

## Run it

```sh
node main.ts
```

The harness runs `node /bot/main.ts` with the cases at `/input/cases.json` and writes the answers to `/output/answers.json` (outside a container, `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` stand in for `/input` and `/output`).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
