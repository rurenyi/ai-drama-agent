#!/usr/bin/env node
"use strict";

// 用法:
//   node build_workflow.js --template <Minimaxh3_video_generator_v2.json> --config <config.json> [--out <workflow.json>]
// 始终复制模板再修改，绝不改动模板原文件。素材上传由调用方通过 comfyui-api/scripts/upload_asset.js（裸 HTTP API）完成。

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function fail(msg) {
  console.error("错误: " + msg);
  process.exit(1);
}

// ResolutionSelector 节点 aspect_ratio 的全部合法枚举标签（写错会在提交时 400）
const ASPECT_RATIOS = [
  "1:1 (Square)",
  "2:3 (Portrait Photo)",
  "3:2 (Photo)",
  "3:4 (Portrait Standard)",
  "4:3 (Standard)",
  "9:16 (Portrait Widescreen)",
  "16:9 (Widescreen)",
  "21:9 (Ultrawide)",
];

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--template" || a === "--config" || a === "--out") out[a.slice(2)] = argv[++i];
    else if (a === "-h" || a === "--help") out.help = true;
    else out._.push(a);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || (!args.config && !args._.length)) {
  console.log("用法: node build_workflow.js --template <模板.json> --config <config.json> [--out <workflow.json>]");
  console.log("未指定 --template 时依次尝试 $MINIMAX_H3_TEMPLATE、skill 内 assets/Minimaxh3_video_generator_v2.json、./工作流/MiniMaxH3_参考图生视频.json");
  process.exit(args.help ? 0 : 1);
}

const cfgPath = path.resolve(args.config || args._[0]);
if (!fs.existsSync(cfgPath)) fail("找不到配置文件: " + cfgPath);
const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));

const bundledTemplate = path.join(__dirname, "..", "assets", "Minimaxh3_video_generator_v2.json");
const templatePath = path.resolve(
  args.template ||
    process.env.MINIMAX_H3_TEMPLATE ||
    (fs.existsSync(bundledTemplate)
      ? bundledTemplate
      : path.join(process.cwd(), "工作流", "MiniMaxH3_参考图生视频.json"))
);
if (!fs.existsSync(templatePath)) {
  fail("找不到模板文件: " + templatePath + "\n请用 --template 指定 Minimaxh3_video_generator_v2.json 的路径");
}

const outPath = path.resolve(args.out || path.join(path.dirname(cfgPath), "workflow.json"));
if (path.resolve(templatePath) === outPath) fail("输出路径不能和模板相同，模板必须保持只读");

const templateBuf = fs.readFileSync(templatePath);
const wf = JSON.parse(templateBuf.toString("utf8"));
const byId = Object.fromEntries(wf.nodes.map((n) => [n.id, n]));
const incoming = {};
for (const l of wf.links || []) (incoming[l[3]] ||= []).push(l);

function upstreamOf(setNodeId, types) {
  for (const l of incoming[setNodeId] || []) {
    const src = byId[l[1]];
    if (src && types.includes(src.type)) return src;
  }
  return null;
}

function slotMap(prefix, loaderTypes) {
  const map = {};
  for (const n of wf.nodes) {
    if (n.type !== "SetNode") continue;
    const name = String(n.widgets_values?.[0] ?? "");
    const m = name.match(new RegExp("^" + prefix + "(\\d+)$"));
    if (!m) continue;
    const loader = upstreamOf(n.id, loaderTypes);
    if (!loader) fail("槽位 " + name + " 找不到来源加载节点");
    map[Number(m[1])] = { set: n, loader };
  }
  return map;
}

const imageSlots = slotMap("图像", ["LoadImage"]);
const audioSlots = slotMap("参考音频", ["LoadAudio"]);
const videoSlots = slotMap("参考视频", ["VHS_LoadVideo"]);

const norm = (e) => (typeof e === "string" ? { file: e } : e || {});
const images = (cfg.images || []).map(norm);
const audios = (cfg.audios || []).map(norm);
const videos = (cfg.videos || []).map(norm);

const counts = [
  [images.length, 9, "参考图"],
  [audios.length, 3, "参考音频"],
  [videos.length, 3, "参考视频"],
];
for (const [n, max, label] of counts) if (n > max) fail(label + "最多 " + max + " 个，当前 " + n);
if (images.length + audios.length + videos.length > 12) fail("图+视频+音频合计不得超过 12 个素材");
if (images.length + videos.length === 0) fail("至少需要 1 张参考图或 1 段参考视频");

function assignSlots(entries, max, label) {
  const used = new Set();
  const bySlot = {};
  for (const e of entries) {
    if (e.slot === undefined || e.slot === null) continue;
    const s = Number(e.slot);
    if (!Number.isInteger(s) || s < 1 || s > max) fail(label + "的 slot 必须在 1-" + max + " 之间: " + e.slot);
    if (used.has(s)) fail(label + " slot " + s + " 重复");
    bySlot[s] = e;
    used.add(s);
  }
  let next = 1;
  for (const e of entries) {
    if (e.slot !== undefined && e.slot !== null) continue;
    while (used.has(next)) next++;
    if (next > max) fail(label + "数量超出可用槽位");
    bySlot[next] = e;
    used.add(next);
  }
  return bySlot;
}

function setLoaderValue(loader, file) {
  if (loader.type === "LoadImage") loader.widgets_values[0] = file;
  else if (loader.type === "LoadAudio") loader.widgets_values[0] = file;
  else if (loader.type === "VHS_LoadVideo") loader.widgets_values.video = file;
  else fail("不支持的加载节点类型: " + loader.type);
}

function clearLoaderValue(loader) {
  if (loader.type === "VHS_LoadVideo") loader.widgets_values.video = "";
  else loader.widgets_values[0] = "None";
}

function applySlots(slots, bySlot, max, label) {
  let enabled = 0;
  for (let s = 1; s <= max; s++) {
    const slot = slots[s];
    if (!slot) fail("模板缺少 " + label + "槽位 " + s);
    const entry = bySlot[s];
    if (entry) {
      if (!entry.file) fail(label + "槽位 " + s + " 缺少 file");
      setLoaderValue(slot.loader, entry.file);
      slot.loader.mode = 0;
      slot.set.mode = 0;
      enabled++;
    } else {
      clearLoaderValue(slot.loader);
      slot.loader.mode = 4;
      slot.set.mode = 4;
    }
  }
  return enabled;
}

const imageBySlot = assignSlots(images, 9, "参考图");
const audioBySlot = assignSlots(audios, 3, "参考音频");
const videoBySlot = assignSlots(videos, 3, "参考视频");

const nImages = applySlots(imageSlots, imageBySlot, 9, "图像");
const nAudios = applySlots(audioSlots, audioBySlot, 3, "参考音频");
const nVideos = applySlots(videoSlots, videoBySlot, 3, "参考视频");

function findNode(pred, desc) {
  const n = wf.nodes.find(pred);
  if (!n) fail("模板里找不到节点: " + desc);
  return n;
}

if (!cfg.prompt) fail("config.prompt 不能为空");
findNode((n) => n.type === "Text", "Text(提示词)").widgets_values[0] = cfg.prompt;

const resNode = findNode((n) => n.type === "ResolutionSelector", "ResolutionSelector");
if (cfg.aspect_ratio) {
  // ResolutionSelector 的 aspect_ratio 是 COMBO 枚举，必须写完整标签；写错会在 /prompt 提交时才被
  // 队列校验拒绝（node 252 value_not_in_list → submit rejected 400），整批渲染当场 batch_stop。
  // 2026-12-10 实测踩坑：写成 "9:16 (Portrait)" 即被拒，正确值是 "9:16 (Portrait Widescreen)"。
  if (!ASPECT_RATIOS.includes(cfg.aspect_ratio)) {
    fail(
      "aspect_ratio 必须是 ResolutionSelector 枚举里的完整标签，当前 " + JSON.stringify(cfg.aspect_ratio) +
      "\n合法值: " + ASPECT_RATIOS.join(" | ")
    );
  }
  resNode.widgets_values[0] = cfg.aspect_ratio;
}
if (cfg.megapixels !== undefined && cfg.megapixels !== null) resNode.widgets_values[1] = Number(cfg.megapixels);
resNode.widgets_values[2] = 32;

const duration = Number(cfg.duration_seconds ?? cfg.duration);
if (!Number.isFinite(duration) || duration < 2 || duration > 15) {
  fail("duration_seconds 需在 2-15 之间，当前 " + cfg.duration_seconds);
}
const durNode = findNode(
  (n) => n.type === "PrimitiveFloat" && (String(n.title || "").includes("时长") || n.id === 259),
  "PrimitiveFloat(视频时长)"
);
durNode.widgets_values[0] = duration;

const refNode = findNode((n) => n.type === "MiniMaxH3ReferenceToVideo", "MiniMaxH3ReferenceToVideo");
// 参考图尺寸默认 match（用户裁定 2026-12-08）：max 走 2048px 短边参考管线、参考 token 全程参与采样，
// 速度慢数倍且短剧实测效果不佳；仅特殊需要时在 config 显式写 ref_image_size:"max" 覆盖。
const refSize = cfg.ref_image_size ?? "match";
if (refSize !== "match" && refSize !== "max") fail('ref_image_size 只能是 "match" 或 "max"，当前 ' + refSize);
refNode.widgets_values[4] = refSize;

const samplerNode = findNode((n) => n.type === "SelfLiftH3Sampler", "SelfLiftH3Sampler");
if (cfg.seed !== undefined && cfg.seed !== null) samplerNode.widgets_values[0] = Number(cfg.seed);
else samplerNode.widgets_values[0] = Math.floor(Math.random() * 2 ** 47);
const seed = samplerNode.widgets_values[0];
samplerNode.widgets_values[9] = cfg.highres_tiling ?? false;
samplerNode.widgets_values[10] = cfg.upscaler_unload ?? false;
if (samplerNode.widgets_values_named) {
  samplerNode.widgets_values_named.highres_tiling = samplerNode.widgets_values[9];
  samplerNode.widgets_values_named.upscaler_unload = samplerNode.widgets_values[10];
}
cfg.seed = seed;
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");

const outNode = findNode((n) => n.type === "VHS_VideoCombine", "VHS_VideoCombine");
outNode.widgets_values.filename_prefix = cfg.output_prefix || cfg.slug || path.basename(path.dirname(cfgPath));
// 帧率硬性 24fps（用户裁定）：强制写入，不接受 config 覆盖，不得因设备问题降帧率
outNode.widgets_values.frame_rate = 24;
const frameExprNode = wf.nodes.find(
  (n) => n.type === "ComfyMathExpression" && /%\s*17/.test(String(n.widgets_values?.[0] ?? ""))
);
if (!frameExprNode || !/\*\s*24\b/.test(String(frameExprNode.widgets_values[0]))) {
  fail("帧数表达式必须按 24fps（round(a * 24)）换算，模板被改动或帧率不是 24，拒绝构建");
}

function framesFor(seconds) {
  const f = Math.max(5, Math.round(seconds * 24));
  return f + ((5 - (f % 17)) % 17);
}

fs.writeFileSync(outPath, JSON.stringify(wf, null, 1), "utf8");

const frames = framesFor(duration);
const uploads = [
  ...Object.entries(imageBySlot).map(([s, e]) => ({ kind: "image", slot: s, ...e, tag: "<Picture " + s + ">" })),
  ...Object.entries(audioBySlot).map(([s, e]) => ({ kind: "audio", slot: s, ...e, tag: "<Audio " + s + ">" })),
  ...Object.entries(videoBySlot).map(([s, e]) => ({ kind: "video", slot: s, ...e, tag: "<Video " + s + ">" })),
];

console.log("模板(只读): " + templatePath);
console.log("  快照 sha256:" + crypto.createHash("sha256").update(templateBuf).digest("hex").slice(0, 12) + " · " + templateBuf.length + " bytes");
console.log("输出: " + outPath);
console.log(
  "槽位: 图 " + nImages + "/9, 音频 " + nAudios + "/3, 视频 " + nVideos + "/3" +
    "（总 " + (nImages + nAudios + nVideos) + "/12）"
);
console.log("时长: " + duration + "s -> " + frames + " 帧 (" + (frames / 24).toFixed(2) + "s)");
console.log("帧率: 24fps（硬性，frame_rate=24 已强制，帧数表达式 ×24 已校验）");
console.log("分辨率: " + resNode.widgets_values[0] + " / " + resNode.widgets_values[1] + "MP / multiple=32");
console.log("参考图尺寸: " + refSize + "（默认 match；max 为 2048 短边参考管线，速度慢数倍，仅特殊需要显式指定）");
console.log("种子: " + seed + "（已回写 config.json）");
console.log("稳定开关: highres_tiling=" + samplerNode.widgets_values[9] + ", upscaler_unload=" + samplerNode.widgets_values[10] + "（默认关闭）");
console.log("输出前缀: " + outNode.widgets_values.filename_prefix);
console.log("");
console.log("素材（如尚未上传，先用 comfyui-api/scripts/upload_asset.js 上传，再确认文件名一致）:");
for (const u of uploads) {
  console.log("  " + u.tag + "  [" + u.kind + "]  " + u.file + (u.source ? "   <- " + u.source : ""));
}
console.log("");
console.log("下一步（裸 HTTP API，走 comfyui-api 技能脚本，不走 MCP）:");
console.log('  转 API 图: node .qoder/skills/comfyui-api/scripts/ui2api.js --in "' + outPath.replace(/\\/g, "/") + '" --out "<同目录>/api.json"');
console.log('  上传素材: node .qoder/skills/comfyui-api/scripts/upload_asset.js --file <本地路径> --name <ASCII名>');
console.log('  提交(自动先 /free): node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "<api.json>"');
console.log('  挂起等待: run_in_background node .qoder/skills/minimax-h3-video/scripts/wait_completion.js --prompt-id <pid>');
console.log('  取回成片: node .qoder/skills/comfyui-api/scripts/fetch_output.js --prompt-id <pid> --dest "<镜头目录>/镜头N.mp4" --kind video');
console.log('  批量镜头直接用: node .qoder/skills/minimax-h3-video/scripts/render_batch.js --project "剧集/<项目名>" --from N --to M --total T');
