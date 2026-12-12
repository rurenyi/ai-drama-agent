#!/usr/bin/env node
"use strict";
// 上传素材到 ComfyUI input 目录（图片/音频/视频通用）。
// 用法: node upload_asset.js --file <本地绝对路径> --name <ASCII文件名> [--mime <type>]
// 输出 JSON: {ok, name, status}。文件名必须 ASCII（中文文件名 LoadImage 可能枚举不到）。
const path = require("path");
const api = require("./comfy_api.js");

function arg(k, d) { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; }
const file = arg("file"), name = arg("name");
if (!file || !name) { console.error("用法: node upload_asset.js --file <本地路径> --name <ASCII文件名>"); process.exit(1); }
if (!/^[\x20-\x7e]+$/.test(name)) { console.error("错误: 上传文件名必须 ASCII: " + name); process.exit(1); }

(async () => {
  const r = await api.upload(path.resolve(file), name, arg("mime") || api.mimeOf(file));
  console.log(JSON.stringify({ ok: r.ok, name: r.name, status: r.status }));
  process.exit(r.ok ? 0 : 1);
})().catch((e) => { console.error("FAIL " + e.message); process.exit(1); });