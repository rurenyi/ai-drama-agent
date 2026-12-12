#!/usr/bin/env node
"use strict";
// 按 prompt_id 从 ComfyUI 取回产物（GET /history 定位 + GET /view 下载，不去 output 目录翻文件）。
// 用法: node fetch_output.js --prompt-id <id> --dest <目标文件或目录> [--kind video|image|any] [--index N] [--list]
// 视频默认优先 -audio 后缀（含对白音轨）；同前缀多轮序号文件必须按 prompt_id 定位。
// --list 只列出本轮产物不下载。退出码: 0 成功 / 1 参数或下载失败 / 2 无产物或任务不在 history。
const api = require("./comfy_api.js");
const fs = require("fs");
const path = require("path");

function arg(k, d) { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; }
function has(k) { return process.argv.includes("--" + k); }
const pid = arg("prompt-id");
if (!pid) { console.error("用法: node fetch_output.js --prompt-id <id> --dest <目标文件或目录> [--kind video|image|any] [--index N] [--list]"); process.exit(1); }

(async () => {
  const h = await api.history(pid);
  if (!h.record) { console.error(JSON.stringify({ ok: false, reason: "prompt_id 不在 history（服务重启过或 id 错误）", prompt_id: pid })); process.exit(2); }
  const files = api.outputsOf(h.record);
  if (has("list")) { console.log(JSON.stringify({ prompt_id: pid, files: files.map((f) => f.filename) })); return; }
  const dest = arg("dest");
  if (!dest) { console.error("错误: 缺 --dest"); process.exit(1); }
  const kind = arg("kind", "any");
  let pool = files;
  if (kind === "video") pool = files.filter((f) => /\.(mp4|webm|mkv)$/i.test(f.filename));
  else if (kind === "image") pool = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.filename));
  const idx = arg("index");
  const pick = idx !== undefined ? pool[+idx] : api.pickOutput(files, kind);
  if (!pick) { console.error(JSON.stringify({ ok: false, reason: "无匹配产物", kind, files: files.map((f) => f.filename) })); process.exit(2); }
  const target = fs.existsSync(dest) && fs.statSync(dest).isDirectory() ? path.join(dest, pick.filename) : dest;
  const d = await api.download(pick, target);
  if (!d.ok) { console.error(JSON.stringify({ ok: false, reason: "download " + d.status })); process.exit(1); }
  console.log(JSON.stringify({ ok: true, file: pick.filename, dest: d.dest, bytes: d.bytes }));
})().catch((e) => { console.error("FAIL " + e.message); process.exit(1); });