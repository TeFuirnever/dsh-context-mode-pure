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
npm run test:mutation # breaks guarded behaviours in turn; each must turn the suite red
```

- Unit + integration need only Node; they run in CI on **ubuntu, windows, macos**.
- `test:mutation` rewrites tracked files one at a time and restores them; it proves
  the tests notice when a guarded behaviour is removed. Run it after changing
  `index.js` or the integration tests. CI also runs the suite daily against the
  latest context-mode, so an upstream contract change shows up within a day.
- `test:e2e` needs an installed DeepSeek Harness. Run it from a DSH session (which
  sets `DSH_NODE_EXECUTABLE`), or point that variable at the DSH executable. It
  installs into a throwaway profile under a temporary `DSH_HOME`, never your own.
- `npm pack` runs the unit + integration suite first (`prepack`), so a version
  whose tests fail cannot be packed.

## Helper scripts

- `scripts/e2e.mjs` — the end-to-end check (`npm run test:e2e`).
- `scripts/mutation-check.mjs` — the mutation check (`npm run test:mutation`).
- `scripts/make-fixture.mjs` — builds the older-schema store the upgrade test
  opens. Run it before upgrading the dependency and commit the result.
- `scripts/make-promo-images.py` — draws the README diagrams into `docs/assets`
  (needs Pillow and the fonts it names).
- `scripts/promo-scan.mjs` — lists recent DeepSeek Harness discussions by the pain
  their title suggests, read-only; `docs/PROMOTION.md` has the rules for replying.

## Code conventions

- Plain ESM JavaScript, no build step. Keep it that way.
- All paths through `node:path`; **no OS branches, no hardcoded separators or drive
  letters** — the plugin must stay platform-neutral (Windows / Linux / macOS).
- Every event listener must be registered `{ global: true }`: DSH 0.3.0 dispatches
  `tools/*`, `agent/*` and `session/*` through an agent-scoped carrier and filters
  out non-global listeners. A unit test asserts it for each, and the mutation check
  removes the option to prove the tests notice.
- The plugin runs context-mode **unmodified**. Do not vendor or patch context-mode
  source here; behaviour changes belong upstream or in the DSH adapter layer.

## Releasing

1. Bump `version` in `package.json` (and `package-lock.json`).
2. Add a `CHANGELOG.md` entry.
3. `npm test` and `npm run test:e2e` green.
4. Publish. Two orders lead to the same result.
   - **By hand** (works today). `npm publish --registry https://registry.npmjs.org`.
     A mirror configured as the default registry is fine for installing, but the
     package is published to npmjs.org and the auth token is scoped to that
     registry. The registry answers that the package is being processed; poll it
     until the new version appears (a minute or two) with `npm view
     dsh-context-mode-pure version --registry https://registry.npmjs.org`. Do
     **not** publish again meanwhile — a second attempt fails against the version
     that is being staged. Then tag `vX.Y.Z` at the commit that was published and
     create a GitHub Release for it, marked Latest; the `Release` workflow finds
     the version on npm and does nothing.
   - **From a tag** (needs the trusted publisher). Tag `vX.Y.Z` first and push it.
     The `Release` workflow runs the suite on that commit, publishes with
     provenance and creates the GitHub Release. It needs the package's trusted
     publisher on npmjs.com: owner `TeFuirnever`, repository
     `dsh-context-mode-pure`, workflow `release.yml`. Until that is set, a tag
     pushed before the version is on npm fails the publish step; publish by hand,
     then re-run the workflow.
5. Check that `package.json`, the top `CHANGELOG.md` heading, the tag, the Release
   and npm's `latest` all name the same version.
6. After a DSH upgrade, re-run the live check (large output becomes a pointer;
   oversized unranged read is denied) — CI cannot cover activation.

## Getting listed

The community list [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
takes one YAML entry per plugin (`data/plugins/<owner>__<repo>.yml`). It requires
the plugin repo to be at least one day old and to carry the `dsh-plugin` topic.
See `docs/LISTING.md` for the prepared entry.
