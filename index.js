/**
 * context-mode for DeepSeek Harness.
 *
 * One plugin, two jobs. It starts the upstream context-mode MCP server, so the
 * model gets the `ctx_*` tools, and it maps DSH tool calls onto context-mode's
 * Claude Code hook so large results are stored and replaced by a pointer. What
 * counts as large, the pointer wording, the source labels, the storage and the
 * one-read limit all belong to upstream; this file only translates.
 *
 * context-mode is a regular dependency of this package and runs on the Node that
 * DeepSeek Harness itself embeds, so neither a global install nor a `node` on
 * PATH is assumed.
 * @module dsh-context-mode
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
export const name = 'context-mode'
export const inject = ['tools']

const SERVER_NAME = 'context-mode'
const UPSTREAM_PREFIX = `mcp__plugin_context-mode_context-mode__`
const DSH_PREFIX = `mcp__${SERVER_NAME}__`
const HOOK_TIMEOUT_MS = 10_000
const STDERR_HEAD = 400
const LOG_PREFIX = 'context-mode:'
// The line upstream appends to a deny when the hook itself failed (D-HNE-GUARD-1).
const HOOK_FAILED = 'the hook failed ('
// Claude Code's own variables would make upstream resolve a project, a host or a
// session that are not the ones this plugin configured: the claude-code row reads
// its project from CLAUDE_PROJECT_DIR before the payload's cwd, and CLAUDE_PID and
// CLAUDE_CODE_SESSION_ID name a host process and a session DSH does not have.
const HOST_ENV = ['CLAUDE_PROJECT_DIR', 'CLAUDE_PID', 'CLAUDE_CODE_SESSION_ID']

/** The hook's environment: this process's, plus the store, minus Claude Code's variables. */
export function hookEnv(storageDir) {
  const env = { ...process.env, CONTEXT_MODE_DATA_DIR: storageDir }
  for (const name of HOST_ENV) delete env[name]
  return env
}

// Each codec sends the fields upstream reads for that tool; the payload builder
// adds is_error, the one field a failed call needs beyond them.
const shell = {
  hook: 'Bash',
  input: args => ({ command: args.command }),
  response: text => ({ stdout: text, stderr: '' }),
  output: updated => updated?.stdout,
}

const CODECS = {
  pwsh: shell,
  bash: shell,
  read: {
    hook: 'Read',
    input: args => ({ file_path: args.file_path, offset: args.offset, limit: args.limit }),
    // Upstream rebases line numbers with startLine, so a ranged read starts at its offset.
    response: (text, args) => ({ type: 'text', file: { content: text, numLines: text.split('\n').length, startLine: args.offset ?? 1 } }),
    output: updated => updated?.file?.content,
  },
  grep: {
    hook: 'Grep',
    input: args => ({ pattern: args.pattern, path: args.path }),
    response: text => ({ mode: 'content', content: text }),
    output: updated => updated?.content,
  },
  web_fetch: {
    hook: 'WebFetch',
    input: args => ({ url: args.url }),
    response: text => ({ result: text }),
    output: updated => updated?.result,
  },
}

export function codecFor(tool) {
  return CODECS[tool]
}

/**
 * Locate the context-mode files this package depends on.
 *
 * Upstream exports only its OpenCode plugin, so `hook.mjs` and `cli.mjs` cannot
 * be reached through `require.resolve`. They ship in the package, so they are
 * found on disk instead: the nearest `node_modules/context-mode` above this
 * file covers both a flat install and a hoisted or symlinked one.
 * @param from - the file URL or path of this module.
 * @param stopAt - a directory the search must not go above; the filesystem root by default.
 * @returns the hook and the CLI the MCP server row starts.
 * @throws when the dependency is not installed within the search.
 */
export function locateUpstream(from, stopAt) {
  let dir = dirname(from.startsWith('file:') ? fileURLToPath(from) : from)
  for (;;) {
    const base = join(dir, 'node_modules', 'context-mode')
    const hookPath = join(base, 'hook.mjs')
    const serverPath = join(base, 'cli.mjs')
    if (existsSync(hookPath) && existsSync(serverPath)) return { hookPath, serverPath }
    const parent = dirname(dir)
    if (parent === dir || dir === stopAt) {
      throw new Error(`${LOG_PREFIX} the context-mode dependency is not installed; run npm install for dsh-context-mode`)
    }
    dir = parent
  }
}

export function normalizeConfig(config = {}) {
  const projectRoot = config.projectRoot
  // Required on purpose. Upstream keeps one index per directory and ctx_search
  // reads only the index it was started in, and DSH only learns a session's
  // directory when that session starts, so no default can be right for everyone.
  if (typeof projectRoot !== 'string' || projectRoot === '') {
    throw new TypeError(`${LOG_PREFIX} projectRoot is required: set it in this bundle's row to the folder you work in, the directory context-mode should index this workspace under`)
  }
  if (!isAbsolute(projectRoot)) {
    throw new TypeError(`${LOG_PREFIX} projectRoot must be an absolute path, got ${JSON.stringify(projectRoot)}`)
  }
  // A store of this plugin's own, under DSH's home. The loader supplies the path.
  // Context-mode's index format changes between releases and an older release
  // cannot read what a newer one wrote, so a copy installed next to this plugin
  // must not share a store with a context-mode the user installed for other tools.
  const storageDir = config.storageDir
  if (typeof storageDir !== 'string' || !isAbsolute(storageDir)) {
    throw new TypeError(`${LOG_PREFIX} storageDir must be an absolute path, got ${JSON.stringify(storageDir)}`)
  }
  const flags = {
    sessionStart: config.sessionStart ?? true,
    preToolUse: config.preToolUse ?? true,
    userPromptSubmit: config.userPromptSubmit ?? true,
    compaction: config.compaction ?? true,
  }
  for (const [key, value] of Object.entries(flags)) {
    if (typeof value !== 'boolean') throw new TypeError(`${LOG_PREFIX} ${key} must be a boolean`)
  }
  return { projectRoot, storageDir, hookPath: config.hookPath, ...flags }
}

export function rewriteToolNames(text) {
  return text.split(UPSTREAM_PREFIX).join(DSH_PREFIX)
}

/**
 * Settled text blocks that are the tool's own output: the ones the dispatch
 * result also holds. Text an earlier policy attached is not among them.
 */
export function ownTextIndices(resultContent, content) {
  const pool = resultContent.filter(block => block.type === 'text')
  const claimed = new Set()
  const own = new Set()
  content.forEach((block, index) => {
    if (block.type !== 'text') return
    const at = pool.findIndex((candidate, i) => !claimed.has(i) && candidate.text === block.text)
    if (at >= 0) { claimed.add(at); own.add(index) }
  })
  return own
}

/** Put the pointer where the tool's own text began; every other block keeps its place. */
export function replacedDecision(decision, content, own, replacement) {
  const pointer = { type: 'text', text: rewriteToolNames(replacement) }
  const next = []
  let placed = false
  content.forEach((block, index) => {
    if (!own.has(index)) { next.push(block); return }
    if (!placed) { next.push(pointer); placed = true }
  })
  return {
    kind: 'accept',
    content: next,
    ...(decision.additionalContexts?.length ? { additionalContexts: decision.additionalContexts } : {}),
  }
}

function envelope(agent, projectRoot, event, fields) {
  return { session_id: agent.session.header.id, cwd: projectRoot, hook_event_name: event, ...fields }
}

export function buildPostPayload(exec, text, projectRoot, args, isError = false) {
  const codec = codecFor(exec.name)
  return envelope(exec.agent, projectRoot, 'PostToolUse', {
    tool_name: codec.hook,
    tool_input: codec.input(args),
    // The call's own id, so upstream keeps this row tied to the call and records a
    // lost bet against the right one. Labelling a call as a subagent's takes
    // agent_id, which this plugin does not send.
    ...exec.callId === undefined ? {} : { tool_use_id: exec.callId },
    // Upstream reads is_error off the response itself, so a failed call lands in
    // the journal as an error and still goes through the replacement. The
    // PostToolUseFailure event would fix the journal too, but it marks the
    // result untouchable and the error text would reach the model in full.
    tool_response: { ...codec.response(text, args), ...isError ? { is_error: true } : {} },
  })
}

export function buildPrePayload(exec, projectRoot, args) {
  const codec = codecFor(exec.name)
  return envelope(exec.agent, projectRoot, 'PreToolUse', {
    tool_name: codec.hook,
    tool_input: codec.input(args),
    ...exec.callId === undefined ? {} : { tool_use_id: exec.callId },
  })
}

export function buildStartPayload(agent, source, projectRoot) {
  return envelope(agent, projectRoot, 'SessionStart', { source })
}

export function buildPromptPayload(agent, prompt, projectRoot) {
  return envelope(agent, projectRoot, 'UserPromptSubmit', { prompt })
}

/**
 * Make a `read` path absolute the way DSH's own `read` does, so upstream's
 * one-read limit judges the file the model will actually receive.
 */
export async function resolveArgs(runtime, exec) {
  const args = exec.arguments ?? {}
  if (exec.name !== 'read' || typeof args.file_path !== 'string' || isAbsolute(args.file_path) || runtime.fs === undefined) return args
  const cwd = runtime.workingDirectory?.get(exec.agent.session) ?? runtime.workingDirectory?.defaultDirectory
  if (typeof cwd !== 'string') return args
  const target = await runtime.fs.resolve(args.file_path, { cwd, signal: exec.signal })
  return { ...args, file_path: runtime.fs.processPath(target) }
}

/** An empty reply with exit 0 is upstream saying "no decision"; only a broken reply is a failure. */
function parseReply(stdout) {
  if (stdout.trim() === '') return {}
  try { return JSON.parse(stdout) } catch { return undefined }
}

function runHook(runtime, payload, signal) {
  const { hookPath, storageDir, logger } = runtime
  return new Promise(resolve => {
    if (signal?.aborted) { resolve(undefined); return }
    // The hook writes to the same store the MCP server reads, and nowhere else.
    const child = spawn(process.execPath, [hookPath, '--agent', 'claude-code'], {
      env: hookEnv(storageDir),
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer
    const finish = value => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve(value)
    }
    const fail = reason => {
      const tail = stderr.trim()
      logger.warn(`${LOG_PREFIX} ${reason}, passing through${tail === '' ? '' : `: ${tail}`}`)
      finish(undefined)
    }
    const onAbort = () => { child.kill(); fail('hook run cancelled') }
    timer = setTimeout(() => { child.kill(); fail(`hook timed out after ${HOOK_TIMEOUT_MS} ms`) }, HOOK_TIMEOUT_MS)
    timer.unref()
    signal?.addEventListener('abort', onAbort, { once: true })
    // setEncoding decodes across chunk boundaries; raw += would split multi-byte UTF-8.
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.setEncoding('utf8')
    // Keep the head: Node reports the cause first, and a long stack would push it out of a tail.
    child.stderr.on('data', chunk => { if (stderr.length < STDERR_HEAD) stderr += chunk.slice(0, STDERR_HEAD - stderr.length) })
    child.stdin.on('error', () => {})
    child.on('error', error => fail(`hook process error: ${String(error)}`))
    child.on('close', code => {
      if (code !== 0) { fail(`hook exited with code ${code}`); return }
      const reply = parseReply(stdout)
      if (reply === undefined) { fail('hook reply unparseable'); return }
      // Upstream reports a failed stage as exit 0 with an empty reply and the
      // reason on stderr, so without this line a broken payload or an unknown
      // event passes through looking like an ordinary "no decision".
      if (stdout.trim() === '' && stderr.trim() !== '') {
        logger.warn(`${LOG_PREFIX} hook reported a failure, passing through: ${stderr.trim()}`)
      }
      finish(reply)
    })
    child.stdin.end(JSON.stringify(payload))
  })
}

// A call a PTC program made is the program's data, not the conversation's: its
// result goes to the program, and only the dispatch log is shaped for a reader.
const judged = exec => codecFor(exec.name) !== undefined && exec.agent !== undefined && exec.parent === undefined

async function gate(runtime, exec) {
  if (!judged(exec)) return undefined
  const reply = await runHook(runtime, buildPrePayload(exec, runtime.projectRoot, await resolveArgs(runtime, exec)), exec.signal)
  const output = reply?.hookSpecificOutput
  const decision = output?.permissionDecision
  if ((decision !== 'deny' && decision !== 'ask') || typeof output.permissionDecisionReason !== 'string') return undefined
  // Upstream answers its own internal failure with a valid deny for every call that
  // could flood the context ("... the hook failed (stage). Fix: run ctx_doctor.").
  // That is a hook failure like any other: this plugin stores context, it does not
  // decide what the user may run, so the call passes through and the cause is logged.
  if (output.permissionDecisionReason.includes(HOOK_FAILED)) {
    runtime.logger.warn(`${LOG_PREFIX} the hook reported an internal failure, passing through: ${output.permissionDecisionReason.trim()}`)
    return undefined
  }
  return { kind: decision, reason: rewriteToolNames(output.permissionDecisionReason) }
}

async function replaceResult(runtime, exec, result, next) {
  // The hook judges the tool's own result. The listener is registered without
  // prepend (see apply), so DSH's retention policy has not rewritten it yet.
  const decision = await next()
  // A value replacement carries no text to map; leave it alone.
  if (decision.kind !== 'accept' || decision.value !== undefined || !judged(exec)) return decision
  try {
    const content = decision.content ?? result.content
    const own = ownTextIndices(result.content, content)
    if (own.size === 0) return decision
    const text = [...own].map(index => content[index].text).join('\n\n')
    const payload = buildPostPayload(exec, text, runtime.projectRoot, await resolveArgs(runtime, exec), result.isError)
    const reply = await runHook(runtime, payload, exec.signal)
    const replacement = codecFor(exec.name).output(reply?.hookSpecificOutput?.updatedToolOutput)
    if (replacement === undefined || replacement === text) return decision
    return replacedDecision(decision, content, own, replacement)
  } catch (error) {
    // A result shape this code does not know must not take the tool call down
    // with it: the hook is an optimization, the call is not.
    runtime.logger.warn(`${LOG_PREFIX} could not replace the result of ${exec.name}, passing through: ${String(error)}`)
    return decision
  }
}

/** One context message, in the shape DSH's own hook bridge injects. */
const note = text => ({
  id: randomUUID(),
  role: 'user',
  // Framed the way every other DSH injector frames its own context, so the model
  // reads it as host context rather than as something the user asked for.
  content: [{ type: 'text', text: `<system-reminder>\n${rewriteToolNames(text)}\n</system-reminder>` }],
  source: { kind: 'context-mode' },
})

/** The context a hook run offers, or undefined when it offers none. */
async function contextFrom(runtime, payload, signal) {
  const reply = await runHook(runtime, payload, signal)
  const text = reply?.hookSpecificOutput?.additionalContext
  return typeof text === 'string' && text !== '' ? note(text) : undefined
}

async function injectStartNote(runtime, agent, source, signal) {
  const context = await contextFrom(runtime, buildStartPayload(agent, source, runtime.projectRoot), signal)
  if (context !== undefined) agent.inject(context)
}

/** True for one whole host reminder block: upstream keeps such text as a host message, not a prompt. */
const isReminder = text => {
  const trimmed = text.trim()
  return trimmed.startsWith('<system-reminder>') && trimmed.endsWith('</system-reminder>')
}

/**
 * The text the user sent this step. The batch also holds what was injected into it
 * (host reminders, tool contexts, this plugin's own notes); upstream would journal
 * all of it as the prompt and rank recall on it, so only user messages are sent and
 * whole reminder blocks are left out.
 */
export function promptText(messages) {
  return messages
    .filter(message => message.source?.kind === 'user')
    .flatMap(message => message.content ?? [])
    .filter(block => block.type === 'text' && !isReminder(block.text))
    .map(block => block.text)
    .join('\n')
}

async function promptContext(runtime, agent, messages, signal) {
  const text = promptText(messages)
  if (text === '') return undefined
  return contextFrom(runtime, buildPromptPayload(agent, text, runtime.projectRoot), signal)
}

export function apply(ctx, config) {
  const settings = normalizeConfig(config)
  const upstream = locateUpstream(import.meta.url)
  // The MCP server row reads these through its config expressions, so both rows
  // run the same context-mode, from the same place, on the same store.
  ctx.provide('contextModeUpstream', { ...upstream, storageDir: settings.storageDir })
  ctx.provide('contextMode', settings)
  const runtime = {
    projectRoot: settings.projectRoot,
    // Tests substitute a stand-in hook here; everything else uses the dependency.
    hookPath: settings.hookPath ?? upstream.hookPath,
    storageDir: settings.storageDir,
    logger: ctx.logger,
    fs: ctx.get('fs'),
    workingDirectory: ctx.get('workingDirectory'),
  }
  // A compaction event carries the session, not the agent that will read the
  // answer, so the two are paired by session id while the agent is alive. Keyed by
  // the agent itself: two agents can share one session, and disposing one must not
  // evict the other.
  const agents = new Map()
  if (settings.sessionStart) {
    // global for the same reason as the tool waterfalls: agent/created is dispatched
    // through a scoped carrier on DSH 0.3.0, so a non-global listener never sees it.
    // Awaited on purpose: the event is serial and DSH holds the agent's input until
    // the listener settles, so a note sent in the background can arrive after the
    // first turn has already claimed its batch.
    ctx.on('agent/created', async ({ agent, source, signal }) => {
      const session = agent.session.header.id
      agents.set(session, [...(agents.get(session) ?? []), agent])
      try { await injectStartNote(runtime, agent, source, signal) }
      catch (error) { runtime.logger.warn(`${LOG_PREFIX} session start note failed: ${String(error)}`) }
    }, { global: true })
    ctx.on('agent/disposed', ({ agent }) => {
      const session = agent.session.header.id
      const rest = (agents.get(session) ?? []).filter(live => live !== agent)
      if (rest.length === 0) agents.delete(session)
      else agents.set(session, rest)
    }, { global: true })
    if (settings.compaction) {
      // DSH never announces a compaction as a session start, and upstream delivers
      // its aftermath that way: the state block, the recall boundary and the lost
      // bets all hang off SessionStart with source "compact". A compaction that
      // failed leaves nothing to resume from, so its end event is not forwarded.
      ctx.on('session/event', (session, event) => {
        if (event.type !== 'compaction/end' || event.data?.error !== undefined) return
        // The event is emit-mode: DSH does not await it, so the note cannot be
        // awaited into the next step. Each live agent of the session gets its own.
        for (const agent of agents.get(session.header.id) ?? []) {
          void injectStartNote(runtime, agent, 'compact', undefined)
            .catch(error => runtime.logger.warn(`${LOG_PREFIX} compaction note failed: ${String(error)}`))
        }
      }, { global: true })
    }
  }
  if (settings.preToolUse) {
    // global: DSH 0.3.0 dispatches these waterfalls through an agent-scoped carrier
    // (scopeTarget(tools, exec.agent)); a non-global listener on this row's own ctx
    // is filtered out and never sees the call. global reaches every agent's calls.
    ctx.on('tools/pre-execute', async (exec, next) => (await gate(runtime, exec)) ?? next(), { global: true })
  }
  if (settings.userPromptSubmit) {
    // global for the same reason as the tool waterfalls: agent/pre-step travels
    // through the same agent-scoped carrier.
    ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
      let context
      try { context = await promptContext(runtime, agent, messages, signal) }
      catch (error) {
        // Same rule as the tool waterfalls: the hook is an optimization, the turn is not.
        runtime.logger.warn(`${LOG_PREFIX} could not read the prompt, passing through: ${String(error)}`)
      }
      // A deny from upstream is deliberately not honoured: this plugin stores and
      // retrieves context, it does not decide what the user may ask.
      const downstream = await next()
      if (context === undefined || downstream.kind !== 'enter') return downstream
      return { ...downstream, messages: [...downstream.messages, context] }
    }, { global: true })
  }
  // global for the same reason as the other waterfalls. Not prepended on purpose:
  // DSH's spill-policy prepends tools/post-execute and rewrites a result over its
  // inline budget into a window and a notice. A prepended listener here settled
  // after that rewrite, found none of the tool's own text and passed the window
  // through instead of a pointer. Registered last, this one sees the tool's own
  // result first.
  ctx.on('tools/post-execute', (exec, result, next) => replaceResult(runtime, exec, result, next), { global: true })
}
