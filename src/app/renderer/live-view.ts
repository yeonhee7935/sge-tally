// 방송 화면: 상단 상태 칩, 알림 띠, QR, 입력 상태, 접속 기기.

import type { AppStatus, ReceiverRow, TunnelError } from '../../shared/status'
import { $, api, el, EYE_ICON } from './dom'

const TUNNEL_ERRORS: Record<TunnelError, string> = {
  NO_BINARY: 'cloudflared를 찾을 수 없어요. 앱을 다시 설치해 주세요.',
  SPAWN_FAILED: '외부 접속을 열지 못했어요.',
  EXITED: '외부 접속이 끊겼어요. 다시 연결하면 링크가 바뀌어서 QR을 새로 찍어야 해요.',
  UNREACHABLE: '인터넷 연결을 확인하세요. 지금은 외부에서 접속할 수 없어요.',
}

let link: string | null = null

export function setupLiveView() {
  $('end-btn').addEventListener('click', () => void api.end())
  $('copy-btn').addEventListener('click', async () => {
    if (!link) return
    await api.copy(link)
    $('copied').hidden = false
    setTimeout(() => ($('copied').hidden = true), 1500)
  })
}

export function renderLive(s: AppStatus) {
  renderChips(s)
  renderBanners(s)
  renderQr(s)
  renderInputs(s)
  renderReceivers(s.receivers)
}

export function clearLive() {
  link = null
}

function chip(e: HTMLElement, cls: string, text: string) {
  e.className = `chip ${cls}`
  e.textContent = text
}

function renderChips(s: AppStatus) {
  // 데모 여부는 상태가 아니라 정보라 색 점 없이 표시한다
  if (s.switcher.mode === 'demo') chip($('chip-switcher'), 'plain', '데모 모드')
  else if (s.switcher.connected) chip($('chip-switcher'), 'ok', `ATEM 연결됨 · ${s.switcher.ip}`)
  else chip($('chip-switcher'), 'bad', 'ATEM 다시 연결 중')

  const t = s.tunnel
  if (t.state === 'open') chip($('chip-tunnel'), 'ok', '외부 접속 가능')
  else if (t.state === 'starting') chip($('chip-tunnel'), 'wait', '외부 접속 준비 중')
  else chip($('chip-tunnel'), 'bad', '외부 접속 안 됨')

  // 폰 수는 상태가 아니라 정보라 색 점 없이 표시한다
  const receivers = $('chip-receivers')
  receivers.className = 'chip plain'
  receivers.title = `접속 기기 ${s.onlineReceivers}대`
  receivers.innerHTML = EYE_ICON
  receivers.append(String(s.onlineReceivers))
}

function renderBanners(s: AppStatus) {
  const banners = $('banners')
  banners.replaceChildren()
  if (s.switcher.mode !== 'demo' && !s.switcher.connected) {
    banners.append(
      el('div', 'banner bad', 'ATEM 연결이 끊겼어요. 다시 연결하는 중이에요. 그동안 폰에는 회색으로 표시돼요.'),
    )
  }
  const t = s.tunnel
  if (t.state === 'error') {
    const b = el('div', 'banner bad', TUNNEL_ERRORS[t.error ?? 'SPAWN_FAILED'])
    if (t.error !== 'UNREACHABLE') {
      const btn = el('button', '', '다시 연결')
      btn.onclick = () => void api.retryTunnel()
      b.append(btn)
    }
    banners.append(b)
  }
}

function renderQr(s: AppStatus) {
  const t = s.tunnel
  link = t.state === 'open' ? s.link : null
  const qr = $('qr')
  if (link && s.qr) {
    if (qr.dataset.src !== s.qr) {
      const img = new Image()
      img.src = s.qr
      img.alt = '접속 QR'
      qr.replaceChildren(img)
      qr.dataset.src = s.qr
    }
  } else {
    qr.dataset.src = ''
    qr.replaceChildren(el('span', '', t.state === 'error' ? '외부 접속 안 됨' : '외부 접속 준비 중...'))
  }
  $('link').textContent = link ?? (t.state === 'error' ? '링크 없음' : '준비 중')
  $<HTMLButtonElement>('copy-btn').disabled = !link
}

function renderInputs(s: AppStatus) {
  const inputs = $('inputs')
  inputs.replaceChildren()
  if (!s.tally.inputs.length) inputs.append(el('p', 'empty', '입력 목록을 기다리는 중...'))
  for (const i of s.tally.inputs) {
    const pgm = s.tally.program.includes(i.id)
    const pvw = !pgm && s.tally.preview.includes(i.id)
    const box = el('div', `input ${pgm ? 'pgm' : pvw ? 'pvw' : ''}`)
    box.append(el('div', 'num', i.id))
    if (pgm || pvw) box.append(el('div', 'tag', pgm ? 'PGM' : 'PVW'))
    // 보고 있는 사람이 있을 때만 눈 아이콘 + 이름 (여러 명이면 "OOO 외 n")
    const names = s.viewers[i.id] ?? []
    if (names.length) {
      const watch = el('div', 'watch')
      watch.title = names.join(', ')
      watch.innerHTML = EYE_ICON
      watch.append(el('span', 'who', names[0]))
      if (names.length > 1) watch.append(el('span', 'more', `외 ${names.length - 1}`))
      box.append(watch)
    }
    inputs.append(box)
  }
}

// 접속 기기: 수락 전 요청이 맨 위, 그다음 수락된 폰 (순서는 서버가 정한다)
function renderReceivers(rows: ReceiverRow[]) {
  const receivers = $('receivers')
  receivers.replaceChildren()
  if (!rows.length) receivers.append(el('p', 'empty', '아직 접속한 기기가 없어요.'))
  for (const p of rows) receivers.append(receiverCard(p))
}

// 카드 한 장: 윗줄 이름(수락 전이면 수락·거절 버튼), 아랫줄 카메라 + 지연 시간
function receiverCard(p: ReceiverRow): HTMLElement {
  const card = el('div', `receiver ${p.state}`)
  const top = el('div', 'top')
  top.append(el('span', 'name', p.name))
  card.append(top)

  if (p.state === 'pending') {
    const actions = el('div', 'actions')
    const accept = el('button', 'accept', '수락')
    accept.onclick = () => void api.approve(p.id)
    const reject = el('button', 'reject', '거절')
    reject.onclick = () => void api.reject(p.id)
    actions.append(accept, reject)
    top.append(actions)
    return card
  }

  // 상태는 숫자 색으로만: 정상은 기본 글자색, 느림은 노랑, 끊김은 빨강 글자
  const bottom = el('div', 'bottom')
  bottom.append(el('span', 'cam', p.camera != null ? `카메라 ${p.camera}` : ''))
  bottom.append(el('span', `rtt ${p.state}`, p.state === 'lost' ? '끊김' : p.rtt != null ? `${p.rtt}ms` : ''))
  card.append(bottom)
  return card
}
