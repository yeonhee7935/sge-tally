// 폰용 웹 서버: 폰 페이지를 내려주고, WebSocket 연결을 ReceiverRoom에 넘긴다.
// 이 컴퓨터 안(127.0.0.1)에서만 열고, 폰은 터널을 거쳐서만 들어온다.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { WebSocketServer, type WebSocket } from 'ws'
import { CLOSE_ENDED, CLOSE_INVALID_KEY, SILENT_MS, type ServerMessage } from '../shared/protocol'
import type { ReceiverRoom } from './receiver-room'

const SWEEP_MS = 2000
const MAX_PAYLOAD = 4096

// 폰 페이지 폴더에서 내려줄 파일
const FILES: Record<string, string> = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/receiver.js': 'receiver.js',
}
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
}

export interface ReceiverServerOptions {
  receiverDir: string // 빌드된 폰 페이지 폴더 (index.html, receiver.js)
  key?: string // 접속 키. 정하지 않으면 새로 만든다
  silentMs?: number // 이만큼 메시지가 없으면 연결을 끊는다 (기본 SILENT_MS, 테스트에서 줄인다)
  sweepMs?: number
}

type TrackedSocket = WebSocket & { lastSeen: number }

export class ReceiverServer {
  readonly key: string
  private http: http.Server | null = null
  private wss: WebSocketServer | null = null
  private sweepTimer: NodeJS.Timeout | null = null
  private _port: number | null = null

  constructor(
    private readonly room: ReceiverRoom,
    private readonly opts: ReceiverServerOptions,
  ) {
    this.key = opts.key ?? crypto.randomBytes(4).toString('hex')
  }

  get port(): number | null {
    return this._port
  }

  listen(): Promise<number> {
    const server = http.createServer((req, res) => this.serveFile(req, res))
    const wss = new WebSocketServer({ server, maxPayload: MAX_PAYLOAD })
    wss.on('connection', (ws, req) => this.onSocket(ws as TrackedSocket, req))
    this.http = server
    this.wss = wss
    const silentMs = this.opts.silentMs ?? SILENT_MS

    // 조용해진 연결 끊기 + 오래 끊긴 폰 정리.
    // WebSocket 자체 ping은 터널이 대신 응답할 수 있어서, 폰이 보내는 메시지가 오는지로 판단한다.
    this.sweepTimer = setInterval(() => {
      const now = Date.now()
      for (const ws of wss.clients as Set<TrackedSocket>) if (now - ws.lastSeen > silentMs) ws.terminate()
      this.room.sweep()
    }, this.opts.sweepMs ?? SWEEP_MS)

    return new Promise((resolve, reject) => {
      server.once('error', reject)
      // 빈 포트를 아무거나 쓴다. 외부에 열지 않으니 윈도우 방화벽 허용 창도 뜨지 않는다
      server.listen(0, '127.0.0.1', () => {
        this._port = (server.address() as { port: number }).port
        resolve(this._port)
      })
    })
  }

  // 폰에 종료를 먼저 알려서 "끊김"과 구분되게 한 뒤 닫는다
  async close(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    this.sweepTimer = null
    for (const ws of this.wss?.clients ?? []) {
      if (ws.readyState === ws.OPEN) {
        send(ws, { type: 'ended' })
        ws.close(CLOSE_ENDED, 'ended')
      }
    }
    this.wss?.close()
    const server = this.http
    if (server) await new Promise<void>((r) => server.close(() => r()))
    this.http = null
    this.wss = null
    this._port = null
  }

  private serveFile(req: http.IncomingMessage, res: http.ServerResponse) {
    const { pathname } = new URL(req.url ?? '/', 'http://x')
    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
      res.end('ok')
      return
    }
    const file = FILES[pathname]
    if (!file) {
      res.writeHead(404)
      res.end()
      return
    }
    const full = path.join(this.opts.receiverDir, file)
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' })
    fs.createReadStream(full)
      .on('error', () => res.end())
      .pipe(res)
  }

  private onSocket(ws: TrackedSocket, req: http.IncomingMessage) {
    ws.lastSeen = Date.now()
    const { searchParams } = new URL(req.url ?? '/', 'http://x')
    if (searchParams.get('key') !== this.key) {
      ws.close(CLOSE_INVALID_KEY, 'invalid key')
      return
    }

    const conn = this.room.connect({
      send: (msg) => send(ws, msg),
      terminate: () => ws.terminate(),
    })
    ws.on('message', (data) => {
      ws.lastSeen = Date.now()
      let raw: unknown
      try {
        raw = JSON.parse(data.toString())
      } catch {
        return
      }
      conn.receive(raw)
    })
    ws.on('close', () => conn.close())
  }
}

function send(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
}
