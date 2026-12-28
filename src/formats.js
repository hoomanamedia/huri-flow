'use strict';
// Catalogue des formats, partagé entre le moteur et l'interface.
const TEXT_SUBS = ['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'];
const mp4 = { muxer: 'mp4', audio: 'aac', subs: 'mov_text', faststart: true, multi: true, hdr: true, copyV: ['h264', 'hevc', 'av1', 'mpeg4'], copyA: ['aac', 'mp3', 'ac3', 'eac3', 'alac'] };
const CODECS = { h264: 'H.264', hevc: 'H.265 (HEVC)', av1: 'AV1', vp9: 'VP9', prores: 'ProRes', mpeg4: 'MPEG-4 (Xvid)', wmv: 'WMV 8', mpeg2: 'MPEG-2', theora: 'Theora', mxf: 'MPEG-2 4:2:2' };
const VIDEO = {
  mp4: { ...mp4, label: 'MP4', note: 'Lisible partout', ext: 'mp4', codecs: ['h264', 'hevc', 'av1'] },
  mov: { ...mp4, label: 'MOV', note: 'Final Cut, QuickTime', ext: 'mov', muxer: 'mov', codecs: ['h264', 'hevc', 'prores'], copyV: ['h264', 'hevc', 'mpeg4', 'prores', 'mjpeg', 'dnxhd'], copyA: ['aac', 'mp3', 'ac3', 'alac', 'pcm_s16le', 'pcm_s24le'] },
  mkv: { label: 'MKV', note: 'Garde pistes et sous-titres', ext: 'mkv', muxer: 'matroska', audio: 'aac', subs: 'copy', multi: true, hdr: true, codecs: ['h264', 'hevc', 'av1', 'vp9'], copyV: ['h264', 'hevc', 'av1', 'vp9', 'vp8', 'mpeg4', 'mpeg2video', 'mpeg1video', 'vc1', 'theora', 'prores', 'mjpeg'], copyA: ['aac', 'mp3', 'ac3', 'eac3', 'dts', 'truehd', 'flac', 'opus', 'vorbis', 'pcm_s16le', 'pcm_s24le', 'alac', 'mp2'] },
  webm: { label: 'WebM', note: 'Sites web', ext: 'webm', muxer: 'webm', audio: 'opus', subs: 'webvtt', multi: true, codecs: ['vp9', 'av1'], copyV: ['vp9', 'vp8', 'av1'], copyA: ['opus', 'vorbis'] },
  avi: { label: 'AVI', note: 'Anciens lecteurs', ext: 'avi', muxer: 'avi', audio: 'mp3', cfr: true, codecs: ['mpeg4', 'h264'], copyV: ['mpeg4', 'mjpeg'], copyA: ['mp3', 'ac3'] },
  wmv: { label: 'WMV', note: 'Windows Media', ext: 'wmv', muxer: 'asf', audio: 'wma', cfr: true, codecs: ['wmv'], copyV: ['wmv1', 'wmv2', 'wmv3', 'vc1'], copyA: ['wmav1', 'wmav2'] },
  m4v: { ...mp4, label: 'M4V', note: 'iTunes, Apple TV', ext: 'm4v', codecs: ['h264', 'hevc'], copyV: ['h264', 'hevc'], copyA: ['aac', 'ac3', 'alac'] },
  mpg: { label: 'MPG', note: 'MPEG-2', ext: 'mpg', muxer: 'mpeg', audio: 'mp2', std: true, codecs: ['mpeg2'], copyV: ['mpeg2video', 'mpeg1video'], copyA: ['mp2', 'ac3'] },
  vob: { label: 'VOB', note: 'DVD, 720 × 576', ext: 'vob', muxer: 'dvd', audio: 'ac3', std: true, codecs: ['mpeg2'] },
  ts: { label: 'TS', note: 'Diffusion TV', ext: 'ts', muxer: 'mpegts', audio: 'aac', multi: true, codecs: ['h264', 'hevc', 'mpeg2'], std: true, copyV: ['h264', 'hevc', 'mpeg2video'], copyA: ['aac', 'mp3', 'ac3', 'mp2'] },
  m2ts: { label: 'M2TS', note: 'Blu-ray, AVCHD', ext: 'm2ts', muxer: 'mpegts', audio: 'ac3', std: true, codecs: ['h264', 'hevc'], copyV: ['h264', 'hevc'], copyA: ['ac3'] },
  flv: { label: 'FLV', note: 'Flash', ext: 'flv', muxer: 'flv', audio: 'flv', codecs: ['h264'], copyV: ['h264'], copyA: ['aac', 'mp3'] },
  '3gp': { label: '3GP', note: 'Anciens mobiles', ext: '3gp', muxer: '3gp', audio: 'aac', codecs: ['h264'], copyV: ['h264'], copyA: ['aac'] },
  ogv: { label: 'OGV', note: 'Ogg Theora', ext: 'ogv', muxer: 'ogg', audio: 'vorbis', cfr: true, codecs: ['theora'], copyV: ['theora'], copyA: ['vorbis', 'opus'] },
  mxf: { label: 'MXF', note: 'Montage broadcast', ext: 'mxf', muxer: 'mxf', audio: 'mxf', std: true, codecs: ['mxf'] },
};
const AUDIO = {
  mp3: { label: 'MP3', note: 'Lisible partout', ext: 'mp3', codec: 'mp3', muxer: 'mp3', kbps: true },
  m4a: { label: 'M4A', note: 'Apple, AAC', ext: 'm4a', codec: 'aac', muxer: 'ipod', kbps: true },
  wav: { label: 'WAV', note: 'Sans perte, montage', ext: 'wav', codec: 'pcm', muxer: 'wav' },
  flac: { label: 'FLAC', note: 'Sans perte, compressé', ext: 'flac', codec: 'flac', muxer: 'flac' },
  alac: { label: 'ALAC', note: 'Sans perte, Apple', ext: 'm4a', codec: 'alac', muxer: 'ipod' },
  aac: { label: 'AAC', note: 'Flux brut', ext: 'aac', codec: 'aac', muxer: 'adts', kbps: true },
  ogg: { label: 'OGG', note: 'Vorbis', ext: 'ogg', codec: 'vorbis', muxer: 'ogg', kbps: true },
  opus: { label: 'Opus', note: 'Voix, très léger', ext: 'opus', codec: 'opus', muxer: 'opus', kbps: true },
  wma: { label: 'WMA', note: 'Windows Media', ext: 'wma', codec: 'wma', muxer: 'asf', kbps: true },
  aiff: { label: 'AIFF', note: 'Sans perte, Mac', ext: 'aiff', codec: 'pcmbe', muxer: 'aiff' },
  ac3: { label: 'AC3', note: 'Home cinéma', ext: 'ac3', codec: 'ac3', muxer: 'ac3', kbps: true },
};
const PRESETS = [
  { group: 'Appareils', items: [
    { id: 'iphone', label: 'iPhone et iPad', set: { format: 'mp4', codec: 'hevc', maxShort: 1080, fps: 0, quality: 2, audioKbps: 192 } },
    { id: 'android', label: 'Android', set: { format: 'mp4', codec: 'h264', maxShort: 1080, fps: 0, quality: 1, audioKbps: 192 } },
    { id: 'tv', label: 'Téléviseur 4K', set: { format: 'mp4', codec: 'hevc', maxShort: 2160, fps: 0, quality: 2, audioKbps: 256 } },
    { id: 'console', label: 'PlayStation, Xbox', set: { format: 'mp4', codec: 'h264', maxShort: 1080, fps: 60, quality: 2, audioKbps: 256 } },
    { id: 'dvd', label: 'Lecteur DVD', set: { format: 'vob', codec: 'mpeg2', maxShort: 0, fps: 0, quality: 2, audioKbps: 224 } }] },
  { group: 'En ligne', items: [
    { id: 'youtube', label: 'YouTube', set: { format: 'mp4', codec: 'h264', maxShort: 2160, fps: 60, quality: 3, audioKbps: 320 } },
    { id: 'social', label: 'Instagram, TikTok', set: { format: 'mp4', codec: 'h264', maxShort: 1080, fps: 30, quality: 2, audioKbps: 192 } },
    { id: 'site', label: 'Site web', set: { format: 'webm', codec: 'vp9', maxShort: 1080, fps: 30, quality: 1, audioKbps: 128 } }] },
  { group: 'Montage', items: [
    { id: 'prores', label: 'ProRes 422 HQ', set: { format: 'mov', codec: 'prores', maxShort: 0, fps: 0, quality: 3, audioKbps: 320 } }] },
];
const INPUT_EXT = ('mp4 m4v mov qt mkv webm avi divx xvid wmv asf flv f4v mpg mpeg mpe m1v m2v vob ts mts m2ts m2t tp trp 3gp 3g2 ogv ogm mxf gxf dv rm rmvb amv mjpeg mjpg y4m nut wtv dvr-ms h264 264 hevc h265 265 ivf gif apng '
  + 'mp3 m4a aac wav wave flac ogg oga opus wma aif aiff aifc ac3 eac3 dts mka caf amr ape wv mp2 au spx tta m4b').split(' ');
module.exports = { TEXT_SUBS, CODECS, VIDEO, AUDIO, PRESETS, INPUT_EXT };
