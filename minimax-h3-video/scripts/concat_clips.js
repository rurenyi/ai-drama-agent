#!/usr/bin/env node
// 拼接多个 MiniMax H3 片段；先检查每段 ≤15 秒，再无损拼接（参数不一致时自动重编码）。
// 用法: node concat_clips.js --out <输出.mp4> [--reencode] [--allow-long <片段>] <片段1> <片段2> [...]
// --allow-long 用于已由 minimax-h3-long-shot 拼好的整条长镜头成片（本身 >15s 属正常），只豁免时长上限，帧率仍硬性校验。
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const MAX_SEGMENT_SECONDS = 15.3; // 15s 对应 362 帧 = 15.08s，留一点帧对齐余量

function parseArgs(argv) {
  const out = { clips: [], reencode: false, allowLong: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') out.out = argv[++i];
    else if (a === '--reencode') out.reencode = true;
    else if (a === '--allow-long') out.allowLong.add(path.basename(path.resolve(argv[++i])));
    else if (a === '--help' || a === '-h') out.help = true;
    else out.clips.push(a);
  }
  return out;
}

function fail(msg) {
  console.error(`错误: ${msg}`);
  process.exit(1);
}

function probe(file) {
  const r = spawnSync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-show_entries', 'stream=codec_type,width,height,r_frame_rate',
    '-of', 'json', file,
  ], { encoding: 'utf8' });
  if (r.error) fail(`无法运行 ffprobe: ${r.error.message}（请确认 ffmpeg 已加入 PATH）`);
  if (r.status !== 0) fail(`ffprobe 读取失败: ${file}\n${r.stderr}`);
  const j = JSON.parse(r.stdout);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  return {
    duration: Number(j.format && j.format.duration),
    width: v && v.width,
    height: v && v.height,
    fps: v && v.r_frame_rate,
    hasAudio: (j.streams || []).some((s) => s.codec_type === 'audio'),
  };
}

function concatQuote(p) {
  return `'${path.resolve(p).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
}

function runFfmpeg(args, label) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.error) fail(`无法运行 ffmpeg: ${r.error.message}`);
  if (r.status !== 0) {
    console.error(`ffmpeg ${label}失败:\n${r.stderr}`);
    return false;
  }
  return true;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    fail(e.message);
  }
  if (args.help || !args.out || args.clips.length < 2) {
    console.log('用法: node concat_clips.js --out <输出.mp4> [--reencode] [--allow-long <片段>] <片段1> <片段2> [...]');
    process.exit(args.help ? 0 : 1);
  }

  const clips = args.clips.map((p) => path.resolve(p));
  for (const f of clips) if (!fs.existsSync(f)) fail(`找不到片段: ${f}`);

  const infos = clips.map((f) => probe(f));
  let problem = false;
  infos.forEach((info, i) => {
    const name = path.basename(clips[i]);
    // 帧率硬性 24fps（用户裁定）：非 24fps 片段拒绝拼接，不得因设备问题降帧率
    const [num, den] = String(info.fps || '').split('/').map(Number);
    const fpsVal = den ? num / den : num;
    if (!Number.isFinite(fpsVal) || fpsVal !== 24) {
      console.error(`✗ ${name}: 帧率 ${info.fps} 不是 24fps（硬性要求），拒绝拼接；请查因重渲，不得降帧率`);
      problem = true;
    }
    if (!Number.isFinite(info.duration)) {
      console.error(`✗ ${name}: 读不到时长`);
      problem = true;
    } else if (info.duration > MAX_SEGMENT_SECONDS) {
      if (args.allowLong.has(name)) {
        console.log(`✓ ${name}: ${info.duration.toFixed(2)}s（--allow-long 豁免单段上限）${info.width}x${info.height}${info.hasAudio ? ' 带音频' : ''}`);
      } else {
        console.error(`✗ ${name}: ${info.duration.toFixed(2)}s 超过单段上限 15s，请先拆成多个片段再拼接（长镜头成片可加 --allow-long）`);
        problem = true;
      }
    } else {
      console.log(`✓ ${name}: ${info.duration.toFixed(2)}s ${info.width}x${info.height}${info.hasAudio ? ' 带音频' : ''}`);
    }
  });
  if (problem) process.exit(1);

  const first = infos[0];
  const mismatch = infos.some(
    (i) => i.width !== first.width || i.height !== first.height || i.fps !== first.fps || i.hasAudio !== first.hasAudio
  );
  if (mismatch) console.log('! 片段分辨率/帧率/音轨不一致，将使用重编码拼接');

  const listFile = path.join(os.tmpdir(), `concat_${Date.now()}.txt`);
  fs.writeFileSync(listFile, clips.map((f) => `file ${concatQuote(f)}`).join('\n') + '\n', 'utf8');

  const out = path.resolve(args.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const useReencode = args.reencode || mismatch;

  let ok;
  if (!useReencode) {
    ok = runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', out], '无损拼接');
    if (!ok) {
      console.log('! 无损拼接失败，改用重编码');
      ok = runFfmpeg([
        '-f', 'concat', '-safe', '0', '-i', listFile,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '24',
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out,
      ], '重编码拼接');
    }
  } else {
    ok = runFfmpeg([
      '-f', 'concat', '-safe', '0', '-i', listFile,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '24',
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out,
    ], '重编码拼接');
  }

  fs.unlinkSync(listFile);
  if (!ok) process.exit(1);

  const total = infos.reduce((s, i) => s + (i.duration || 0), 0);
  console.log(`已生成: ${out}`);
  console.log(`片段: ${clips.length} 段，合计约 ${total.toFixed(2)}s（${useReencode ? '重编码' : '无损 copy'}）`);
}

main();
