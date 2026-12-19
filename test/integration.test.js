import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import test from 'node:test'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { apply } from '../index.js'

// These tests run the real context-mode this package depends on, so they exercise
// the same hook file the plugin ships with. They are skipped where it is absent.
const PLUGIN_DIR = dirname(dirname(fileURLToPath(import.meta.url)))
const available = existsSync(join(PLUGIN_DIR, 'node_modules', 'context-mode', 'hook.mjs'))

// A private store keeps test writes out of the index an interactive session uses.
const store = mkdtempSync(join(tmpdir(), 'dsh-context-mode-pure-store-'))

function harness(config = {}, services = {}) {
  const handlers = {}
  const warnings = []
  const ctx = {
    on: (name, fn) => { handlers[name] = fn; return () => {} },
    get: name => services[name],
    provide: () => {},
    logger: { warn: message => warnings.push(message) },
  }
  apply(ctx, { projectRoot: store, storageDir: store, ...config })
  return { handlers, warnings }
}

const agent = { session: { header: { id: 'it-session' } } }
const bigText = Array.from({ length: 400 }, (_, i) => `it row ${i} 中文内容`).join('\n')
const accept = async () => ({ kind: 'accept' })
const textResult = text => ({ isError: false, content: [{ type: 'text', text }] })
const textsOf = decision => decision.content.filter(block => block.type === 'text').map(block => block.text)
const bash = (callId, extra = {}) => ({ name: 'pwsh', arguments: { command: 'echo 中文内容' }, callId, agent, ...extra })

// Stand-ins for the real hook drive the failure paths deterministically.
let standInCount = 0
function standIn(body) {
  const script = join(store, `hook-${standInCount++}.mjs`)
  writeFileSync(script, body)
  return script
}

/** A stand-in that answers every event with the given `hookSpecificOutput`. */
function standInReply(hookSpecificOutput) {
  return standIn(`
    process.stdin.on('data', () => {})
    process.stdin.on('end', () => process.stdout.write(${JSON.stringify(JSON.stringify({ hookSpecificOutput }))}))
  `)
}

/** Resolve once `done` holds, or after `budget` ms so a negative assertion can settle. */
async function until(done, budget = 3000) {
  for (const start = Date.now(); !done() && Date.now() - start < budget;) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

/** One stdio MCP session with the dependency's server: initialize, then the calls, in order.
 *  stdin stays open until every reply lands, the way the bundle's MCP client holds it:
 *  context-mode 2.2.21 exits on stdin EOF without draining a pending call, so the old
 *  write-then-close batch shape lost the tools/call reply. */
async function mcpSession(storageDir, cwd, calls) {
  const server = join(PLUGIN_DIR, 'node_modules', 'context-mode', 'server.mjs')
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'dsh-context-mode-pure-test', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ...calls.map((call, i) => ({ jsonrpc: '2.0', id: 10 + i, ...call })),
  ]
  const wanted = new Set(messages.filter(message => message.id !== undefined).map(message => message.id))
  const child = spawn(process.execPath, [server, '--agent', 'opencode'], {
    env: { ...process.env, CONTEXT_MODE_DATA_DIR: storageDir },
    cwd, stdio: ['pipe', 'pipe', 'ignore'],
  })
  const replies = []
  let buf = ''
  // The server speaks newline-delimited JSON, one message per line.
  await new Promise(resolve => {
    const timer = setTimeout(() => { child.kill() }, 60_000)
    const finish = () => { clearTimeout(timer); resolve() }
    child.stdin.on('error', () => {})
    child.stdout.on('data', chunk => {
      buf += chunk
      let at
      while ((at = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, at)
        buf = buf.slice(at + 1)
        if (!line.trim()) continue
        try {
          const message = JSON.parse(line)
          replies.push(message)
          wanted.delete(message.id)
          if (wanted.size === 0) child.stdin.end()
        } catch {}
      }
    })
    child.on('error', finish)
    child.on('exit', finish)
    child.stdin.write(messages.map(message => `${JSON.stringify(message)}\n`).join(''))
  })
  return replies
}

/** The store context-mode writes for a project, wherever it sits under `dir`. */
function findStore(dir) {
  if (!existsSync(dir)) return null
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const at = join(dir, entry.name)
    if (entry.isDirectory()) { const found = findStore(at); if (found !== null) return found }
    else if (entry.name === 'context.db') return at
  }
  return null
}

test.after(() => {
  // The store can still hold open handles on Windows right after shutdown.
  try { rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
})

test('integration: a large Bash result becomes the upstream pointer', { skip: !available }, async () => {
  const { handlers, warnings } = harness()
  const decision = await handlers['tools/post-execute'](bash('it-bash'), textResult(bigText), accept)
  const out = decision.content[0].text
  assert.match(out, /Cut, \d+ B/)
  assert.ok(out.includes('mcp__context-mode__ctx_search'))
  assert.ok(!out.includes('mcp__plugin_context-mode_context-mode__'))
  // The pointer embeds the command; intact Chinese proves our JSON-in / UTF-8-out path.
  assert.ok(out.includes('中文内容'))
  assert.deepEqual(warnings, [])
})

test('integration: read, grep and web_fetch results are replaced too', { skip: !available }, async () => {
  const { handlers } = harness()
  const cases = [
    ['read', { file_path: join(store, 'it.txt') }],
    ['grep', { pattern: 'it row' }],
    ['web_fetch', { url: 'https://example.com/it' }],
  ]
  for (const [name, args] of cases) {
    const decision = await handlers['tools/post-execute']({ name, arguments: args, callId: `it-${name}`, agent }, textResult(bigText), accept)
    assert.ok(textsOf(decision).some(text => text.includes('Cut,')), `${name} was not replaced`)
  }
})

test('integration: text an earlier policy added survives the replacement', { skip: !available }, async () => {
  const { handlers } = harness()
  const toolText = { type: 'text', text: bigText }
  const policyText = { type: 'text', text: 'policy note' }
  const decision = await handlers['tools/post-execute'](
    bash('it-policy'),
    { isError: false, content: [toolText] },
    async () => ({ kind: 'accept', content: [toolText, policyText] }),
  )
  assert.deepEqual(textsOf(decision).filter(text => text === 'policy note'), ['policy note'])
  assert.equal(textsOf(decision).length, 2)
})

test('integration: an ordinary call draws no warning', { skip: !available }, async () => {
  const { handlers, warnings } = harness()
  // Upstream answers "no decision" with exit 0 and an empty stdout; that must stay silent.
  const small = { kind: 'accept' }
  assert.equal(await handlers['tools/post-execute'](bash('it-small'), textResult('short output'), async () => small), small)
  const ranged = { name: 'read', arguments: { file_path: join(store, 'missing.txt'), limit: 3 }, callId: 'it-ranged', agent }
  const allow = { kind: 'allow' }
  assert.equal(await handlers['tools/pre-execute'](ranged, async () => allow), allow)
  assert.deepEqual(warnings, [])
})

test('integration: an unranged read of a large file is denied with the upstream reason', { skip: !available }, async () => {
  const { handlers } = harness()
  const file = join(store, 'big.txt')
  writeFileSync(file, 'x\n'.repeat(60_000))
  const decision = await handlers['tools/pre-execute']({ name: 'read', arguments: { file_path: file }, callId: 'it-deny', agent }, async () => ({ kind: 'allow' }))
  assert.equal(decision.kind, 'deny')
  assert.match(decision.reason, /one-read limit/)
})

test('integration: after a denied whole read, the ranged read it points to is let through', { skip: !available }, async () => {
  const { handlers } = harness()
  const file = join(store, 'long.txt')
  writeFileSync(file, 'line of a long file\n'.repeat(4000))
  const allow = { kind: 'allow' }
  const read = args => handlers['tools/pre-execute']({ name: 'read', arguments: { file_path: file, ...args }, callId: `it-lostbet-${JSON.stringify(args)}`, agent }, async () => allow)
  // The denial names a ranged read as the way forward; that read must then work,
  // or the gate only ever takes content away.
  assert.equal((await read({})).kind, 'deny')
  assert.equal(await read({ offset: 10, limit: 20 }), allow)
  assert.equal(await read({ offset: 10, limit: 20 }), allow, 'the same range may be read again')
  // The gate itself stays in place: the whole file is still refused.
  assert.equal((await read({})).kind, 'deny')
})

test('integration: a relative read is judged against the session directory', { skip: !available }, async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'dsh-context-mode-pure-ws-'))
  writeFileSync(join(workspace, 'server.py'), 'x\n'.repeat(60_000))
  const services = {
    fs: { resolve: async (path, opts) => ({ path: join(opts.cwd, path) }), processPath: target => target.path },
    workingDirectory: { get: () => workspace },
  }
  const { handlers } = harness({}, services)
  try {
    const decision = await handlers['tools/pre-execute']({ name: 'read', arguments: { file_path: 'server.py' }, callId: 'it-relative', agent }, async () => ({ kind: 'allow' }))
    assert.equal(decision.kind, 'deny')
    assert.match(decision.reason, /one-read limit/)
  } finally { rmSync(workspace, { recursive: true, force: true }) }
})

test('integration: a call without an agent is left alone', { skip: !available }, async () => {
  const { handlers } = harness()
  const exec = { name: 'pwsh', arguments: { command: 'echo it' }, callId: 'it-noagent' }
  const original = { kind: 'accept' }
  assert.equal(await handlers['tools/post-execute'](exec, textResult(bigText), async () => original), original)
  const allow = { kind: 'allow' }
  assert.equal(await handlers['tools/pre-execute'](exec, async () => allow), allow)
})

test('integration: a value-replacement decision is left untouched', { skip: !available }, async () => {
  const { handlers } = harness()
  const valued = { kind: 'accept', value: { ok: true } }
  assert.equal(await handlers['tools/post-execute'](bash('it-value'), textResult(bigText), async () => valued), valued)
})

test('integration: an already-aborted call returns without running the hook', { skip: !available }, async () => {
  const { handlers, warnings } = harness()
  const original = { kind: 'accept' }
  const decision = await handlers['tools/post-execute'](bash('it-abort', { signal: AbortSignal.abort() }), textResult(bigText), async () => original)
  assert.equal(decision, original)
  assert.deepEqual(warnings, [])
})

test('integration: a missing hook script fails open and names the error', { skip: !available }, async () => {
  const { handlers, warnings } = harness({ hookPath: join(store, 'no-such-hook.mjs') })
  const original = { kind: 'accept' }
  assert.equal(await handlers['tools/post-execute'](bash('it-missing'), textResult(bigText), async () => original), original)
  // Node itself starts, then exits 1 because the script is absent. The head of its
  // stderr carries the cause, which a tail would have cut off behind the stack.
  const warning = warnings.at(-1)
  assert.match(warning, /hook exited with code 1, passing through/)
  assert.match(warning, /Cannot find module '.*no-such-hook\.mjs'/)
})

test('integration: a hook that exits non-zero fails open and reports the code', { skip: !available }, async () => {
  const { handlers, warnings } = harness({ hookPath: standIn('process.stderr.write("boom")\nprocess.exit(3)\n') })
  const original = { kind: 'accept' }
  assert.equal(await handlers['tools/post-execute'](bash('it-crash'), textResult(bigText), async () => original), original)
  assert.match(warnings.at(-1), /exited with code 3.*boom/)
})

test('integration: an unparseable reply fails open and says so', { skip: !available }, async () => {
  const { handlers, warnings } = harness({ hookPath: standIn('process.stdout.write("not json")\n') })
  const original = { kind: 'accept' }
  assert.equal(await handlers['tools/post-execute'](bash('it-garbage'), textResult(bigText), async () => original), original)
  assert.match(warnings.at(-1), /unparseable/)
})

test('integration: a hook failure reported on stderr with exit 0 is not silent', { skip: !available }, async () => {
  const { handlers, warnings } = harness({ hookPath: standIn('process.stderr.write("hooks: decode failed: missing tool_name\\n")\n') })
  const original = { kind: 'accept' }
  // Upstream answers a failed stage with exit 0 and an empty reply, which reads
  // exactly like "no decision" unless the stderr line is surfaced.
  assert.equal(await handlers['tools/post-execute'](bash('it-silent'), textResult(bigText), async () => original), original)
  assert.match(warnings.at(-1), /hook reported a failure, passing through/)
  assert.match(warnings.at(-1), /decode failed/)
})

test('integration: a result shape this code does not know passes through with a warning', { skip: !available }, async () => {
  const { handlers, warnings } = harness()
  const original = { kind: 'accept' }
  const decision = await handlers['tools/post-execute'](bash('it-shape'), { isError: false, content: 'not an array' }, async () => original)
  assert.equal(decision, original)
  assert.match(warnings.at(-1), /could not replace the result of pwsh/)
})

test('integration: a failed call still becomes a pointer', { skip: !available }, async () => {
  const { handlers, warnings } = harness()
  const decision = await handlers['tools/post-execute'](bash('it-failed'), { isError: true, content: [{ type: 'text', text: bigText }] }, accept)
  // The failure is recorded as one upstream, and the large error text is still
  // stored rather than sent whole.
  assert.match(decision.content[0].text, /Cut, \d+ B/)
  assert.deepEqual(warnings, [])
})

test('integration: the session-start listener is awaited and contains a failing inject', { skip: !available }, async () => {
  const { handlers, warnings } = harness({ hookPath: standIn(`
    process.stdin.on('data', () => {})
    process.stdin.on('end', () => {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'start note' } }))
    })
  `) })
  const listener = handlers['agent/created']
  const injected = []
  const pending = listener({ agent: { session: { header: { id: 'it-start' } }, inject: message => injected.push(message) }, source: 'startup' })
  // DSH holds the agent's input until the listener settles, so the note only
  // reaches the first turn if the listener returns a promise the host can await.
  assert.ok(pending instanceof Promise)
  await pending
  assert.equal(injected.length, 1)
  // Framed like every other DSH injector frames its context, not as a user request.
  assert.equal(injected[0].content[0].text, '<system-reminder>\nstart note\n</system-reminder>')
  assert.deepEqual(warnings, [])

  await listener({ agent: { session: { header: { id: 'it-start-2' } }, inject: () => { throw new Error('inject refused') } }, source: 'startup' })
  assert.match(warnings.at(-1), /session start note failed/)
  assert.match(warnings.at(-1), /inject refused/)
})

test('integration: the prompt hook adds upstream context and leaves the turn alone', { skip: !available }, async () => {
  const { handlers, warnings } = harness({ hookPath: standIn(`
    process.stdin.on('data', () => {})
    process.stdin.on('end', () => {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'recalled' } }))
    })
  `) })
  const message = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'what changed?' }] }
  const turn = { kind: 'enter', messages: [message] }
  const decision = await handlers['agent/pre-step']({ agent, messages: [message] }, async () => turn)
  assert.equal(decision.messages.length, 2)
  assert.equal(decision.messages[0], message)
  assert.equal(decision.messages[1].content[0].text, '<system-reminder>\nrecalled\n</system-reminder>')
  assert.deepEqual(warnings, [])

  // A turn the loop rejected is not ours to decorate.
  const rejected = { kind: 'reject' }
  assert.equal(await handlers['agent/pre-step']({ agent, messages: [message] }, async () => rejected), rejected)

  // Nothing from upstream means the turn is handed on untouched.
  const quiet = harness({ hookPath: standIn('process.stdin.on("data", () => {})\nprocess.stdin.on("end", () => {})\n') })
  assert.equal(await quiet.handlers['agent/pre-step']({ agent, messages: [message] }, async () => turn), turn)
})

test('integration: a prompt batch this code cannot read leaves the turn alone', { skip: !available }, async () => {
  const { handlers, warnings } = harness()
  const turn = { kind: 'enter', messages: [] }
  // A throw here would reject the waterfall and end the turn, so it is contained.
  assert.equal(await handlers['agent/pre-step']({ agent, messages: null }, async () => turn), turn)
  assert.match(warnings.at(-1), /could not read the prompt, passing through/)
})

test('integration: a compaction end becomes a compact session start', { skip: !available }, async () => {
  const { handlers } = harness({ hookPath: standIn(`
    process.stdin.on('data', () => {})
    process.stdin.on('end', () => {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'after compaction' } }))
    })
  `) })
  const injected = []
  const session = { header: { id: 'it-compact' } }
  const live = { session, inject: message => injected.push(message) }
  const settled = async count => {
    for (let i = 0; i < 100 && injected.length < count; i++) await new Promise(resolve => setTimeout(resolve, 20))
  }
  await handlers['agent/created']({ agent: live, source: 'startup' })
  assert.equal(injected.length, 1)

  // DSH announces a compaction as a session event, never as a session start.
  handlers['session/event'](session, { type: 'compaction/end', data: {} })
  await settled(2)
  assert.equal(injected.length, 2)
  assert.equal(injected[1].content[0].text, '<system-reminder>\nafter compaction\n</system-reminder>')

  // Any other session event, and a session whose agent is gone, are left alone.
  handlers['session/event'](session, { type: 'compaction/start', data: {} })
  handlers['session/event']({ header: { id: 'not-ours' } }, { type: 'compaction/end', data: {} })
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(injected.length, 2)
})

test('integration: an ask decision reaches DSH with its reason', { skip: !available }, async () => {
  const { handlers } = harness({ hookPath: standIn(`
    process.stdin.on('data', () => {})
    process.stdin.on('end', () => {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: {
        hookEventName: 'PreToolUse', permissionDecision: 'ask',
        permissionDecisionReason: 'run mcp__plugin_context-mode_context-mode__ctx_search first',
      } }))
    })
  `) })
  const allow = { kind: 'allow' }
  const decision = await handlers['tools/pre-execute'](bash('it-ask'), async () => allow)
  assert.notEqual(decision, allow)
  assert.deepEqual(decision, { kind: 'ask', reason: 'run mcp__context-mode__ctx_search first' })
})

test('integration: a stored result lands in the plugin store and is indexed', { skip: !available }, async () => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'dsh-ctx-project-'))
  const storageDir = mkdtempSync(join(tmpdir(), 'dsh-ctx-store-'))
  try {
    const { handlers, warnings } = harness({ projectRoot, storageDir })
    const decision = await handlers['tools/post-execute'](bash('it-store'), textResult(bigText), accept)
    assert.match(decision.content[0].text, /Cut, \d+ B/)
    assert.deepEqual(warnings, [])
    // The store belongs to this plugin, and the project key the hook wrote under is
    // the one the server resolves: both take it from the same projectRoot.
    const at = findStore(storageDir)
    assert.ok(at !== null, 'the hook wrote its store under storageDir')
    assert.equal(findStore(projectRoot), null, 'nothing was written into the project itself')
    const db = new DatabaseSync(at, { readOnly: true })
    const { n } = db.prepare('SELECT COUNT(*) n FROM chunks WHERE body LIKE ?').get('%中文内容%')
    db.close()
    assert.ok(n > 0, 'the stored text is indexed, so ctx_search can find it')
  } finally {
    for (const dir of [projectRoot, storageDir]) {
      try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
    }
  }
})

test('integration: the MCP server finds what the hook stored, in the same process shape the bundle runs', { skip: !available }, async () => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'dsh-ctx-roundtrip-p-'))
  const storageDir = mkdtempSync(join(tmpdir(), 'dsh-ctx-roundtrip-s-'))
  try {
    // The hook side: the plugin stores a result through its own hook path.
    const { handlers } = harness({ projectRoot, storageDir })
    const marker = `roundtrip marker ${Date.now()} 一段中文`
    await handlers['tools/post-execute'](bash('it-roundtrip'), textResult(`${marker}\n${bigText}`), accept)

    // The server side: started from the same store and working folder the bundle's
    // rows agree on, which is what makes a pointer the hook wrote findable.
    const replies = await mcpSession(storageDir, projectRoot, [{ method: 'tools/call', params: { name: 'ctx_search', arguments: { queries: ['roundtrip marker'] } } }])
    const result = replies.find(reply => reply.id === 10)?.result
    assert.ok(result !== undefined, 'the server answered the call')
    assert.notEqual(result.isError, true, `ctx_search failed: ${result.content?.[0]?.text}`)
    const text = result.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    assert.match(text, /一段中文/, 'the search returned the text the hook stored')
  } finally {
    for (const dir of [projectRoot, storageDir]) {
      try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
    }
  }
})

test('integration: an agent-scoped carrier that filters out this row still reaches the gate', { skip: !available }, async () => {
  const hooks = []
  const ctx = {
    on: (name, fn, options) => { hooks.push({ name, fn, options }); return () => {} },
    get: () => undefined,
    provide: () => {},
    logger: { warn: () => {} },
  }
  apply(ctx, {
    projectRoot: store,
    storageDir: store,
    hookPath: standIn(`
      process.stdin.on('data', () => {})
      process.stdin.on('end', () => {
        process.stdout.write(JSON.stringify({ hookSpecificOutput: {
          hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'one-read limit',
        } }))
      })
    `),
  })
  // cordis keeps a hook only when it is global or its own ctx passes the carrier's
  // filter, and this row's ctx never belongs to the calling agent. Asserting the
  // option alone would not notice a DSH that renames or reinterprets it.
  const dispatch = async (name, ...args) => {
    const kept = hooks.filter(hook => hook.name === name && hook.options?.global === true)
    return kept.length === 0 ? args.at(-1)() : kept[0].fn(...args)
  }
  const decision = await dispatch('tools/pre-execute', bash('it-carrier'), async () => ({ kind: 'allow' }))
  assert.equal(decision.kind, 'deny', 'the gate ran; a filtered-out listener would have allowed the call')
})

test('integration: a store written by an older context-mode still opens', { skip: !available }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ctx-older-'))
  try {
    const { handlers, warnings } = harness({ projectRoot: dir, storageDir: dir })
    // Let the hook create its store at the path it resolves for this project...
    await handlers['tools/post-execute'](bash('it-seed'), textResult('seed'), accept)
    const created = findStore(dir)
    assert.ok(created !== null, 'the hook created a store')
    // ...then put a store an older release wrote in its place.
    for (const suffix of ['', '-wal', '-shm']) {
      if (existsSync(created + suffix)) rmSync(created + suffix, { force: true })
    }
    writeFileSync(created, gunzipSync(readFileSync(join(PLUGIN_DIR, 'test', 'fixtures', 'store-older-schema.db.gz'))))
    await handlers['tools/post-execute'](bash('it-older'), textResult(bigText), accept)
    assert.deepEqual(warnings, [], 'an older schema must not stop the hook')
    const db = new DatabaseSync(created, { readOnly: true })
    const { n } = db.prepare('SELECT COUNT(*) n FROM chunks WHERE body LIKE ?').get('%fixture row%')
    db.close()
    assert.ok(n > 0, 'the rows the older release wrote are still readable')
  } finally {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
  }
})

test('integration: the real hook accepts a compact session start', { skip: !available }, async () => {
  const { handlers, warnings } = harness()
  const injected = []
  const session = { header: { id: 'it-compact-real' } }
  const live = { session, inject: message => injected.push(message) }
  await handlers['agent/created']({ agent: live, source: 'startup' })
  const before = injected.length
  // The stand-in test above proves the plugin sends the event; this one proves the
  // dependency acts on it. A source it does not know yields an empty reply, so the
  // absence of a warning alone would not tell the two apart.
  handlers['session/event'](session, { type: 'compaction/end', data: {} })
  await until(() => injected.length > before)
  assert.deepEqual(warnings, [])
  assert.match(injected[before].content[0].text, /<context_mode_state/, 'the dependency answered with its state block')
})

test('integration: a failed compaction is not forwarded', { skip: !available }, async () => {
  const { handlers } = harness({ hookPath: standInReply({ hookEventName: 'SessionStart', additionalContext: 'state' }) })
  const injected = []
  const session = { header: { id: 'it-compact-failed' } }
  await handlers['agent/created']({ agent: { session, inject: message => injected.push(message) }, source: 'startup' })
  // DSH appends compaction/end on failure too, with the error attached. Nothing was
  // compacted then, so upstream has no state to offer.
  handlers['session/event'](session, { type: 'compaction/end', data: { error: 'summary failed' } })
  await until(() => false, 300)
  assert.equal(injected.length, 1, 'only the session start note was injected')
})

test('integration: two agents on one session each get the compaction note', { skip: !available }, async () => {
  const { handlers } = harness({ hookPath: standInReply({ hookEventName: 'SessionStart', additionalContext: 'state' }) })
  const injected = []
  const session = { header: { id: 'it-shared' } }
  const first = { session, inject: message => injected.push(['first', message]) }
  const second = { session, inject: message => injected.push(['second', message]) }
  await handlers['agent/created']({ agent: first, source: 'startup' })
  await handlers['agent/created']({ agent: second, source: 'startup' })
  const notes = injected.length
  handlers['agent/disposed']({ agent: first })
  handlers['session/event'](session, { type: 'compaction/end', data: {} })
  await until(() => injected.length > notes)
  // Disposing one agent of a session must not evict the other.
  assert.deepEqual(injected.slice(notes).map(([who]) => who), ['second'])
})

test('integration: a call a PTC program made is left alone', { skip: !available }, async () => {
  // The stand-in denies everything, so a hook run would show: the program's own
  // data goes to the program, and only the dispatch log is shaped for a reader.
  const { handlers } = harness({ hookPath: standInReply({ hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'must not reach a sub-call' }) })
  const sub = bash('it-sub', { parent: { token: {}, host: {} } })
  const allow = { kind: 'allow' }
  assert.equal(await handlers['tools/pre-execute'](sub, async () => allow), allow)
  const original = { kind: 'accept' }
  assert.equal(await handlers['tools/post-execute'](sub, textResult(bigText), async () => original), original)
})

test("integration: the hook's own failure is not a denial", { skip: !available }, async () => {
  const { handlers, warnings } = harness({ hookPath: standInReply({
    hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: 'Call ctx_execute instead.\ncontext-mode: the hook failed (store: database is locked). Fix: run mcp__plugin_context-mode_context-mode__ctx_doctor.',
  }) })
  const allow = { kind: 'allow' }
  assert.equal(await handlers['tools/pre-execute'](bash('it-hook-failed'), async () => allow), allow)
  assert.match(warnings.at(-1), /internal failure, passing through/)
  assert.match(warnings.at(-1), /the hook failed \(store/)
  // A denial that is not the hook's failure still stands.
  const policy = harness({ hookPath: standInReply({ hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Blocked by security policy: matches deny pattern rm' }) })
  assert.equal((await policy.handlers['tools/pre-execute'](bash('it-policy'), async () => allow)).kind, 'deny')
})

test("integration: the real hook's internal failure passes through", { skip: !available }, async () => {
  // Upstream's test seam makes one stage throw, which is how it answers a broken
  // hook in production: a valid deny for every call that could flood the context.
  const { handlers, warnings } = harness()
  const allow = { kind: 'allow' }
  process.env.CM_HOOK_FAULT = 'decode'
  try {
    assert.equal(await handlers['tools/pre-execute'](bash('it-fault'), async () => allow), allow)
  } finally { delete process.env.CM_HOOK_FAULT }
  assert.match(warnings.at(-1), /internal failure, passing through/)
  assert.match(warnings.at(-1), /the hook failed \(/)
})

test("integration: the hook does not inherit Claude Code's own variables", { skip: !available }, async () => {
  const { handlers } = harness({ hookPath: standIn(`
    let raw = ''
    process.stdin.on('data', chunk => { raw += chunk })
    process.stdin.on('end', () => {
      const seen = JSON.parse(raw)
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: JSON.stringify({
        project: process.env.CLAUDE_PROJECT_DIR ?? null,
        pid: process.env.CLAUDE_PID ?? null,
        session: process.env.CLAUDE_CODE_SESSION_ID ?? null,
        store: process.env.CONTEXT_MODE_DATA_DIR ?? null,
        cwd: seen.cwd ?? null,
      }) } }))
    })
  `) })
  const names = ['CLAUDE_PROJECT_DIR', 'CLAUDE_PID', 'CLAUDE_CODE_SESSION_ID']
  const saved = names.map(name => [name, process.env[name]])
  try {
    process.env.CLAUDE_PROJECT_DIR = join(store, 'elsewhere')
    process.env.CLAUDE_PID = '4242'
    process.env.CLAUDE_CODE_SESSION_ID = 'cc-session'
    const decision = await handlers['tools/pre-execute'](bash('it-env'), async () => ({ kind: 'allow' }))
    assert.deepEqual(JSON.parse(decision.reason), { project: null, pid: null, session: null, store, cwd: store })
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test("integration: only the user's own text is recorded as the prompt", { skip: !available }, async () => {
  const { handlers } = harness({ hookPath: standIn(`
    let raw = ''
    process.stdin.on('data', chunk => { raw += chunk })
    process.stdin.on('end', () => {
      const seen = JSON.parse(raw).prompt
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: JSON.stringify(seen) } }))
    })
  `) })
  const user = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'what changed?' }] }
  const note = { role: 'user', source: { kind: 'context-mode' }, content: [{ type: 'text', text: '<system-reminder>\nctx_resume is available\n</system-reminder>' }] }
  const toolContext = { role: 'user', source: { kind: 'ptc-mode' }, content: [{ type: 'text', text: 'tool note' }] }
  const batch = [user, note, toolContext]
  const turn = { kind: 'enter', messages: batch }
  const decision = await handlers['agent/pre-step']({ agent, messages: batch }, async () => turn)
  assert.equal(decision.messages.at(-1).content[0].text, '<system-reminder>\n"what changed?"\n</system-reminder>')
  // A step that carries only injected context sends no prompt at all.
  const quiet = { kind: 'enter', messages: [note, toolContext] }
  assert.equal(await handlers['agent/pre-step']({ agent, messages: [note, toolContext] }, async () => quiet), quiet)
})
