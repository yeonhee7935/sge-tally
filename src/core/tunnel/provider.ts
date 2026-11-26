// 터널 공통 인터페이스. 지금은 임시 터널(quick-tunnel.ts)만 있고,
// 고정 주소 터널을 붙일 때 이것을 구현하면 session은 그대로 쓴다.

import type { EventEmitter } from 'node:events'
import type { TunnelStatus } from '../../shared/status'

export interface TunnelEvents {
  status: [TunnelStatus]
  log: [string]
}

export interface TunnelProvider extends EventEmitter<TunnelEvents> {
  status(): TunnelStatus
  start(): Promise<void>
  stop(): void
}

export type TunnelFactory = (localPort: number) => TunnelProvider
