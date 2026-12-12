#!/usr/bin/env node
// 逐帧运动量分析：检测 24fps 成片里的顿挫（judder）
// 用法: node motion_judder.js <视频1.mp4> [视频2.mp4 ...]
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function series(file) {
  const r = spawnSync('ffmpeg', [
    '-hide_banner', '-nostats', '-i', file,
    '-vf', 'format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG',
    '-f', 'null', '-'
  ], { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' });
  return parse(r.stderr || '');
}

function parse(log) {
  const out = [];
  let cur = null;
  for (const line of log.split(/\r?\n/)) {
    const m = line.match(/frame:(\d+)\s+pts:\d+\s+pts_time:([\d.]+)/);
    if (m) { cur = +m[1]; continue; }
    const y = line.match(/YAVG=([\d.]+)/);
    if (y && cur !== null) out.push(+y[1]);
  }
  return out;
}

function analyze(s) {
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  let v0 = 0;
  for (const x of s) v0 += (x - mean) ** 2;
  v0 /= s.length;
  const sd = Math.sqrt(v0);
  const acf = l => {
    let t = 0;
    for (let i = l; i < s.length; i++) t += (s[i] - mean) * (s[i - l] - mean);
    return t / Math.max(1, s.length - l) / v0;
  };
  // 顿挫度：lag1 自相关越负、变异系数越大 → 运动越"一顿一顿"
  return { mean, sd, cv: sd / mean, acf1: acf(1), acf2: acf(2), acf3: acf(3), n: s.length };
}

for (const f of process.argv.slice(2)) {
  if (!fs.existsSync(f)) { console.log('缺失:', f); continue; }
  const s = series(f);
  if (!s.length) { console.log('无数据:', f); continue; }
  const a = analyze(s);
  console.log(
    f.replace(/.*剧集./, ''),
    '| n=' + a.n,
    'mean=' + a.mean.toFixed(2),
    'cv=' + a.cv.toFixed(3),
    'acf1=' + a.acf1.toFixed(3),
    'acf2=' + a.acf2.toFixed(3),
    'acf3=' + a.acf3.toFixed(3)
  );
}
