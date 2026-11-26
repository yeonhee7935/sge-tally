# SGETally

ATEM 스위처의 PGM(빨강)·Preview(초록) 상태를 카메라맨 폰 브라우저에 띄우는 맥 앱.
폰은 LTE로 접속하고, 노트북과 같은 네트워크에 있을 필요가 없다. (Cloudflare 임시 터널 사용)

## 개발

TypeScript로 작성하고 esbuild로 `out/`에 빌드한다. 아래 실행 명령은 빌드를 먼저 한다.

```bash
npm install        # cloudflared 실행 파일도 bin/에 같이 받는다
npm run app        # 데스크톱 앱 실행
npm run demo       # 터미널 버전, ATEM 없이 데모
npm run cli -- --atem 192.168.10.240   # 터미널 버전, ATEM 연결

npm run check      # 타입 검사 + 테스트 (설치 파일을 만들기 전에 자동으로 돈다)
npm test           # 테스트만
npm run watch      # 고칠 때마다 다시 빌드
npm run smoke      # 화면 점검: 연결 화면부터 폰 화면까지 캡처해 dist/smoke/에 저장
```

## 설치 파일 만들기

```bash
npm run dist:mac   # dist/SGE-Tally-<버전>-mac-arm64.dmg, mac-x64.dmg
npm run dist:win   # dist/SGE-Tally-<버전>-win-x64.exe
```

운영체제별로 맞는 cloudflared가 설치 파일 안에 들어간다. 맥에서 두 가지 모두 만들 수 있다.
코드 서명은 하지 않았다. 다른 맥으로 옮긴 경우 처음 열 때 시스템 설정 → 개인정보 보호 및 보안 → "그래도 열기"를 눌러야 하고, 윈도우는 "추가 정보 → 실행"을 눌러야 한다.
앱 이름(SGE Tally)은 영문이어야 한다. 한글 이름이면 맥에서 실행 직후 꺼진다. 설치 파일 이름은 SGE-Tally로 하이픈을 쓴다.

## 구조

의존 방향은 한쪽이다: `app/`·`cli.ts` → `core/` → `shared/`. `core/`는 Electron을 모르고, `phone/`·`app/renderer/`는 `shared/`의 타입만 쓴다.

| 위치                             | 역할                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/shared/protocol.ts`         | 폰 ↔ 서버 메시지 정의와 검사. 서버와 폰 페이지가 함께 쓴다                                     |
| `src/shared/status.ts`, `api.ts` | 앱 화면에 보내는 상태, preload가 여는 API·IPC 채널                                             |
| `src/core/switcher/`             | 스위처 공통 인터페이스(`source.ts`)와 ATEM·데모 구현. 새 스위처(OBS 등)는 여기에 파일을 더한다 |
| `src/core/tunnel/`               | 터널 공통 인터페이스(`provider.ts`)와 임시 터널(cloudflared) 구현                              |
| `src/core/phone-room.ts`         | 폰 목록, 입장 요청·수락·거절, 끊김, 탈리 전달. 네트워크를 몰라서 단독으로 테스트한다           |
| `src/core/phone-server.ts`       | 폰 페이지와 WebSocket을 여는 웹 서버 (127.0.0.1에서만)                                         |
| `src/core/session.ts`            | 방송 한 번 = 스위처 + 폰 관리 + 웹 서버 + 터널                                                 |
| `src/app/`                       | 데스크톱 앱 main 프로세스, preload, 설정, 화면(`renderer/`)                                    |
| `src/phone/`                     | 카메라맨 폰 화면                                                                               |
| `src/cli.ts`                     | 터미널에서 쓰는 버전                                                                           |
| `test/`                          | Vitest 테스트                                                                                  |
| `scripts/`                       | 빌드, cloudflared 받기, 화면 점검                                                              |

## 입장 수락

카메라맨은 QR로 들어와 이름을 적고 입장을 요청한다. 스위처가 앱의 "접속 기기" 목록에서 [수락]해야 탈리를 받는다.
수락 전에는 카메라 목록이나 PGM·Preview 상태를 폰에 보내지 않는다.
한 번 수락된 폰은 같은 방송 안에서 다시 접속하면 바로 들어온다. 방송을 새로 시작하면 다시 수락해야 한다.
터미널 버전(`npm run demo`, `npm run cli`)에서는 `a 번호`로 수락, `r 번호`로 거절한다.

## 폰 화면 색

| 색   | 의미                    |
| ---- | ----------------------- |
| 빨강 | 송출 중 (ON AIR)        |
| 초록 | 대기 (PREVIEW)          |
| 검정 | 사용 안 함              |
| 회색 | 서버나 스위처 연결 끊김 |
