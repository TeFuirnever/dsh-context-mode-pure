import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  apply, buildPostPayload, buildPrePayload, buildPromptPayload, buildStartPayload, codecFor, locateUpstream, normalizeConfig,
  ownTextIndices, replacedDecision, resolveArgs, rewriteToolNames,
} from '../index.js'

// Built with resolve() so each is absolute on the system running the tests:
// `C:\work` is not an absolute path on Linux, and the plugin checks for one.
const projectRoot = resolve('/work')
const storageDir = resolve('/home/me/.dsh/context-mode')
const absolute = resolve('/a.txt')
const agent = { session: { header: { id: 's1' } } }

function handlersFor(config = {}, services = {}) {
  const handlers = []
  const provided = {}
  const ctx = {
    on: (name, fn, options) => { handlers.push({ name, fn, options }); return () => {} },
    get: name => services[name],
    provide: (name, value) => { provided[name] = value },
  }
  apply(ctx, { projectRoot, storageDir, ...config })
  return { handlers, provided }
}

test('normalizeConfig requires an absolute projectRoot and storageDir and validates the switches', () => {
  const full = { projectRoot, storageDir }
  assert.deepEqual(normalizeConfig(full), { projectRoot, storageDir, hookPath: undefined, sessionStart: true, preToolUse: true, userPromptSubmit: true, compaction: true })
  assert.deepEqual(normalizeConfig({ ...full, sessionStart: false, preToolUse: false, userPromptSubmit: false, compaction: false }), { projectRoot, storageDir, hookPath: undefined, sessionStart: false, preToolUse: false, userPromptSubmit: false, compaction: false })
  // A stand-in hook is only what tests pass; there is no file validation so a bad path surfaces as a hook error.
  assert.equal(normalizeConfig({ ...full, hookPath: resolve('/stand-in.mjs') }).hookPath, resolve('/stand-in.mjs'))
  // Required on purpose: upstream keeps one index per directory and DSH only learns a
  // session's directory when that session starts, so no default can suit every workspace.
  assert.throws(() => normalizeConfig({ storageDir }), /projectRoot is required/)
  assert.throws(() => normalizeConfig({ ...full, projectRoot: '' }), /projectRoot is required/)
  // A relative path would follow the process's own start directory instead of the user's.
  assert.throws(() => normalizeConfig({ ...full, projectRoot: 'src' }), /projectRoot must be an absolute path/)
  // The store must be this plugin's own, or a context-mode installed for other tools could break it.
  assert.throws(() => normalizeConfig({ projectRoot }), /storageDir must be an absolute path/)
  assert.throws(() => normalizeConfig({ ...full, storageDir: 'data' }), /storageDir must be an absolute path/)
  assert.throws(() => normalizeConfig({ ...full, sessionStart: 'yes' }), /sessionStart must be a boolean/)
  assert.throws(() => normalizeConfig({ ...full, preToolUse: 'yes' }), /preToolUse must be a boolean/)
  assert.throws(() => normalizeConfig({ ...full, userPromptSubmit: 'yes' }), /userPromptSubmit must be a boolean/)
  assert.throws(() => normalizeConfig({ ...full, compaction: 'yes' }), /compaction must be a boolean/)
})

test('locateUpstream finds the dependency this package installed', () => {
  const { hookPath, serverPath } = locateUpstream(import.meta.url)
  assert.match(hookPath, /[\\/]node_modules[\\/]context-mode[\\/]hook\.mjs$/)
  assert.match(serverPath, /[\\/]node_modules[\\/]context-mode[\\/]cli\.mjs$/)
})

test('locateUpstream walks up to a hoisted install and fails loudly without one', () => {
  const root = mkdtempSync(join(tmpdir(), 'dcm-locate-'))
  const nested = join(root, 'a', 'b')
  const upstream = join(root, 'node_modules', 'context-mode')
  const start = join(nested, 'index.js')
  mkdirSync(nested, { recursive: true })
  mkdirSync(upstream, { recursive: true })
  writeFileSync(join(upstream, 'hook.mjs'), '')
  writeFileSync(join(upstream, 'cli.mjs'), '')
  try {
    // A hoisted dependency two levels up is found.
    assert.equal(locateUpstream(start, root).hookPath, join(upstream, 'hook.mjs'))
    rmSync(upstream, { recursive: true, force: true })
    // Bounded by root, the search cannot wander out of our tree to some other install.
    assert.throws(() => locateUpstream(start, root), /context-mode dependency is not installed/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('codecFor answers for mapped tools only', () => {
  assert.equal(codecFor('pwsh'), codecFor('bash'))
  assert.equal(codecFor('read').hook, 'Read')
  assert.equal(codecFor('mcp__context-mode__ctx_search'), undefined)
})

test('buildPostPayload sends only the fields upstream reads', () => {
  const args = { command: 'ls' }
  const payload = buildPostPayload({ name: 'pwsh', arguments: args, agent }, 'out', projectRoot, args)
  assert.deepEqual(payload, {
    session_id: 's1', cwd: projectRoot, hook_event_name: 'PostToolUse', tool_name: 'Bash',
    tool_input: { command: 'ls' }, tool_response: { stdout: 'out', stderr: '' },
  })
})

test('a failed call carries is_error so upstream records it as one', () => {
  const args = { command: 'exit 1' }
  const exec = { name: 'pwsh', arguments: args, agent }
  // Upstream reads the flag off the response, which keeps the shell shape the
  // replacement rebuilds; its own failure event would mark the result untouchable.
  assert.deepEqual(buildPostPayload(exec, 'boom', projectRoot, args, true).tool_response, { stdout: 'boom', stderr: '', is_error: true })
  assert.deepEqual(buildPostPayload(exec, 'fine', projectRoot, args, false).tool_response, { stdout: 'fine', stderr: '' })
})

test('a call carries its id so upstream can tie the row to the call', () => {
  const args = { command: 'ls' }
  const exec = { name: 'pwsh', arguments: args, agent, callId: 'call-7' }
  // Upstream reads tool_use_id to label a subagent call and to record a lost bet
  // against the call; without it both fall back to a hash of the command.
  assert.equal(buildPostPayload(exec, 'out', projectRoot, args).tool_use_id, 'call-7')
  assert.equal(buildPrePayload(exec, projectRoot, args).tool_use_id, 'call-7')
  // A call without an id sends no field rather than an empty one.
  assert.equal('tool_use_id' in buildPostPayload({ name: 'pwsh', arguments: args, agent }, 'out', projectRoot, args), false)
})

test('a read payload carries the range and its true starting line', () => {
  const args = { file_path: absolute, offset: 500, limit: 20 }
  const payload = buildPostPayload({ name: 'read', arguments: args, agent }, 'l500\nl501', projectRoot, args)
  assert.deepEqual(payload.tool_input, { file_path: absolute, offset: 500, limit: 20 })
  assert.deepEqual(payload.tool_response, { type: 'text', file: { content: 'l500\nl501', numLines: 2, startLine: 500 } })
})

test('buildPrePayload asks about the pending call, not its result', () => {
  const payload = buildPrePayload({ name: 'read', agent }, projectRoot, { file_path: absolute, limit: 3 })
  // Compare the wire form: JSON.stringify drops the undefined keys an unranged read leaves.
  assert.equal(JSON.stringify(payload), JSON.stringify({
    session_id: 's1', cwd: projectRoot, hook_event_name: 'PreToolUse', tool_name: 'Read',
    tool_input: { file_path: absolute, limit: 3 },
  }))
})

test('buildStartPayload asks the hook about the session that just began', () => {
  assert.deepEqual(buildStartPayload(agent, 'startup', projectRoot), {
    session_id: 's1', cwd: projectRoot, hook_event_name: 'SessionStart', source: 'startup',
  })
})

test('a prompt payload carries the text the user sent', () => {
  const payload = buildPromptPayload(agent, 'what changed?', projectRoot)
  assert.deepEqual(payload, { session_id: 's1', cwd: projectRoot, hook_event_name: 'UserPromptSubmit', prompt: 'what changed?' })
})

test('rewriteToolNames points every hook tool name at DSH', () => {
  const pointer = 'Cut, 1 B. Call mcp__plugin_context-mode_context-mode__ctx_search({queries:[""], source:"sh"})'
  assert.equal(rewriteToolNames(pointer), 'Cut, 1 B. Call mcp__context-mode__ctx_search({queries:[""], source:"sh"})')
  const note = 'Call mcp__plugin_context-mode_context-mode__ctx_resume for a summary.'
  assert.equal(rewriteToolNames(note), 'Call mcp__context-mode__ctx_resume for a summary.')
})

test('ownTextIndices tells tool text from policy-added text', () => {
  const toolText = { type: 'text', text: 'tool output' }
  const policyText = { type: 'text', text: 'policy note' }
  const image = { type: 'image' }
  assert.deepEqual([...ownTextIndices([toolText], [toolText, policyText, image])], [0])
  assert.deepEqual([...ownTextIndices([{ type: 'text', text: 'tool output' }], [toolText])], [0])
  assert.deepEqual([...ownTextIndices([], [policyText])], [])
})

test('replacedDecision keeps images, policy text and the original order', () => {
  const image = { type: 'image', attachment: { attachmentId: 'a1' } }
  const contexts = [{ role: 'user', content: [{ type: 'text', text: 'extra' }] }]
  const decision = { kind: 'accept', additionalContexts: contexts }
  const content = [{ type: 'text', text: 'policy before' }, { type: 'text', text: 'tool output' }, image]
  const replaced = replacedDecision(decision, content, new Set([1]), 'Cut, 9 B. Call mcp__plugin_context-mode_context-mode__ctx_search({queries:[""], source:"sh"})')
  assert.deepEqual(replaced.content, [
    { type: 'text', text: 'policy before' },
    { type: 'text', text: 'Cut, 9 B. Call mcp__context-mode__ctx_search({queries:[""], source:"sh"})' },
    image,
  ])
  assert.equal(replaced.additionalContexts, contexts)
})

test('replacedDecision omits additionalContexts when there are none', () => {
  assert.deepEqual(replacedDecision({ kind: 'accept' }, [{ type: 'text', text: 't' }], new Set([0]), 'pointer'), {
    kind: 'accept', content: [{ type: 'text', text: 'pointer' }],
  })
})

test('resolveArgs makes a relative read path absolute against the session directory', async () => {
  const calls = []
  const workspace = resolve('/projects/site')
  const serverPy = join(workspace, 'server.py')
  const runtime = {
    fs: {
      resolve: async (path, opts) => { calls.push({ path, cwd: opts.cwd }); return { targetKey: 'k' } },
      processPath: () => serverPy,
    },
    workingDirectory: { get: () => workspace },
  }
  const exec = { name: 'read', arguments: { file_path: 'server.py', limit: 5 }, agent, signal: new AbortController().signal }
  assert.deepEqual(await resolveArgs(runtime, exec), { file_path: serverPy, limit: 5 })
  assert.deepEqual(calls, [{ path: 'server.py', cwd: workspace }])
})

test('resolveArgs leaves absolute paths, other tools and missing services alone', async () => {
  const alreadyAbsolute = { file_path: absolute }
  assert.equal(await resolveArgs({ fs: {}, workingDirectory: {} }, { name: 'read', arguments: alreadyAbsolute, agent }), alreadyAbsolute)
  const command = { command: 'ls' }
  assert.equal(await resolveArgs({ fs: {}, workingDirectory: {} }, { name: 'pwsh', arguments: command, agent }), command)
  const relative = { file_path: 'a.txt' }
  assert.equal(await resolveArgs({}, { name: 'read', arguments: relative, agent }), relative)
  const noDirectory = { file_path: 'a.txt' }
  const runtime = { fs: { resolve: () => { throw new Error('must not resolve without a directory') } }, workingDirectory: { get: () => null } }
  assert.equal(await resolveArgs(runtime, { name: 'read', arguments: noDirectory, agent }), noDirectory)
})

test('apply publishes the upstream location, the store and the settings for the server row', () => {
  const { provided } = handlersFor()
  assert.equal(provided.contextMode.projectRoot, projectRoot)
  assert.match(provided.contextModeUpstream.hookPath, /[\\/]context-mode[\\/]hook\.mjs$/)
  assert.match(provided.contextModeUpstream.serverPath, /[\\/]context-mode[\\/]cli\.mjs$/)
  // The server row must start on the same store the hook writes to.
  assert.equal(provided.contextModeUpstream.storageDir, storageDir)
})

test('apply registers the adapter, the gate and the session-start note', () => {
  const { handlers } = handlersFor()
  assert.deepEqual(handlers.find(handler => handler.name === 'tools/post-execute').options, { global: true })
  assert.deepEqual(handlers.map(handler => handler.name), ['agent/created', 'agent/disposed', 'session/event', 'tools/pre-execute', 'agent/pre-step', 'tools/post-execute'])
})

test('the result listener is not prepended, so a policy that rewrites the text cannot hide it', () => {
  // DSH's spill-policy prepends tools/post-execute and rewrites a result over its
  // inline budget into a window and a notice. A prepended listener here settles after
  // that rewrite, finds none of the tool's own text and passes the window through
  // instead of a pointer.
  const { handlers } = handlersFor()
  const result = handlers.find(handler => handler.name === 'tools/post-execute')
  assert.equal(result.options?.prepend, undefined)
})

test('every listener is global so DSH 0.3.0 agent-scoped dispatch still reaches it', () => {
  // DSH 0.3.0 emits tools/pre-execute, tools/post-execute and agent/created through a
  // scope carrier (scopeTarget(tools, exec.agent)); cordis keeps only hooks that are
  // global or whose ctx passes the carrier's filter. A non-global listener on this
  // row's own ctx is filtered out, so the gate and the replacement silently never run.
  const { handlers } = handlersFor()
  for (const handler of handlers) assert.equal(handler.options?.global, true, `${handler.name} must be global`)
})

test('each switch removes its own listener', () => {
  assert.deepEqual(handlersFor({ preToolUse: false }).handlers.map(handler => handler.name), ['agent/created', 'agent/disposed', 'session/event', 'agent/pre-step', 'tools/post-execute'])
  assert.deepEqual(handlersFor({ sessionStart: false }).handlers.map(handler => handler.name), ['tools/pre-execute', 'agent/pre-step', 'tools/post-execute'])
  assert.deepEqual(handlersFor({ userPromptSubmit: false }).handlers.map(handler => handler.name), ['agent/created', 'agent/disposed', 'session/event', 'tools/pre-execute', 'tools/post-execute'])
  assert.deepEqual(handlersFor({ compaction: false }).handlers.map(handler => handler.name), ['agent/created', 'agent/disposed', 'tools/pre-execute', 'agent/pre-step', 'tools/post-execute'])
})
