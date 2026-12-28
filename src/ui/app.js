'use strict';
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'class') n.className = v; else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v); } n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false)); return n; };
const api = new Proxy({}, { get: (_, k) => async (...a) => { const r = await window.huri[k](...a); if (r.error) throw Object.assign(new Error(r.error), { aborted: r.aborted, log: r.log }); return r.ok; } });

const TOOLS = {
  convert: { label: 'Convertir', verb: 'Convertir' }, compress: { label: 'Compresser', verb: 'Compresser' }, cut: { label: 'Découper', verb: 'Découper' },
  merge: { label: 'Fusionner', verb: 'Fusionner' }, audio: { label: 'Audio', verb: "Extraire l'audio" }, gif: { label: 'GIF', verb: 'Créer le GIF' },
};
const NO_EDIT = { start: 0, end: 0, rotate: 0, flip: false, aspect: '', fit: 'crop', volume: 100, mute: false, speed: 1, subtitle: '' };
let C, HW = {}, files = [], running = false, seq = 0;
const S = {
  tool: 'convert', outDir: '', same: false, parallel: 1, hw: true, stripMeta: false,
  convert: { preset: '', format: 'mp4', codec: 'h264', maxShort: 0, fps: 0, quality: 1, audioKbps: 192, copy: true },
  compress: { format: 'mp4', codec: 'h264', maxShort: 0, targetMode: 'pct', targetPct: 50, targetMb: 25 },
  cut: { cutMode: 'exact', format: 'mp4', codec: 'h264', maxShort: 0, fps: 0, quality: 2, audioKbps: 192 },
  merge: { format: 'mp4', codec: 'h264', maxShort: 0, fps: 0, quality: 2, audioKbps: 192 },
  audio: { format: 'mp3', audioKbps: 192 },
  gif: { gifWidth: 480, gifFps: 12, gifLoop: true },
};

/* ---------- Mise en forme ---------- */
const nf = (n, d = 1) => n.toLocaleString('fr-FR', { maximumFractionDigits: d });
const size = (b) => (b >= 1e9 ? nf(b / 1e9, 2) + ' Go' : b >= 1e6 ? nf(b / 1e6) + ' Mo' : nf(b / 1e3, 0) + ' ko');
const time = (s, d = 0) => { const k = 10 ** d; s = Math.round(s * k) / k; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = (s % 60).toFixed(d).padStart(d ? 3 + d : 2, '0'); return (h || d ? String(h).padStart(d ? 2 : 1, '0') + ':' : '') + String(m).padStart(h || d ? 2 : 1, '0') + ':' + x; };
const parseTime = (t) => { const p = t.trim().replace(',', '.').split(':').map(Number); return !t.trim() || p.length > 3 || p.some((n) => !Number.isFinite(n) || n < 0) ? null : p.reduce((a, b) => a * 60 + b, 0); };
const eta = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${String(Math.round(s % 3600 / 60)).padStart(2, '0')}`);
const plural = (n, a) => `${n} ${a}${n > 1 ? 's' : ''}`;
const CNAME = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', prores: 'ProRes', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', aac: 'AAC', mp3: 'MP3', ac3: 'AC3', flac: 'FLAC', opus: 'Opus' };
const cname = (c) => CNAME[c] || c?.toUpperCase();
let toastT; const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 5000); };
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => api.save(S), 300); };

/* ---------- Fichiers ---------- */
async function add(paths) {
  if (!paths.length) return;
  let list; try { list = await api.expand(paths); } catch (e) { return toast(e.message); }
  if (!list.length) return toast('Aucun fichier vidéo ou audio dans ce dossier.');
  const fresh = list.map((p) => ({ id: ++seq, path: p, name: p.split(/[\\/]/).pop(), state: 'load', edits: { ...NO_EDIT }, thumbs: null }));
  files.push(...fresh); render();
  const q = [...fresh];
  await Promise.all([1, 2, 3].map(async () => {
    for (let f; (f = q.shift());) {
      try { f.info = await api.probe(f.path); f.state = 'idle'; drawRow(f); footer(); panelHint(); f.thumbs = await api.thumbs(f.path).catch(() => []); drawRow(f); }
      catch (e) { f.state = 'err'; f.dead = true; f.error = e.message; drawRow(f); footer(); }
    }
  }));
}
const edited = (e) => {
  const r = []; if (e.start || e.end) r.push('découpée'); if (e.rotate) r.push(`pivotée ${e.rotate}°`); if (e.flip) r.push('miroir'); if (e.aspect) r.push(`cadrée ${e.aspect}`);
  if (e.mute) r.push('sans son'); else if (e.volume !== 100) r.push(`volume ${e.volume} %`); if (e.speed !== 1) r.push(`vitesse × ${nf(e.speed, 2)}`); if (e.subtitle) r.push('sous-titres incrustés'); return r;
};
const frames = (f) => el('div', { class: 'frames' }, f.thumbs?.length ? f.thumbs.map((s) => (s ? el('img', { src: s, alt: '', class: f.info?.video ? '' : 'wave', draggable: false }) : el('i'))) : Array.from({ length: 12 }, () => el('i')));

function drawRow(f) {
  if (!files.includes(f)) return;
  const i = f.info, busy = f.state === 'run' || f.state === 'wait';
  const li = el('li', { class: `row ${f.state}`, id: 'f' + f.id });
  const film = el('div', { class: 'film' }, frames(f)); if (busy) film.append(el('div', { class: 'neg' }, frames(f)));
  li.append(film);
  const meta = el('div', { class: 'meta' });
  if (i) {
    const v = i.video, a = i.audio[0];
    meta.append([time(i.duration), size(i.size), v && `${v.width} × ${v.height}`, v && `${nf(v.fps, 2)} i/s`, v ? cname(v.codec) : a && cname(a.codec), v?.hdr && 'HDR', v && (a ? `son ${cname(a.codec)}` : 'muette'), i.subs.length && plural(i.subs.length, 'sous-titre')].filter(Boolean).join(', '));
    const ed = edited(f.edits); if (ed.length) meta.append(' ', el('b', {}, 'Modifiée : ' + ed.join(', ')));
  } else meta.textContent = f.state === 'load' ? 'Analyse du fichier' : f.path;
  const acts = el('div', { class: 'acts' }), btn = (t, fn) => acts.append(el('button', { class: 'link', onclick: fn }, t));
  if (f.state === 'ok') { btn('Lire', () => api.open(f.out).then((m) => m && toast(m))); btn('Afficher dans le dossier', () => api.reveal(f.out)); }
  if (busy) { btn('Arrêter', () => stop(f)); } else {
    if (S.tool === 'merge' && files.length > 1) { btn('Monter', () => move(f, -1)); btn('Descendre', () => move(f, 1)); }
    if (i?.video) btn('Modifier', () => edit(f));
    btn('Retirer', () => { files = files.filter((x) => x !== f); render(); });
  }
  li.append(el('div', { class: 'line' }, el('div', { class: 'name', title: f.path }, f.name), el('div', { class: 'state' }, stateText(f)), meta, acts, f.error && el('p', { class: 'problem' }, f.error)));
  const old = $('#f' + f.id); if (old) old.replaceWith(li); else $('#list').append(li);
  if (busy) paint(f);
}
function stateText(f) {
  if (f.state === 'wait') return 'En attente';
  if (f.state === 'run') return `${Math.floor((f.ratio || 0) * 100)} %${f.eta ? `, reste ${eta(f.eta)}` : ''}`;
  if (f.state === 'ok') { const d = f.merged || !f.info.size ? 0 : Math.round((1 - f.outSize / f.info.size) * 100); return `Terminé, ${size(f.outSize)}${f.copied ? ', sans réencodage' : d > 4 ? ` (${d} % de moins)` : ''}`; }
  if (f.state === 'err') return f.dead ? 'Illisible' : 'Échec';
  return '';
}
function paint(f) { const r = $('#f' + f.id); if (!r) return; const p = (f.ratio || 0) * 100 + '%'; $('.neg', r)?.style.setProperty('--p', p); $('.state', r).textContent = stateText(f); }
function move(f, d) { const a = files.indexOf(f), b = a + d; if (b < 0 || b >= files.length) return; [files[a], files[b]] = [files[b], files[a]]; render(); }
function render() { $('#list').replaceChildren(); $('#empty').hidden = files.length > 0; files.forEach(drawRow); footer(); }

/* ---------- Conversion ---------- */
const usable = (f) => f.info && !f.dead && (S.tool === 'audio' ? f.info.audio.length : f.info.video);
const todo = () => files.filter((f) => usable(f) && f.state !== 'load');
const settings = () => ({ tool: S.tool, ...S[S.tool], hw: S.hw, stripMeta: S.stripMeta });
let cancelAll = false;

async function go() {
  if (running) { cancelAll = true; files.forEach((f) => { if (f.state === 'wait') f.state = 'idle'; if (f.state === 'run') api.cancel(f.id); }); $('#go').disabled = true; return; }
  const all = todo(), s = settings(); let list = all.filter((f) => f.state !== 'ok'); if (!list.length || S.tool === 'merge') list = all;
  if (!list.length) return;
  if (S.tool === 'cut' && !list.some((f) => f.edits.start || f.edits.end)) { toast('Choisissez d\'abord le passage à garder.'); return edit(list[0]); }
  running = true; cancelAll = false;
  list.forEach((f) => { Object.assign(f, { state: 'wait', ratio: 0, eta: null, error: null, out: null }); drawRow(f); }); panel(); footer();
  let ok = 0, bad = 0;
  if (s.tool === 'merge') {
    list.forEach((f) => { f.state = 'run'; drawRow(f); });
    const lead = list[0];
    lead.mirror = list;
    try { const r = await api.start({ id: lead.id, items: list.map((f) => ({ path: f.path, edits: f.edits })), settings: s, outDir: S.same ? '' : S.outDir }); list.forEach((f) => { f.state = 'idle'; }); Object.assign(lead, { state: 'ok', out: r.out, outSize: r.size, merged: true, copied: false }); ok = 1; }
    catch (e) { list.forEach((f) => { f.state = 'idle'; }); if (!e.aborted) { lead.state = 'err'; lead.error = e.message; bad = 1; } }
    lead.mirror = null; list.forEach(drawRow);
  } else {
    const q = [...list];
    await Promise.all(Array.from({ length: +S.parallel }, async () => {
      for (let f; !cancelAll && (f = q.shift());) {
        if (f.state !== 'wait') continue;
        f.state = 'run'; drawRow(f);
        try { const r = await api.start({ id: f.id, items: [{ path: f.path, edits: f.edits }], settings: s, outDir: S.same ? '' : S.outDir }); Object.assign(f, { state: 'ok', out: r.out, outSize: r.size, copied: r.copied, merged: false }); ok++; }
        catch (e) { if (e.aborted) f.state = 'idle'; else { f.state = 'err'; f.error = e.message; bad++; } }
        drawRow(f); footer();
      }
    }));
    list.forEach((f) => { if (f.state === 'wait') { f.state = 'idle'; } drawRow(f); });
  }
  running = false; $('#go').disabled = false; api.overall(-1); panel(); footer();
  const msg = [ok && `${plural(ok, 'fichier')} prêt${ok > 1 ? 's' : ''}`, bad && plural(bad, 'échec')].filter(Boolean).join(', ');
  if (msg) { $('#total').textContent = msg; api.done(msg + '.'); }
}
function stop(f) { if (S.tool === 'merge') return go(); if (f.state === 'wait') { f.state = 'idle'; drawRow(f); } else api.cancel(f.id); }
window.huri.onProgress(({ id, ratio, eta: e }) => {
  const f = files.find((x) => x.id === id); if (!f || f.state !== 'run') return;
  for (const x of f.mirror || [f]) { x.ratio = ratio; x.eta = e; paint(x); }
  const act = files.filter((x) => ['run', 'wait'].includes(x.state)); api.overall(act.reduce((a, x) => a + (x.ratio || 0), 0) / act.length);
});

function footer() {
  const t = todo(), n = (S.tool !== 'merge' && t.filter((f) => f.state !== 'ok').length) || t.length, T = TOOLS[S.tool];
  const g = $('#go'); g.textContent = running ? 'Tout arrêter' : n > 1 && S.tool !== 'gif' ? `${T.verb} ${n} fichiers` : n > 1 ? `Créer ${n} GIF` : T.verb;
  if (!running) g.disabled = S.tool === 'merge' ? t.length < 2 : !t.length;
  $('#folder').textContent = S.same ? "le dossier d'origine" : S.outDir; $('#folder').disabled = S.same; $('#same').checked = S.same;
  $('#clear').disabled = running || !files.length; $('#add').hidden = !files.length;
  if (running) $('#total').textContent = `${plural(files.filter((f) => f.state === 'ok').length, 'terminé')}, ${files.filter((f) => ['run', 'wait'].includes(f.state)).length} en cours`;
  else { const skip = files.filter((f) => f.info && !usable(f)).length; $('#total').textContent = skip ? `${plural(skip, 'fichier')} sans ${S.tool === 'audio' ? 'son' : 'image'}, ignoré${skip > 1 ? 's' : ''}` : files.length ? `${plural(files.length, 'fichier')}, ${size(files.reduce((a, f) => a + (f.info?.size || 0), 0))}` : ''; }
}

/* ---------- Panneau de réglages ---------- */
const field = (label, node, hint) => { const id = 'c' + (++seq); if (/^(SELECT|INPUT)$/.test(node.tagName)) node.id = id; return el('div', { class: 'f' }, /^(SELECT|INPUT)$/.test(node.tagName) ? el('label', { htmlFor: id }, label) : el('div', { class: 'lab' }, label), node, hint && el('p', { class: 'hint' }, hint)); };
const sel = (opts, val, on) => { const s = el('select', { onchange: () => on(s.value) }, opts.map(([v, l]) => el('option', { value: v }, l))); s.value = String(val); return s; };
const seg = (opts, val, on) => el('div', { class: 'seg', role: 'group' }, opts.map(([v, l]) => el('button', { 'aria-pressed': String(v === val), onclick: () => on(v) }, l)));
const tiles = (map, val, on) => el('div', { class: 'tiles', role: 'group' }, Object.entries(map).map(([k, f]) => el('button', { 'aria-pressed': String(k === val), title: f.note, onclick: () => on(k) }, f.label)));
const check = (label, val, on) => { const i = el('input', { type: 'checkbox', checked: val, onchange: () => on(i.checked) }); return el('label', { class: 'check f' }, i, el('span', {}, label)); };
const RES = [[0, "Comme l'original"], [2160, '4K (2160p)'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']];
const KBPS = [[96, '96 kbit/s'], [128, '128 kbit/s'], [192, '192 kbit/s'], [256, '256 kbit/s'], [320, '320 kbit/s']];
let hintNode;

function panel() {
  const s = S[S.tool], p = $('#panel'), keep = p.scrollTop, set = (o) => { Object.assign(s, o); if (S.tool === 'convert' && !('preset' in o)) s.preset = ''; save(); panel(); footer(); };
  const pickFormat = (k) => set({ format: k, codec: C.VIDEO[k].codecs.includes(s.codec) ? s.codec : C.VIDEO[k].codecs[0] });
  const codec = () => { const c = C.VIDEO[s.format].codecs; return c.length > 1 ? field('Codec', seg(c.map((k) => [k, C.CODECS[k].replace(' (HEVC)', '').replace(' (Xvid)', '')]), s.codec, (v) => set({ codec: v })), { hevc: "Deux fois plus léger que H.264, lisible sur les appareils récents.", av1: 'Le plus léger, mais long à encoder.', prores: 'Pour le montage. Fichiers très lourds.' }[s.codec]) : null; };
  const res = () => field('Définition maximale', sel(RES, s.maxShort, (v) => set({ maxShort: +v })), s.maxShort ? 'Une vidéo plus petite n\'est pas agrandie.' : null);
  const fps = () => field('Images par seconde', sel([[0, "Comme l'original"], [60, '60'], [30, '30'], [25, '25'], [24, '24']], s.fps, (v) => set({ fps: +v })));
  const qual = () => field('Qualité', seg([[0, 'Légère'], [1, 'Normale'], [2, 'Haute'], [3, 'Maximale']], s.quality, (v) => set({ quality: v })));
  const kbps = () => field('Débit du son', sel(KBPS, s.audioKbps, (v) => set({ audioKbps: +v })));
  const out = [];
  if (S.tool === 'convert') {
    const ps = el('select', { onchange: () => { const x = C.PRESETS.flatMap((g) => g.items).find((i) => i.id === ps.value); if (x) set({ ...x.set, preset: x.id, copy: false }); else set({ preset: '' }); } }, el('option', { value: '' }, 'Réglage libre'), C.PRESETS.map((g) => el('optgroup', { label: g.group }, g.items.map((i) => el('option', { value: i.id }, i.label))))); ps.value = s.preset;
    out.push(field('Destiné à', ps), field('Format', tiles(C.VIDEO, s.format, pickFormat), C.VIDEO[s.format].note), codec(), s.format !== 'vob' && res(), s.format !== 'vob' && fps(), qual(), !['mxf', 'vob'].includes(s.format) && kbps(),
      C.VIDEO[s.format].copyV && check('Ne pas réencoder si le format le permet (immédiat, sans perte)', s.copy, (v) => set({ copy: v })));
  } else if (S.tool === 'compress') {
    out.push(field('Taille visée', seg([['pct', 'En proportion'], ['mb', 'En Mo']], s.targetMode, (v) => set({ targetMode: v }))));
    if (s.targetMode === 'pct') { const r = el('input', { type: 'range', min: 5, max: 90, step: 5, value: s.targetPct, oninput: () => { s.targetPct = +r.value; panelHint(); }, onchange: save }); out.push(field("Part de l'original", r, ' ')); hintNode = out.at(-1).querySelector('.hint'); }
    else { const n = el('input', { type: 'number', min: 1, max: 100000, value: s.targetMb, oninput: () => { if (n.value > 0) { s.targetMb = +n.value; panelHint(); save(); } } }); out.push(field('Mo par fichier', n, ' ')); hintNode = out.at(-1).querySelector('.hint'); out.push(el('div', { class: 'f seg' }, [[10, '10 Mo'], [25, '25 Mo'], [100, '100 Mo'], [500, '500 Mo']].map(([v, l]) => el('button', { 'aria-pressed': String(v === s.targetMb), onclick: () => set({ targetMb: v }) }, l)))); }
    out.push(field('Codec', seg([['h264', 'H.264'], ['hevc', 'H.265']], s.codec, (v) => set({ codec: v })), s.codec === 'hevc' ? 'Plus net à taille égale, lisible sur les appareils récents.' : 'Lisible partout.'), res(), el('p', { class: 'hint f' }, 'La définition baisse automatiquement si la taille visée est trop petite pour rester nette. Le résultat est un MP4.'));
  } else if (S.tool === 'cut') {
    out.push(el('p', { class: 'f' }, 'Ouvrez « Modifier » sous une vidéo et déplacez les deux poignées pour choisir le passage à garder.'), field('Méthode', seg([['exact', 'Précise'], ['copy', 'Rapide']], s.cutMode, (v) => set({ cutMode: v })), s.cutMode === 'copy' ? "Sans réencodage, même format que l'original. Le début peut tomber quelques secondes plus tôt." : "Coupe à l'image près, avec réencodage."));
    if (s.cutMode === 'exact') out.push(field('Format', tiles(C.VIDEO, s.format, pickFormat), C.VIDEO[s.format].note), codec(), qual());
  } else if (S.tool === 'merge') {
    out.push(el('p', { class: 'f' }, "Les vidéos sont mises bout à bout dans l'ordre de la liste. Les dimensions suivent la première ; les autres reçoivent des bandes noires si besoin."), field('Format', tiles(C.VIDEO, s.format, pickFormat), C.VIDEO[s.format].note), codec(), s.format !== 'vob' && res(), s.format !== 'vob' && fps(), qual());
  } else if (S.tool === 'audio') {
    out.push(field('Format', tiles(C.AUDIO, s.format, (k) => set({ format: k })), C.AUDIO[s.format].note), C.AUDIO[s.format].kbps && kbps());
  } else {
    out.push(field('Largeur', sel([[240, '240 px'], [320, '320 px'], [480, '480 px'], [640, '640 px'], [800, '800 px']], s.gifWidth, (v) => set({ gifWidth: +v }))), field('Images par seconde', sel([[8, '8'], [12, '12'], [15, '15'], [24, '24']], s.gifFps, (v) => set({ gifFps: +v }))), check('Lire en boucle', s.gifLoop, (v) => set({ gifLoop: v })), el('p', { class: 'hint f' }, 'Un GIF pèse vite lourd. Gardez quelques secondes avec « Modifier ».'));
  }
  out.push(el('hr'));
  const h = HW.h264 || HW.hevc;
  if (S.tool !== 'audio' && S.tool !== 'gif' && S.tool !== 'compress') out.push(h ? check('Accélérer avec la carte graphique', S.hw, (v) => { S.hw = v; save(); }) : el('p', { class: 'hint f' }, 'Aucun encodeur de carte graphique détecté : le processeur fait le travail.'));
  if (S.tool !== 'merge') out.push(field('Fichiers traités en même temps', seg([[1, '1'], [2, '2'], [3, '3'], [4, '4']], S.parallel, (v) => { S.parallel = v; save(); panel(); })));
  out.push(check("Effacer les métadonnées (date, lieu, appareil)", S.stripMeta, (v) => { S.stripMeta = v; save(); }));
  p.replaceChildren(...out.filter(Boolean)); p.inert = running; p.style.opacity = running ? 0.5 : 1; p.scrollTop = keep; panelHint();
}
function panelHint() {
  if (S.tool !== 'compress' || !hintNode) return; const s = S.compress, tot = todo().reduce((a, f) => a + f.info.size, 0);
  hintNode.textContent = s.targetMode === 'pct' ? `${s.targetPct} %${tot ? ` : ${size(tot)} deviennent environ ${size(tot * s.targetPct / 100)}` : ''}` : 'Chaque fichier sera ramené sous cette taille.';
}

/* ---------- Éditeur ---------- */
function edit(f) {
  const d = $('#editor'), dur = f.info.duration, e = { ...f.edits, end: f.edits.end || dur }; let at = e.start, tok = 0, timer;
  const img = el('img', { alt: 'Aperçu' }), view = el('div', { class: 'view' }, 'Chargement');
  const show = () => { clearTimeout(timer); timer = setTimeout(async () => { const k = ++tok; try { const src = await api.frame(f.path, Math.min(at, Math.max(0, dur - 0.1)), { rotate: e.rotate, flip: e.flip, aspect: e.aspect, fit: e.fit }); if (k !== tok || !src) return; img.src = src; view.replaceChildren(img); } catch { if (k === tok) view.replaceChildren('Aperçu indisponible à cet instant'); } }, 90); };
  const L = el('div', { class: 'shade' }), R = el('div', { class: 'shade' }), a = el('button', { class: 'h', 'aria-label': 'Début du passage', role: 'slider' }), b = el('button', { class: 'h', 'aria-label': 'Fin du passage', role: 'slider' });
  const trim = el('div', { class: 'trim' }, el('div', { class: 'film' }, frames(f)), L, R, a, b);
  const from = el('input', { type: 'text' }), to = el('input', { type: 'text' }), keep = el('p', { class: 'hint' });
  const sync = () => {
    const x = e.start / dur * 100, y = e.end / dur * 100; L.style.cssText = `left:0;width:${x}%`; R.style.cssText = `right:0;width:${100 - y}%`; a.style.left = x + '%'; b.style.left = y + '%';
    from.value = time(e.start, 1); to.value = time(e.end, 1); keep.textContent = `Durée gardée : ${time((e.end - e.start) / e.speed, 1)}`;
    for (const [n, v] of [[a, e.start], [b, e.end]]) { n.setAttribute('aria-valuemin', 0); n.setAttribute('aria-valuemax', dur); n.setAttribute('aria-valuenow', v.toFixed(1)); n.setAttribute('aria-valuetext', time(v, 1)); }
  };
  const put = (k, v) => { const gap = Math.min(0.1, dur / 2); if (k === 'start') e.start = Math.max(0, Math.min(v, e.end - gap)); else e.end = Math.min(dur, Math.max(v, e.start + gap)); at = e[k]; sync(); show(); };
  for (const [n, k] of [[a, 'start'], [b, 'end']]) {
    n.onpointerdown = (ev) => { n.setPointerCapture(ev.pointerId); n.focus(); n.onpointermove = (m) => { const r = trim.getBoundingClientRect(); put(k, (m.clientX - r.left) / r.width * dur); }; };
    n.onpointerup = n.onlostpointercapture = () => { n.onpointermove = null; };
    n.onkeydown = (ev) => { const st = ev.shiftKey ? 1 : 0.1; if (ev.key === 'ArrowLeft') put(k, e[k] - st); else if (ev.key === 'ArrowRight') put(k, e[k] + st); else return; ev.preventDefault(); };
  }
  from.onchange = () => { const v = parseTime(from.value); if (v === null) sync(); else put('start', v); }; to.onchange = () => { const v = parseTime(to.value); if (v === null) sync(); else put('end', v); };
  const side = el('div'); const opts = () => {
    const set = (o) => { Object.assign(e, o); opts(); sync(); show(); };
    const vol = el('input', { type: 'range', min: 0, max: 300, step: 10, value: e.volume, oninput: () => { e.volume = +vol.value; vol.closest('.f').querySelector('.lab,label').textContent = `Volume : ${e.volume} %`; } });
    side.replaceChildren(
      el('div', { class: 'f' }, el('div', { class: 'lab' }, 'Orientation'), el('div', { class: 'seg' }, el('button', { onclick: () => set({ rotate: (e.rotate + 270) % 360 }) }, 'À gauche'), el('button', { onclick: () => set({ rotate: (e.rotate + 90) % 360 }) }, 'À droite'), el('button', { 'aria-pressed': String(e.flip), onclick: () => set({ flip: !e.flip }) }, 'Miroir'))),
      field('Cadrage', sel([['', "Comme l'original"], ['16:9', '16:9 paysage'], ['9:16', '9:16 vertical'], ['1:1', '1:1 carré'], ['4:5', '4:5 portrait'], ['4:3', '4:3'], ['21:9', '21:9 cinéma']], e.aspect, (v) => set({ aspect: v }))),
      e.aspect ? el('div', { class: 'f' }, seg([['crop', 'Rogner'], ['pad', 'Bandes noires']], e.fit, (v) => set({ fit: v }))) : '',
      field('Vitesse', sel([[0.25, '× 0,25'], [0.5, '× 0,5'], [0.75, '× 0,75'], [1, 'Normale'], [1.25, '× 1,25'], [1.5, '× 1,5'], [2, '× 2'], [4, '× 4']], e.speed, (v) => set({ speed: +v }))),
      f.info.audio.length ? el('div', {}, e.mute ? '' : field(`Volume : ${e.volume} %`, vol), check('Couper le son', e.mute, (v) => set({ mute: v }))) : '',
      el('div', { class: 'f' }, el('div', { class: 'lab' }, 'Sous-titres incrustés'), e.subtitle ? el('div', {}, e.subtitle.split(/[\\/]/).pop() + ' ', el('button', { class: 'link', onclick: () => set({ subtitle: '' }) }, 'Retirer')) : el('button', { class: 'btn', onclick: async () => { const p = await api.pickSubtitle(); if (p) set({ subtitle: p }); } }, 'Choisir un fichier SRT ou ASS')));
  };
  const close = () => { tok++; clearTimeout(timer); d.close(); };
  d.replaceChildren(el('div', { class: 'ed' }, el('h2', { id: 'edTitle' }, f.name), el('div', {}, view, trim, el('div', { class: 'two' }, el('label', {}, 'Début', from), el('label', {}, 'Fin', to)), keep), side,
    el('div', { class: 'edfoot' }, el('button', { class: 'btn', onclick: () => { Object.assign(e, NO_EDIT, { end: dur }); at = 0; opts(); sync(); show(); } }, "Revenir à l'original"), el('button', { class: 'btn', onclick: close }, 'Annuler'),
      el('button', { class: 'btn primary', onclick: () => { f.edits = { ...e, start: e.start < 0.02 ? 0 : e.start, end: e.end > dur - 0.02 ? 0 : e.end }; if (f.state === 'ok' || (f.state === 'err' && !f.dead)) { f.state = 'idle'; f.error = null; } close(); drawRow(f); footer(); } }, 'Appliquer'))));
  opts(); sync(); show(); d.showModal();
}

/* ---------- Démarrage ---------- */
function tools() { $('#tools').replaceChildren(...Object.entries(TOOLS).map(([k, t]) => el('button', { 'aria-pressed': String(k === S.tool), disabled: running, onclick: () => { if (running) return toast('Attendez la fin des conversions pour changer d\'outil.'); S.tool = k; files.forEach((f) => { if (f.state === 'ok' || (f.state === 'err' && !f.dead)) { f.state = 'idle'; f.error = null; } }); save(); tools(); panel(); render(); $('#panel').scrollTop = 0; } }, t.label))); }
const pick = async () => add(await api.pickFiles());
$('#add').onclick = $('#add2').onclick = pick; $('#go').onclick = go; $('#clear').onclick = () => { files = []; render(); };
$('#folder').onclick = async () => { const p = await api.pickFolder(S.outDir); if (p) { S.outDir = p; save(); footer(); } };
$('#same').onchange = (e) => { S.same = e.target.checked; save(); footer(); };
let depth = 0; const main = $('#drop'), isFile = (e) => e.dataTransfer?.types.includes('Files');
document.addEventListener('dragenter', (e) => { if (isFile(e)) { depth++; main.classList.add('over'); } });
document.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; main.classList.remove('over'); } });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; main.classList.remove('over'); add([...e.dataTransfer.files].map((f) => window.huri.pathOf(f)).filter(Boolean)); });
window.huri.onAdd(add);
(async () => {
  const r = await api.init(); C = r.formats; HW = r.hw; S.outDir = r.outDir;
  for (const [k, v] of Object.entries(r.saved || {})) if (k in S) S[k] = v && typeof v === 'object' ? { ...S[k], ...v } : v;
  if (!TOOLS[S.tool]) S.tool = 'convert';
  for (const k of ['convert', 'cut', 'merge']) if (!C.VIDEO[S[k].format]?.codecs.includes(S[k].codec)) Object.assign(S[k], { format: 'mp4', codec: 'h264' });
  tools(); panel(); render(); add(r.files);
})();
