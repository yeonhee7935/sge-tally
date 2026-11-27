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
  update: 'update', // main → renderer 푸시
  getUpdate: 'get-update',
  installUpdate: 'install-update',
  openDownload: 'open-download',
} as const

// 자동 업데이트 상태
//   none       새 버전 없음, 확인 전, 개발 실행
//   downloading 내려받는 중
//   ready      설치 준비 완료. 재시작하면 설치
//   manual     자동 설치 불가 환경(서명 없는 macOS). 다운로드 페이지 안내
export type UpdateStatus =
  | { state: 'none' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'manual'; version: string }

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
  getUpdate(): Promise<UpdateStatus>
  installUpdate(): Promise<void>
  openDownload(): Promise<void>
  onUpdate(cb: (status: UpdateStatus) => void): void
}
