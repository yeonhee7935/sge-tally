// 접속한 폰 관리: 입장 요청·수락·거절, 담당 카메라, 끊김, 탈리 상태 전달.
// 네트워크를 모른다. 폰 하나는 ReceiverLink(보내기·끊기)로만 다루므로 소켓 없이 테스트할 수 있다.

import { EventEmitter } from 'node:events'
import {
  EMPTY_TALLY,
  SLOW_MS,
  parseReceiverMessage,
  type InputId,
  type ServerMessage,
  type StateMessage,
} from '../shared/protocol'
import type { ReceiverRow, RoomStatus } from '../shared/status'
import type { SwitcherSnapshot } from './switcher/source'

export const LOST_KEEP_MS = 30000 // 끊긴 폰을 목록에 남겨 두는 시간
const RTT_REPORT_DELTA = 20 // 지연이 이만큼 바뀔 때만 앱 화면을 갱신한다

// 폰 연결 하나. receiver-server가 WebSocket으로 만들어 넘긴다
export interface ReceiverLink {
  send(msg: ServerMessage): void
  terminate(): void
}

// receiver-server가 받은 메시지와 연결 종료를 알려 주는 창구
export interface ReceiverConnection {
  receive(raw: unknown): void
  close(): void
}

interface Receiver {
  id: string
  name: string
  approved: boolean // false: 수락 대기. 연결이 끊기면 바로 지운다
  camera: InputId | null
  rtt: number | null
  online: boolean
  lostAt: number | null
  requestedAt: number
  link: ReceiverLink
}

export interface ReceiverRoomEvents {
  change: [] // 앱 화면에 보여 줄 내용이 바뀜
}

export class ReceiverRoom extends EventEmitter<ReceiverRoomEvents> {
  private readonly receivers = new Map<string, Receiver>()
  private readonly approvedNames = new Map<string, string>() // 이번 방송에서 수락한 폰 id -> 이름
  private switcher: SwitcherSnapshot = { connected: false, tally: EMPTY_TALLY }

  constructor(private readonly now: () => number = Date.now) {
    super()
  }

  // ---- 스위처 상태 ----

  setSwitcher(next: SwitcherSnapshot) {
    if (JSON.stringify(next) === JSON.stringify(this.switcher)) return
    this.switcher = next
    this.broadcast()
    this.emit('change')
  }

  // ---- 스위처 쪽 조작 ----

  approve(id: string) {
    const p = this.receivers.get(id)
    if (!p || p.approved) return
    p.approved = true
    this.approvedNames.set(id, p.name)
    p.link.send({ type: 'access', status: 'approved', name: p.name })
    this.broadcast() // 이 폰에게 첫 state를 보내고, 시청자 수도 바뀌었을 수 있으니 모두에게
    this.emit('change')
  }

  reject(id: string) {
    const p = this.receivers.get(id)
    if (!p || p.approved) return
    this.receivers.delete(id)
    p.link.send({ type: 'access', status: 'rejected' })
    this.emit('change')
  }

  // 오래 끊긴 폰을 목록에서 뺀다. 수락 기록은 남아서 다시 들어오면 바로 입장한다
  sweep() {
    let changed = false
    for (const [id, p] of this.receivers) {
      if (!p.online && p.lostAt != null && this.now() - p.lostAt > LOST_KEEP_MS) {
        this.receivers.delete(id)
        changed = true
      }
    }
    if (changed) this.emit('change')
  }

  clear() {
    this.receivers.clear()
    this.approvedNames.clear()
  }

  // ---- 폰 연결 ----
  //   hello  → 이번 방송에서 수락된 폰이면 approved, 아니면 none
  //   join   → pending. 스위처가 수락하면 approved + state, 거절하면 rejected
  //   cancel → 요청 취소
  //   수락된 폰만 state를 받고 camera를 바꿀 수 있다
  connect(link: ReceiverLink): ReceiverConnection {
    let id: string | null = null
    let receiver: Receiver | null = null
    // 거절되거나 다른 연결에 밀려나면 이 연결의 항목이 아니다
    const mine = () => (receiver && id && this.receivers.get(id) === receiver ? receiver : null)

    const receive = (raw: unknown) => {
      const msg = parseReceiverMessage(raw)
      if (!msg) return

      if (msg.type === 'ping') {
        link.send({ type: 'pong', t: msg.t })
        const p = mine()
        if (p?.approved && msg.rtt != null) {
          const before = p.rtt
          p.rtt = Math.round(msg.rtt)
          if (before == null || Math.abs(before - p.rtt) > RTT_REPORT_DELTA) this.emit('change')
        }
        return
      }

      if (msg.type === 'hello') {
        if (id) return
        id = msg.id
        const name = this.approvedNames.get(id)
        if (name != null) {
          receiver = this.attach(id, link, { name, approved: true, camera: msg.camera })
          link.send({ type: 'access', status: 'approved', name })
          this.broadcast()
          this.emit('change')
        } else {
          link.send({ type: 'access', status: 'none' })
        }
        return
      }
      if (!id) return

      switch (msg.type) {
        case 'join':
          if (mine()) return // 이미 요청했거나 수락됨
          receiver = this.attach(id, link, { name: msg.name, approved: false, camera: msg.camera })
          link.send({ type: 'access', status: 'pending' })
          this.emit('change')
          break
        case 'cancel': {
          const p = mine()
          if (!p || p.approved) return
          this.receivers.delete(id)
          receiver = null
          link.send({ type: 'access', status: 'none' })
          this.emit('change')
          break
        }
        case 'camera': {
          const p = mine()
          if (!p?.approved) return
          p.camera = msg.camera
          this.broadcast()
          this.emit('change')
          break
        }
      }
    }

    const close = () => {
      const p = mine()
      if (!p) return
      if (!p.approved) {
        // 수락 전에 나가면 요청도 없앤다 (다시 들어오면 폰이 다시 요청한다)
        this.receivers.delete(p.id)
      } else {
        p.online = false
        p.lostAt = this.now()
        this.broadcast()
      }
      this.emit('change')
    }

    return { receive, close }
  }

  // 같은 폰(id)의 새 연결로 항목을 만든다. 예전 연결이 남아 있으면 끊는다
  private attach(id: string, link: ReceiverLink, fields: Pick<Receiver, 'name' | 'approved' | 'camera'>): Receiver {
    const prev = this.receivers.get(id)
    if (prev && prev.link !== link && prev.online) prev.link.terminate()
    const receiver: Receiver = {
      id,
      link,
      online: true,
      lostAt: null,
      rtt: prev?.rtt ?? null,
      requestedAt: this.now(),
      ...fields,
    }
    this.receivers.set(id, receiver)
    return receiver
  }

  // ---- 내보내기 ----

  private stateMessage(): StateMessage {
    const counts = Object.fromEntries(Object.entries(this.viewers()).map(([cam, names]) => [cam, names.length]))
    const { tally } = this.switcher
    return {
      type: 'state',
      switcher: this.switcher.connected,
      program: tally.program,
      preview: tally.preview,
      inputs: tally.inputs,
      viewers: counts,
    }
  }

  private broadcast() {
    const msg = this.stateMessage()
    for (const p of this.receivers.values()) if (p.approved && p.online) p.link.send(msg)
  }

  // 카메라 번호 -> 지금 보고 있는 사람 이름 (수락됐고 연결된 폰만)
  viewers(): Record<string, string[]> {
    const names: Record<string, string[]> = {}
    for (const p of this.receivers.values()) {
      if (p.approved && p.online && p.camera != null) (names[p.camera] ||= []).push(p.name)
    }
    return names
  }

  status(): RoomStatus {
    const all = [...this.receivers.values()]
    const pending: ReceiverRow[] = all
      .filter((p) => !p.approved)
      .sort((a, b) => a.requestedAt - b.requestedAt)
      .map((p): ReceiverRow => ({ id: p.id, name: p.name, camera: null, rtt: null, state: 'pending' }))
    const joined: ReceiverRow[] = all
      .filter((p) => p.approved)
      .map((p): ReceiverRow => ({
        id: p.id,
        name: p.name,
        camera: p.camera,
        rtt: p.rtt,
        state: !p.online ? 'lost' : p.rtt != null && p.rtt > SLOW_MS ? 'slow' : 'ok',
      }))
      // 카메라 순서, 카메라를 고르기 전인 사람은 맨 뒤, 같은 카메라는 이름순
      .sort((a, b) => (a.camera ?? Infinity) - (b.camera ?? Infinity) || a.name.localeCompare(b.name, 'ko'))
    return {
      tally: this.switcher.tally,
      viewers: this.viewers(),
      receivers: [...pending, ...joined],
      onlineReceivers: joined.filter((p) => p.state !== 'lost').length,
      pendingReceivers: pending.length,
    }
  }
}
