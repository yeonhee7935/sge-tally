# SGE Tally

A lightweight ATEM tally monitoring app for mobile browsers.

## Workflow

1. Enter the ATEM IP address and connect.
2. Get a tunnel URL.
3. Request access → Get approved → Select a camera → Receive tally updates.

## Screenshots

### Switcher

![Connection screen](docs/screenshots/app-connect.png)

![Live screen](docs/screenshots/app-live.png)

### Camera Operator

| Join Request | Waiting for Approval | Camera Selection |
| --- | --- | --- |
| ![Join request](docs/screenshots/receiver-join.png) | ![Waiting for approval](docs/screenshots/receiver-waiting.png) | ![Camera selection](docs/screenshots/receiver-picker.png) |

| ON AIR | PREVIEW | STANDBY |
| --- | --- | --- |
| ![ON AIR](docs/screenshots/receiver-onair.png) | ![PREVIEW](docs/screenshots/receiver-preview.png) | ![STANDBY](docs/screenshots/receiver-standby.png) |

## Architecture

```mermaid
flowchart LR
    ATEM[ATEM Switcher]

    subgraph PC[Switcher Laptop]
        UI[App UI]
        CORE[SGE Tally Core<br/>Sessions · Access Control]
        SRV[Receiver Server<br/>127.0.0.1]
        CF[cloudflared]
    end

    EDGE[Cloudflare<br/>trycloudflare.com]
    RX[Receiver<br/>Camera Operator's Browser]

    ATEM <-->|ATEM Protocol · LAN| CORE
    UI <-->|IPC| CORE
    CORE <--> SRV
    SRV <-->|HTTP · WebSocket| CF
    CF <-->|Quick Tunnel| EDGE
    EDGE <-->|HTTPS · WebSocket · LTE| RX
```

| Connection | Protocol | Description |
| --- | --- | --- |
| ATEM ↔ Core | atem-connection, LAN | Receives PGM/PVW states and input list |
| App UI ↔ Core | Electron IPC | Displays status, handles access requests, and controls sessions |
| Receiver Server ↔ Receiver | WebSocket via Quick Tunnel | Handles access requests, tally updates, and latency measurements |

- The receiver server binds to loopback only. All external access is routed through the tunnel.
- The access URL contains a session key, which is newly generated for each session.

### Access Approval Sequence

```mermaid
sequenceDiagram
    participant P as Receiver
    participant S as Receiver Server
    participant A as Switcher App

    P->>S: WebSocket connection with session key
    P->>S: hello
    S-->>P: access none
    P->>S: join name
    S-->>P: access pending
    S-->>A: Display access request
    A->>S: Approve
    S-->>P: access approved, state
    loop On tally changes
        S-->>P: state
    end
    loop Every 2 seconds
        P->>S: ping
        S-->>P: pong
    end
```

- `state` messages are sent only to approved clients.
- Connections are closed after 6 seconds of inactivity.
- WebSocket close codes:
  - `4001`: Session key mismatch
  - `4002`: Session ended

## Development

```bash
npm install          # Install dependencies and cloudflared binary
npm run app          # Launch desktop app
npm run demo         # Run CLI with demo source
npm run cli -- --atem <IP>

npm run check        # Type checking and tests
npm run watch        # Incremental build
npm run smoke        # Capture screenshots → dist/smoke/
npm run format      # Prettier
```

- Build: esbuild → `out/`
- Tests: Vitest, covering the protocol, `receiver-room`, `receiver-server`, and `session`
- Hardware integration and UI: verified with `npm run smoke`

## Release

```bash
npm run release              # Release a patch version
npm run release -- minor     # Specify minor or major
npm run release -- --no-bump # Release without changing the version
npm run release -- --dry-run # Build to dist/ only
```

- Run from the `main` branch. The release process handles version tagging, tag push, macOS and Windows builds, and publishing to GitHub Releases.
- The app checks for updates on startup. Updates can be installed from the connection screen.
- macOS signing and notarization: uses a Developer ID certificate from Keychain and the `sge-tally` notarytool profile.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
