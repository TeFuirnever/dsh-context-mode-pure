// Break one thing at a time and confirm a test goes red, then restore. A test that
// stays green when the behaviour it guards is removed is not guarding anything.
//
//   npm run test:mutation
//
// Each entry names a mutation, the text it replaces, and a pattern the failing
// output must match — so a green run means the mutation was actually caught, not
// that the test runner failed to notice.
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const file = path.join(root, 'index.js')
const original = fs.readFileSync(file, 'utf8')

const mutations = [
  {
    name: 'drop global from every listener',
    from: ', { global: true }',
    to: '',
    expect: /agent-scoped carrier|stored result/,
  },
  {
    name: 'drop CONTEXT_MODE_DATA_DIR from the hook env',
    from: 'env: { ...process.env, CONTEXT_MODE_DATA_DIR: storageDir }',
    to: 'env: { ...process.env }',
    expect: /stored result/,
  },
]

let missed = 0
for (const mutation of mutations) {
  if (!original.includes(mutation.from)) {
    console.log(`SKIP    ${mutation.name}: the text it replaces is gone — update this list`)
    missed++
    continue
  }
  fs.writeFileSync(file, original.replaceAll(mutation.from, mutation.to))
  let output = ''
  try { output = execSync('npm test', { cwd: root, encoding: 'utf8' }) }
  catch (error) { output = `${error.stdout ?? ''}${error.stderr ?? ''}` }
  const caught = /✖/.test(output) && mutation.expect.test(output)
  console.log(`${caught ? 'CAUGHT ' : 'MISSED '} ${mutation.name}`)
  if (!caught) missed++
}

fs.writeFileSync(file, original)
const clean = execSync('npm test', { cwd: root, encoding: 'utf8' })
const restored = /ℹ fail 0/.test(clean)
console.log(restored ? 'restored: all pass' : 'restored: FAILURES PRESENT')
process.exit(missed === 0 && restored ? 0 : 1)
