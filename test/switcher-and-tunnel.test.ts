import { describe, expect, it } from 'vitest'
import { DemoSource } from '../src/core/switcher/demo'
import { parseTunnelUrl } from '../src/core/tunnel/quick-tunnel'

describe('DemoSource', () => {
  it('컷 할 때마다 PVW가 PGM으로 가고 PVW는 다음 카메라로 돈다', () => {
    const demo = new DemoSource()
    const seen: string[] = []
    demo.on('update', (s) => seen.push(`${s.tally.program}/${s.tally.preview}`))
    for (let i = 0; i < 4; i++) demo.cut()
    expect(seen).toEqual(['2/3', '3/4', '4/1', '1/2'])
  })
})

describe('parseTunnelUrl', () => {
  it('cloudflared 출력에서 임시 주소를 찾는다', () => {
    const out = `2026-11-26T08:00:00Z INF |  https://blond-from-worth-stays.trycloudflare.com  |`
    expect(parseTunnelUrl(out)).toBe('https://blond-from-worth-stays.trycloudflare.com')
  })

  it('주소가 없으면 null', () => {
    expect(parseTunnelUrl('INF Starting tunnel')).toBeNull()
  })
})
