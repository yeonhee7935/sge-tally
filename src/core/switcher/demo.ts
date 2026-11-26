// ATEM 없이 시험할 때: 카메라 4대를 일정 간격으로 컷 전환한다.

import { EventEmitter } from 'node:events'
import type { TallyState } from '../../shared/protocol'
import type { SwitcherInfo } from '../../shared/status'
import type { SwitcherEvents, SwitcherSnapshot, SwitcherSource } from './source'

export class DemoSource extends EventEmitter<SwitcherEvents> implements SwitcherSource {
  private timer: NodeJS.Timeout | null = null
  private tally: TallyState
  private readonly inputs = [1, 2, 3, 4].map((id) => ({ id, name: `카메라 ${id}` }))

  constructor(private readonly intervalMs = 3000) {
    super()
    this.tally = { program: [1], preview: [2], inputs: this.inputs }
  }

  get info(): SwitcherInfo {
    return { mode: 'demo', ip: null, connected: true }
  }

  snapshot(): SwitcherSnapshot {
    return { connected: true, tally: this.tally }
  }

  async start(): Promise<void> {
    this.emit('update', this.snapshot())
    this.timer = setInterval(() => this.cut(), this.intervalMs)
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  // PVW가 PGM으로 가고, PVW는 다음 카메라로
  cut() {
    const program = this.tally.preview[0]
    const preview = (program % this.inputs.length) + 1
    this.tally = { program: [program], preview: [preview], inputs: this.inputs }
    this.emit('update', this.snapshot())
  }
}
