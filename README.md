# SGE Tally

ATEM 탈리를 카메라맨 스마트폰 브라우저로 전송하는 데스크톱 앱. macOS·Windows 지원.

- QR 스캔만으로 접속
- Cloudflare Quick Tunnel 기반 외부망 접속
- 이름 기반 입장 요청, 스위처 승인 후 탈리 수신

## 개요

1. ATEM IP 입력 후 연결
2. 터널 URL과 세션 키를 담은 QR 표시
3. 입장 요청 → 승인 → 카메라 선택 → 탈리 수신

## 스크린샷

### 스위처

![연결 화면](docs/screenshots/app-connect.png)

![방송 화면](docs/screenshots/app-live.png)

### 카메라맨

| 입장 요청                                        | 승인 대기                                           | 카메라 선택                                          |
| ------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------- |
| ![입장 요청](docs/screenshots/receiver-join.png) | ![승인 대기](docs/screenshots/receiver-waiting.png) | ![카메라 선택](docs/screenshots/receiver-picker.png) |

| ON AIR                                         | PREVIEW                                           | STANDBY                                           |
| ---------------------------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| ![ON AIR](docs/screenshots/receiver-onair.png) | ![PREVIEW](docs/screenshots/receiver-preview.png) | ![STANDBY](docs/screenshots/receiver-standby.png) |

## 아키텍처

```mermaid
flowchart LR
    ATEM[ATEM 스위처]

    subgraph PC[스위처 노트북]
        UI[앱 화면]
        CORE[SGE Tally 코어<br/>세션 · 입장 승인]
        SRV[리시버 서버<br/>127.0.0.1]
        CF[cloudflared]
    end

    EDGE[Cloudflare<br/>trycloudflare.com]
    RX[리시버<br/>카메라맨 브라우저]

    ATEM <-->|ATEM 프로토콜 · LAN| CORE
    UI <-->|IPC| CORE
    CORE <--> SRV
    SRV <-->|HTTP · WebSocket| CF
    CF <-->|Quick Tunnel| EDGE
    EDGE <-->|HTTPS · WebSocket · LTE| RX
```

| 구간                 | 방식                         | 내용                                |
| -------------------- | ---------------------------- | ----------------------------------- |
| ATEM ↔ 코어          | atem-connection, LAN         | PGM·PVW, 입력 목록 수신             |
| 앱 화면 ↔ 코어       | Electron IPC                 | 상태 표시, 승인·거절, 세션 제어     |
| 리시버 서버 ↔ 리시버 | WebSocket, Quick Tunnel 경유 | 입장 요청, 탈리 전송, 지연시간 측정 |

- 리시버 서버는 loopback에만 바인딩, 외부 접근은 터널로 일원화
- 접속 URL에 세션 키 포함, 세션마다 새로 발급

### 입장 승인 시퀀스

```mermaid
sequenceDiagram
    participant P as 리시버
    participant S as 리시버 서버
    participant A as 스위처 앱

    P->>S: WebSocket 연결, 세션 키
    P->>S: hello
    S-->>P: access none
    P->>S: join name
    S-->>P: access pending
    S-->>A: 승인 요청 표시
    A->>S: 승인
    S-->>P: access approved, state
    loop 탈리 변경 시
        S-->>P: state
    end
    loop 2초 주기
        P->>S: ping
        S-->>P: pong
    end
```

- `state`는 승인된 클라이언트에만 전송
- 6초간 메시지가 없으면 연결 종료 처리
- Close code: `4001` 세션 키 불일치, `4002` 세션 종료

## 개발

```bash
npm install          # 의존성, cloudflared 바이너리
npm run app          # 데스크톱 앱
npm run demo         # CLI, 데모 소스
npm run cli -- --atem <IP>

npm run check        # 타입 검사, 테스트
npm run watch        # 증분 빌드
npm run smoke        # 화면 캡처 → dist/smoke/
npm run format       # Prettier
```

- 빌드: esbuild → `out/`
- 테스트: Vitest. 프로토콜, `receiver-room`, `receiver-server`, `session` 대상
- 실기기 연동과 UI: `npm run smoke`로 확인

## 배포

```bash
npm run release              # patch 버전 배포
npm run release -- minor     # minor, major 지정
npm run release -- --no-bump # 현재 버전 그대로 배포
npm run release -- --dry-run # dist/에 빌드만
```

- main 브랜치에서 실행. 버전 태그 푸시, macOS·Windows 빌드, GitHub Releases 공개까지 일괄 처리
- 앱은 시작 시 새 버전을 확인하고 연결 화면에서 설치
- macOS 서명·공증: 키체인의 Developer ID 인증서와 notarytool 프로필 `sge-tally` 사용

## 기여

이슈와 PR 환영. [CONTRIBUTING.md](CONTRIBUTING.md) 참고.

## 라이선스

[MIT](LICENSE)
