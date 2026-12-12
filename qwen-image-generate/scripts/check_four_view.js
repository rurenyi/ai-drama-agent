#!/usr/bin/env node
// 校验四视图成片（宽松验收）：唯一硬性 FAIL 是区块数不为 4（粘连/缺视图）。
// 画布尺寸不符仅 WARN；四视图齐全、角色形象一致由目视确认；
// 全身比例/特写占比/白底/地面线不再检查（地面线仅在内部排除，避免干扰区块计数）。
// 用法: node check_four_view.js <png> [--expect 2048x1024] [--json]（--expect 省略时默认 2048x1024）
// 退出码: 0 通过（可含警告），1 不合格。
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function parseArgs(argv) {
  const out = { file: null, expect: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--expect') out.expect = argv[++i];
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (!out.file) out.file = a;
    else throw new Error(`未知参数: ${a}`);
  }
  return out;
}

function decodePNG(buf) {
  const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) throw new Error('不是 PNG 文件');
  let off = 8;
  let ihdr = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        compression: data[10],
        filter: data[11],
        interlace: data[12],
      };
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  if (!ihdr) throw new Error('缺少 IHDR');
  if (ihdr.bitDepth !== 8) throw new Error(`暂不支持 bitDepth=${ihdr.bitDepth}`);
  if (ihdr.compression !== 0 || ihdr.filter !== 0) throw new Error('不支持的压缩/滤波方式');
  if (ihdr.interlace !== 0) throw new Error('暂不支持隔行扫描 PNG');
  const chMap = { 0: 1, 2: 3, 4: 2, 6: 4 };
  const channels = chMap[ihdr.colorType];
  if (!channels) throw new Error(`不支持的 colorType=${ihdr.colorType}`);

  const { width, height } = ihdr;
  const bpp = channels;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length < (stride + 1) * height) throw new Error('PNG 数据不完整');

  const pixels = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = pixels.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      switch (filter) {
        case 0: break;
        case 1: v = (v + a) & 0xff; break;
        case 2: v = (v + b) & 0xff; break;
        case 3: v = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          v = (v + pr) & 0xff;
          break;
        }
        default: throw new Error(`未知 PNG filter=${filter}`);
      }
      cur[x] = v;
    }
    prev = cur;
  }
  return { width, height, channels, pixels };
}

function analyze(png, expect) {
  const { width, height, channels, pixels } = png;
  const stride = width * channels;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 512));
  const gw = Math.ceil(width / step);
  const gh = Math.ceil(height / step);

  const isInk = (x, y) => {
    const i = y * stride + x * channels;
    if (channels >= 3) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      return r < 240 || g < 240 || b < 240;
    }
    return pixels[i] < 240;
  };

  const rows = [];
  for (let gy = 0; gy < gh; gy++) {
    const y = Math.min(height - 1, gy * step);
    let count = 0;
    for (let gx = 0; gx < gw; gx++) {
      if (isInk(Math.min(width - 1, gx * step), y)) count++;
    }
    rows.push(count);
  }

  // 全宽横向细线（地平线）检测
  const lineRows = new Set();
  const lineGroups = [];
  for (let gy = 0; gy < gh; gy++) {
    if (rows[gy] / gw >= 0.85) {
      lineGroups.push(gy);
    } else if (lineGroups.length) {
      if (lineGroups.length <= 5 && lineGroups[0] > gh * 0.4) lineGroups.forEach((r) => lineRows.add(r));
      lineGroups.length = 0;
    }
  }
  if (lineGroups.length) {
    if (lineGroups.length <= 5 && lineGroups[0] > gh * 0.4) lineGroups.forEach((r) => lineRows.add(r));
  }

  const colInk = new Array(gw).fill(0);
  for (let gy = 0; gy < gh; gy++) {
    if (lineRows.has(gy)) continue;
    const y = Math.min(height - 1, gy * step);
    for (let gx = 0; gx < gw; gx++) {
      if (isInk(Math.min(width - 1, gx * step), y)) colInk[gx]++;
    }
  }

  const segments = [];
  let start = -1;
  for (let gx = 0; gx <= gw; gx++) {
    const ink = gx < gw && colInk[gx] > 0;
    if (ink && start < 0) start = gx;
    if (!ink && start >= 0) {
      segments.push({ x0: start, x1: gx - 1 });
      start = -1;
    }
  }

  const panelCells = gw / 4;
  const wideSegments = segments.filter((s) => s.x1 - s.x0 + 1 >= Math.max(2, gw * 0.02));
  const segInfo = wideSegments.map((s) => {
    let minX = s.x1, maxX = s.x0, minY = gh, maxY = 0;
    for (let gy = 0; gy < gh; gy++) {
      if (lineRows.has(gy)) continue;
      const y = Math.min(height - 1, gy * step);
      let hit = false;
      for (let gx = s.x0; gx <= s.x1; gx++) {
        if (isInk(Math.min(width - 1, gx * step), y)) {
          if (gx < minX) minX = gx;
          if (gx > maxX) maxX = gx;
          hit = true;
        }
      }
      if (hit) {
        if (gy < minY) minY = gy;
        if (gy > maxY) maxY = gy;
      }
    }
    const w = Math.max(0, maxX - minX + 1);
    const h = Math.max(0, maxY - minY + 1);
    return {
      x0: s.x0, x1: s.x1,
      panelW: (s.x1 - s.x0 + 1) * step,
      bboxW: w, bboxH: h,
      widthRatio: panelCells ? w / panelCells : 0,
      heightRatio: h / gh,
    };
  });

  const checks = [];
  const push = (level, name, detail) => checks.push({ level, name, detail });

  if (expect) {
    const [ew, eh] = String(expect).split('x').map(Number);
    if (width !== ew || height !== eh) push('WARN', '画布尺寸', `期望 ${ew}x${eh}，实际 ${width}x${height}（仅提示，不作为不合格项）`);
    else push('OK', '画布尺寸', `${width}x${height}`);
  } else {
    push('OK', '画布尺寸', `${width}x${height}`);
  }

  if (wideSegments.length === 4) {
    push('OK', '区块数量', '检测到 4 个内容区块，无粘连');
  } else {
    push('FAIL', '区块数量', `检测到 ${wideSegments.length} 个内容区块（要求 4 个且互不粘连，区块之间需留纯白间隔）`);
  }

  if (lineRows.size) {
    push('INFO', '横向细线', `检测到 ${lineRows.size} 行贯穿全图的横向细线，已在区块统计中排除，不作为不合格项`);
  }
  push('INFO', '目视确认', '脚本只查画布与区块粘连；请目视确认：① 四视图齐全（正面/侧面/背面全身+面部特写）② 角色形象与原图一致 ③ 区块间无粘连重叠');

  return { checks, segments: segInfo };
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`错误: ${e.message}`);
    process.exit(1);
  }
  if (args.help || !args.file) {
    console.log('用法: node check_four_view.js <png> [--expect 2048x1024] [--json]（--expect 默认 2048x1024）');
    process.exit(args.help ? 0 : 1);
  }
  const file = path.resolve(args.file);
  if (!fs.existsSync(file)) {
    console.error(`错误: 找不到文件 ${file}`);
    process.exit(1);
  }

  let result;
  try {
    const png = decodePNG(fs.readFileSync(file));
    result = analyze(png, args.expect || '2048x1024');
  } catch (e) {
    console.error(`错误: 解析失败 - ${e.message}`);
    process.exit(1);
  }

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`检查: ${file}`);
    for (const c of result.checks) {
      const mark = c.level === 'OK' ? '✓' : c.level === 'WARN' ? '!' : c.level === 'INFO' ? 'i' : '✗';
      console.log(`  ${mark} [${c.name}] ${c.detail}`);
    }
  }

  const failed = result.checks.filter((c) => c.level === 'FAIL');
  if (!args.json) {
    console.log(failed.length ? `结果: 不合格（${failed.length} 项失败）` : '结果: 通过');
  }
  process.exit(failed.length ? 1 : 0);
}

main();
