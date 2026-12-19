// Break one thing at a time and confirm a test goes red, then restore. A test that
// stays green when the behaviour it guards is removed is not guarding anything.
//
//   npm run test:mutation
//
// Each entry names a file, the text it replaces, and a pattern the failing output
// must match — so a green run means the mutation was actually caught, not that the
// test runner failed to notice.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const onWindows = process.platform === 'win32'

const mutations = [
  {
    file: 'index.js',
    name: 'drop global from the tool listeners',
    // Every listener registers exactly `{ global: true }`; if one ever needs another
    // option, add it here so this mutation still covers it.
    from: /, \{ global: true \}/g,
    to: '',
    expect: /agent-scoped carrier|stored result/,
  },
  {
    // Prepending the result listener puts it outside DSH's retention policy, which
    // rewrites a large result before the plugin can find its own text.
    file: 'index.js',
    name: 'prepend the result listener',
    from: 'replaceResult(runtime, exec, result, next), { global: true })',
    to: 'replaceResult(runtime, exec, result, next), { global: true, prepend: true })',
    expect: /not prepended/,
  },
  {
    file: 'index.js',
    name: 'drop CONTEXT_MODE_DATA_DIR from the hook env',
    from: 'const env = { ...process.env, CONTEXT_MODE_DATA_DIR: storageDir }',
    to: 'const env = { ...process.env }',
    expect: /stored result/,
  },
  {
    // A pointer is worth something only if the server reads the store the hook
    // wrote to. This breaks that agreement inside the round-trip test itself.
    file: 'test/integration.test.js',
    name: 'point the server at a different store than the hook wrote',
    from: 'const replies = await mcpSession(storageDir, projectRoot,',
    to: 'const replies = await mcpSession(projectRoot, projectRoot,',
    expect: /MCP server finds/,
  },
  {
    // The gate must only take the whole file away. If the range stops reaching
    // upstream, every ranged read looks like a whole one and is refused as well.
    file: 'index.js',
    name: 'drop the range from a read before it reaches upstream',
    from: "input: args => ({ file_path: args.file_path, offset: args.offset, limit: args.limit }),",
    to: "input: args => ({ file_path: args.file_path }),",
    expect: /ranged read it points to/,
  },
  {
    // Without the call's id upstream labels rows by a hash of the command, so a
    // subagent call loses its label and a lost bet is recorded against the wrong
    // thing.
    file: 'index.js',
    name: 'drop the call id from the payloads',
    from: /\.\.\.exec\.callId === undefined \? \{\} : \{ tool_use_id: exec\.callId \},\n/g,
    to: '',
    expect: /call carries its id/,
  },
  {
    // Claude Code's own variables would make the hook resolve a project the MCP
    // server does not read, and the pointer would name a store ctx_search cannot open.
    file: 'index.js',
    name: "let the hook inherit Claude Code's variables",
    from: 'env: hookEnv(storageDir),',
    to: 'env: { ...process.env, CONTEXT_MODE_DATA_DIR: storageDir },',
    expect: /does not inherit Claude Code/,
  },
  {
    // Upstream answers its own failure with a valid deny; passing it on locks every
    // shell call until the store is fixed.
    file: 'index.js',
    name: "pass the hook's own failure on as a denial",
    from: 'if (output.permissionDecisionReason.includes(HOOK_FAILED)) {',
    to: 'if (false) {',
    expect: /own failure is not a denial|internal failure passes through/,
  },
  {
    file: 'index.js',
    name: 'record injected messages as the prompt',
    from: ".filter(message => message.source?.kind === 'user')",
    to: '',
    expect: /user's own text/,
  },
  {
    file: 'index.js',
    name: 'judge a call a PTC program made',
    from: ' && exec.parent === undefined',
    to: '',
    expect: /PTC program/,
  },
]

const files = [...new Set(mutations.map(mutation => path.join(root, mutation.file)))]
const originals = new Map(files.map(at => [at, fs.readFileSync(at, 'utf8')]))

/** Rewrite `at` for one mutation; false when the text it replaces is no longer there. */
function mutate(mutation) {
  const at = path.join(root, mutation.file)
  const before = originals.get(at)
  if (mutation.from instanceof RegExp) {
    mutation.from.lastIndex = 0
    if (!mutation.from.test(before)) return false
    mutation.from.lastIndex = 0
    fs.writeFileSync(at, before.replace(mutation.from, mutation.to))
  } else {
    if (!before.includes(mutation.from)) return false
    fs.writeFileSync(at, before.replace(mutation.from, mutation.to))
  }
  return true
}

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
    if (!mutate(mutation)) {
      console.log(`SKIP    ${mutation.name}: the text it replaces is gone — update this list`)
      missed++
      continue
    }
    const output = runSuite()
    const caught = /✖/.test(output) && mutation.expect.test(output)
    console.log(`${caught ? 'CAUGHT ' : 'MISSED '} ${mutation.name}`)
    if (!caught) missed++
    fs.writeFileSync(path.join(root, mutation.file), originals.get(path.join(root, mutation.file)))
  }
} finally {
  // A run interrupted mid-mutation must not leave a tracked file rewritten.
  for (const [at, text] of originals) fs.writeFileSync(at, text)
}

const restored = /ℹ fail 0/.test(runSuite())
console.log(restored ? 'restored: all pass' : 'restored: FAILURES PRESENT')
process.exit(missed === 0 && restored ? 0 : 1)
