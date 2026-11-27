// 자동 업데이트 정책. Electron 없이 테스트할 수 있도록 분리.

export const RELEASES_URL = 'https://github.com/yeonhee7935/sge-tally/releases/latest'

// Windows: 서명과 무관하게 자동 설치
// macOS: Developer ID 서명된 앱만 자동 설치, 나머지는 다운로드 안내
export function canAutoInstall(platform: NodeJS.Platform, developerIdSigned: boolean): boolean {
  if (platform === 'win32') return true
  if (platform === 'darwin') return developerIdSigned
  return false
}

// codesign -dv 출력에서 Developer ID 서명 여부 판단
export function isDeveloperIdAuthority(codesignOutput: string): boolean {
  return /^Authority=Developer ID Application:/m.test(codesignOutput)
}
