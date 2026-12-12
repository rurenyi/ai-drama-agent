#!/usr/bin/env node
// 从 config.json 生成「360° 全景视频」API 工作流（模板只读，输出可直接 POST /prompt）。
// 输入一张 2:1 等距柱状全景图，输出一圈 360° 环绕短视频，作 MiniMax H3 镜头的背景参考（videos 槽 / <Video k>）。
//
// 用法:
//   node build_360_video.js --config <config.json> [--template <json>] [--out <api.json>]
//
// config.json 字段:
//   image           (必需) 已上传的柱状全景图文件名（build_panorama_image.js 的产物）
//   output_prefix   (可选) 输出前缀，默认 360studio
//   fps             (可选) 环绕视频帧率，默认沿用模板 12；合成帧率同步为它
//   total_duration  (可选) 环绕总时长(秒)，默认沿用模板 2
//   duration_per_image / start_yaw_deg / end_yaw_deg / fov_h / fov_w / speed_profile / vertical_mode (可选) 覆盖模板环绕参数
//   aspect_ratio / megapixels (可选) 输出画幅，默认沿用模板 16:9 / 0.6MP
//
// 注意: 本视频是「参考素材」不是成片，帧率不受 24fps 硬性约束（喂 H3 时按 force_rate 降采样）；
//       24fps 硬性只作用于镜头成片与最终成片。

const fs = require("fs");
const path = require("path");

function fail(msg) { console.error("错误: " + msg); process.exit(1); }
function arg(name, def) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : def;
}

const bundled = path.join(__dirname, "..", "assets", "panorama_to_360_video.json");
const templatePath = path.resolve(arg("template", process.env.H3_360_VIDEO_TEMPLATE || bundled));
if (!fs.existsSync(templatePath)) fail("找不到模板: " + templatePath + "\n请用 --template 指定 panorama_to_360_video.json");

const cfgArg = arg("config", "");
if (!cfgArg) fail("必须用 --config 指定 config.json");
const cfgPath = path.resolve(cfgArg);
if (!fs.existsSync(cfgPath)) fail("config 不存在: " + cfgPath);
const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
const outPath = path.resolve(arg("out", path.join(path.dirname(cfgPath), "sweep360_api.json")));

const wf = JSON.parse(fs.readFileSync(templatePath, "utf8"));
const N = { sweep: "7", combine: "8", load: "32", res: "45" };
for (const k of Object.values(N)) if (!wf[k]) fail("模板缺少节点 " + k + "，模板被改动或版本不符");

if (!cfg.image) fail("config.image 不能为空（已上传的柱状全景图文件名）");
wf[N.load].inputs.image = cfg.image;

// 输出画幅（参考视频，沿用模板 16:9 / 0.6MP 足矣）
if (cfg.aspect_ratio) wf[N.res].inputs.aspect_ratio = cfg.aspect_ratio;
if (cfg.megapixels !== undefined && cfg.megapixels !== null) wf[N.res].inputs.megapixels = Number(cfg.megapixels);

// 环绕参数
const fps = cfg.fps !== undefined && cfg.fps !== null ? Number(cfg.fps) : wf[N.sweep].inputs.fps;
wf[N.sweep].inputs.fps = fps;
wf[N.combine].inputs.frame_rate = fps; // 合成帧率与 sweep 一致，播放速度才正确
const numFields = ["total_duration", "duration_per_image", "start_yaw_deg", "end_yaw_deg", "fov_h", "fov_w"];
for (const f of numFields) if (cfg[f] !== undefined && cfg[f] !== null) wf[N.sweep].inputs[f] = Number(cfg[f]);
const strFields = ["speed_profile", "vertical_mode", "interpolation_mode", "vertical_pattern"];
for (const f of strFields) if (cfg[f]) wf[N.sweep].inputs[f] = cfg[f];

wf[N.combine].inputs.filename_prefix = cfg.output_prefix || "360studio";

// 悬空连线校验
for (const [id, node] of Object.entries(wf)) {
  for (const [k, v] of Object.entries(node.inputs || {})) {
    if (Array.isArray(v) && typeof v[0] === "string" && !wf[v[0]]) fail("悬空连线: " + id + "." + k + " → " + v[0]);
  }
}

fs.writeFileSync(outPath, JSON.stringify(wf, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ step: "build-360-video", out: outPath, image: cfg.image, fps, yaw: [wf[N.sweep].inputs.start_yaw_deg, wf[N.sweep].inputs.end_yaw_deg], prefix: wf[N.combine].inputs.filename_prefix }));
console.log("下一步:");
console.log('  1) 上传全景图: node .qoder/skills/comfyui-api/scripts/upload_asset.js --file "<场景_全景.png>" --name scene_pano.png');
console.log('  2) 提交(API图直提，含 /free): node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "' + outPath + '" --wait --timeout 300 --fetch "<目标>/场景_360.mp4" --kind video');
console.log('  3) 把 场景_360.mp4 上传后填进各镜头 config.json 的 videos 槽，提示词用 <Video k> 引用为背景环境锚（见 minimax-h3-video）');
