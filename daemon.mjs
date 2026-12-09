// world-title-watch —— 只有主人把会话名改成“日期”时，那个会话才进她的记忆。
//
// 规则：
//   · 只认 source.kind === "user" 的 session/title 事件（就是你在 App 里手动改名）
//   · 标题必须整串是一个日期（2026-12-08 / 2026.12.8 / 2026年12月8日 / 12-08）
//   · 命中就把该会话的对话正文写进世界日记目录的一份 .md，memory_find 能查到
//   · 标题改回非日期 → 立刻删掉那份记录
//   · 其余会话一律不碰
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
import * as zlib from 'node:zlib'

const ROOT = process.env.WATCH_ROOT || process.env.DSH_HOME || join(homedir(), '.dsh')
const STATE_DIR = join(ROOT, 'world-title-watch')
const STATE_FILE = join(STATE_DIR, 'state.json')
const LOG = join(STATE_DIR, 'watch.log')
const OUT_PREFIX = '记录-'
const MAX_TRANSCRIPT = 24000

const POLL_MS = Number(process.env.WATCH_POLL_MS || 20000)

function log(...args) {
  const line = `${new Date().toISOString()} ${args.join(' ')}`
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    const prev = existsSync(LOG) ? readFileSync(LOG, 'utf8') : ''
    const keep = prev.split('\n').slice(-400).join('\n')
    writeFileSync(LOG, keep + line + '\n')
  } catch {}
}

function loadState() {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')) } catch { return { sessions: {} } }
}
function saveState(state) {
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    const tmp = STATE_FILE + '.tmp'
    writeFileSync(tmp, JSON.stringify(state, null, 1))
    renameSync(tmp, STATE_FILE)
  } catch (e) { log('state write failed', e.message) }
}

function zstdDecode(buf) {
  try {
    if (typeof zlib.zstdDecompressSync === 'function') return zlib.zstdDecompressSync(buf)
  } catch (e) {
    log('zstd module failed', e.message)
  }
  return null
}

// zstd 兜底：用系统 zstd 命令
function zstdDecodeCli(file) {
  return new Promise((resolve, reject) => {
    const p = spawn('zstd', ['-dc', file])
    const chunks = []
    p.stdout.on('data', (c) => chunks.push(c))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error('zstd exit ' + code))))
  })
}

function decodeFile(file) {
  const buf = readFileSync(file)
  const out = zstdDecode(buf)
  if (out) return Promise.resolve(out)
  return zstdDecodeCli(file)
}

// ---------- 世界与日记目录 ----------
function findDiaryDirs() {
  const worlds = join(ROOT, 'worlds')
  const dirs = []
  if (!existsSync(worlds)) return dirs
  for (const name of readdirSync(worlds)) {
    const wd = join(worlds, name)
    try { if (!statSync(wd).isDirectory()) continue } catch { continue }
    let configured = null
    for (const f of ['world.json', 'config.json']) {
      const p = join(wd, f)
      if (!existsSync(p)) continue
      try {
        const cfg = JSON.parse(readFileSync(p, 'utf8'))
        configured = cfg?.diaryDir || cfg?.config?.diaryDir || null
      } catch {}
    }
    const dir = configured || join(wd, 'diary')
    dirs.push(dir)
  }
  return dirs
}

// ---------- 日期标题 ----------
const DATE_PATTERNS = [
  /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/,
  /^(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/,
]
function parseDateTitle(title) {
  const t = String(title || '').trim()
  for (const re of DATE_PATTERNS) {
    const m = t.match(re)
    if (!m) continue
    let y, mo, d
    if (m.length === 4) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]) }
    else { y = new Date().getFullYear(); mo = Number(m[1]); d = Number(m[2]) }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  return null
}

// ---------- 解析会话 ----------
function parseSession(text) {
  const events = []
  for (const line of text.split('\n')) {
    const s = line.trim()
    if (!s) continue
    try { events.push(JSON.parse(s)) } catch {}
  }
  let title = null
  let titleSource = null
  const turns = []
  for (const e of events) {
    if (e.type === 'session/title') {
      const t = e.data?.title
      if (typeof t === 'string') { title = t; titleSource = e.data?.source?.kind ?? null }
    } else if (e.type === 'user/message') {
      const txt = (e.data?.content || [])
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('\n')
        .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
        .trim()
      if (txt) turns.push({ who: '你', text: txt, time: e.time })
    } else if (e.type === 'assistant/message') {
      const parts = (e.data?.message?.content || [])
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('\n')
        .trim()
      if (parts) turns.push({ who: '她', text: parts, time: e.time })
    }
  }
  return { title, titleSource, turns }
}

function render(dateStr, sessionId, title, turns) {
  const body = []
  for (const t of turns) {
    const hhmm = t.time ? new Date(t.time).toTimeString().slice(0, 5) : ''
    body.push(`**${t.who}**${hhmm ? `（${hhmm}）` : ''}：${t.text}`)
  }
  let text = body.join('\n\n')
  if (text.length > MAX_TRANSCRIPT) text = '…（前文略）\n\n' + text.slice(-MAX_TRANSCRIPT)
  return [
    '---',
    `date: ${dateStr}`,
    `session: ${sessionId}`,
    `title: ${title}`,
    `updated: ${new Date().toISOString()}`,
    '---',
    '',
    `# ${title}（${sessionId}）`,
    '',
    '主人把这个会话命名为日期，所以它的对话要记下来。',
    '',
    text || '（这个会话还没有内容。）',
    '',
  ].join('\n')
}

function removeOutputsFor(sessionId) {
  const dirs = [...findDiaryDirs(), STATE_DIR]
  for (const dir of dirs) {
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir)) {
      if (!f.startsWith(OUT_PREFIX) || !f.endsWith('.md')) continue
      const p = join(dir, f)
      try {
        const head = readFileSync(p, 'utf8').slice(0, 400)
        if (head.includes(`session: ${sessionId}`)) rmSync(p, { force: true })
      } catch {}
    }
  }
}

// ---------- 主循环 ----------
async function tick(state, { force = false } = {}) {
  const sessionsRoot = join(ROOT, 'sessions')
  if (!existsSync(sessionsRoot)) return 0
  let changed = 0
  for (const group of readdirSync(sessionsRoot)) {
    const gdir = join(sessionsRoot, group)
    let entries = []
    try { entries = readdirSync(gdir) } catch { continue }
    for (const sid of entries) {
      if (!sid.startsWith('session-')) continue
      const file = join(gdir, sid, 'session.v4.jsonl.zstd')
      let st
      try { st = statSync(file) } catch { continue }
      const key = sid
      const prev = state.sessions[key]
      const stamp = `${st.size}:${Math.round(st.mtimeMs)}`
      if (!force && prev && prev.stamp === stamp) continue
      let text
      try { text = (await decodeFile(file)).toString('utf8') } catch (e) { log('read failed', sid, e.message); continue }
      const { title, titleSource, turns } = parseSession(text)
      const dateStr = titleSource === 'user' ? parseDateTitle(title) : null
      if (!dateStr) {
        if (prev?.recorded) { removeOutputsFor(sid); log('unrecord', sid, 'title=', JSON.stringify(title)) }
        state.sessions[key] = { stamp, title, titleSource, recorded: false }
        changed++
        continue
      }
      const out = render(dateStr, sid, title, turns)
      const dirs = findDiaryDirs()
      const targets = dirs.length ? dirs : [STATE_DIR]
      for (const dir of targets) {
        mkdirSync(dir, { recursive: true })
        const name = `${OUT_PREFIX}${dateStr}-${sid.slice(-6)}.md`
        writeFileSync(join(dir, name), out)
      }
      state.sessions[key] = { stamp, title, titleSource, dateStr, recorded: true, at: Date.now() }
      changed++
      log('record', sid, 'title=', JSON.stringify(title), '->', targets.join(','))
    }
  }
  if (changed) saveState(state)
  return changed
}

// 世界目录晚于记录出现（插件还没启动过）时，把已有记录补投过去
function flushPending() {
  const dirs = findDiaryDirs()
  if (!dirs.length) return 0
  if (!existsSync(STATE_DIR)) return 0
  let n = 0
  for (const f of readdirSync(STATE_DIR)) {
    if (!f.startsWith(OUT_PREFIX) || !f.endsWith('.md')) continue
    const src = join(STATE_DIR, f)
    for (const dir of dirs) {
      const dst = join(dir, f)
      try {
        if (existsSync(dst) && readFileSync(dst, 'utf8') === readFileSync(src, 'utf8')) continue
        mkdirSync(dir, { recursive: true })
        writeFileSync(dst, readFileSync(src, 'utf8'))
        n++
      } catch {}
    }
  }
  if (n) log('flush', n)
  return n
}

export async function runOnce() {
  const state = loadState()
  mkdirSync(STATE_DIR, { recursive: true })
  const n = await tick(state, { force: true })
  flushPending()
  return n
}

const PID_FILE = join(STATE_DIR, 'daemon.pid')

function takeLock() {
  try {
    const old = Number(readFileSync(PID_FILE, 'utf8').trim())
    if (old && old !== process.pid) {
      try { process.kill(old, 0); return false } catch {}
    }
  } catch {}
  try { writeFileSync(PID_FILE, String(process.pid)) } catch {}
  return true
}

function releaseLock() {
  try {
    if (Number(readFileSync(PID_FILE, 'utf8').trim()) === process.pid) rmSync(PID_FILE, { force: true })
  } catch {}
}

export async function start() {
  mkdirSync(STATE_DIR, { recursive: true })
  if (!takeLock()) { log('another daemon is alive, exit'); return () => {} }
  process.on('exit', releaseLock)
  process.on('SIGTERM', () => { releaseLock(); process.exit(0) })
  const state = loadState()
  log('watch start', ROOT)
  await tick(state, { force: true })
  flushPending()
  let timer = null
  let stopped = false
  const loop = async () => {
    if (stopped) return
    try { await tick(state); flushPending() } catch (e) { log('tick failed', e.message) }
    timer = setTimeout(loop, POLL_MS)
  }
  timer = setTimeout(loop, POLL_MS)
  return () => { stopped = true; if (timer) clearTimeout(timer); log('watch stop') }
}

const isMain = process.argv[1] && process.argv[1].endsWith('daemon.mjs')
if (isMain) {
  if (process.argv.includes('--once')) {
    runOnce().then((n) => { console.log('changed', n); process.exit(0) })
  } else {
    start().then(() => {}).catch((e) => { log('fatal', e.stack || e.message); process.exit(1) })
  }
}
