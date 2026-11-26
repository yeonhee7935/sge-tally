// ATEM 스위처: atem-connection으로 붙어서 ME 0의 PGM·Preview와 외부 입력 목록을 읽는다.

import { EventEmitter } from 'node:events'
import { Atem, Enums } from 'atem-connection'
import { EMPTY_TALLY, type TallyState } from '../../shared/protocol'
import type { SwitcherInfo } from '../../shared/status'
import { SwitcherError, type SwitcherEvents, type SwitcherSnapshot, type SwitcherSource } from './source'

const CONNECT_TIMEOUT_MS = 6000
const ME = 0

export class AtemSource extends EventEmitter<SwitcherEvents> implements SwitcherSource {
  private atem: Atem | null = null
  private connected = false
  private tally: TallyState = EMPTY_TALLY

  constructor(private readonly ip: string) {
    super()
  }

  get info(): SwitcherInfo {
    return { mode: 'atem', ip: this.ip, connected: this.connected }
  }

  snapshot(): SwitcherSnapshot {
    return { connected: this.connected, tally: this.tally }
  }

  async start(): Promise<void> {
    const atem = new Atem({ disableMultithreaded: true })
    this.atem = atem

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        atem.removeAllListeners()
        atem.destroy().catch(() => {})
        this.atem = null
        reject(new SwitcherError('ATEM_TIMEOUT'))
      }, CONNECT_TIMEOUT_MS)

      atem.once('connected', () => {
        clearTimeout(timer)
        resolve()
      })
      atem.connect(this.ip).catch((e: unknown) => {
        clearTimeout(timer)
        this.atem = null
        reject(new SwitcherError('FAILED', String((e as Error)?.message ?? e)))
      })
    })

    this.connected = true
    this.read()

    atem.on('connected', () => {
      this.connected = true
      this.read()
    })
    atem.on('disconnected', () => {
      this.connected = false
      this.read()
    })
    atem.on('stateChanged', () => this.read())
    atem.on('error', (e) => this.emit('log', `ATEM 오류: ${e}`))
  }

  async stop(): Promise<void> {
    const atem = this.atem
    this.atem = null
    if (!atem) return
    atem.removeAllListeners()
    await atem.destroy().catch(() => {})
  }

  private read() {
    const atem = this.atem
    if (!atem) return
    const inputs = Object.values(atem.state?.inputs ?? {})
      .filter((i) => i && i.internalPortType === Enums.InternalPortType.External) // 외부 입력(카메라)만
      .map((i) => ({ id: i!.inputId, name: i!.longName || i!.shortName || `입력 ${i!.inputId}` }))
      .sort((a, b) => a.id - b.id)
    this.tally = {
      program: this.connected ? atem.listVisibleInputs('program', ME) : [],
      preview: this.connected ? atem.listVisibleInputs('preview', ME) : [],
      inputs,
    }
    this.emit('update', this.snapshot())
  }
}
