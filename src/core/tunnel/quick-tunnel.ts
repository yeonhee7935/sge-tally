// Cloudflare 임시 터널: cloudflared를 띄워 인터넷 주소를 받고, 주소가 실제로 열리는지 확인한다.

import fs from 'node:fs'
import net from 'node:net'
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import type { TunnelError, TunnelState, TunnelStatus } from '../../shared/status'
import { findCloudflared } from './cloudflared'
import type { TunnelEvents, TunnelProvider } from './provider'

const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/
const HEALTH_EVERY_MS = 3000
const HEALTH_TIMEOUT_MS = 2000
const FAILS_BEFORE_ERROR = 2
const LOG_KEEP = 20

// cloudflared 출력에서 발급된 주소를 찾는다
export function parseTunnelUrl(text: string): string | null {
  return text.match(URL_RE)?.[0] ?? null
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo
      s.close(() => resolve(port))
    })
  })
}

export interface QuickTunnelOptions {
  port: number // 로컬 서버 포트
  binDir: string // 개발 중 cloudflared가 있는 bin 폴더
  pidFile?: string // 강제 종료 뒤 정리용
}

export class QuickTunnel extends EventEmitter<TunnelEvents> implements TunnelProvider {
  private proc: ChildProcess | null = null
  private url: string | null = null
  private state: TunnelState = 'stopped'
  private error: TunnelError | null = null
  private healthTimer: NodeJS.Timeout | null = null
  private fails = 0
  private run = 0
  private metricsPort = 0
  private log: string[] = []

  constructor(private readonly opts: QuickTunnelOptions) {
    super()
  }

  status(): TunnelStatus {
    return { state: this.state, url: this.url, error: this.error }
  }

  private setState(state: TunnelState, error: TunnelError | null = null) {
    if (this.state === state && this.error === error) return
    this.state = state
    this.error = error
    this.emit('status', this.status())
  }

  async start(): Promise<void> {
    this.stop()
    this.url = null
    this.fails = 0
    this.log = []
    this.setState('starting')
    const run = ++this.run

    // cloudflared가 연결 상태를 알려 주는 로컬 주소(/ready)를 쓴다.
    // 새 임시 주소를 이 컴퓨터에서 바로 조회하면 DNS가 준비되기 전 "없음" 응답이 캐시될 수 있어서다.
    this.metricsPort = await freePort()
    if (run !== this.run || this.state !== 'starting') return // 기다리는 사이 stop() 또는 재시작됨

    const proc = spawn(
      findCloudflared(this.opts.binDir),
      [
        'tunnel',
        '--no-autoupdate',
        '--metrics',
        `127.0.0.1:${this.metricsPort}`,
        '--url',
        `http://127.0.0.1:${this.opts.port}`,
      ],
      { windowsHide: true }, // 윈도우에서 검은 콘솔 창이 뜨지 않게
    )
    this.proc = proc
    if (this.opts.pidFile && proc.pid) fs.writeFileSync(this.opts.pidFile, String(proc.pid))

    const onData = (buf: Buffer) => {
      const text = buf.toString()
      this.log.push(...text.split('\n').filter(Boolean))
      if (this.log.length > LOG_KEEP) this.log.splice(0, this.log.length - LOG_KEEP)
      if (this.url) return
      const url = parseTunnelUrl(text)
      if (url) {
        this.url = url
        this.emit('status', this.status())
        this.startHealth()
      }
    }
    proc.stdout?.on('data', onData)
    proc.stderr?.on('data', onData)

    proc.on('error', (e: NodeJS.ErrnoException) => {
      if (this.proc !== proc) return
      this.proc = null
      this.setState('error', e.code === 'ENOENT' ? 'NO_BINARY' : 'SPAWN_FAILED')
    })
    proc.on('exit', (code) => {
      if (this.proc !== proc) return // stop()으로 끈 경우
      this.emit('log', `cloudflared 종료 (code ${code})\n${this.log.join('\n')}`)
      this.proc = null
      this.clearPid()
      if (this.healthTimer) clearInterval(this.healthTimer)
      this.setState('error', 'EXITED')
    })
  }

  // cloudflared /ready: Cloudflare와 연결이 하나 이상 살아 있으면 200.
  // 처음 열릴 때까지는 starting으로 둔다.
  private startHealth() {
    if (this.healthTimer) clearInterval(this.healthTimer)
    const check = async () => {
      if (!this.url || !this.proc) return
      try {
        const res = await fetch(`http://127.0.0.1:${this.metricsPort}/ready`, {
          signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
          cache: 'no-store',
        })
        if (!res.ok) throw new Error(String(res.status))
        this.fails = 0
        this.setState('open')
      } catch {
        this.fails++
        if (this.state === 'open' && this.fails >= FAILS_BEFORE_ERROR) this.setState('error', 'UNREACHABLE')
      }
    }
    void check()
    this.healthTimer = setInterval(check, HEALTH_EVERY_MS)
  }

  private clearPid() {
    if (this.opts.pidFile) fs.rmSync(this.opts.pidFile, { force: true })
  }

  stop(): void {
    this.run++
    if (this.healthTimer) clearInterval(this.healthTimer)
    this.healthTimer = null
    if (this.proc) {
      const proc = this.proc
      this.proc = null
      proc.kill()
    }
    this.clearPid()
    this.url = null
    this.setState('stopped')
  }
}
