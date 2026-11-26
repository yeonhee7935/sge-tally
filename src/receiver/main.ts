// 카메라맨 폰 화면: 이름 입력 → 수락 대기 → 카메라 선택 → 탈리.

import {
  SLOW_MS,
  cleanName,
  type AccessStatus,
  type InputId,
  type ServerMessage,
  type StateMessage,
} from '../shared/protocol'
import { ReceiverSocket } from './socket'

type Screen = 'start' | 'waiting' | 'picker' | 'tally'
type TallyLook = 'program' | 'preview' | 'idle' | 'offline' | 'ended'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

// ---- 저장해 두는 값: 같은 폰이 다시 접속해도 서버가 알아볼 수 있게 ----
const store = {
  receiverId(): string {
    let id = localStorage.getItem('tally-id')
    if (!id) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36)
      localStorage.setItem('tally-id', id)
    }
    return id
  },
  camera: (): InputId | null => Number(localStorage.getItem('tally-camera')) || null,
  setCamera: (c: InputId) => localStorage.setItem('tally-camera', String(c)),
  name: () => localStorage.getItem('tally-name') ?? '',
  setName: (n: string) => localStorage.setItem('tally-name', n),
}

// ---- 화면 상태 ----
const receiverId = store.receiverId()
let camera = store.camera()
let myName = store.name()

let screen: Screen = 'start'
let access: AccessStatus | null = null // 서버가 알려 준 입장 상태 (null: 아직 모름)
let wantJoin = false // 수락 대기 중. 다시 연결되면 요청을 다시 보낸다
let rejected = false
let state: StateMessage | null = null
let socketOpen = false
let everOpen = false
let ended = false
let badKey = false
let rtt: number | null = null
let lastLook: TallyLook | null = null

const socket = new ReceiverSocket(new URLSearchParams(location.search).get('key') ?? '', {
  open() {
    socketOpen = true
    everOpen = true
    access = null
    socket.send({ type: 'hello', id: receiverId, camera })
    render()
  },
  message: onMessage,
  close(reason) {
    socketOpen = false
    access = null
    if (reason === 'bad-key') badKey = true
    if (reason === 'ended') ended = true
    render()
  },
  rtt(ms) {
    rtt = ms
    render()
  },
})

function onMessage(msg: ServerMessage) {
  switch (msg.type) {
    case 'access':
      return onAccess(msg.status, msg.name)
    case 'state':
      state = msg
      return render()
    case 'ended':
      ended = true
      return render()
  }
}

function onAccess(status: AccessStatus, name?: string) {
  access = status
  if (status === 'approved') {
    wantJoin = false
    if (name) myName = name
    if (screen === 'start' || screen === 'waiting') {
      void keepAwake()
      return show(camera ? 'tally' : 'picker')
    }
  } else if (status === 'none') {
    // 대기 중에 연결이 끊겼다 붙으면 서버는 요청을 잊었으니 다시 보낸다
    if (wantJoin) return socket.send({ type: 'join', name: myName, camera })
    if (screen === 'picker' || screen === 'tally') return show('start')
  } else if (status === 'rejected') {
    wantJoin = false
    rejected = true
    return show('start')
  }
  render()
}

// ---- 그리기 ----

function show(name: Screen) {
  screen = name
  for (const s of ['start', 'waiting', 'picker', 'tally'] as const) $(s).hidden = s !== name
  render()
}

function render() {
  if (screen === 'waiting' && (ended || badKey)) {
    wantJoin = false
    return show('start')
  }
  if (screen === 'start') return renderStart()
  if (screen === 'waiting') return renderWaiting()
  if (screen === 'picker') return renderPicker()
  renderTally()
}

function renderStart() {
  // 연결 여부와 상관없이 요청할 수 있다. 아직 연결 전이면 연결되는 대로 요청을 보낸다
  $<HTMLInputElement>('name').disabled = ended || badKey
  $<HTMLButtonElement>('join-btn').disabled = ended || badKey || !cleanName($<HTMLInputElement>('name').value)
  $('start-status').textContent = badKey
    ? '접속 키가 맞지 않아요. QR을 다시 찍어 주세요.'
    : ended
      ? '방송이 종료되었습니다.'
      : rejected
        ? '입장이 거절되었어요. 다시 요청할 수 있어요.'
        : ''
}

function renderWaiting() {
  $('waiting-name').textContent = myName
  // 처음 연결 중일 때는 따로 알리지 않는다 (대기 표시로 충분). 붙었다가 끊긴 경우만 알린다
  $('waiting-status').textContent = !socketOpen && everOpen ? '연결 끊김, 다시 연결 중' : ''
}

function renderPicker() {
  const list = $('list')
  list.replaceChildren()
  const inputs = state?.inputs ?? []
  if (!inputs.length) {
    const p = document.createElement('p')
    p.textContent = '스위처 입력 목록을 기다리는 중...'
    p.style.opacity = '.6'
    list.append(p)
  }
  for (const i of inputs) {
    const b = document.createElement('button')
    if (i.id === camera) b.className = 'on'
    const num = document.createElement('span')
    num.className = 'num'
    num.textContent = String(i.id)
    b.append(num)
    // 내 폰은 빼고 센다
    const others = (state?.viewers[i.id] ?? 0) - (i.id === camera ? 1 : 0)
    if (others > 0) {
      const vw = document.createElement('span')
      vw.className = 'vw'
      vw.textContent = `${others}대 보는 중`
      b.append(vw)
    }
    b.onclick = () => {
      camera = i.id
      store.setCamera(i.id)
      socket.send({ type: 'camera', camera })
      show('tally')
    }
    list.append(b)
  }
  $('picker-close').hidden = camera == null
}

function tallyLook(): [TallyLook, string] {
  if (badKey) return ['offline', '접속 키가 맞지 않아요.\nQR을 다시 찍어 주세요.']
  if (ended) return ['ended', '방송이 종료되었습니다.']
  if (!socketOpen) return ['offline', '연결 끊김, 다시 연결 중']
  if (!state?.switcher) return ['offline', '스위처 연결 끊김, 다시 연결 중']
  if (camera != null && state.program.includes(camera)) return ['program', 'ON AIR']
  if (camera != null && state.preview.includes(camera)) return ['preview', 'PREVIEW']
  return ['idle', 'STANDBY']
}

function renderTally() {
  $('me').textContent = myName
  $('label').textContent = camera != null ? String(camera) : '–'

  const [look, text] = tallyLook()
  $('tally').className = `screen ${look}`
  $('status').textContent = text
  $('status').style.whiteSpace = 'pre-line'
  $('change').hidden = ended || badKey

  const showRtt = socketOpen && rtt != null && !ended
  $('meta').textContent = showRtt ? `지연 ${rtt}ms` : ''
  $('meta').className = showRtt && rtt! > SLOW_MS ? 'slow' : ''

  // 지금 PGM·PVW 카메라 (연결이 정상일 때만)
  const now = $('now')
  now.replaceChildren()
  if (state && (look === 'program' || look === 'preview' || look === 'idle')) {
    const { program, preview } = state
    const chip = (cls: string, label: string, ids: InputId[]) => {
      if (!ids.length) return
      const e = document.createElement('span')
      e.className = cls
      e.textContent = `${label} ${ids.join(', ')}`
      now.append(e)
    }
    chip('pgm', 'PGM', program)
    chip(
      'pvw',
      'PVW',
      preview.filter((id) => !program.includes(id)),
    )
  }

  // 송출이 시작되는 순간 진동 (안드로이드)
  if (look === 'program' && lastLook !== 'program' && navigator.vibrate) navigator.vibrate(200)
  lastLook = look
}

// ---- 조작 ----

const nameInput = $<HTMLInputElement>('name')
nameInput.value = myName
nameInput.addEventListener('input', () => render())

$('join-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const name = cleanName(nameInput.value)
  if (!name || $<HTMLButtonElement>('join-btn').disabled) return
  myName = name
  store.setName(name)
  nameInput.blur()
  rejected = false
  wantJoin = true
  void keepAwake() // 버튼을 누른 순간이어야 화면 꺼짐 방지가 잘 켜진다
  socket.send({ type: 'join', name, camera })
  show('waiting')
})

$('cancel-btn').onclick = () => {
  wantJoin = false
  socket.send({ type: 'cancel' })
  show('start')
}
$('change').onclick = () => show('picker')
$('picker-close').onclick = () => show('tally')

// ---- 화면 꺼짐 방지 ----

async function keepAwake() {
  try {
    await navigator.wakeLock?.request('screen')
  } catch {
    // 사용자 동작 없이 요청해서 거절된 경우, 다음 터치 때 다시 시도한다
    document.addEventListener('pointerdown', () => void keepAwake(), { once: true })
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && screen !== 'start') void keepAwake()
})

socket.connect()
render()
