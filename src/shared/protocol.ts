// 폰 ↔ 서버 WebSocket 메시지와 양쪽이 함께 쓰는 규칙.
// 서버(core/receiver-room.ts)와 폰 페이지(receiver/main.ts)가 모두 이 파일을 import 하므로
// 메시지를 바꾸면 양쪽에서 타입 오류로 빠진 곳이 드러난다.

export type InputId = number

export interface SwitcherInput {
  id: InputId
  name: string
}

export interface TallyState {
  program: InputId[]
  preview: InputId[]
  inputs: SwitcherInput[]
}

export const EMPTY_TALLY: TallyState = { program: [], preview: [], inputs: [] }

// ---- 폰 → 서버 ----
//   hello  : 접속하자마자. 이번 방송에서 이미 수락된 폰이면 바로 approved
//   join   : 이름을 적고 입장 요청
//   cancel : 요청 취소
//   camera : 담당 카메라 변경 (수락된 폰만)
//   ping   : 2초마다. 지연 측정 + 살아 있음 알림
export type ReceiverMessage =
  | { type: 'hello'; id: string; camera: InputId | null }
  | { type: 'join'; name: string; camera: InputId | null }
  | { type: 'cancel' }
  | { type: 'camera'; camera: InputId | null }
  | { type: 'ping'; t: number; rtt: number | null }

// ---- 서버 → 폰 ----
export type AccessStatus = 'none' | 'pending' | 'approved' | 'rejected'

export interface StateMessage {
  type: 'state'
  switcher: boolean
  program: InputId[]
  preview: InputId[]
  inputs: SwitcherInput[]
  viewers: Record<string, number> // 카메라 번호 -> 보고 있는 폰 수 (폰에는 이름을 보내지 않는다)
}

export type ServerMessage =
  | { type: 'access'; status: AccessStatus; name?: string }
  | StateMessage
  | { type: 'pong'; t: unknown }
  | { type: 'ended' }

// ---- 함께 쓰는 값 ----
export const CLOSE_INVALID_KEY = 4001
export const CLOSE_ENDED = 4002
export const SLOW_MS = 500 // 이보다 느리면 "느림"
export const PING_EVERY_MS = 2000
export const SILENT_MS = 6000 // 이만큼 아무 메시지가 없으면 끊긴 것으로 본다
export const NAME_MAX = 20
export const RECEIVER_ID_MAX = 64

export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return ''
  return v
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
}

const cleanCamera = (v: unknown): InputId | null => (Number.isInteger(v) ? (v as number) : null)

// 폰이 보낸 JSON을 검사해서 알려진 메시지만 돌려준다. 모르는 것은 null
export function parseReceiverMessage(raw: unknown): ReceiverMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Record<string, unknown>
  switch (m.type) {
    case 'hello':
      if (typeof m.id !== 'string' || !m.id || m.id.length > RECEIVER_ID_MAX) return null
      return { type: 'hello', id: m.id, camera: cleanCamera(m.camera) }
    case 'join': {
      const name = cleanName(m.name)
      return name ? { type: 'join', name, camera: cleanCamera(m.camera) } : null
    }
    case 'cancel':
      return { type: 'cancel' }
    case 'camera':
      return { type: 'camera', camera: cleanCamera(m.camera) }
    case 'ping':
      return {
        type: 'ping',
        t: typeof m.t === 'number' ? m.t : 0,
        rtt: typeof m.rtt === 'number' && Number.isFinite(m.rtt) ? m.rtt : null,
      }
    default:
      return null
  }
}
