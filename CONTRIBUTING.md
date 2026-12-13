# Contributing

Thanks for helping improve `dsh-context-mode-pure`.

## Setup

- Node **24.15+** (context-mode's requirement). DeepSeek Harness embeds a suitable
  Node, so a global install is not needed to *use* the plugin — only to develop it.
- `npm install` (installs `context-mode`, the only runtime dependency).

## Tests

```sh
npm test              # unit + integration (integration runs the real context-mode hook)
npm run test:unit     # unit only
npm run test:integration
npm run test:e2e      # packs the plugin and installs it with the real dsh CLI
```

- Unit + integration need only Node; they run in CI on **ubuntu, windows, macos**.
- `test:e2e` needs an installed DeepSeek Harness. Run it from a DSH session (which
  sets `DSH_NODE_EXECUTABLE`), or point that variable at the DSH executable. It
  installs into a throwaway profile under a temporary `DSH_HOME`, never your own.
- `npm pack` runs the unit + integration suite first (`prepack`), so a version
  whose tests fail cannot be packed.

## Code conventions

- Plain ESM JavaScript, no build step. Keep it that way.
- All paths through `node:path`; **no OS branches, no hardcoded separators or drive
  letters** — the plugin must stay platform-neutral (Windows / Linux / macOS).
- Event listeners (`tools/pre-execute`, `tools/post-execute`, `agent/created`) must
  be registered `{ global: true }`: DSH 0.3.0 dispatches them through an agent-scoped
  carrier and filters out non-global listeners. A unit test guards this.
- The plugin runs context-mode **unmodified**. Do not vendor or patch context-mode
  source here; behaviour changes belong upstream or in the DSH adapter layer.

## Releasing

1. Bump `version` in `package.json` (and `package-lock.json`).
2. Add a `CHANGELOG.md` entry.
3. `npm test` and `npm run test:e2e` green.
4. Commit, tag `vX.Y.Z`, push the tag, create a GitHub Release for it (mark it
   Latest), then `npm publish`.
5. After a DSH upgrade, re-run the live check (large output becomes a pointer;
   oversized unranged read is denied) — CI cannot cover activation.

## Getting listed

The community list [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
takes one YAML entry per plugin (`data/plugins/<owner>__<repo>.yml`). It requires
the plugin repo to be at least one day old and to carry the `dsh-plugin` topic.
See `docs/LISTING.md` for the prepared entry.
