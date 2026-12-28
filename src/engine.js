'use strict';
// Moteur de conversion : aucune dépendance à Electron, donc testable avec Node seul.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const F = require('./formats');

const exe = process.platform === 'win32' ? '.exe' : '';
let binDir = process.env.HURI_BIN || path.join(__dirname, '..', 'vendor', `${process.platform}-${process.arch}`);
const setBinDir = (d) => { binDir = d; };
const bin = (n) => path.join(binDir, n + exe);

/* ---------- Exécution ---------- */
function run(name, args, { cwd, onLine, signal, binary, timeout } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const p = spawn(bin(name), args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = []; let err = ''; let buf = '';
    const kill = () => p.kill('SIGKILL');
    const timer = timeout && setTimeout(kill, timeout);
    signal?.addEventListener('abort', kill, { once: true });
    p.stdout.on('data', (d) => {
      if (!onLine) return out.push(d);
      buf += d; const l = buf.split(/\r?\n/); buf = l.pop(); l.forEach(onLine);
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-12000); });
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', kill); };
    p.on('error', (e) => { done(); reject(e); });
    p.on('close', (code, sig) => {
      done();
      if (signal?.aborted) return reject(abortError());
      if (sig) return reject(new Error('FFmpeg s\'est arrêté brutalement sur ce fichier.'));
      if (code !== 0) return reject(Object.assign(new Error(explain(err)), { log: err }));
      const b = Buffer.concat(out); resolve(binary ? b : b.toString('utf8'));
    });
  });
}
const abortError = () => Object.assign(new Error('Conversion arrêtée.'), { aborted: true });

function explain(log) {
  if (/No space left/i.test(log)) return 'Le disque de destination est plein. Libérez de la place ou changez de dossier.';
  if (/Permission denied|Read-only file system/i.test(log)) return "Impossible d'écrire dans ce dossier. Choisissez une autre destination.";
  if (/moov atom not found/i.test(log)) return "Fichier incomplet : l'enregistrement ou le téléchargement a été interrompu.";
  if (/Invalid data found when processing input/i.test(log)) return 'Fichier illisible ou endommagé.';
  if (/No such file or directory/i.test(log)) return 'Fichier introuvable. Il a peut-être été déplacé.';
  const l = log.split('\n').map((s) => s.trim()).filter((s) => s && !/^(Conversion failed|Last message)/.test(s));
  return 'FFmpeg a échoué : ' + (l.pop() || 'erreur inconnue').slice(0, 220);
}

/* ---------- Analyse ---------- */
const ratio = (s) => { const [a, b] = String(s || '').split(/[/:]/).map(Number); return a && b ? a / b : 0; };

async function probe(file) {
  const j = JSON.parse(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 60000 }));
  const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = j.streams.filter((s) => s.codec_type === 'audio');
  const subs = j.streams.filter((s) => s.codec_type === 'subtitle');
  if (!v && !audio.length) throw new Error('Aucune piste vidéo ou audio dans ce fichier.');
  const num = (x) => (Number.isFinite(+x) ? +x : 0);
  const info = {
    path: file, name: path.basename(file), size: fs.statSync(file).size,
    duration: num(j.format.duration) || Math.max(0, ...j.streams.map((s) => num(s.duration))),
    container: j.format.format_name, bitrate: num(j.format.bit_rate), video: null,
    audio: audio.map((a) => ({ codec: a.codec_name, channels: a.channels, rate: num(a.sample_rate), bitrate: num(a.bit_rate) })),
    subs: subs.map((s) => ({ codec: s.codec_name, text: F.TEXT_SUBS.includes(s.codec_name) })),
  };
  if (v) {
    let rot = num(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate);
    rot = ((rot % 360) + 360) % 360;
    const sar = ratio(v.sample_aspect_ratio) || 1;
    let w = Math.round(v.width * sar), h = v.height;
    if (rot === 90 || rot === 270) [w, h] = [h, w];
    let fps = ratio(v.avg_frame_rate) || ratio(v.r_frame_rate) || 25;
    if (fps > 240) fps = 30;
    info.video = {
      codec: v.codec_name, width: w, height: h, fps, sar, rotated: rot !== 0, pixFmt: v.pix_fmt,
      alpha: /^(yuva|rgba|argb|bgra|abgr|gbrap|ya)/.test(v.pix_fmt || ''),
      hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer) ? v.color_transfer : null,
      interlaced: ['tt', 'bb', 'tb', 'bt'].includes(v.field_order),
    };
  }
  return info;
}

/* ---------- Aperçus ---------- */
async function thumbs(info, count = 12, height = 72) {
  if (!info.video) {
    if (!info.audio.length) return [];
    const b = await run('ffmpeg', ['-v', 'error', '-i', info.path, '-filter_complex', `[0:a:0]aformat=channel_layouts=mono,showwavespic=s=1200x${height}:colors=#005f9e`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'], { binary: true, timeout: 120000 });
    return ['data:image/png;base64,' + b.toString('base64')];
  }
  const res = new Array(count).fill(null); let next = 0;
  const worker = async () => { while (next < count) { const i = next++; res[i] = await frame(info, info.duration * (i + 0.5) / count, height).catch(() => null); } };
  await Promise.all([worker(), worker(), worker()]);
  return res;
}
async function frame(info, t, height = 480, edits) {
  const vf = [];
  if (info.video.hdr) vf.push(TONEMAP);
  if (edits) vf.push(...geometry(info, edits, {}).filters);
  else if (info.video.sar !== 1) vf.push('scale=iw*sar:ih,setsar=1');
  vf.push(`scale=-2:${height}`);
  const b = await run('ffmpeg', ['-v', 'error', '-ss', String(Math.max(0, t)), '-i', info.path, '-map', '0:V:0', '-frames:v', '1', '-vf', vf.join(','), '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', '-'], { binary: true, timeout: 30000 });
  return b.length ? 'data:image/jpeg;base64,' + b.toString('base64') : null;
}

/* ---------- Géométrie ---------- */
const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// Calcule les dimensions finales et les filtres (rotation, cadrage, taille maximale).
function geometry(info, e = {}, { maxShort = 0, exact = null } = {}) {
  const f = []; let { width: w, height: h } = info.video; const src = [w, h];
  if (info.video.sar !== 1) { f.push(`scale=${even(w)}:${even(h)},setsar=1`); w = even(w); h = even(h); }
  const r = e.rotate || 0;
  if (r === 90) f.push('transpose=1'); if (r === 270) f.push('transpose=2'); if (r === 180) f.push('hflip,vflip');
  if (r === 90 || r === 270) [w, h] = [h, w];
  if (e.flip) f.push('hflip');
  const target = exact ? exact[2] || exact[0] / exact[1] : ratio(e.aspect);
  let pad = null;
  if (target && Math.abs(target - w / h) > 0.005) {
    if (e.fit === 'crop' && !exact) {
      const nw = w / h > target ? even(h * target) : even(w), nh = w / h > target ? even(h) : even(w / target);
      f.push(`crop=${Math.min(nw, w)}:${Math.min(nh, h)}`); w = Math.min(nw, w); h = Math.min(nh, h);
    } else pad = target;
  }
  let W = w, H = h;
  if (pad) { if (w / h > pad) H = w / pad; else W = h * pad; }
  if (exact) { [W, H] = exact; } else if (maxShort && Math.min(W, H) > maxShort) { const k = maxShort / Math.min(W, H); W *= k; H *= k; }
  W = even(W); H = even(H);
  if (pad && exact) {
    // Pixels non carrés (DVD) : on raisonne en largeur affichée, puis on compresse.
    const dw = H * pad, k = Math.min(dw / w, H / h);
    f.push(`scale=${Math.min(W, even(w * k * W / dw))}:${Math.min(H, even(h * k))}`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`);
  } else if (pad) {
    const k = Math.min(W / w, H / h);
    f.push(`scale=${Math.min(W, even(w * k))}:${Math.min(H, even(h * k))}`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`);
  } else if (W !== w || H !== h) f.push(`scale=${W}:${H}`);
  if (f.length) f.push('setsar=1');
  return { filters: f, width: W, height: H, changed: f.length > 0 || W !== src[0] || H !== src[1] };
}

const STD_FPS = [[23.976, '24000/1001'], [24, '24'], [25, '25'], [29.97, '30000/1001'], [30, '30'], [50, '50'], [59.94, '60000/1001'], [60, '60']];
const stdFps = (x) => STD_FPS.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a))[1];

/* ---------- Encodeurs ---------- */
let hw = {};
async function detectHardware() {
  const cand = process.platform === 'darwin'
    ? { h264: ['h264_videotoolbox'], hevc: ['hevc_videotoolbox'] }
    : { h264: ['h264_nvenc', 'h264_qsv', 'h264_amf'], hevc: ['hevc_nvenc', 'hevc_qsv', 'hevc_amf'] };
  const found = {};
  for (const k of Object.keys(cand)) for (const enc of cand[k]) {
    try { await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=640x360:r=30:d=0.3', '-pix_fmt', 'yuv420p', '-c:v', enc, '-f', 'null', '-'], { timeout: 15000 }); found[k] = enc; break; } catch { /* absent */ }
  }
  hw = found; return found;
}

// q : 0 légère, 1 équilibrée, 2 haute, 3 maximale
function videoCodec(codec, q, { hdr, useHw, width, height, fps, short }) {
  const tag = codec === 'hevc' ? ['-tag:v', 'hvc1'] : [];
  const pix = hdr ? 'yuv420p10le' : 'yuv420p';
  const hdrFlags = hdr ? ['-color_primaries', 'bt2020', '-color_trc', hdr, '-colorspace', 'bt2020nc'] : [];
  if (useHw && hw[codec] && !hdr) {
    const e = hw[codec], a = ['-c:v', e, '-pix_fmt', 'yuv420p'];
    if (e.endsWith('nvenc')) a.push('-preset', 'p5', '-rc', 'vbr', '-cq', String([31, 26, 22, 18][q]), '-b:v', '0');
    else if (e.endsWith('qsv')) a.push('-global_quality', String([31, 26, 22, 18][q]));
    else {
      const bpp = [0.045, 0.08, 0.13, 0.22][q] * (codec === 'hevc' ? 0.65 : 1);
      const kb = Math.round(width * height * Math.min(fps, 60) * bpp / 1000) + 200;
      a.push('-b:v', kb + 'k', '-maxrate', Math.round(kb * 1.6) + 'k', '-bufsize', kb * 2 + 'k');
    }
    return [...a, ...tag];
  }
  switch (codec) {
    case 'h264': return ['-c:v', 'libx264', '-preset', 'medium', '-crf', String([28, 23, 19, 16][q]), '-pix_fmt', 'yuv420p'];
    case 'hevc': return ['-c:v', 'libx265', '-preset', 'fast', '-crf', String([30, 26, 22, 18][q]), '-pix_fmt', pix, ...hdrFlags, '-x265-params', 'log-level=error' + (hdr ? ':hdr10-opt=1:repeat-headers=1' : ''), ...tag];
    case 'av1': return ['-c:v', 'libaom-av1', '-crf', String([40, 33, 27, 21][q]), '-b:v', '0', '-cpu-used', '7', '-row-mt', '1', '-tiles', width >= 1280 ? '2x2' : '1x1', '-pix_fmt', pix, ...hdrFlags];
    case 'vp9': return ['-c:v', 'libvpx-vp9', '-crf', String([38, 33, 28, 22][q]), '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-tile-columns', '2', '-pix_fmt', 'yuv420p'];
    case 'prores': return ['-c:v', 'prores_ks', '-profile:v', String([0, 1, 2, 3][q]), '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le'];
    case 'mpeg4': return ['-c:v', 'mpeg4', '-vtag', 'XVID', '-q:v', String([7, 5, 3, 2][q]), '-pix_fmt', 'yuv420p'];
    case 'wmv': return ['-c:v', 'wmv2', '-q:v', String([8, 5, 3, 2][q]), '-pix_fmt', 'yuv420p'];
    case 'mpeg2': return ['-c:v', 'mpeg2video', '-q:v', String([8, 5, 3, 2][q]), '-maxrate', short ? '8000k' : '40000k', '-bufsize', short ? '1835k' : '8000k', '-g', '15', '-pix_fmt', 'yuv420p'];
    case 'mxf': return ['-c:v', 'mpeg2video', '-q:v', String([6, 4, 2, 1][q]), '-qmin', '1', '-g', '12', '-pix_fmt', 'yuv422p'];
    case 'theora': return ['-c:v', 'libtheora', '-q:v', String([5, 7, 8, 10][q]), '-pix_fmt', 'yuv420p'];
    default: throw new Error('Codec inconnu : ' + codec);
  }
}

function audioCodec(codec, kbps, a) {
  const ch = a?.channels || 2, rate = a?.rate || 48000;
  const b = ['-b:a', kbps + 'k'], st = ch > 2 ? ['-ac', '2'] : [], r48 = rate > 48000 ? ['-ar', '48000'] : [];
  switch (codec) {
    case 'aac': return ['-c:a', 'aac', '-b:a', (ch > 2 ? kbps * 2 : kbps) + 'k', ...r48];
    case 'mp3': return ['-c:a', 'libmp3lame', ...b, ...st, ...r48];
    case 'opus': return ['-c:a', 'libopus', ...b, ...st, '-ar', '48000'];
    case 'vorbis': return ['-c:a', 'libvorbis', '-q:a', String(kbps >= 256 ? 8 : kbps >= 192 ? 6 : kbps >= 128 ? 4 : 2), ...st];
    case 'wma': return ['-c:a', 'wmav2', ...b, ...st, '-ar', rate >= 48000 ? '48000' : '44100'];
    case 'ac3': return ['-c:a', 'ac3', '-b:a', Math.min(640, ch > 2 ? 448 : Math.max(kbps, 192)) + 'k', '-ar', '48000'];
    case 'mp2': return ['-c:a', 'mp2', '-b:a', Math.min(384, kbps) + 'k', ...st, '-ar', '48000'];
    case 'flv': return ['-c:a', 'aac', ...b, ...st, '-ar', '44100'];
    case 'flac': return ['-c:a', 'flac'];
    case 'alac': return ['-c:a', 'alac'];
    case 'pcm': return ['-c:a', 'pcm_s16le'];
    case 'pcm24': return ['-c:a', 'pcm_s24le'];
    case 'pcmbe': return ['-c:a', 'pcm_s16be'];
    case 'mxf': return ['-c:a', 'pcm_s16le', '-ar', '48000', ...st];
    default: throw new Error('Codec audio inconnu : ' + codec);
  }
}

/* ---------- Construction des commandes ---------- */
function atempo(s) { const f = []; while (s < 0.5) { f.push('atempo=0.5'); s /= 0.5; } while (s > 2) { f.push('atempo=2'); s /= 2; } f.push(`atempo=${s}`); return f; }

function span(info, e = {}) {
  const start = Math.max(0, e.start || 0), end = Math.min(info.duration || Infinity, e.end || Infinity);
  const len = (Number.isFinite(end) ? end : info.duration) - start;
  if (info.duration && len <= 0.02) throw new Error('La découpe ne garde aucune image. Écartez les deux poignées.');
  return { start, end, len, out: len / (e.speed || 1), cut: start > 0 || (info.duration > 0 && end < info.duration - 0.02) };
}

// Renvoie { passes: [args…], duration, ext }. Le chemin de sortie est ajouté par convert().
function plan(info, s, e = {}, tmp, useHw = false) {
  const t = span(info, e), speed = e.speed || 1;
  const input = [...(t.start ? ['-ss', String(t.start)] : []), ...(t.cut ? ['-t', String(t.len)] : []), '-i', info.path];
  const meta = s.stripMeta ? ['-map_metadata', '-1', '-map_chapters', '-1'] : t.cut || speed !== 1 ? ['-map_chapters', '-1'] : [];
  const hasAudio = info.audio.length > 0 && !e.mute;
  const af = [...(speed !== 1 ? atempo(speed) : []), ...((e.volume ?? 100) !== 100 ? [`volume=${e.volume / 100}`, ...(e.volume > 100 ? ['alimiter=limit=0.97:level=0'] : [])] : [])];

  if (s.tool === 'audio') {
    const f = F.AUDIO[s.format];
    if (!info.audio.length) throw new Error("Ce fichier ne contient pas de son.");
    return { ext: f.ext, duration: t.out, passes: [[...input, '-map', '0:a:0', '-vn', '-sn', '-dn', ...(af.length ? ['-af', af.join(',')] : []), ...audioCodec(f.codec, s.audioKbps || 192, info.audio[0]), ...meta, ...(f.args || []), '-f', f.muxer]] };
  }
  if (!info.video) throw new Error("Ce fichier n'a pas d'image. Passez par l'outil Audio.");

  if (s.tool === 'cut' && s.cutMode === 'copy') {
    const ext = path.extname(info.path).slice(1).toLowerCase() || 'mkv';
    if (geometry(info, e).filters.length > (info.video.sar !== 1 ? 2 : 0) || speed !== 1 || af.length || e.subtitle) throw new Error('La coupe rapide ne peut pas appliquer rotation, cadrage, vitesse, volume ou sous-titres. Choisissez « Précise ».');
    const mp4 = ['mp4', 'mov', 'm4v'].includes(ext);
    return { ext, duration: t.len, passes: [[...input, '-map', '0:V:0', ...(e.mute ? [] : ['-map', '0:a?']), ...(ext === 'mkv' ? ['-map', '0:s?'] : []), '-c', 'copy', '-avoid_negative_ts', 'make_zero', ...meta, ...(mp4 ? ['-movflags', '+faststart'] : [])]] };
  }

  const v = info.video, vf = [];
  if (v.interlaced) vf.push('bwdif=mode=send_frame');
  const codec = s.tool === 'gif' ? 'gif' : s.codec;
  const keepHdr = v.hdr && ['hevc', 'av1'].includes(codec) && F.VIDEO[s.format]?.hdr;
  if (v.hdr && !keepHdr) vf.push(TONEMAP);

  if (s.tool === 'gif') {
    const g = geometry(info, e); vf.push(...g.filters);
    const w = Math.min(s.gifWidth || 480, g.width);
    if (e.subtitle) vf.push(...burn(e, t.start, tmp));
    if (speed !== 1) vf.push(`setpts=PTS/${speed}`);
    vf.push(`fps=${s.gifFps || 12}`, `scale=${w}:-2:flags=lanczos`);
    return { ext: 'gif', duration: t.out, passes: [[...input, '-filter_complex', `[0:V:0]${vf.join(',')},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle`, '-an', '-loop', s.gifLoop === false ? '-1' : '0', '-f', 'gif']] };
  }

  const f = F.VIDEO[s.format], isDvd = s.format === 'vob';
  const g = geometry(info, e, isDvd ? { exact: [720, 576, 16 / 9] } : { maxShort: +s.maxShort || 0 });
  const fpsWanted = +s.fps && +s.fps < v.fps * speed + 0.01 ? +s.fps : 0;
  const outFps = fpsWanted || v.fps;
  const maps = ['-map', '0:V:0', ...(hasAudio ? ['-map', f.multi ? '0:a?' : '0:a:0'] : [])];
  let subs = ['-sn'];
  if (info.subs.length && !e.mute_subs && speed === 1 && s.keepSubs !== false) {
    if (f.subs === 'copy') { subs = ['-c:s', 'copy']; info.subs.forEach((x, i) => { maps.push('-map', `0:s:${i}`); if (x.codec === 'mov_text') subs.push(`-c:s:${i}`, 'srt'); }); }
    else if (f.subs) { const ok = info.subs.map((x, i) => [x, i]).filter(([x]) => x.text); if (ok.length) { subs = ['-c:s', f.subs]; ok.forEach(([, i]) => maps.push('-map', `0:s:${i}`)); } }
  }
  const fast = f.faststart ? ['-movflags', '+faststart'] : [];
  const muxer = ['-f', f.muxer, ...fast, '-max_muxing_queue_size', '4096'];

  // Changement de conteneur sans réencodage : instantané et sans perte.
  const sameV = f.copyV?.includes(v.codec), sameA = info.audio.every((a) => f.copyA?.includes(a.codec));
  const untouched = !g.filters.length && !vf.length && !e.subtitle && speed === 1 && !fpsWanted;
  if (s.tool === 'convert' && s.copy && untouched && sameV && !t.start) {
    return { ext: f.ext, copied: true, duration: t.out, passes: [[...input, ...maps, '-c:v', 'copy', ...(v.codec === 'hevc' && f.faststart ? ['-tag:v', 'hvc1'] : []), ...(hasAudio ? (sameA && !af.length ? ['-c:a', 'copy'] : [...(af.length ? ['-af', af.join(',')] : []), ...audioCodec(f.audio, s.audioKbps || 192, info.audio[0])]) : ['-an']), ...subs, ...meta, ...muxer]] };
  }

  vf.push(...g.filters);
  if (!g.filters.length && (v.width % 2 || v.height % 2)) vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  if (e.subtitle) vf.push(...burn(e, t.start, tmp));
  if (isDvd) vf.push('setdar=16/9');
  if (speed !== 1) vf.push(`setpts=PTS/${speed}`);
  const rate = isDvd ? ['-r', '25'] : f.std ? ['-r', stdFps(outFps)] : fpsWanted ? ['-r', String(fpsWanted)] : f.cfr ? ['-r', String(+outFps.toFixed(3))] : [];
  const common = [...input, ...maps, ...(vf.length ? ['-vf', vf.join(',')] : []), ...rate];
  const aud = (k) => (hasAudio ? [...(af.length ? ['-af', af.join(',')] : []), ...audioCodec(f.audio, k, info.audio[0])] : ['-an']);

  if (s.tool === 'compress') {
    const bytes = s.targetMode === 'mb' ? s.targetMb * 1e6 : info.size * (t.len / (info.duration || t.len)) * s.targetPct / 100;
    const total = bytes * 8 * 0.97 / t.out / 1000; // kbit/s, marge pour le conteneur
    const tracks = hasAudio ? info.audio.length : 0;
    const ak = tracks ? Math.max(32, Math.min(128, Math.round(total * 0.12))) : 0;
    const audioMaps = tracks > 1 ? ['-map', '0:V:0', '-map', '0:a:0'] : maps;
    const vk = Math.floor(total - ak * (info.audio[0]?.channels > 2 && ak ? 2 : 1));
    if (vk < 40) throw new Error(`Taille trop petite pour ${Math.round(t.out)} s de vidéo. Visez au moins ${Math.ceil((40 + ak) * t.out / 8 / 970) + 1} Mo.`);
    // Réduit la définition quand le débit ne suffit plus à la remplir.
    const need = (px) => px * Math.min(outFps, 60) * (codec === 'hevc' ? 0.02 : 0.032) / 1000;
    let px = g.width * g.height; const vf2 = [...vf];
    if (!+s.maxShort && need(px) > vk) {
      const k = Math.max(Math.sqrt(vk / need(px)), 240 / Math.min(g.width, g.height));
      if (k < 1) vf2.push(`scale=${even(g.width * k)}:${even(g.height * k)}`);
    }
    const log = path.join(tmp, 'passe');
    const enc = codec === 'hevc' ? ['-c:v', 'libx265', '-preset', 'fast', '-pix_fmt', keepHdr ? 'yuv420p10le' : 'yuv420p', '-tag:v', 'hvc1'] : ['-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p'];
    // cwd = tmp : nom relatif, pour éviter les « : » des chemins Windows dans x265-params.
    const pass = (n) => (codec === 'hevc' ? ['-x265-params', `log-level=error:pass=${n}:stats=x265.log`] : ['-pass', String(n), '-passlogfile', log]);
    const head = [...input, ...(vf2.length ? ['-vf', vf2.join(',')] : []), ...rate];
    return { ext: f.ext, duration: t.out, target: bytes, passes: [
      [...head, '-map', '0:V:0', ...enc, '-b:v', vk + 'k', ...pass(1), '-an', '-sn', '-f', 'null'],
      [...head, ...audioMaps, ...enc, '-b:v', vk + 'k', ...pass(2), ...aud(ak || 96), ...(tracks > 1 ? ['-sn'] : subs), ...meta, ...muxer],
    ] };
  }

  const enc = videoCodec(codec, +(s.quality ?? 1), { hdr: keepHdr ? v.hdr : null, useHw, width: g.width, height: g.height, fps: outFps, short: isDvd });
  return { ext: f.ext, duration: t.out, hw: useHw && !!hw[codec] && !keepHdr, passes: [[...common, ...enc, ...aud(s.audioKbps || 192), ...subs, ...meta, ...muxer]] };
}

// Copie les sous-titres sous un nom simple, en UTF-8 : évite l'échappement des chemins Windows et les accents cassés.
function burn(e, start, tmp) {
  const ext = path.extname(e.subtitle).toLowerCase(), raw = fs.readFileSync(e.subtitle);
  let txt;
  if (raw[0] === 0xff && raw[1] === 0xfe) txt = raw.toString('utf16le');
  else { try { txt = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { txt = new TextDecoder('windows-1252').decode(raw); } }
  fs.writeFileSync(path.join(tmp, 'st' + ext), txt.replace(/^\uFEFF/, ''));
  return start ? [`setpts=PTS+${start}/TB`, `subtitles=st${ext}`, `setpts=PTS-${start}/TB`] : [`subtitles=st${ext}`];
}

function mergePlan(items, s, useHw) {
  const f = F.VIDEO[s.format], first = items[0].info;
  if (items.length < 2) throw new Error('Ajoutez au moins deux vidéos à fusionner.');
  for (const it of items) if (!it.info.video) throw new Error(`« ${it.info.name} » n'a pas d'image et ne peut pas être fusionné.`);
  const base = geometry(first, items[0].edits, s.format === 'vob' ? { exact: [720, 576, 16 / 9] } : { maxShort: +s.maxShort || 0 });
  const W = base.width, H = base.height, fps = s.format === 'vob' ? '25' : stdFps(+s.fps || first.video.fps);
  const args = [], fc = []; let dur = 0, n = 0; const labels = [];
  for (const it of items) {
    const i = it.info, e = it.edits || {}, t = span(i, e), sp = e.speed || 1; dur += t.out;
    args.push(...(t.start ? ['-ss', String(t.start)] : []), '-t', String(t.len), '-i', i.path);
    const vf = [...(i.video.interlaced ? ['bwdif=mode=send_frame'] : []), ...(i.video.hdr ? [TONEMAP] : []), ...geometry(i, e).filters];
    if (s.format === 'vob') vf.push(...geometry(i, e, { exact: [720, 576, 16 / 9] }).filters.slice(geometry(i, e).filters.length), 'setdar=16/9');
    else vf.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`, 'setsar=1');
    vf.push(`setpts=(PTS-STARTPTS)/${sp}`, `fps=${fps}`, 'format=yuv420p');
    fc.push(`[${n}:V:0]${vf.join(',')}[v${n}]`);
    const norm = `aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${t.out.toFixed(4)},asetpts=PTS-STARTPTS`;
    if (i.audio.length && !e.mute) fc.push(`[${n}:a:0]${[...(sp !== 1 ? atempo(sp) : []), `volume=${(e.volume ?? 100) / 100}`, norm].join(',')}[a${n}]`);
    else fc.push(`anullsrc=r=48000:cl=stereo,atrim=0:${t.out.toFixed(4)},aformat=sample_fmts=fltp[a${n}]`);
    labels.push(`[v${n}][a${n}]`); n++;
  }
  fc.push(`${labels.join('')}concat=n=${n}:v=1:a=1[v][a]`);
  const enc = videoCodec(s.codec, +(s.quality ?? 1), { useHw, width: W, height: H, fps: 30, short: s.format === 'vob' });
  return { ext: f.ext, duration: dur, hw: useHw && !!hw[s.codec], passes: [[...args, '-filter_complex', fc.join(';'), '-map', '[v]', '-map', '[a]', '-r', fps, ...enc, ...audioCodec(f.audio, s.audioKbps || 192, { channels: 2, rate: 48000 }), ...(s.stripMeta ? ['-map_metadata', '-1'] : []), '-f', f.muxer, ...(f.faststart ? ['-movflags', '+faststart'] : [])]] };
}

/* ---------- Conversion ---------- */
const reserved = new Set();
function freeName(dir, base, ext) {
  for (let i = 0; ; i++) {
    const p = path.join(dir, `${base}${i ? ` (${i})` : ''}.${ext}`);
    if (!fs.existsSync(p) && !reserved.has(p.toLowerCase())) { reserved.add(p.toLowerCase()); return p; }
  }
}
const SUFFIX = { compress: ' - compressé', cut: ' - découpé', merge: ' - fusion' };

async function convert(items, settings, outDir, { signal, onProgress = () => {} } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'huri-'));
  const it = items[0]; let out, part;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const make = (h) => (settings.tool === 'merge' ? mergePlan(items, settings, h) : plan(it.info, settings, it.edits, tmp, h));
    let p = make(!!settings.hw);
    out = freeName(outDir, path.parse(it.info.name).name + (SUFFIX[settings.tool] || ''), p.ext);
    part = path.join(outDir, `.huri-${path.basename(tmp)}.${p.ext}`);
    const exec = async (pl) => {
      const n = pl.passes.length, t0 = Date.now();
      for (let i = 0; i < n; i++) {
        const last = i === n - 1;
        await run('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...pl.passes[i], last ? part : (process.platform === 'win32' ? 'NUL' : '/dev/null')], {
          cwd: tmp, signal,
          onLine: (l) => {
            const m = /^out_time_us=(\d+)/.exec(l); if (!m || !pl.duration) return;
            const r = Math.min(0.995, (i + Math.min(1, m[1] / 1e6 / pl.duration)) / n), el = (Date.now() - t0) / 1000;
            onProgress({ ratio: r, eta: r > 0.02 && el > 1 ? el * (1 - r) / r : null });
          },
        });
      }
    };
    try { await exec(p); } catch (err) {
      if (err.aborted || !p.hw) throw err;
      p = make(false); await exec(p); // la carte graphique a refusé : on recommence avec le processeur
    }
    const size = fs.statSync(part).size;
    if (!size) throw new Error('Le fichier produit est vide.');
    fs.renameSync(part, out);
    onProgress({ ratio: 1, eta: 0 });
    return { out, size, copied: !!p.copied };
  } finally {
    if (out) reserved.delete(out.toLowerCase());
    if (part) fs.rmSync(part, { force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { setBinDir, probe, thumbs, frame, detectHardware, plan, mergePlan, convert, geometry, span };
