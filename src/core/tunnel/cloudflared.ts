// cloudflared 실행 파일 찾기, 지난번에 남은 프로세스 정리.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const IS_WIN = process.platform === 'win32'
export const BIN_NAME = IS_WIN ? 'cloudflared.exe' : 'cloudflared'

// 앱에 같이 넣은 파일 → 개발 중 bin/<os>-<arch>/ → PATH 순서로 찾는다.
// binDir: 개발 중 bin 폴더 위치 (빌드 결과물 기준으로 정해서 넘긴다)
export function findCloudflared(binDir: string): string {
  const candidates: string[] = []
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (resourcesPath) candidates.push(path.join(resourcesPath, 'bin', BIN_NAME))
  candidates.push(path.join(binDir, `${process.platform}-${process.arch}`, BIN_NAME))
  for (const c of candidates) if (fs.existsSync(c)) return c
  return BIN_NAME
}

// 그 PID가 아직 cloudflared인지 확인한다 (PID가 다른 프로그램에 재사용됐을 수 있어서)
function isCloudflared(pid: number): boolean {
  try {
    if (IS_WIN) {
      const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        windowsHide: true,
      })
      return out.toLowerCase().includes('"cloudflared.exe"')
    }
    const comm = execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' })
    return comm.trim().endsWith('cloudflared')
  } catch {
    return false
  }
}

// 지난번에 앱이 강제 종료돼서 남은 cloudflared를 정리한다
export function cleanupLeftover(pidFile: string | undefined): boolean {
  if (!pidFile || !fs.existsSync(pidFile)) return false
  const pid = Number(fs.readFileSync(pidFile, 'utf8'))
  fs.rmSync(pidFile, { force: true })
  if (pid && isCloudflared(pid)) {
    try {
      process.kill(pid) // 윈도우에서는 바로 종료, 맥에서는 SIGTERM
      return true
    } catch {}
  }
  return false
}
