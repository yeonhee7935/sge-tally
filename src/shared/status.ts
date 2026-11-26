// 데스크톱 앱 화면에 보내는 상태. main 프로세스 → renderer.

import type { InputId, TallyState } from './protocol'

export type SwitcherMode = 'atem' | 'demo'

export interface SwitcherInfo {
  mode: SwitcherMode
  ip: string | null
  connected: boolean
}

// pending: 수락 대기, ok: 정상, slow: 느림, lost: 끊김
export type ReceiverRowState = 'pending' | 'ok' | 'slow' | 'lost'

export interface ReceiverRow {
  id: string
  name: string
  camera: InputId | null
  rtt: number | null
  state: ReceiverRowState
}

export interface RoomStatus {
  tally: TallyState
  viewers: Record<string, string[]> // 카메라 번호 -> 보고 있는 사람 이름
  receivers: ReceiverRow[] // 수락 대기가 먼저, 그다음 카메라 순서
  onlineReceivers: number // 수락됐고 연결된 폰 수
  pendingReceivers: number
}

export type TunnelState = 'starting' | 'open' | 'error' | 'stopped'
export type TunnelError = 'NO_BINARY' | 'SPAWN_FAILED' | 'EXITED' | 'UNREACHABLE'

export interface TunnelStatus {
  state: TunnelState
  url: string | null
  error: TunnelError | null
}

export interface SessionStatus extends RoomStatus {
  switcher: SwitcherInfo
  tunnel: TunnelStatus
  link: string | null // 폰 접속 주소 (키 포함). 터널 주소가 아직 없으면 null
}

// renderer가 받는 최종 상태. null이면 방송 중이 아님(연결 화면)
export interface AppStatus extends SessionStatus {
  qr: string | null // 링크 QR (data URL)
}
