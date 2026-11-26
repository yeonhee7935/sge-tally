// Session: 스위처 + 폰 서버 + 터널을 가짜 스위처·가짜 터널로 묶어서 확인한다.

import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Session } from '../src/core/session'
import { DemoSource } from '../src/core/switcher/demo'
import {
  SwitcherError,
  type SwitcherEvents,
  type SwitcherSnapshot,
  type SwitcherSource,
} from '../src/core/switcher/source'
import type { TunnelEvents, TunnelProvider } from '../src/core/tunnel/provider'
import type { TunnelStatus } from '../src/shared/status'

class FakeTunnel extends EventEmitter<TunnelEvents> implements TunnelProvider {
  current: TunnelStatus = { state: 'stopped', url: null, error: null }
  starts = 0
  constructor(readonly port: number) {
    super()
  }
  status() {
    return this.current
  }
  async start() {
    this.starts++
    this.set({ state: 'starting', url: null, error: null })
  }
  stop() {
    this.set({ state: 'stopped', url: null, error: null })
  }
  set(s: TunnelStatus) {
    this.current = s
    this.emit('status', s)
  }
}

class FailingSource extends EventEmitter<SwitcherEvents> implements SwitcherSource {
  stopped = false
  info = { mode: 'atem' as const, ip: '10.0.0.1', connected: false }
  snapshot(): SwitcherSnapshot {
    return { connected: false, tally: { program: [], preview: [], inputs: [] } }
  }
  async start() {
    throw new SwitcherError('ATEM_TIMEOUT')
  }
  async stop() {
    this.stopped = true
  }
}

const receiverDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tally-session-'))

describe('Session', () => {
  let session: Session | null = null
  afterEach(async () => {
    await session?.stop()
    session = null
  })

  function start(source: SwitcherSource = new DemoSource(60_000)) {
    let tunnel!: FakeTunnel
    session = new Session(source, {
      receiverDir,
      tunnel: (port) => (tunnel = new FakeTunnel(port)),
    })
    return { session, tunnel: () => tunnel }
  }

  it('스위처에 붙은 뒤 로컬 서버 포트로 터널을 연다', async () => {
    const { session, tunnel } = start()
    await session.start()
    expect(tunnel().port).toBe(session.server.port)
    expect(tunnel().starts).toBe(1)
    expect(session.status().switcher.mode).toBe('demo')
    expect(session.status().tally.program).toEqual([1])
  })

  it('터널 주소가 나오면 키를 붙인 폰 링크를 만든다', async () => {
    const { session, tunnel } = start()
    await session.start()
    expect(session.status().link).toBeNull()
    tunnel().set({ state: 'open', url: 'https://abc.trycloudflare.com', error: null })
    expect(session.status().link).toBe(`https://abc.trycloudflare.com/?key=${session.server.key}`)
  })

  it('스위처가 바뀌면 status 이벤트가 나간다', async () => {
    const source = new DemoSource(60_000)
    const { session } = start(source)
    await session.start()
    const seen: number[][] = []
    session.on('status', (s) => seen.push(s.tally.program))
    source.cut()
    expect(seen.at(-1)).toEqual([2])
  })

  it('스위처 연결에 실패하면 예외를 그대로 던지고 정리한다 (터널은 열지 않음)', async () => {
    const source = new FailingSource()
    let tunnelMade = false
    session = new Session(source, {
      receiverDir,
      tunnel: (port) => {
        tunnelMade = true
        return new FakeTunnel(port)
      },
    })
    await expect(session.start()).rejects.toMatchObject({ code: 'ATEM_TIMEOUT' })
    expect(source.stopped).toBe(true)
    expect(tunnelMade).toBe(false)
  })

  it('다시 연결을 누르면 터널만 다시 시작한다', async () => {
    const { session, tunnel } = start()
    await session.start()
    session.retryTunnel()
    expect(tunnel().starts).toBe(2)
  })
})
