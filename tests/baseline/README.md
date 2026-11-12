# Test baselines

Per-project records of the **known-failing** tests on this branch:

| record | project | state |
| --- | --- | --- |
| `main-failures.json` | `main` (4.2k files / 21k tests) | **empty — the whole project is green** |
| `renderer-failures.json` | `renderer` (1.2k files / 14.2k tests) | **empty — green (22 documented skips)** |
| `scripts-failures.json` | `scripts` (93 files / 931 tests) | **empty — green on Windows (45 platform-conditional skips)** |

## Why this exists

A fork's suite drifts: tests keep asserting upstream behaviour the branch changed on
purpose (analytics/privacy removal, managed update feed, brand strings,
account/subscription surface, GitHub links), or they assume a POSIX/macOS host
(separators, `chmod` fault injection, Linux autostart, `bash`-driven scripts,
codesigning). With a permanently red suite, a single new regression is invisible. A
record turns "red" into "red *beyond what we already know*".

## Platform-bound cases are skipped, not recorded

`scripts` used to be a list of 40 "known failures" that no one could fix on Windows,
because the release/CI tooling under test genuinely needs another OS. Those cases are now
explicitly gated instead:

```ts
it.skipIf(process.platform === 'win32')('…', …)          // single case
;(process.platform === 'win32' ? it.skip : it).each(…)   // whole table
it.each(process.platform === 'win32' ? [firstRow] : rows) // one row of a table
```

Each site carries a one-line reason (no `bash`, macOS `codesign`, POSIX process groups,
a fixture filename Windows forbids). The Linux/macOS CI shards run them for real, so the
coverage is not lost — only the false local red is.

That makes every project green on a Windows checkout, and any red now means a real
regression.

## Workflow

```bash
pnpm abi:check                      # is better-sqlite3 built for this Node? (`abi:fix` repairs)
pnpm test:gate                      # must-be-green subset of main (≈5.1k tests)
pnpm test:baseline                  # main: fails only if the failing set GREW
pnpm test:baseline:update           # rewrite the main record
pnpm test:baseline:renderer         # renderer project, same rules
pnpm test:baseline:scripts          # scripts project, same rules
```

`better-sqlite3` is rebuilt for exactly one ABI at a time: Node for vitest, Electron for
`dev`/packaging. Running a suite against the wrong build fails every DB test with
`NODE_MODULE_VERSION …`, which looks exactly like a mass regression — so the recorder
refuses to run on a mismatch (`pnpm abi:check` to see it, `pnpm abi:fix` to repair).

Any other vitest project can be ratcheted the same way:

```bash
pnpm exec tsx scripts/tests/mainFailureBaseline.ts --project shared [--update]
```

The record file is `tests/baseline/<project>-failures.json` (`main` keeps its original
name). The compare run prints files that stopped failing (the record can shrink) and
fails when a file starts failing or its count grows **and reproduces in an isolated
re-run**. Files that fail only under full-suite parallelism are reported as flaky, not
as regressions.

## Rules

- Fix the **test** when the product behaviour is intended; never weaken an assertion,
  and never `it.skipIf(win32)` a case that would pass on POSIX with a separator-agnostic
  expectation.
- Skipping is reserved for genuinely platform-, environment-, or build-specific cases,
  with a comment naming the reason and where the other half is covered.
- When a feature is removed from this build, delete its assertions (or skip with the
  removal named); a passing test for a surface that no longer exists is worse than none.
- Regenerate with `--update` only when the new failures are understood; the diff is the
  review artifact.

`test:gate` is the subset that must stay at zero. Extend it by adding a directory once
it is clean — that is how the baseline shrinks over time.

CI is unchanged deliberately: it runs the sharded `check --group main` on Linux, where
the failing set differs. These records are a local/Windows triage ratchet.
