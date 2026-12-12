#!/usr/bin/env node
// 通用出图检查：尺寸、是否空白/全黑、可选纯白背景。
// 用法: node check_image.js <png> [--expect 1536x864] [--white-bg] [--json]
// 退出码: 0 通过（可含警告），1 不合格。语义正确性仍需 Read 目视确认。
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function parseArgs(argv) {
  const out = { file: null, expect: null, whiteBg: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--expect') out.expect = argv[++i];
    else if (a === '--white-bg') out.whiteBg = true;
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

function analyze(png, expect, whiteBg) {
  const { width, height, channels, pixels } = png;
  const stride = width * channels;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 512));
  const isWhite = (x, y) => {
    const i = y * stride + x * channels;
    if (channels >= 3) {
      return pixels[i] >= 240 && pixels[i + 1] >= 240 && pixels[i + 2] >= 240;
    }
    return pixels[i] >= 240;
  };

  let total = 0;
  let sum = 0;
  let sumSq = 0;
  let minLum = 255;
  let maxLum = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      total++;
      const i = y * stride + x * channels;
      const lum = channels >= 3
        ? 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
        : pixels[i];
      sum += lum;
      sumSq += lum * lum;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
  }
  const avgLum = sum / total;
  const stdLum = Math.sqrt(Math.max(0, sumSq / total - avgLum * avgLum));

  const checks = [];
  const push = (level, name, detail) => checks.push({ level, name, detail });

  if (expect) {
    const [ew, eh] = String(expect).split('x').map(Number);
    if (width !== ew || height !== eh) push('FAIL', '画布尺寸', `期望 ${ew}x${eh}，实际 ${width}x${height}`);
    else push('OK', '画布尺寸', `${width}x${height}`);
  } else {
    push('OK', '画布尺寸', `${width}x${height}`);
  }

  if (stdLum < 3) push('FAIL', '内容', `画面几乎为单一颜色（明暗标准差 ${stdLum.toFixed(1)}），疑似空白或渲染失败`);
  else if (avgLum < 5) push('FAIL', '亮度', `平均亮度 ${avgLum.toFixed(1)}，画面可能全黑`);
  else push('OK', '内容', `平均亮度 ${avgLum.toFixed(1)}，明暗标准差 ${stdLum.toFixed(1)}，范围 ${minLum.toFixed(0)}–${maxLum.toFixed(0)}`);

  if (whiteBg) {
    const patch = 6;
    const gw = Math.ceil(width / step);
    const gh = Math.ceil(height / step);
    const corners = [[0, 0], [gw - patch, 0], [0, gh - patch], [gw - patch, gh - patch]];
    const whites = corners.map(([cx, cy]) => {
      let t = 0, w = 0;
      for (let gy = cy; gy < cy + patch; gy++) {
        for (let gx = cx; gx < cx + patch; gx++) {
          const x = Math.min(width - 1, Math.max(0, gx) * step);
          const y = Math.min(height - 1, Math.max(0, gy) * step);
          t++;
          if (isWhite(x, y)) w++;
        }
      }
      return w / t;
    });
    const minWhite = Math.min(...whites);
    if (minWhite >= 0.9) push('OK', '纯白背景', `四角白占比最低 ${(minWhite * 100).toFixed(0)}%`);
    else push('FAIL', '纯白背景', `四角白占比最低 ${(minWhite * 100).toFixed(0)}%（需≥90%）`);
  }

  push('INFO', '语义检查', '脚本只做客观检查，画面内容/文字/人物一致性请用 Read 目视确认');

  return checks;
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
    console.log('用法: node check_image.js <png> [--expect 1536x864] [--white-bg] [--json]');
    process.exit(args.help ? 0 : 1);
  }
  const file = path.resolve(args.file);
  if (!fs.existsSync(file)) {
    console.error(`错误: 找不到文件 ${file}`);
    process.exit(1);
  }

  let checks;
  try {
    checks = analyze(decodePNG(fs.readFileSync(file)), args.expect, args.whiteBg);
  } catch (e) {
    console.error(`错误: 解析失败 - ${e.message}`);
    process.exit(1);
  }

  if (args.json) {
    console.log(JSON.stringify({ checks }, null, 2));
  } else {
    console.log(`检查: ${file}`);
    for (const c of checks) {
      const mark = c.level === 'OK' ? '✓' : c.level === 'WARN' ? '!' : c.level === 'INFO' ? 'i' : '✗';
      console.log(`  ${mark} [${c.name}] ${c.detail}`);
    }
  }
  const failed = checks.filter((c) => c.level === 'FAIL');
  if (!args.json) console.log(failed.length ? `结果: 不合格（${failed.length} 项失败）` : '结果: 通过');
  process.exit(failed.length ? 1 : 0);
}

main();
