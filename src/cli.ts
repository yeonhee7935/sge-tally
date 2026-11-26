// 터미널에서 실행하는 버전 (데스크톱 앱 없이 테스트할 때)
//   npm run cli -- --atem 192.168.10.240
//   npm run demo
// 입장 요청이 오면 번호를 붙여 알리고, "a 번호" / "r 번호"로 수락·거절한다.

import path from 'node:path'
import readline from 'node:readline'
import { Session } from './core/session'
import { AtemSource } from './core/switcher/atem'
import { DemoSource } from './core/switcher/demo'
import { SwitcherError, type SwitcherSource } from './core/switcher/source'
import { QuickTunnel } from './core/tunnel/quick-tunnel'

const OUT_DIR = __dirname

function parseArgs(argv: string[]): SwitcherSource | null {
  const ipIdx = argv.indexOf('--atem')
  const ip = ipIdx === -1 ? null : argv[ipIdx + 1]
  if (argv.includes('--demo')) return new DemoSource()
  if (ip) return new AtemSource(ip)
  return null
}

async function main() {
  const source = parseArgs(process.argv.slice(2))
  if (!source) {
    console.log('npm run cli -- --atem <ATEM IP>  또는  npm run demo')
    process.exit(1)
  }

  const session = new Session(source, {
    receiverDir: path.join(OUT_DIR, 'receiver'),
    tunnel: (port) => new QuickTunnel({ port, binDir: path.join(OUT_DIR, '..', 'bin') }),
  })
  session.on('log', (m) => console.log(m))

  try {
    await session.start()
  } catch (e) {
    console.error(
      e instanceof SwitcherError && e.code === 'ATEM_TIMEOUT' ? 'ATEM에 연결하지 못했어요. LAN과 IP를 확인하세요.' : e,
    )
    process.exit(1)
  }
  console.log(source.info.mode === 'demo' ? '데모 모드 시작' : `ATEM 연결됨 (${source.info.ip})`)

  // 터널 상태가 바뀔 때만 알린다
  let lastTunnel = ''
  const pendingNo = new Map<string, number>() // 폰 id -> 번호
  let nextNo = 1
  session.on('status', (st) => {
    const t = `${st.tunnel.state}:${st.tunnel.error}`
    if (t !== lastTunnel) {
      lastTunnel = t
      if (st.tunnel.state === 'open') console.log(`폰 접속 주소: ${st.link}`)
      else if (st.tunnel.state === 'error') console.log(`터널 문제: ${st.tunnel.error}`)
    }

    const pending = st.receivers.filter((p) => p.state === 'pending')
    for (const p of pending) {
      if (pendingNo.has(p.id)) continue
      pendingNo.set(p.id, nextNo)
      console.log(`입장 요청 #${nextNo} ${p.name}  → 수락: a ${nextNo}, 거절: r ${nextNo}`)
      nextNo++
    }
    const live = new Set(pending.map((p) => p.id))
    for (const id of pendingNo.keys()) if (!live.has(id)) pendingNo.delete(id)
  })

  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const m = line.trim().match(/^([ar])\s+(\d+)$/)
    if (!m) return
    const id = [...pendingNo].find(([, no]) => no === Number(m[2]))?.[0]
    if (!id) return console.log('그 번호의 요청이 없어요.')
    if (m[1] === 'a') session.approve(id)
    else session.reject(id)
  })

  const quit = async () => {
    await session.stop()
    process.exit(0)
  }
  process.on('SIGINT', () => void quit())
  process.on('SIGTERM', () => void quit())
}

void main()
