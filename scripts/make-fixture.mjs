// Build a store with the context-mode currently installed, so the upgrade test has
// a real older-schema database to open after the dependency moves on.
//
//   node scripts/make-fixture.mjs
//
// Run this before upgrading the dependency, then commit the result: the test that
// opens it proves the new release still reads what the old one wrote. Running it
// after the upgrade replaces the fixture with a store at the new schema, which
// would leave the upgrade test with nothing older to open.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-fixture-'))
const projectRoot = path.join(work, 'project')
const storageDir = path.join(work, 'store')
fs.mkdirSync(projectRoot, { recursive: true })
fs.mkdirSync(storageDir, { recursive: true })

/** The store context-mode writes for a project, wherever it sits under `dir`. */
function findStore(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name)
    if (entry.isDirectory()) { const found = findStore(at); if (found !== null) return found }
    else if (entry.name === 'context.db') return at
  }
  return null
}

try {
  // Drive the real hook the way the plugin does, so the store gets its real schema.
  const hook = path.join(root, 'node_modules', 'context-mode', 'hook.mjs')
  const payload = JSON.stringify({
    session_id: 'fixture-session',
    cwd: projectRoot,
    hook_event_name: 'PostToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'fixture' },
    tool_response: { stdout: Array.from({ length: 400 }, (_, i) => `fixture row ${i} 中文内容`).join('\n'), stderr: '' },
  })
  // The same Node that runs this script runs the hook, as the plugin itself does it.
  const run = spawnSync(process.execPath, [hook, '--agent', 'claude-code'], {
    input: payload, env: { ...process.env, CONTEXT_MODE_DATA_DIR: storageDir }, encoding: 'utf8',
  })
  if (run.status !== 0) throw new Error(`the hook exited with ${run.status}: ${run.stderr}`)

  const db = findStore(storageDir)
  if (db === null) throw new Error('no store was written')

  const handle = new DatabaseSync(db, { readOnly: true })
  const { user_version: version } = handle.prepare('PRAGMA user_version').get()
  const { n } = handle.prepare('SELECT COUNT(*) n FROM chunks').get()
  handle.close()
  console.log(`schema ${version}, ${n} chunks, ${(fs.statSync(db).size / 1024).toFixed(0)} KB`)

  const target = path.join(root, 'test', 'fixtures', 'store-older-schema.db.gz')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, zlib.gzipSync(fs.readFileSync(db)))
  console.log('wrote', path.relative(root, target), `${(fs.statSync(target).size / 1024).toFixed(1)} KB`)
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
