# Open agent tasks (from 2026-12-18)

Five Opus agents were started on 2026-12-18 and stopped at the 5-hour usage limit. Their committed
work is merged into `main`. What follows is what is left, written so a new session can pick it up. Who does it
follows "Agent workflow" in `CLAUDE.md`. If agents write code, the user wants Opus (not Sonnet) for it, each in
its own git worktree, and the main session reviews and merges every branch.

## Rules every agent brief must carry
- Read `CLAUDE.md` first, then `PROMPT.md`, `VISION.md` and `PROGRESS.md`.
- In a worktree without `node_modules`: `ln -s /Users/peterpeer/Desktop/complex_sim/node_modules node_modules`.
  Never commit that link; stage files by name, never `git add -A`.
- Commit on the worktree branch only; never push, never touch `main`, never change git config.
  End commit messages with the `Co-Authored-By` line that Claude Code gives for the running model.
- Before every commit: `npx tsc --noEmit` clean, `npm test` green.
- Test first. Never loosen a tolerance; every tolerance has a derivation comment. Don't change
  existing assertions: report a test you think is wrong, with the derivation.
- DIN 1302 notation, UI strings included. Perceptual colour maps, always a legend.
- Playwright: give each agent its own `FW_PORT` (5201–5205) and run only the specs it needs;
  on a Mac the tests use the real GPU, elsewhere a slow software adapter. Stop only the processes you started.
- Don't edit `PROGRESS.md` (the main session owns it). End with a report: commits, bugs fixed,
  found but not fixed (file:line, why), tests you think are wrong, final test results.

## 1. Fuller ∇·E / ∇×B slices (not started; nothing was changed)
`src/modes/vectors/sliceOverlay.ts` paints the slice at y = h with n = 192 texels over 24 cm
(0.125 cm per texel). ∇·E = ρ/ε₀ is nonzero only inside a charged ball that the plane cuts (default
R = 0.25 cm, so about 2 texels), and (∇×B)·ŷ = μ₀·J_y only inside a vertical wire (R = 0.12 cm,
about 1 texel); a horizontal wire shows nothing in that component. The colour scale is tied to the
largest source density, so finite-difference error stays invisible; keep that.
Goal: show clearly where the operator is nonzero and its value, and that it is exactly zero
everywhere else (Gauss's and Ampère's laws in differential form). Options to weigh: area-weighted
texel coverage of the source cross-sections; outline rings with a minimum screen size, drawn as
markers rather than data, plus value labels such as `ρ/ε₀ = 3.1·10⁴ V/m²`; a legend entry for
"exactly zero"; a note when no source cuts the plane; for the curl, whether an in-plane option helps
with horizontal wires (the legend title must say exactly what is shown). The probe must still
return the real value. Tests first (values inside a ball and a wire within a derived FD tolerance;
zero outside; coverage weights sum to the disc area). Take before/after screenshots and look at them.

## 2. Controls check speed-up (step 1 merged as `ca7299a`)
Merged: `__fieldwork.settled()`, comparison in Node, plain key presses; all 33 changed fractions
equal the old ones. Old profile: 10.2 min (214 s PNG comparison in the page, 234 s settle polling,
249 s key-press waits). Left: measure the new wall time; the global config now runs
two files at once (`workers: 2`); show three green runs in a row. The worktree
`.claude/worktrees/agent-aa4c68ee2af715fa2` holds an uncommitted `tests/e2e/zz-bench.spec.ts`
(a benchmark; not reviewed) — read it before reusing or deleting it.

## 3. Review leads that were being checked when the limit hit
- Physics: does the Gauss flux quadrature (`src/physics/vectors/gauss.ts`) miss the narrow peak of a
  ball just outside a large surface (R = 10, the slider maximum)? The tests cover a 0.05 gap only on a
  small surface; the peak is about R times narrower in (θ, φ) on a large one.
- UI: the legend's middle tick for 'asinh' scales is (min + max)/2, right only for a symmetric range
  (`src/ui/modeUI.ts`).
- Vectors mode: the review was in progress (after the Cmd+X fix); `vectorsMode.ts`,
  `vectorsView.ts`, `presets.ts`, `content.ts` were not reported as finished.

## Worktrees to remove once this is done
`.claude/worktrees/agent-*` with branches `worktree-agent-*` (all committed work is in `main`):
`git worktree remove <path>` (remove the `node_modules` link inside first), then `git branch -d <branch>`.
