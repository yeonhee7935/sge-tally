// src/ 의 TypeScript를 out/ 으로 빌드한다.
//   node scripts/build.mjs           한 번 빌드
//   node scripts/build.mjs --watch   고칠 때마다 다시 빌드
//
// out/
//   main.js preload.js cli.js   Node·Electron 쪽 (node_modules 패키지는 묶지 않는다)
//   renderer/                   데스크톱 앱 화면
//   receiver/                   카메라맨 폰 페이지

import { build, context } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'out')
const watch = process.argv.includes('--watch')

const node = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  packages: 'external', // atem-connection·ws 등은 node_modules에서 그대로 불러온다
  external: ['electron'],
  logLevel: 'info',
}
const browser = {
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['safari15', 'chrome100'],
  sourcemap: true,
  logLevel: 'info',
}

const configs = [
  { ...node, entryPoints: { main: 'src/app/main.ts', preload: 'src/app/preload.ts', cli: 'src/cli.ts' }, outdir: out },
  { ...browser, entryPoints: { renderer: 'src/app/renderer/main.ts' }, outdir: path.join(out, 'renderer') },
  { ...browser, entryPoints: { receiver: 'src/receiver/main.ts' }, outdir: path.join(out, 'receiver') },
]

// HTML·CSS는 그대로 복사한다
function copyStatic() {
  const files = [
    ['src/app/renderer/index.html', 'renderer/index.html'],
    ['src/app/renderer/style.css', 'renderer/style.css'],
    ['src/receiver/index.html', 'receiver/index.html'],
    ['build/icon.png', 'renderer/icon.png'], // 앱 아이콘 원본을 연결 화면 로고로도 쓴다
  ]
  for (const [from, to] of files) {
    fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true })
    fs.copyFileSync(path.join(root, from), path.join(out, to))
  }
}

fs.rmSync(out, { recursive: true, force: true })
copyStatic()

if (watch) {
  for (const c of configs) await (await context({ ...c, absWorkingDir: root })).watch()
  fs.watch(path.join(root, 'src'), { recursive: true }, (_e, file) => {
    if (file && /\.(html|css)$/.test(file)) copyStatic()
  })
  fs.watch(path.join(root, 'build'), () => copyStatic())
  console.log('watching...')
} else {
  await Promise.all(configs.map((c) => build({ ...c, absWorkingDir: root })))
}
