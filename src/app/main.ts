// 데스크톱 앱 main 프로세스: 창, 방송 시작·종료, 화면에 상태 보내기, 종료 확인.

import path from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, powerSaveBlocker, shell } from 'electron'
import QRCode from 'qrcode'
import { IPC, type ConnectResult } from '../shared/api'
import type { AppStatus } from '../shared/status'
import { Session } from '../core/session'
import { AtemSource } from '../core/switcher/atem'
import { DemoSource } from '../core/switcher/demo'
import { SwitcherError, type SwitcherSource } from '../core/switcher/source'
import { cleanupLeftover } from '../core/tunnel/cloudflared'
import { QuickTunnel } from '../core/tunnel/quick-tunnel'
import { SettingsStore } from './settings'
import { Updater } from './updater'

// 빌드 결과물(out/) 기준 경로
const OUT_DIR = __dirname
const RECEIVER_DIR = path.join(OUT_DIR, 'receiver')
const BIN_DIR = path.join(OUT_DIR, '..', 'bin')

const pidFile = () => path.join(app.getPath('userData'), 'cloudflared.pid')
let settings: SettingsStore

let win: BrowserWindow | null = null
let session: Session | null = null
let blockerId: number | null = null
let qr: { link: string; data: string } | null = null
let quitting = false
// 방송 중에는 업데이트를 설치하지 않는다
const updater = new Updater(() => session != null)

function send(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

async function pushStatus() {
  const s = session
  if (!s) return send(IPC.status, null)
  const status = s.status()
  if (status.link && status.link !== qr?.link) {
    qr = { link: status.link, data: await QRCode.toDataURL(status.link, { margin: 1, width: 480 }) }
  }
  if (session !== s) return // QR을 만드는 사이 종료됨
  const out: AppStatus = { ...status, qr: status.link ? (qr?.data ?? null) : null }
  send(IPC.status, out)
}

async function startSession(source: SwitcherSource): Promise<ConnectResult> {
  await stopSession()
  const s = new Session(source, {
    receiverDir: RECEIVER_DIR,
    tunnel: (port) => new QuickTunnel({ port, binDir: BIN_DIR, pidFile: pidFile() }),
  })
  s.on('log', (m) => console.log(m))
  s.on('status', () => void pushStatus())
  try {
    await s.start()
  } catch (e) {
    await s.stop()
    const code = e instanceof SwitcherError ? e.code : 'FAILED'
    return { ok: false, error: code, detail: String((e as Error)?.message ?? e) }
  }
  session = s

  // 방송 중에는 잠자기 방지
  blockerId = powerSaveBlocker.start('prevent-app-suspension')
  void pushStatus()
  return { ok: true }
}

async function stopSession() {
  if (blockerId != null && powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId)
  blockerId = null
  const s = session
  session = null
  qr = null
  if (s) await s.stop()
}

// 폰이 붙어 있을 때만 종료를 확인한다
function confirmEnd(): boolean {
  const count = session?.status().onlineReceivers ?? 0
  if (!count || !win) return true
  const choice = dialog.showMessageBoxSync(win, {
    type: 'warning',
    buttons: ['취소', '종료'],
    defaultId: 0,
    cancelId: 0,
    message: `지금 폰 ${count}대가 탈리를 보고 있어요.`,
    detail: '종료하면 모두 연결이 끊기고, 다시 시작하면 QR을 새로 찍어야 해요.',
  })
  return choice === 1
}

function registerIpc() {
  ipcMain.handle(IPC.settings, () => settings.load())
  ipcMain.handle(IPC.connect, async (_e, raw: unknown) => {
    const ip = String(raw ?? '').trim()
    const res = await startSession(new AtemSource(ip))
    if (res.ok) settings.save({ atemIp: ip })
    return res
  })
  ipcMain.handle(IPC.demo, () => startSession(new DemoSource()))
  ipcMain.handle(IPC.end, async () => {
    if (!confirmEnd()) return false
    await stopSession()
    send(IPC.status, null)
    return true
  })
  ipcMain.handle(IPC.approve, (_e, id: unknown) => session?.approve(String(id)))
  ipcMain.handle(IPC.reject, (_e, id: unknown) => session?.reject(String(id)))
  ipcMain.handle(IPC.retryTunnel, () => session?.retryTunnel())
  ipcMain.handle(IPC.copy, (_e, text: unknown) => clipboard.writeText(String(text)))
  ipcMain.handle(IPC.openNetworkSettings, () =>
    shell.openExternal(
      process.platform === 'win32'
        ? 'ms-settings:windowsdefender' // Windows 보안
        : 'x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork',
    ),
  )
  ipcMain.handle(IPC.getUpdate, () => updater.status())
  ipcMain.handle(IPC.installUpdate, () => updater.install())
  ipcMain.handle(IPC.openDownload, () => updater.openDownload())
  updater.on('status', (s) => send(IPC.update, s))
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 820,
    minHeight: 600,
    title: 'SGE Tally',
    backgroundColor: '#111111',
    webPreferences: {
      preload: path.join(OUT_DIR, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  void win.loadFile(path.join(OUT_DIR, 'renderer', 'index.html'))

  win.on('close', (e) => {
    if (quitting || !session) return
    e.preventDefault()
    if (!confirmEnd()) return
    // 확인을 받았으니 정리한 뒤 끈다
    quitting = true
    void stopSession().finally(() => app.quit())
  })
  win.on('closed', () => (win = null))
}

void app.whenReady().then(() => {
  settings = new SettingsStore(path.join(app.getPath('userData'), 'settings.json'))
  cleanupLeftover(pidFile())
  registerIpc()
  createWindow()
  updater.start()
})

// 창이 하나뿐인 앱이라 창을 닫으면 앱도 끈다
app.on('window-all-closed', () => app.quit())

app.on('before-quit', (e) => {
  if (quitting || !session) return
  // Cmd+Q: 창 close 핸들러와 같은 확인을 거친다
  e.preventDefault()
  if (!confirmEnd()) return
  quitting = true
  void stopSession().finally(() => app.quit())
})

// 어떤 경로로 끝나든 cloudflared는 남기지 않는다
app.on('will-quit', () => session?.stopTunnel())
process.on('exit', () => session?.stopTunnel())

// 개발용 점검 스크립트(scripts/smoke.js)에서 쓴다
export const forSmoke = {
  currentSession: () => session,
  stop: stopSession,
}
