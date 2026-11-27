import { describe, expect, it } from 'vitest'
import { canAutoInstall, isDeveloperIdAuthority } from '../src/app/update-policy'

describe('canAutoInstall', () => {
  it('Windows는 서명과 무관하게 자동 설치', () => {
    expect(canAutoInstall('win32', false)).toBe(true)
  })

  it('macOS는 Developer ID 서명 시에만 자동 설치', () => {
    expect(canAutoInstall('darwin', true)).toBe(true)
    expect(canAutoInstall('darwin', false)).toBe(false)
  })

  it('그 밖의 플랫폼은 다운로드 안내', () => {
    expect(canAutoInstall('linux', true)).toBe(false)
  })
})

describe('isDeveloperIdAuthority', () => {
  it('Developer ID 서명 인식', () => {
    const out =
      'Executable=/x\nAuthority=Developer ID Application: Example Dev (ABCDE12345)\nAuthority=Developer ID Certification Authority'
    expect(isDeveloperIdAuthority(out)).toBe(true)
  })

  it('ad-hoc, 개발용 서명은 제외', () => {
    expect(isDeveloperIdAuthority('Signature=adhoc')).toBe(false)
    expect(isDeveloperIdAuthority('Authority=Apple Development: Example Dev (ABCDE12345)')).toBe(false)
  })
})
