// 앱 설정 (마지막 ATEM IP 등). 사용자 데이터 폴더의 settings.json에 둔다.

import fs from 'node:fs'
import path from 'node:path'
import type { Settings } from '../shared/api'

export class SettingsStore {
  constructor(private readonly file: string) {}

  load(): Settings {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8')) as Settings
    } catch {
      return {}
    }
  }

  save(patch: Partial<Settings>) {
    const next = { ...this.load(), ...patch }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2))
  }
}
