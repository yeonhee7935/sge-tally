// 자동 업데이트: GitHub Releases에서 새 버전 확인, 다운로드, 설치.
// 설치는 방송 중이 아닐 때만 진행한다.

import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import { app, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '../shared/api'
import { RELEASES_URL, canAutoInstall, isDeveloperIdAuthority } from './update-policy'

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

// 실행 중인 .app 번들의 서명 확인
function macDeveloperIdSigned(): boolean {
  const bundle = path.resolve(process.execPath, '..', '..', '..')
  const res = spawnSync('codesign', ['-dv', '--verbose=2', bundle], { encoding: 'utf8' })
  return isDeveloperIdAuthority(`${res.stdout}\n${res.stderr}`)
}

export interface UpdaterEvents {
  status: [UpdateStatus]
}

export class Updater extends EventEmitter<UpdaterEvents> {
  private current: UpdateStatus = { state: 'none' }
  private version = ''

  // busy: 방송 중이면 true. 설치를 막는다
  constructor(private readonly busy: () => boolean) {
    super()
  }

  status(): UpdateStatus {
    return this.current
  }

  start() {
    if (!app.isPackaged) return

    const auto = canAutoInstall(process.platform, process.platform === 'darwin' && macDeveloperIdSigned())
    autoUpdater.autoDownload = auto
    autoUpdater.autoInstallOnAppQuit = auto

    autoUpdater.on('update-available', (info) => {
      this.version = info.version
      this.set(
        auto ? { state: 'downloading', version: info.version, percent: 0 } : { state: 'manual', version: info.version },
      )
    })
    autoUpdater.on('download-progress', (p) => {
      this.set({ state: 'downloading', version: this.version, percent: Math.round(p.percent) })
    })
    autoUpdater.on('update-downloaded', (info) => this.set({ state: 'ready', version: info.version }))
    autoUpdater.on('error', (e) => {
      console.error('업데이트 오류', e)
      if (this.current.state === 'downloading') this.set({ state: 'none' })
    })

    this.check()
    setInterval(() => this.check(), CHECK_EVERY_MS)
  }

  install() {
    if (this.current.state !== 'ready' || this.busy()) return
    autoUpdater.quitAndInstall()
  }

  openDownload() {
    void shell.openExternal(RELEASES_URL)
  }

  private check() {
    // 내려받았거나 안내 중이면 다시 확인할 필요 없음
    if (this.current.state === 'ready' || this.current.state === 'manual') return
    autoUpdater.checkForUpdates().catch((e) => console.error('업데이트 확인 실패', e))
  }

  private set(next: UpdateStatus) {
    this.current = next
    this.emit('status', next)
  }
}
