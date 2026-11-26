// 실제 HTTP·WebSocket으로 폰 서버를 띄워서 확인한다.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { ReceiverRoom } from '../src/core/receiver-room'
import { ReceiverServer } from '../src/core/receiver-server'
import { CLOSE_ENDED, CLOSE_INVALID_KEY, type ServerMessage } from '../src/shared/protocol'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function client(url: string) {
  const ws = new WebSocket(url)
  const msgs: ServerMessage[] = []
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())))
  const opened = new Promise<void>((r) => ws.on('open', () => r()))
  const closed = new Promise<number>((r) => ws.on('close', (code) => r(code)))
  const send = (m: unknown) => ws.send(JSON.stringify(m))
  const access = () => [...msgs].reverse().find((m) => m.type === 'access')
  return { ws, msgs, opened, closed, send, access }
}

describe('ReceiverServer', () => {
  let room: ReceiverRoom
  let server: ReceiverServer
  let receiverDir: string
  let base: string

  beforeEach(async () => {
    receiverDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tally-receiver-'))
    fs.writeFileSync(path.join(receiverDir, 'index.html'), '<p>receiver</p>')
    fs.writeFileSync(path.join(receiverDir, 'receiver.js'), 'console.log(1)')
    room = new ReceiverRoom()
    room.setSwitcher({ connected: true, tally: { program: [1], preview: [2], inputs: [] } })
    server = new ReceiverServer(room, { receiverDir, silentMs: 300, sweepMs: 100 })
    const port = await server.listen()
    base = `127.0.0.1:${port}`
  })

  afterEach(async () => {
    await server.close()
    fs.rmSync(receiverDir, { recursive: true, force: true })
  })

  it('폰 페이지와 스크립트를 내려주고, 그 밖의 경로는 404', async () => {
    const page = await fetch(`http://${base}/?key=x`)
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(await page.text()).toBe('<p>receiver</p>')
    expect((await fetch(`http://${base}/receiver.js`)).headers.get('content-type')).toContain('javascript')
    expect((await fetch(`http://${base}/../package.json`)).status).toBe(404)
    expect((await fetch(`http://${base}/health`)).status).toBe(200)
  })

  it('키가 틀리면 4001로 끊는다', async () => {
    const c = client(`ws://${base}/?key=wrong`)
    expect(await c.closed).toBe(CLOSE_INVALID_KEY)
  })

  it('입장 요청 → 수락 → 탈리 상태까지 흐른다', async () => {
    const c = client(`ws://${base}/?key=${server.key}`)
    await c.opened
    c.send({ type: 'hello', id: 'A', camera: null })
    c.send({ type: 'join', name: '김철수', camera: null })
    await wait(50)
    expect(c.access()?.status).toBe('pending')
    room.approve('A')
    await wait(50)
    expect(c.access()?.status).toBe('approved')
    expect(c.msgs.some((m) => m.type === 'state')).toBe(true)
    c.ws.close()
  })

  it('JSON이 아닌 메시지는 무시한다', async () => {
    const c = client(`ws://${base}/?key=${server.key}`)
    await c.opened
    c.ws.send('not json')
    c.send({ type: 'ping', t: 7, rtt: null })
    await wait(50)
    expect(c.msgs).toEqual([{ type: 'pong', t: 7 }])
    c.ws.close()
  })

  it('메시지가 끊긴 연결은 서버가 끊고, 수락된 폰은 끊김으로 표시된다', async () => {
    const c = client(`ws://${base}/?key=${server.key}`)
    await c.opened
    c.send({ type: 'hello', id: 'A', camera: null })
    c.send({ type: 'join', name: '김철수', camera: null })
    await wait(30)
    room.approve('A')
    await c.closed // silentMs(300ms) 동안 아무것도 보내지 않음
    await wait(30)
    expect(room.status().receivers[0].state).toBe('lost')
  })

  it('종료하면 수락 대기 중인 폰까지 ended(4002)를 받는다', async () => {
    const c = client(`ws://${base}/?key=${server.key}`)
    await c.opened
    c.send({ type: 'hello', id: 'A', camera: null })
    c.send({ type: 'join', name: '김철수', camera: null })
    await wait(30)
    await server.close()
    expect(await c.closed).toBe(CLOSE_ENDED)
    expect(c.msgs.some((m) => m.type === 'ended')).toBe(true)
  })
})
