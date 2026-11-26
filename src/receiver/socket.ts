// 폰 ↔ 서버 연결: 자동 재연결, 2초마다 ping으로 지연 측정, 응답이 없으면 다시 연결.

import {
  CLOSE_ENDED,
  CLOSE_INVALID_KEY,
  PING_EVERY_MS,
  SILENT_MS,
  type ReceiverMessage,
  type ServerMessage,
} from '../shared/protocol'

const RECONNECT_MS = 1000

export type CloseReason = 'lost' | 'ended' | 'bad-key'

export interface SocketHandlers {
  open(): void
  message(msg: ServerMessage): void
  close(reason: CloseReason): void
  rtt(ms: number): void
}

export class ReceiverSocket {
  private ws: WebSocket | null = null
  private lastPong = 0
  private rtt: number | null = null
  private stopped = false // 종료됐거나 키가 틀리면 더 연결하지 않는다

  constructor(
    private readonly key: string,
    private readonly on: SocketHandlers,
  ) {
    // LTE에서는 연결이 조용히 끊기는 경우가 있어, 응답이 없으면 다시 연결한다
    setInterval(() => {
      if (this.ws?.readyState !== WebSocket.OPEN) return
      if (Date.now() - this.lastPong > SILENT_MS) return this.ws.close()
      this.send({ type: 'ping', t: Date.now(), rtt: this.rtt })
    }, PING_EVERY_MS)

    // 백그라운드에서 돌아오면 바로 다시 연결
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (!this.ws || this.ws.readyState > WebSocket.OPEN)) this.connect()
    })
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }

  send(msg: ReceiverMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  connect() {
    if (this.stopped) return
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}/?key=${encodeURIComponent(this.key)}`)
    this.ws = ws

    ws.onopen = () => {
      this.lastPong = Date.now()
      this.on.open()
    }
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as ServerMessage
      if (msg.type === 'pong') {
        this.lastPong = Date.now()
        this.rtt = this.lastPong - Number(msg.t)
        this.on.rtt(this.rtt)
        return
      }
      if (msg.type === 'ended') this.stopped = true
      this.on.message(msg)
    }
    ws.onclose = (e) => {
      if (e.code === CLOSE_INVALID_KEY || e.code === CLOSE_ENDED) this.stopped = true
      this.on.close(
        e.code === CLOSE_INVALID_KEY ? 'bad-key' : e.code === CLOSE_ENDED || this.stopped ? 'ended' : 'lost',
      )
      if (!this.stopped) setTimeout(() => this.connect(), RECONNECT_MS)
    }
    ws.onerror = () => ws.close()
  }
}
