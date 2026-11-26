// 데스크톱 앱 화면: 방송 중이 아니면 연결 화면, 방송 중이면 방송 화면.

import type { AppStatus } from '../../shared/status'
import { setupConnectView } from './connect-view'
import { $, api } from './dom'
import { clearLive, renderLive, setupLiveView } from './live-view'

function render(s: AppStatus | null) {
  $('connect').hidden = !!s
  $('live').hidden = !s
  if (s) renderLive(s)
  else clearLive()
}

setupConnectView()
setupLiveView()
api.onStatus(render)
render(null)
