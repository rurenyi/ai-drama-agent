#!/usr/bin/env node
// 运动重采样（MCI）：把 H3 输出里"每 2-3 帧蹦一下"的顿挫摊平成匀速运动
// 原理：minterpolate 做运动补偿插值到 48fps，取奇数帧（即合成出的中间帧）重排为 24fps，
//       画面时间轴整体前移半帧，故音频同步延后 21ms，末尾以 -shortest 收齐。
// 用法: node mci_smooth.js <输入.mp4> <输出.mp4>
const { spawnSync } = require('child_process');

const [src, dst] = process.argv.slice(2);
if (!src || !dst) { console.error('用法: node mci_smooth.js <输入.mp4> <输出.mp4>'); process.exit(1); }

const vf = "minterpolate=fps=48:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,select=mod(n\\,2),setpts=N/24/TB";
const r = spawnSync('ffmpeg', [
  '-hide_banner', '-nostats', '-y', '-i', src,
  '-vf', vf, '-r', '24',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-af', 'adelay=21:21:all=1', '-c:a', 'aac', '-b:a', '160k',
  '-shortest', dst
], { stdio: 'inherit' });
process.exit(r.status || 0);
