// 방송 한 번: 스위처 + 폰 관리 + 폰용 웹 서버 + 터널을 묶는다.
// 데스크톱 앱(app/main.ts)과 터미널 버전(cli.ts)이 함께 쓴다.

import { EventEmitter } from 'node:events'
import type { SessionStatus } from '../shared/status'
import { ReceiverRoom } from './receiver-room'
import { ReceiverServer } from './receiver-server'
import type { SwitcherSource } from './switcher/source'
import type { TunnelFactory, TunnelProvider } from './tunnel/provider'

export interface SessionOptions {
  receiverDir: string
  tunnel: TunnelFactory
}

export interface SessionEvents {
  status: [SessionStatus]
  log: [string]
}

export class Session extends EventEmitter<SessionEvents> {
  readonly room = new ReceiverRoom()
  readonly server: ReceiverServer
  private tunnel: TunnelProvider | null = null

  constructor(
    private readonly source: SwitcherSource,
    private readonly opts: SessionOptions,
  ) {
    super()
    this.server = new ReceiverServer(this.room, { receiverDir: opts.receiverDir })
  }

  // 스위처에 먼저 붙어 보고, 붙으면 웹 서버와 터널을 연다. 스위처 연결에 실패하면 예외
  async start(): Promise<void> {
    this.source.on('log', (m) => this.emit('log', m))
    try {
      await this.source.start()
    } catch (e) {
      await this.source.stop()
      throw e
    }
    this.room.setSwitcher(this.source.snapshot())
    this.source.on('update', (s) => this.room.setSwitcher(s))
    this.room.on('change', () => this.emitStatus())

    const port = await this.server.listen()
    const tunnel = this.opts.tunnel(port)
    this.tunnel = tunnel
    tunnel.on('status', () => this.emitStatus())
    tunnel.on('log', (m) => this.emit('log', m))
    void tunnel.start()
    this.emitStatus()
  }

  async stop(): Promise<void> {
    this.tunnel?.stop()
    this.tunnel = null
    await this.server.close()
    await this.source.stop()
    this.room.clear()
    this.room.removeAllListeners()
    this.source.removeAllListeners()
  }

  approve(id: string) {
    this.room.approve(id)
  }

  reject(id: string) {
    this.room.reject(id)
  }

  retryTunnel() {
    void this.tunnel?.start()
  }

  // 터널이 열리지 않아도 cloudflared는 남기지 않는다 (앱이 어떤 경로로 꺼지든)
  stopTunnel() {
    this.tunnel?.stop()
  }

  status(): SessionStatus {
    const tunnel = this.tunnel?.status() ?? { state: 'stopped', url: null, error: null }
    return {
      ...this.room.status(),
      switcher: this.source.info,
      tunnel,
      link: tunnel.url ? `${tunnel.url}/?key=${this.server.key}` : null,
    }
  }

  private emitStatus() {
    this.emit('status', this.status())
  }
}
