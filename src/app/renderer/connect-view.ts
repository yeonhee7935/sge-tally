// 연결 화면: ATEM IP 입력, 데모 모드 시작.

import type { UpdateStatus } from '../../shared/api'
import { $, api, el } from './dom'

export function setupConnectView() {
  if (api.platform === 'win32') {
    $('permission-hint').textContent = 'Windows 보안이나 백신 프로그램이 이 앱의 네트워크 연결을 막고 있을 수 있어요.'
  }

  const ip = $<HTMLInputElement>('ip')
  const connectBtn = $<HTMLButtonElement>('connect-btn')
  const demoBtn = $<HTMLButtonElement>('demo-btn')
  const error = $('connect-error')

  void api.settings().then((s) => {
    if (s.atemIp) ip.value = s.atemIp
    ip.focus()
  })

  const setConnecting = (on: boolean) => {
    connectBtn.disabled = on
    ip.disabled = on
    demoBtn.disabled = on
    connectBtn.textContent = on ? 'ATEM 찾는 중...' : '연결'
  }

  $('connect-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const value = ip.value.trim()
    if (!value) return
    error.hidden = true
    setConnecting(true)
    const res = await api.connect(value)
    setConnecting(false)
    if (!res.ok) error.hidden = false
  })

  demoBtn.addEventListener('click', async () => {
    error.hidden = true
    setConnecting(true)
    await api.demo()
    setConnecting(false)
  })

  $('open-settings').addEventListener('click', () => void api.openNetworkSettings())

  void api.getUpdate().then(renderUpdate)
  api.onUpdate(renderUpdate)
}

// 업데이트 안내. 연결 화면에만 표시하므로 방송 중에는 설치 버튼이 노출되지 않는다
function renderUpdate(u: UpdateStatus) {
  const box = $('update')
  box.hidden = u.state === 'none'
  box.replaceChildren()
  if (u.state === 'none') return

  const text = {
    downloading: `v${u.version} 다운로드 중 ${u.state === 'downloading' ? u.percent : 0}%`,
    ready: `v${u.version} 설치 준비 완료`,
    manual: `새 버전 v${u.version}`,
  }[u.state]
  box.append(el('span', '', text))

  if (u.state === 'ready') {
    const btn = el('button', 'primary', '재시작 후 설치')
    btn.onclick = () => void api.installUpdate()
    box.append(btn)
  } else if (u.state === 'manual') {
    const btn = el('button', 'primary', '다운로드')
    btn.onclick = () => void api.openDownload()
    box.append(btn)
  }
}
