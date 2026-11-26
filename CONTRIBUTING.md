# 기여 가이드

## 이슈

- 버그 제보, 기능 제안 템플릿 사용
- 버그는 재현 절차, OS, 앱 버전, 스위처 모델 기재
- 보안 취약점은 공개 이슈 대신 저장소 관리자에게 직접 연락

## 개발 환경

```bash
npm install
npm run app
```

- Node 22 이상
- ATEM 없이 개발 시 데모 모드 사용: 앱의 데모 모드 버튼 또는 `npm run demo`

## PR

1. `main`에서 브랜치 생성
2. 변경 후 아래 항목 확인
3. PR 템플릿 작성 후 제출

### 제출 전 확인

```bash
npm run check          # 타입 검사, 테스트
npm run format:check   # 코드 스타일
```

- 로직 변경 시 `test/`에 테스트 추가
- UI 변경 시 `npm run smoke` 캡처를 PR에 첨부
- 한 PR에는 한 가지 주제

## 코드 구조

| 경로            | 역할                                        |
| --------------- | ------------------------------------------- |
| `src/shared/`   | 리시버 ↔ 서버 프로토콜, 상태 타입, IPC 정의 |
| `src/core/`     | 세션, 입장 승인, 리시버 서버, 스위처, 터널  |
| `src/app/`      | Electron main·preload, 앱 화면              |
| `src/receiver/` | 리시버 웹 클라이언트                        |
| `src/cli.ts`    | CLI                                         |
| `test/`         | Vitest                                      |

## 코드 규칙

- 의존 방향 유지: `app`·`cli` → `core` → `shared`
- `core`는 Electron 독립
- 포맷은 Prettier 설정을 따름. 저장 시 자동 정리 권장
