// 스위처 공통 인터페이스. ATEM·데모(나중에 OBS 등)가 이것을 구현하면 나머지 코드는 그대로 쓴다.

import type { EventEmitter } from 'node:events'
import type { TallyState } from '../../shared/protocol'
import type { SwitcherInfo } from '../../shared/status'

export interface SwitcherSnapshot {
  connected: boolean
  tally: TallyState
}

export interface SwitcherEvents {
  update: [SwitcherSnapshot] // 연결 상태나 탈리가 바뀔 때마다
  log: [string]
}

export interface SwitcherSource extends EventEmitter<SwitcherEvents> {
  readonly info: SwitcherInfo
  snapshot(): SwitcherSnapshot
  // 처음 연결에 실패하면 예외를 던진다 (SwitcherError)
  start(): Promise<void>
  stop(): Promise<void>
}

export type SwitcherErrorCode = 'ATEM_TIMEOUT' | 'FAILED'

export class SwitcherError extends Error {
  constructor(
    readonly code: SwitcherErrorCode,
    message: string = code,
  ) {
    super(message)
  }
}
