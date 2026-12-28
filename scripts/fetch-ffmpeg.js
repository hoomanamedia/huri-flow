'use strict';
// Télécharge FFmpeg et ffprobe (ffmpeg-static b6.1.1) pour les systèmes demandés.
// node scripts/fetch-ffmpeg.js [win32-x64 darwin-arm64 darwin-x64 linux-x64]
const fs = require('fs'), path = require('path');
const BASE = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/';
const get = async (n, to) => { if (fs.existsSync(to)) return; const r = await fetch(BASE + n); if (!r.ok) throw new Error(`${n} : ${r.status}`); fs.writeFileSync(to, Buffer.from(await r.arrayBuffer()), { mode: 0o755 }); console.log('ok', to); };
(async () => {
  const v = path.join(__dirname, '..', 'vendor'), list = process.argv.slice(2);
  for (const p of list.length ? list : [`${process.platform}-${process.arch}`]) {
    fs.mkdirSync(path.join(v, p), { recursive: true });
    for (const b of ['ffmpeg', 'ffprobe']) await get(`${b}-${p}`, path.join(v, p, b + (p.startsWith('win') ? '.exe' : '')));
  }
  await get('linux-x64.LICENSE', path.join(v, 'LICENSE-ffmpeg.txt'));
})().catch((e) => { console.error(e.message); process.exit(1); });
