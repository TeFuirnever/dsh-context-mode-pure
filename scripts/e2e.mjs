// End-to-end check: pack this plugin, install it with the real dsh CLI into a
// throwaway profile, and confirm DeepSeek Harness accepts it there. Every answer
// comes from dsh itself or from what dsh wrote to disk, never from this plugin's
// own functions, so this is the layer that catches a packaging, manifest or
// patch mistake.
//
//   node scripts/e2e.mjs
//
// What this does not cover: activating the plugin needs a running app, and every
// DeepSeek Harness app needs a model to do anything. Activation is therefore
// checked by hand after a release, while the plugin's behaviour once active is
// covered by the integration tests, which run the real context-mode.
//
// Needs a DeepSeek Harness install. DSH_NODE_EXECUTABLE points at it when the
// variable is not already set by a running session.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const NAME = 'dsh-context-mode-pure'
const PROFILE = 'e2e'
const results = []

function check(label, ok, detail = '') {
  results.push({ label, ok })
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && !ok ? `\n      ${detail}` : ''}`)
  return ok
}

/** Locate the launcher across OS layouts. Windows/Linux keep resources/app.asar
 *  beside the executable; macOS keeps Resources/app.asar inside the .app bundle
 *  (Contents/Resources), several levels up when DSH_NODE_EXECUTABLE points at a
 *  helper binary. Walk up until one of the two shapes is found. */
function findLauncher(exe) {
  let dir = dirname(exe)
  for (let i = 0; i < 8; i++) {
    for (const resources of ['resources', 'Resources']) {
      // Check the archive file itself: plain Node cannot stat paths *inside* an
      // asar, but the Electron executable we hand the inner path to can read it.
      if (existsSync(join(dir, resources, 'app.asar'))) {
        return join(dir, resources, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new Error(`cannot locate the dsh launcher under ${exe}: no resources/app.asar or Resources/app.asar`)
}

/** npm beside the running Node, else on PATH. macOS bundles Node differently, so
 *  fall back to a PATH npm when no bundled npm-cli.js is found. */
function npmCommand() {
  let dir = dirname(process.execPath)
  for (let i = 0; i < 4; i++) {
    const cli = join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
    if (existsSync(cli)) return { cmd: process.execPath, pre: [cli], shell: false }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return { cmd: 'npm', pre: [], shell: true }
}

/** Run the launcher with an isolated home, so the check never touches the profile in use. */
function dsh(home, args) {
  const exe = process.env.DSH_NODE_EXECUTABLE
  if (!exe) throw new Error('DSH_NODE_EXECUTABLE is not set: run this from a DeepSeek Harness session, or point the variable at the DeepSeek Harness executable')
  const cli = findLauncher(exe)
  const result = spawnSync(exe, [cli, ...args], { env: { ...process.env, DSH_HOME: home }, encoding: 'utf8', timeout: 180_000 })
  return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error }
}

const work = mkdtempSync(join(tmpdir(), 'dsh-context-mode-pure-e2e-'))
try {
  // npm is found next to the running Node when present, else on PATH.
  // `prepack` runs the test suite, whose output would corrupt the JSON this reads;
  // the tests have their own command, so packing here skips the scripts.
  const npm = npmCommand()
  const packed = spawnSync(npm.cmd, [...npm.pre, 'pack', '--ignore-scripts', '--pack-destination', work, '--json'], { cwd: PACKAGE_ROOT, encoding: 'utf8', timeout: 120_000, shell: npm.shell })
  if (!check('the plugin packs', packed.status === 0, packed.stderr)) throw new Error('nothing to install')
  const tarball = join(work, JSON.parse(packed.stdout)[0].filename)

  // A fresh home gives a fresh profile, so nothing from this machine's own setup takes part.
  const installed = dsh(work, ['plugin', '--profile', PROFILE, 'add', tarball])
  if (!check('dsh installs the tarball into a new profile', installed.code === 0, `${installed.error ?? ''} ${installed.stderr}`.trim())) throw new Error('not installed')

  const modules = join(work, 'profiles', PROFILE, 'node_modules')
  check('the context-mode dependency arrives with it', existsSync(join(modules, 'context-mode', 'hook.mjs')) && existsSync(join(modules, 'context-mode', 'cli.mjs')))
  const plugin = join(modules, NAME)
  for (const file of ['index.js', 'cordis.patch.yml', 'docs/DETAIL.md', 'docs/DETAIL.zh.md', 'locale/en.json', 'locale/zh.json', 'icon.svg']) {
    check(`the installed plugin carries ${file}`, existsSync(join(plugin, file)))
  }
  const manifest = JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8'))
  check('the manifest names DeepSeek Harness in its engine range', typeof manifest.engines?.dsh === 'string' && manifest.engines.dsh.length > 0)

  // Configure the row the way a user does: in the profile's own patch layer.
  const workspace = join(work, 'workspace')
  writeFileSync(join(work, 'profiles', PROFILE, 'cordis.patch.yml'), [
    '- id: context-mode',
    `  name: ${NAME}`,
    '  config:',
    `    projectRoot: '${workspace}'`,
    `    storageDir: !!js "dshHomePath('context-mode')"`,
    '',
  ].join('\n'))

  const composed = dsh(work, ['--profile', PROFILE, '--dump-config'])
  if (check('dsh composes the configured profile without error', composed.code === 0, `${composed.error ?? ''} ${composed.stderr}`.trim())) {
    const tree = composed.stdout
    check('both rows are in the composed tree', /^- id: context-mode$/m.test(tree) && /^- id: context-mode-server$/m.test(tree))
    check('the server row depends on the plugin row', /- contextModeUpstream/.test(tree))
    // dsh prints the value on the same line, or folded onto the next one as
    // "projectRoot: >-" when the path is long. Take the text from "projectRoot:"
    // onwards and look for the written path in it, so either shape is accepted.
    const projectRootAt = tree.indexOf('projectRoot:')
    const projectRootSetting = projectRootAt < 0 ? '' : tree.slice(projectRootAt, projectRootAt + workspace.length + 40)
    check('the user layer supplies the working folder', projectRootSetting.includes(workspace),
      `dsh composed "${projectRootSetting.trim()}" but the test wrote ${workspace}`)
    check('no storage path is written into the shipped patch', !/storageDir: '[A-Za-z]:/.test(tree))
  }
} catch (error) {
  check('the end-to-end run completed', false, String(error?.message ?? error))
} finally {
  // The store can hold open handles briefly after dsh exits, so the removal is retried.
  try { rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } catch (error) { console.log(`      (left ${work} in place: ${error.code})`) }
}

const failed = results.filter(result => !result.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed === 0 ? 0 : 1)
