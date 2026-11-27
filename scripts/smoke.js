// 개발용 점검: 앱을 띄워 연결 화면 → 데모 시작 → 가짜 폰 접속 → 방송 화면을 캡처하고 종료한다.
//   npm run smoke   (결과: dist/smoke/, 다른 곳에 두려면 TALLY_SMOKE_DIR=/some/dir)
const path = require('path')
const fs = require('fs')
const { app, BrowserWindow } = require('electron')
const WebSocket = require('ws')

const out = process.env.TALLY_SMOKE_DIR || path.join(__dirname, '..', 'dist', 'smoke')
fs.mkdirSync(out, { recursive: true })

const { forSmoke } = require('../out/main.js')

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = async (win, name) => {
  const img = await win.webContents.capturePage()
  fs.writeFileSync(path.join(out, `${name}.png`), img.toPNG())
  console.log('saved', name)
}
const js = (win, code) => win.webContents.executeJavaScript(code)

app.whenReady().then(async () => {
  await wait(1500)
  const win = BrowserWindow.getAllWindows()[0]
  // 다른 창에 가려지면 macOS가 그리기를 멈춰 캡처가 이전 화면으로 남는다
  win.webContents.setBackgroundThrottling(false)
  await shot(win, '1-connect')

  // 업데이트 안내 (main에서 보내는 상태를 흉내)
  for (const [name, status] of [
    ['1b-update-downloading', { state: 'downloading', version: '1.0.1', percent: 40 }],
    ['1c-update-ready', { state: 'ready', version: '1.0.1' }],
    ['1d-update-manual', { state: 'manual', version: '1.0.1' }],
  ]) {
    win.webContents.send('update', status)
    await wait(200)
    await shot(win, name)
  }
  win.webContents.send('update', { state: 'none' })

  // 연결 실패 화면 (응답 없는 IP)
  await js(win, `document.getElementById('ip').value='10.255.255.1'; document.getElementById('connect-btn').click()`)
  await wait(500)
  await shot(win, '2-connecting')
  await wait(7000)
  await shot(win, '3-connect-error')

  // 데모 시작
  await js(win, `document.getElementById('demo-btn').click()`)
  for (let i = 0; i < 40; i++) {
    await wait(1000)
    if (await js(win, `!document.getElementById('copy-btn').disabled`)) break
  }
  await shot(win, '4-live-empty')

  // 가짜 폰 3대 (로컬로 직접): a·b는 수락, c는 수락 대기로 둔다
  const link = await js(win, `document.getElementById('link').textContent`)
  const key = new URL(link).searchParams.get('key')
  const session = forSmoke.currentSession()
  const local = session.server.port
  const fakes = []
  for (const [id, name, camera, rtt] of [
    ['a', '김철수', 1, 42],
    ['b', '이영희', 3, 640],
    ['c', '박민수', null, 30],
  ]) {
    const ws = new WebSocket(`ws://127.0.0.1:${local}/?key=${key}`)
    fakes.push(ws)
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'hello', id, camera }))
      ws.send(JSON.stringify({ type: 'join', name, camera }))
      setTimeout(() => {
        if (id !== 'c') session.approve(id)
        ws.send(JSON.stringify({ type: 'ping', t: Date.now(), rtt }))
      }, 300)
    })
    // 끊김 판정에 걸리지 않게 계속 ping을 보낸다
    const t = setInterval(
      () => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ type: 'ping', t: Date.now(), rtt })),
      2000,
    )
    ws.on('close', () => clearInterval(t))
  }
  await wait(2500)
  await shot(win, '5-live-receivers')

  // 폰 화면 (아이폰 크기 창)
  const receiver = new BrowserWindow({ width: 390, height: 760, show: false })
  await receiver.loadURL(`http://127.0.0.1:${local}/?key=${key}`)
  await wait(1000)
  await shot(receiver, '6-receiver-start')
  await js(
    receiver,
    `document.getElementById('name').value='정수아'; document.getElementById('name').dispatchEvent(new Event('input')); document.getElementById('join-btn').click()`,
  )
  await wait(500)
  await shot(receiver, '6b-receiver-waiting')
  await shot(win, '6c-live-pending')
  const pending = session.status().receivers.find((p) => p.name === '정수아')
  session.approve(pending.id)
  await wait(500)
  await shot(receiver, '7-receiver-picker')
  await js(receiver, `document.querySelector('#list button:nth-child(3)').click()`)
  for (const name of ['8-receiver-tally-a', '9-receiver-tally-b', '10-receiver-tally-c']) {
    await wait(3000)
    await shot(receiver, name)
  }
  await shot(win, '11-live-with-receiver')

  // 탈리 종료 (폰이 붙어 있으면 확인 창이 떠서 자동 점검이 멈추므로 서버를 직접 끈다)
  await forSmoke.stop()
  await wait(800)
  await shot(receiver, '12-receiver-ended')
  app.exit(0)
})
