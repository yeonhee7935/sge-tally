// cloudflared 공식 릴리스에서 실행 파일을 받아 bin/<os>-<arch>/ 에 둔다.
// 설치 파일을 만들 때 운영체제에 맞는 폴더가 앱 안에 들어간다.
//   node scripts/fetch-cloudflared.js          지금 컴퓨터용만
//   node scripts/fetch-cloudflared.js --all    맥(arm64, x64) + 윈도우(x64)

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const BASE = 'https://github.com/cloudflare/cloudflared/releases/latest/download'
const TARGETS = {
  'darwin-arm64': { file: 'cloudflared-darwin-arm64.tgz', out: 'cloudflared' },
  'darwin-x64': { file: 'cloudflared-darwin-amd64.tgz', out: 'cloudflared' },
  'win32-x64': { file: 'cloudflared-windows-amd64.exe', out: 'cloudflared.exe' },
}

async function fetchTarget(name) {
  const t = TARGETS[name]
  if (!t) throw new Error(`지원하지 않는 환경: ${name}`)
  const dir = path.join(__dirname, '..', 'bin', name)
  const out = path.join(dir, t.out)
  fs.mkdirSync(dir, { recursive: true })
  console.log(`[${name}] 받는 중: ${t.file}`)
  const res = await fetch(`${BASE}/${t.file}`)
  if (!res.ok) throw new Error(`다운로드 실패 (${name}): ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (t.file.endsWith('.tgz')) {
    const tgz = path.join(dir, 'download.tgz')
    fs.writeFileSync(tgz, data)
    execFileSync('tar', ['-xzf', tgz, '-C', dir])
    fs.rmSync(tgz)
  } else {
    fs.writeFileSync(out, data)
  }
  fs.chmodSync(out, 0o755)
}

;(async () => {
  const names = process.argv.includes('--all') ? Object.keys(TARGETS) : [`${process.platform}-${process.arch}`]
  for (const n of names) await fetchTarget(n)
  console.log('완료')
})().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
