// List DeepSeek Harness discussions that may carry the pain this plugin addresses:
// a conversation that grows because large tool output stays in it. Read-only: it
// searches and prints, it never posts.
//
//   node scripts/promo-scan.mjs [--since 2026-12-20] [--limit 40]
//
// A reply is a judgement call, so the rules this file cannot apply are the ones in
// docs/PROMOTION.md: answer the thread's own question first, name the plugin as an
// unofficial community mitigation, say what it does not fix, and leave core
// compaction bugs, token-meter bugs, tool-schema overhead and other people's
// showcase threads alone. Threads this repository already answered (the links in
// docs/PROMOTION.md) are marked so they are not answered twice.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback }
const since = option('since', new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10))
const limit = Number(option('limit', '40'))

const SEARCH = `query($q: String!) {
  search(query: $q, type: DISCUSSION, first: 40) {
    nodes { ... on Discussion { number title createdAt category { name } comments { totalCount } } }
  }
}`
const TERMS = ['', '上下文', '压缩', 'context', 'token', '输出', '日志', '工具']

function search(q) {
  const out = execFileSync('gh', ['api', 'graphql', '-f', `query=${SEARCH}`, '-f', `q=${q}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const json = JSON.parse(out)
  if (json.errors) throw new Error(json.errors[0]?.message ?? 'search failed')
  return json.data.search.nodes
}

/** Discussion numbers this repository already replied on, read from the record. */
function answered() {
  const record = readFileSync(join(root, 'docs', 'PROMOTION.md'), 'utf8')
  return new Set([...record.matchAll(/discussions\/(\d+)#discussioncomment-/g)].map(match => Number(match[1])))
}

// Tags come from the title alone: a body mention of "日志" says little, a title does.
const pain = title => {
  const tags = []
  if (/工具输出|输出太大|大工具输出|命令输出|tool output|large output|log file|日志/i.test(title)) tags.push('tool-output')
  if (/压缩|compact/i.test(title)) tags.push('compaction')
  if (/系统消息|工具定义|工具集|schema|system prompt|tools:sdk/i.test(title)) tags.push('schema')
  if (/token|费用|贵|消耗|用不起|省钱/i.test(title)) tags.push('cost')
  if (/\[bug\]|bug|crash|崩溃|报错|失败|异常/i.test(title)) tags.push('bug')
  return tags.length > 0 ? tags.join(',') : 'other'
}

const seen = new Map()
for (const term of TERMS) {
  for (const node of search(`repo:deepseek-ai/deepseek-harness created:>=${since} ${term}`.trim())) {
    if (node?.number && String(node.createdAt).slice(0, 10) >= since) seen.set(node.number, node)
  }
}
const done = answered()
const rows = [...seen.values()]
  .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  .slice(0, limit)
console.log(`${rows.length} discussions created since ${since} (of ${seen.size} found); nothing was posted`)
for (const node of rows) {
  const mark = done.has(node.number) ? '  [answered]' : ''
  console.log(`#${node.number} ${String(node.createdAt).slice(5, 10)} [${node.category?.name}] ${node.title.slice(0, 60)} (${node.comments.totalCount}c)  ${pain(node.title)}${mark}`)
}
