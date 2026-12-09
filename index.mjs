// Cordis 插件：引擎启动时拉起 world-title-watch 守护进程，引擎退出时结束它。
// 规则逻辑都在 daemon.mjs 里。
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

export const name = 'world-title-watch'

const here = dirname(fileURLToPath(import.meta.url))
const daemon = join(here, 'daemon.mjs')
const root = process.env.DSH_HOME || join(homedir(), '.dsh')
const pidFile = join(root, 'world-title-watch', 'daemon.pid')

function alive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

export function apply(ctx) {
  let child = null
  const start = () => {
    try {
      if (existsSync(pidFile)) {
        const pid = Number(readFileSync(pidFile, 'utf8').trim())
        if (pid && pid !== process.pid && alive(pid)) return
      }
    } catch {}
    try {
      mkdirSync(join(root, 'world-title-watch'), { recursive: true })
      child = spawn(process.execPath, [daemon], { stdio: 'ignore', detached: false })
      child.on('exit', () => { child = null })
      writeFileSync(pidFile, String(child.pid))
    } catch (e) {
      ctx.logger?.warn?.('world-title-watch: 启动守护进程失败', e?.message ?? e)
    }
  }
  start()
  ctx.on('dispose', () => {
    try { if (child) child.kill() } catch {}
    try { writeFileSync(pidFile, '') } catch {}
  })
}
