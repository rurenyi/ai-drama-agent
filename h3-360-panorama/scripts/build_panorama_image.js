#!/usr/bin/env node
// 从 config.json 生成「H3 360° 全景图」API 工作流（模板只读，输出可直接 POST /prompt）。
// 产出 2:1 等距柱状全景图（5632×2816），供 build_360_video.js 转成 360° 环绕参考视频。
//
// 用法:
//   node build_panorama_image.js --config <config.json> [--template <json>] [--out <api.json>]
//
// config.json 字段:
//   prompt        (必需) 场景文字描述；模板内置 LLM 会把它扩写成完整 360° 球面全景提示词
//   images        (可选) 已上传的参考图文件名数组，最多 4 张（如场景主视角图）；纯文生全景可省略
//   seed          (可选) 省略则随机并回写 config
//   output_prefix (可选) 输出前缀，默认 minimax_h3_360_image
//   enable_pe     (可选) 提示词增强开关，默认 true；模板设计下 false 会产出空提示词，勿关

const fs = require("fs");
const path = require("path");

function fail(msg) { console.error("错误: " + msg); process.exit(1); }
function arg(name, def) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : def;
}

const bundled = path.join(__dirname, "..", "assets", "h3_360_panorama_image.json");
const templatePath = path.resolve(arg("template", process.env.H3_360_PANORAMA_TEMPLATE || bundled));
if (!fs.existsSync(templatePath)) fail("找不到模板: " + templatePath + "\n请用 --template 指定 h3_360_panorama_image.json");

const cfgArg = arg("config", "");
if (!cfgArg) fail("必须用 --config 指定 config.json");
const cfgPath = path.resolve(cfgArg);
if (!fs.existsSync(cfgPath)) fail("config 不存在: " + cfgPath);
const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
const outPath = path.resolve(arg("out", path.join(path.dirname(cfgPath), "panorama_api.json")));

const wf = JSON.parse(fs.readFileSync(templatePath, "utf8"));

// 关键节点 id（对应 assets 模板）
const N = {
  enablePE: "283",           // PrimitiveBoolean 开启提示词增强
  seed: "285",               // easy seed
  save: "288",               // SaveImage
  textGen: "287:268",        // TextGenerateV2（扩写提示词，images.image1..4）
  promptReplace: "287:270",  // StringReplace，.replace = 用户场景描述（替换 {input text}）
  cond: "287:280",           // MiniMaxH3ImageConditioning（images.image_0..3，width/height）
};
// 参考图槽位 → LoadImage 节点 / textGen 输入键 / cond 输入键（注意 3↔454、4↔453 的交叉映射）
const REF_SLOTS = [
  { load: "451", tg: "images.image1", cond: "images.image_0" },
  { load: "452", tg: "images.image2", cond: "images.image_1" },
  { load: "454", tg: "images.image3", cond: "images.image_2" },
  { load: "453", tg: "images.image4", cond: "images.image_3" },
];

for (const k of Object.values(N)) if (!wf[k]) fail("模板缺少节点 " + k + "，模板被改动或版本不符");
if (!cfg.prompt || !String(cfg.prompt).trim()) fail("config.prompt 不能为空（场景文字描述）");

// 提示词增强：默认开启；用户描述写进 StringReplace.replace，由内置 LLM 扩成 360° 全景提示词
const enablePE = cfg.enable_pe === undefined ? true : !!cfg.enable_pe;
wf[N.enablePE].inputs.value = enablePE;
if (!enablePE) console.error("警告: enable_pe=false 时模板会输出空提示词，通常应保持 true");
wf[N.promptReplace].inputs.replace = String(cfg.prompt);

// 种子
wf[N.seed].inputs.seed = (cfg.seed !== undefined && cfg.seed !== null)
  ? Number(cfg.seed)
  : Math.floor(Math.random() * 2 ** 31);
const seed = wf[N.seed].inputs.seed;

// 输出前缀
wf[N.save].inputs.filename_prefix = cfg.output_prefix || "minimax_h3_360_image";

// 参考图（0–4 张）：给图的槽写入文件名；未用的槽删除 LoadImage 并断开 textGen/cond 连线
const imgs = (cfg.images || [])
  .map((x) => (typeof x === "string" ? x : x && x.file))
  .filter(Boolean);
if (imgs.length > 4) fail("参考图最多 4 张，当前 " + imgs.length);
let dropped = 0;
for (let i = 0; i < REF_SLOTS.length; i++) {
  const slot = REF_SLOTS[i];
  if (imgs[i]) {
    wf[slot.load].inputs.image = imgs[i];
  } else {
    delete wf[slot.load];
    delete wf[N.textGen].inputs[slot.tg];
    delete wf[N.cond].inputs[slot.cond];
    dropped++;
  }
}

// 悬空连线校验：任何 ["nodeId", idx] 指向的节点必须仍存在
for (const [id, node] of Object.entries(wf)) {
  for (const [k, v] of Object.entries(node.inputs || {})) {
    if (Array.isArray(v) && typeof v[0] === "string" && !wf[v[0]]) {
      fail("悬空连线: 节点 " + id + " 的 " + k + " 指向已删除节点 " + v[0]);
    }
  }
}

fs.writeFileSync(outPath, JSON.stringify(wf, null, 2) + "\n", "utf8");
if (cfg.seed !== seed) { cfg.seed = seed; fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", "utf8"); }

console.log(JSON.stringify({ step: "build-panorama", out: outPath, seed, refs: imgs.length, dropped_slots: dropped, template: path.basename(templatePath) }));
console.log("下一步:");
console.log('  1) 上传参考图(可省): node .qoder/skills/comfyui-api/scripts/upload_asset.js --file "<场景主视角图>" --name scene_ref.png');
console.log('  2) 提交(API图直提，含 /free): node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "' + outPath + '" --wait --timeout 420 --fetch "<目标>/场景_全景.png" --kind image');
console.log('  3) 全景图转 360 视频: node .qoder/skills/h3-360-panorama/scripts/build_360_video.js --config <config.json>');
