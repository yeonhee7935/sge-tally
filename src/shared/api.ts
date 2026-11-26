// preload가 renderer에 열어 주는 API (window.tally)와 IPC 채널 이름.
// main(ipcMain.handle), preload(ipcRenderer.invoke), renderer가 모두 이 정의를 따른다.

import type { AppStatus } from './status'

export type ConnectResult = { ok: true } | { ok: false; error: 'ATEM_TIMEOUT' | 'FAILED'; detail: string }

export const IPC = {
  settings: 'settings',
  connect: 'connect',
  demo: 'demo',
  end: 'end',
  approve: 'approve',
  reject: 'reject',
  retryTunnel: 'retry-tunnel',
  copy: 'copy',
  openNetworkSettings: 'open-network-settings',
  status: 'status', // main → renderer 푸시
} as const

export interface Settings {
  atemIp?: string
}

export interface TallyApi {
  platform: string
  settings(): Promise<Settings>
  connect(ip: string): Promise<ConnectResult>
  demo(): Promise<ConnectResult>
  end(): Promise<boolean>
  approve(id: string): Promise<void>
  reject(id: string): Promise<void>
  retryTunnel(): Promise<void>
  copy(text: string): Promise<void>
  openNetworkSettings(): Promise<void>
  onStatus(cb: (status: AppStatus | null) => void): void
}
