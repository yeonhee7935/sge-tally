// 릴리스: 버전 올리기 → 푸시 → macOS·Windows 빌드 → GitHub Releases 업로드 → 공개
//
//   npm run release              patch (1.0.0 → 1.0.1)
//   npm run release -- minor     1.0.0 → 1.1.0
//   npm run release -- major     1.0.0 → 2.0.0
//   npm run release -- --no-bump 현재 버전 그대로 배포, 실패 후 재시도
//   npm run release -- --dry-run 버전·푸시·업로드 없이 dist/에 빌드만
//
// macOS 서명·공증: 키체인에 Developer ID Application 인증서와
// notarytool 프로필(sge-tally)이 있으면 자동 적용. 없으면 서명 없이 빌드하고,
// 이 경우 macOS 사용자는 자동 설치 대신 다운로드 안내를 받는다.

import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const NOTARY_PROFILE = 'sge-tally'
const LEVELS = ['patch', 'minor', 'major']

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const noBump = args.includes('--no-bump') || dryRun
const level = args.find((a) => LEVELS.includes(a)) ?? 'patch'

const sh = (cmd, cmdArgs, opts = {}) =>
  execFileSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim()
const run = (cmd, cmdArgs, env) => {
  const res = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })
  if (res.status !== 0) fail(`${cmd} ${cmdArgs.join(' ')} 실패`)
}
const step = (msg) => console.log(`\n▶ ${msg}`)
function fail(msg) {
  console.error(`\n✖ ${msg}`)
  process.exit(1)
}

// ---- 1. 사전 확인 ----

step('사전 확인')
if (!dryRun) {
  if (sh('git', ['status', '--porcelain'])) fail('커밋하지 않은 변경이 있음')
  if (sh('git', ['branch', '--show-current']) !== 'main') fail('main 브랜치에서 실행')
  try {
    sh('git', ['remote', 'get-url', 'origin'])
  } catch {
    fail('origin 원격 저장소 없음')
  }
}
let ghToken = ''
if (!dryRun) {
  try {
    ghToken = sh('gh', ['auth', 'token'])
  } catch {
    fail('GitHub CLI 로그인 필요: gh auth login')
  }
}

const mac = detectMacSigning()
console.log(
  mac.signed
    ? `macOS 서명: ${mac.identity}, 공증 프로필 ${NOTARY_PROFILE}`
    : 'macOS 서명: 인증서 없음. 서명 없이 빌드, macOS는 다운로드 안내로 업데이트',
)

run('npm', ['run', 'check'])

// ---- 2. 버전 ----

if (!noBump) {
  step(`버전 올리기: ${level}`)
  run('npm', ['version', level, '-m', 'release: v%s'])
  run('git', ['push', 'origin', 'HEAD', '--follow-tags'])
}
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
const tag = `v${version}`

// 현재 버전 그대로 배포: 태그가 없으면 현재 커밋에 만들고 푸시
if (noBump && !dryRun) {
  const hasTag = spawnSync('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { cwd: root }).status === 0
  if (!hasTag) {
    step(`태그 생성: ${tag}`)
    run('git', ['tag', '-a', tag, '-m', `release: ${tag}`])
  }
  run('git', ['push', 'origin', 'HEAD', tag])
}

// ---- 3. 빌드·업로드 ----

step(`빌드 ${tag}`)
run('node', ['scripts/fetch-cloudflared.js', '--all'])
run('npm', ['run', 'build'])

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const macConfig = mac.signed
  ? {
      ...pkg.build.mac,
      identity: mac.identity,
      hardenedRuntime: true,
      entitlements: 'build/entitlements.mac.plist',
      entitlementsInherit: 'build/entitlements.mac.plist',
    }
  : { ...pkg.build.mac, notarize: false }

// package.json의 build 설정에 서명 설정만 덮어쓴 임시 설정 파일
const configFile = path.join(os.tmpdir(), `sge-tally-release-${process.pid}.json`)
fs.writeFileSync(configFile, JSON.stringify({ ...pkg.build, mac: macConfig }))

const env = { GH_TOKEN: ghToken }
if (mac.signed) env.APPLE_KEYCHAIN_PROFILE = NOTARY_PROFILE
const built = spawnSync(
  'npx',
  ['electron-builder', '--config', configFile, '--mac', '--win', '--publish', dryRun ? 'never' : 'always'],
  { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } },
)
fs.rmSync(configFile, { force: true })
if (built.status !== 0) fail('빌드 실패. 수정 후 npm run release -- --no-bump 로 다시 실행')

if (dryRun) {
  console.log(`\n✔ 빌드 완료: dist/ (${tag}, 업로드 안 함)`)
  process.exit(0)
}

// ---- 4. 공개 ----

step('릴리스 공개')
run('gh', ['release', 'edit', tag, '--draft=false', '--latest'])
console.log(`\n✔ ${tag} 배포 완료: ${sh('gh', ['release', 'view', tag, '--json', 'url', '-q', '.url'])}`)

// ---- 도우미 ----

function detectMacSigning() {
  if (process.platform !== 'darwin') fail('macOS에서 실행')
  const ids = sh('security', ['find-identity', '-v', '-p', 'codesigning'])
  const match = ids.match(/"Developer ID Application: (.+?)"/)
  if (!match) return { signed: false }
  // 공증 프로필이 없으면 서명만 된 앱은 macOS에서 차단되므로 중단
  const profile = spawnSync('xcrun', ['notarytool', 'history', '--keychain-profile', NOTARY_PROFILE], {
    stdio: 'ignore',
  })
  if (profile.status !== 0) {
    fail(
      `공증 프로필 ${NOTARY_PROFILE} 없음. 다음 명령으로 저장:\n` +
        `  xcrun notarytool store-credentials ${NOTARY_PROFILE} --apple-id <이메일> --team-id <팀ID>`,
    )
  }
  // electron-builder는 접두어 없는 인증서 이름을 받는다
  return { signed: true, identity: match[1] }
}
