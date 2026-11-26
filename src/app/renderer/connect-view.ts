// 연결 화면: ATEM IP 입력, 데모 모드 시작.

import { $, api } from './dom'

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
}
