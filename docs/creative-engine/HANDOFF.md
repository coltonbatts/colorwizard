# Handoff

Checkout: `.claude/worktrees/creative-engine`, branch `worktree-creative-engine`, from `0852c65b`. Not pushed.

```bash
npm run dev:creative         # all five, http://localhost:3100
npm run dev:strata           # one at a time, ports 3101 to 3105
npm run test:creative        # engine and tools, seconds
npm run build:creative && npm run smoke:creative   # real Chrome, about 30 s
npm run benchmark:engine     # about a minute
npm run experiments
npm run build:strata:app     # Mac app; put ~/.cargo/bin first in PATH
```

The Mac app is `creative/desktop/strata/target/release/bundle/macos/Strata.app`. That `target` folder is about 1.3 GB, ignored by git, and can be deleted.

Rules worth keeping:

- Engine files import only each other. A test enforces it.
- `lib/valueScale.ts` must import `lightness`, not `color`, or ColorWizard's first load grows by 1.7 KB.
- Any engine change can change ColorWizard: run the full tests, and `benchmark:plan` if colors or palettes are involved.
- The caveat sentences in each tool's `exports.ts` go on every printed page. Do not soften them.
- Two photographs used for tuning are Apple wallpapers in `output/photos/`. Never commit them.

Start with 07 (readiness) and 09 (next).
