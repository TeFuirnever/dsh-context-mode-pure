// Break one thing at a time and confirm a test goes red, then restore. A test that
// stays green when the behaviour it guards is removed is not guarding anything.
//
//   npm run test:mutation
//
// Each entry names a mutation, the text it replaces, and a pattern the failing
// output must match — so a green run means the mutation was actually caught, not
// that the test runner failed to notice.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const file = path.join(root, 'index.js')
const original = fs.readFileSync(file, 'utf8')
const onWindows = process.platform === 'win32'

// `global: true` is matched with whatever follows it, so the listener that also
// passes `prepend` is mutated like the rest rather than skipped.
const mutations = [
  {
    name: 'drop global from the tool listeners',
    from: /, \{ global: true(, prepend: true)? \}/g,
    to: '',
    expect: /agent-scoped carrier|stored result/,
  },
  {
    name: 'drop CONTEXT_MODE_DATA_DIR from the hook env',
    from: /env: \{ \.\.\.process\.env, CONTEXT_MODE_DATA_DIR: storageDir \}/g,
    to: 'env: { ...process.env }',
    expect: /stored result/,
  },
]

/** Run the suite within a budget and return what it printed, pass or fail. */
function runSuite() {
  const result = spawnSync(onWindows ? 'npm.cmd' : 'npm', ['test'], {
    cwd: root, encoding: 'utf8', timeout: 10 * 60_000, shell: onWindows,
  })
  return `${result.stdout ?? ''}${result.stderr ?? ''}`
}

let missed = 0
try {
  for (const mutation of mutations) {
    if (!mutation.from.test(original)) {
      mutation.from.lastIndex = 0
      console.log(`SKIP    ${mutation.name}: the text it replaces is gone — update this list`)
      missed++
      continue
    }
    mutation.from.lastIndex = 0
    fs.writeFileSync(file, original.replace(mutation.from, mutation.to))
    const output = runSuite()
    const caught = /✖/.test(output) && mutation.expect.test(output)
    console.log(`${caught ? 'CAUGHT ' : 'MISSED '} ${mutation.name}`)
    if (!caught) missed++
  }
} finally {
  // A run interrupted mid-mutation must not leave the tracked file rewritten.
  fs.writeFileSync(file, original)
}

const restored = /ℹ fail 0/.test(runSuite())
console.log(restored ? 'restored: all pass' : 'restored: FAILURES PRESENT')
process.exit(missed === 0 && restored ? 0 : 1)
