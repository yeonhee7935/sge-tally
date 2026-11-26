import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LOST_KEEP_MS, ReceiverRoom, type ReceiverConnection, type ReceiverLink } from '../src/core/receiver-room'
import type { ServerMessage, StateMessage, TallyState } from '../src/shared/protocol'

// 소켓 대신 받은 메시지를 모아 두는 가짜 폰
class FakeReceiver {
  sent: ServerMessage[] = []
  terminated = false
  readonly link: ReceiverLink = {
    send: (m) => this.sent.push(m),
    terminate: () => (this.terminated = true),
  }
  conn: ReceiverConnection

  constructor(room: ReceiverRoom) {
    this.conn = room.connect(this.link)
  }

  hello(id: string, camera: number | null = null) {
    this.conn.receive({ type: 'hello', id, camera })
    return this
  }
  join(name: string, camera: number | null = null) {
    this.conn.receive({ type: 'join', name, camera })
    return this
  }
  last<T extends ServerMessage['type']>(type: T) {
    return [...this.sent].reverse().find((m) => m.type === type) as Extract<ServerMessage, { type: T }> | undefined
  }
  get access() {
    return this.last('access')?.status
  }
  get state(): StateMessage | undefined {
    return this.last('state')
  }
}

const TALLY: TallyState = {
  program: [1],
  preview: [2],
  inputs: [1, 2, 3].map((id) => ({ id, name: `카메라 ${id}` })),
}

describe('ReceiverRoom', () => {
  let now: number
  let room: ReceiverRoom
  const receiver = () => new FakeReceiver(room)

  beforeEach(() => {
    now = 1_000_000
    room = new ReceiverRoom(() => now)
    room.setSwitcher({ connected: true, tally: TALLY })
  })

  describe('입장 요청', () => {
    it('hello만 보내면 목록에 오르지 않는다', () => {
      const a = receiver().hello('A')
      expect(a.access).toBe('none')
      expect(room.status().receivers).toEqual([])
    })

    it('join하면 수락 대기로 오르고, 수락 전에는 탈리 상태를 받지 않는다', () => {
      const a = receiver().hello('A').join('김철수')
      expect(a.access).toBe('pending')
      expect(a.state).toBeUndefined()
      expect(room.status().receivers).toEqual([{ id: 'A', name: '김철수', camera: null, rtt: null, state: 'pending' }])
      expect(room.status().pendingReceivers).toBe(1)
      expect(room.status().onlineReceivers).toBe(0)
    })

    it('hello 전에 보낸 join은 무시한다', () => {
      receiver().join('김철수')
      expect(room.status().receivers).toEqual([])
    })

    it('수락하면 approved와 탈리 상태를 받는다', () => {
      const a = receiver().hello('A').join('김철수')
      room.approve('A')
      expect(a.last('access')).toEqual({ type: 'access', status: 'approved', name: '김철수' })
      expect(a.state?.program).toEqual([1])
      expect(room.status().onlineReceivers).toBe(1)
    })

    it('거절하면 목록에서 빠지고, 다시 요청할 수 있다', () => {
      const a = receiver().hello('A').join('김철수')
      room.reject('A')
      expect(a.access).toBe('rejected')
      expect(room.status().receivers).toEqual([])
      a.join('김철수')
      expect(a.access).toBe('pending')
    })

    it('취소하면 목록에서 빠진다', () => {
      const a = receiver().hello('A').join('김철수')
      a.conn.receive({ type: 'cancel' })
      expect(a.access).toBe('none')
      expect(room.status().receivers).toEqual([])
    })

    it('동명이인은 따로 표시되고 따로 수락된다', () => {
      receiver().hello('A').join('김철수')
      const b = receiver().hello('B').join('김철수')
      expect(room.status().receivers).toHaveLength(2)
      room.approve('B')
      expect(b.access).toBe('approved')
      expect(room.status().receivers.map((p) => [p.id, p.state])).toEqual([
        ['A', 'pending'],
        ['B', 'ok'],
      ])
    })

    it('수락 전에는 카메라를 바꿀 수 없다', () => {
      const a = receiver().hello('A').join('김철수')
      a.conn.receive({ type: 'camera', camera: 2 })
      room.approve('A')
      expect(room.status().receivers[0].camera).toBeNull()
    })
  })

  describe('연결이 끊길 때', () => {
    it('수락 전에 나가면 요청이 바로 사라진다', () => {
      const a = receiver().hello('A').join('김철수')
      a.conn.close()
      expect(room.status().receivers).toEqual([])
    })

    it(`수락된 폰은 끊김으로 ${LOST_KEEP_MS / 1000}초 남았다가 사라진다`, () => {
      const a = receiver().hello('A').join('김철수')
      room.approve('A')
      a.conn.close()
      expect(room.status().receivers[0].state).toBe('lost')
      expect(room.status().onlineReceivers).toBe(0)

      now += LOST_KEEP_MS
      room.sweep()
      expect(room.status().receivers).toHaveLength(1)
      now += 1
      room.sweep()
      expect(room.status().receivers).toEqual([])
    })

    it('같은 방송 중에 다시 접속하면 수락 없이 들어온다 (목록에서 사라진 뒤에도)', () => {
      const a = receiver().hello('A').join('김철수')
      room.approve('A')
      a.conn.close()
      now += LOST_KEEP_MS + 1
      room.sweep()

      const again = receiver().hello('A', 3)
      expect(again.last('access')).toEqual({ type: 'access', status: 'approved', name: '김철수' })
      expect(again.state).toBeDefined()
      expect(room.status().receivers[0]).toMatchObject({ name: '김철수', camera: 3, state: 'ok' })
    })

    it('같은 폰이 새로 연결하면 예전 연결을 끊는다', () => {
      const first = receiver().hello('A').join('김철수')
      room.approve('A')
      receiver().hello('A')
      expect(first.terminated).toBe(true)
      // 밀려난 연결이 닫혀도 새 연결 항목은 그대로
      first.conn.close()
      expect(room.status().receivers[0].state).toBe('ok')
    })

    it('clear() 하면 수락 기록도 지운다 (새 방송)', () => {
      receiver().hello('A').join('김철수')
      room.approve('A')
      room.clear()
      expect(receiver().hello('A').access).toBe('none')
    })
  })

  describe('상태', () => {
    function approved(id: string, name: string, camera: number | null) {
      const p = receiver().hello(id).join(name)
      room.approve(id)
      if (camera != null) p.conn.receive({ type: 'camera', camera })
      return p
    }

    it('앱에는 보고 있는 사람 이름, 폰에는 수만 보낸다', () => {
      const a = approved('A', '김철수', 2)
      approved('B', '이영희', 2)
      expect(room.status().viewers).toEqual({ 2: ['김철수', '이영희'] })
      expect(a.state?.viewers).toEqual({ 2: 2 })
    })

    it('끊긴 사람은 시청자에서 빠진다', () => {
      const a = approved('A', '김철수', 2)
      a.conn.close()
      expect(room.status().viewers).toEqual({})
    })

    it('수락 대기가 맨 위, 그다음 카메라 순서, 카메라 없는 사람은 맨 뒤, 같은 카메라는 이름순', () => {
      approved('A', '최지훈', 3)
      approved('B', '박민수', null)
      approved('C', '이영희', 1)
      approved('D', '가나다', 3)
      receiver().hello('E').join('정수아')
      expect(room.status().receivers.map((p) => p.name)).toEqual(['정수아', '이영희', '가나다', '최지훈', '박민수'])
    })

    it(`지연이 500ms를 넘으면 느림`, () => {
      const a = approved('A', '김철수', 1)
      a.conn.receive({ type: 'ping', t: 1, rtt: 640 })
      expect(room.status().receivers[0]).toMatchObject({ rtt: 640, state: 'slow' })
      a.conn.receive({ type: 'ping', t: 1, rtt: 40 })
      expect(room.status().receivers[0]).toMatchObject({ rtt: 40, state: 'ok' })
    })

    it('ping에는 항상 pong으로 답한다 (수락 전에도)', () => {
      const a = receiver()
      a.conn.receive({ type: 'ping', t: 123, rtt: null })
      expect(a.last('pong')).toEqual({ type: 'pong', t: 123 })
    })

    it('스위처 상태가 바뀌면 수락된 폰에만 보낸다', () => {
      const a = approved('A', '김철수', 1)
      const waiting = receiver().hello('B').join('이영희')
      room.setSwitcher({ connected: true, tally: { ...TALLY, program: [2], preview: [3] } })
      expect(a.state?.program).toEqual([2])
      expect(waiting.state).toBeUndefined()
    })

    it('같은 스위처 상태가 다시 와도 보내지 않는다', () => {
      const a = approved('A', '김철수', 1)
      const before = a.sent.length
      const onChange = vi.fn()
      room.on('change', onChange)
      room.setSwitcher({ connected: true, tally: structuredClone(TALLY) })
      expect(a.sent.length).toBe(before)
      expect(onChange).not.toHaveBeenCalled()
    })
  })
})
