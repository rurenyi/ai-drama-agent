#!/usr/bin/env node
// 以一份已 strip 的 H3 API 图为基准，按新 config 换素材/提示词/时长/种子/前缀，产出可直接 enqueue 的新 API 图。
// 支持参考图/参考音频数量与基准不同：缺的槽位新建 LoadImage/LoadAudio 并接 ref 连线，多的槽位删节点并断连线。
// 用法: node retarget_api_graph.js --base <api.json> --config <config.json> [--out <api.json>]
// 参考视频槽位不支持增删：config.videos 非空或基准含 VHS_LoadVideo 时请走完整 build_workflow + strip 流程。
'use strict';

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base' || a === '--config' || a === '--out') out[a.slice(2)] = argv[++i];
    else if (a === '-h' || a === '--help') out.help = true;
    else throw new Error(`未知参数: ${a}`);
  }
  return out;
}

function fail(msg) {
  console.error(`错误: ${msg}`);
  process.exit(1);
}

// ResolutionSelector 节点 aspect_ratio 的全部合法枚举标签（写错会在提交时 400）
const ASPECT_RATIOS = [
  '1:1 (Square)',
  '2:3 (Portrait Photo)',
  '3:2 (Photo)',
  '3:4 (Portrait Standard)',
  '4:3 (Standard)',
  '9:16 (Portrait Widescreen)',
  '16:9 (Widescreen)',
  '21:9 (Ultrawide)',
];

function readJson(p) {
  if (!fs.existsSync(p)) fail(`找不到文件: ${p}`);
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    fail(`JSON 解析失败: ${p} - ${e.message}`);
  }
}

function findOne(graph, classType) {
  const hits = Object.entries(graph).filter(([, n]) => n.class_type === classType);
  if (hits.length !== 1) fail(`基准图里 ${classType} 节点应有且仅有 1 个，实际 ${hits.length} 个`);
  return hits[0];
}

function assignSlots(entries, max, label) {
  const used = new Set();
  const bySlot = {};
  for (const e of entries) {
    if (e.slot === undefined || e.slot === null) continue;
    const s = Number(e.slot);
    if (!Number.isInteger(s) || s < 1 || s > max) fail(`${label}的 slot 必须在 1-${max} 之间: ${e.slot}`);
    if (used.has(s)) fail(`${label} slot ${s} 重复`);
    bySlot[s] = e;
    used.add(s);
  }
  let next = 1;
  for (const e of entries) {
    if (e.slot !== undefined && e.slot !== null) continue;
    while (used.has(next)) next++;
    if (next > max) fail(`${label}数量超出可用槽位`);
    bySlot[next] = e;
    used.add(next);
  }
  return bySlot;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    fail(e.message);
  }
  if (args.help || !args.base || !args.config) {
    console.log('用法: node retarget_api_graph.js --base <已strip的api.json> --config <config.json> [--out <api.json>]');
    process.exit(args.help ? 0 : 1);
  }

  const basePath = path.resolve(args.base);
  const cfgPath = path.resolve(args.config);
  const graph = readJson(basePath);
  const cfg = readJson(cfgPath);

  if ((cfg.videos || []).length) fail('retarget 不支持参考视频槽位，请走 build_workflow.js + comfyui-api/scripts/ui2api.js 完整流程');
  if (Object.values(graph).some((n) => n.class_type === 'VHS_LoadVideo')) {
    fail('基准图含参考视频节点，retarget 不支持，请走完整 build + strip 流程');
  }

  const [refId, refNode] = findOne(graph, 'MiniMaxH3ReferenceToVideo');
  // 孤海批量开关助手是 UI 辅助节点，无输入输出、不参与推理，API 图里直接移除
  for (const [id, n] of Object.entries(graph)) if (n.class_type === '忽略多组孤海') delete graph[id];
  const [, textNode] = findOne(graph, 'Text');
  const [, durNode] = findOne(graph, 'PrimitiveFloat');
  const [, outNode] = findOne(graph, 'VHS_VideoCombine');
  const [, samplerNode] = findOne(graph, 'SelfLiftH3Sampler');

  const norm = (e) => (typeof e === 'string' ? { file: e } : e || {});
  const images = (cfg.images || []).map(norm);
  const audios = (cfg.audios || []).map(norm);
  if (images.length > 9) fail(`参考图最多 9 个，当前 ${images.length}`);
  if (audios.length > 3) fail(`参考音频最多 3 个，当前 ${audios.length}`);
  if (images.length + audios.length > 12) fail('图+音频合计不得超过 12 个素材');
  if (!images.length) fail('至少需要 1 张参考图');
  if (!cfg.prompt) fail('config.prompt 不能为空');
  const duration = Number(cfg.duration_seconds ?? cfg.duration);
  if (!Number.isFinite(duration) || duration < 2 || duration > 15) fail(`duration_seconds 需在 2-15 之间，当前 ${cfg.duration_seconds}`);

  // 基准槽位：ref 连线反查加载节点
  function currentSlots(refPrefix, classType) {
    const map = {};
    for (const [key, val] of Object.entries(refNode.inputs)) {
      const m = key.match(new RegExp('^' + refPrefix + '\\.(\\w+)_(\\d+)$'));
      if (!m || !Array.isArray(val)) continue;
      const src = graph[val[0]];
      if (!src || src.class_type !== classType) fail(`基准图 ${key} 指向的不是 ${classType}: ${val[0]}`);
      map[Number(m[2]) + 1] = val[0];
    }
    return map;
  }
  const curImages = currentSlots('ref_images', 'LoadImage');
  const curAudios = currentSlots('ref_audios', 'LoadAudio');

  let nextId = Math.max(...Object.keys(graph).map(Number)) + 1;
  const added = [];
  const removed = [];

  function applyKind(bySlot, cur, max, refPrefix, classType, inputKey, label) {
    for (let s = 1; s <= max; s++) {
      const refKey = `${refPrefix}.${refPrefix === 'ref_images' ? 'ref_image' : 'ref_audio'}_${s - 1}`;
      const entry = bySlot[s];
      const curId = cur[s];
      if (entry) {
        if (!entry.file) fail(`${label}槽位 ${s} 缺少 file`);
        let id = curId;
        if (!id) {
          id = String(nextId++);
          graph[id] = { class_type: classType, inputs: { [inputKey]: entry.file }, _meta: { title: `${label}${s}` } };
          added.push(`${label}${s} -> 节点${id} (${entry.file})`);
        } else {
          graph[id].inputs[inputKey] = entry.file;
        }
        refNode.inputs[refKey] = [id, 0];
      } else if (curId) {
        delete graph[curId];
        delete refNode.inputs[refKey];
        removed.push(`${label}${s} (节点${curId})`);
      }
    }
  }

  applyKind(assignSlots(images, 9, '参考图'), curImages, 9, 'ref_images', 'LoadImage', 'image', '图像');
  applyKind(assignSlots(audios, 3, '参考音频'), curAudios, 3, 'ref_audios', 'LoadAudio', 'audio', '音频');

  textNode.inputs.text = cfg.prompt;
  durNode.inputs.value = duration;
  outNode.inputs.filename_prefix = cfg.output_prefix || cfg.slug || path.basename(path.dirname(cfgPath));
  // 帧率硬性 24fps（用户裁定）：强制写入并校验帧数表达式，不接受 config 覆盖
  outNode.inputs.frame_rate = 24;
  const exprNode = Object.values(graph).find(
    (n) => n.class_type === 'ComfyMathExpression' &&
      Object.values(n.inputs || {}).some((v) => typeof v === 'string' && /%\s*17/.test(v))
  );
  const exprStr = exprNode && Object.values(exprNode.inputs).find((v) => typeof v === 'string' && /%\s*17/.test(v));
  if (!exprStr || !/\*\s*24\b/.test(exprStr)) {
    fail('帧数表达式必须按 24fps（round(a * 24)）换算，基准图被改动或帧率不是 24，拒绝 retarget');
  }
  if (cfg.aspect_ratio || cfg.megapixels !== undefined) {
    const [, resNode] = findOne(graph, 'ResolutionSelector');
    if (cfg.aspect_ratio) {
      // 枚举标签写错会在 /prompt 提交时才被队列校验拒绝（value_not_in_list → 400），这里提前拦下
      if (!ASPECT_RATIOS.includes(cfg.aspect_ratio)) {
        fail('aspect_ratio 必须是 ResolutionSelector 枚举里的完整标签，当前 ' + JSON.stringify(cfg.aspect_ratio) + '\n合法值: ' + ASPECT_RATIOS.join(' | '));
      }
      resNode.inputs.aspect_ratio = cfg.aspect_ratio;
    }
    if (cfg.megapixels !== undefined && cfg.megapixels !== null) resNode.inputs.megapixels = Number(cfg.megapixels);
  }
  // 参考图尺寸默认 match（用户裁定 2026-12-08），max 仅在 config 显式指定时使用
  const refSize = cfg.ref_image_size ?? 'match';
  if (refSize !== 'match' && refSize !== 'max') fail('ref_image_size 只能是 "match" 或 "max"，当前 ' + refSize);
  refNode.inputs.ref_image_size = refSize;

  const seed = cfg.seed !== undefined && cfg.seed !== null ? Number(cfg.seed) : Math.floor(Math.random() * 2 ** 47);
  samplerNode.inputs.seed = seed;
  samplerNode.inputs.highres_tiling = cfg.highres_tiling ?? false;
  samplerNode.inputs.upscaler_unload = cfg.upscaler_unload ?? false;
  cfg.seed = seed;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');

  const outPath = path.resolve(args.out || path.join(path.dirname(cfgPath), 'workflow_api.json'));
  if (outPath === basePath) fail('输出路径不能和基准图相同');
  fs.writeFileSync(outPath, JSON.stringify(graph, null, 1) + '\n', 'utf8');

  const frames = Math.max(5, Math.round(duration * 24));
  const aligned = frames + ((5 - (frames % 17)) % 17);
  console.log(`基准: ${basePath}`);
  console.log(`输出: ${outPath}`);
  console.log(`槽位: 图 ${images.length}/9, 音频 ${audios.length}/3（新增 ${added.length}，移除 ${removed.length}）`);
  for (const line of added) console.log('  + ' + line);
  for (const line of removed) console.log('  - ' + line);
  console.log(`时长: ${duration}s -> ${aligned} 帧 (${(aligned / 24).toFixed(2)}s)`);
  console.log('帧率: 24fps（硬性，frame_rate=24 已强制，帧数表达式 ×24 已校验）');
  console.log(`种子: ${seed}（已回写 config）`);
  console.log(`输出前缀: ${outNode.inputs.filename_prefix}`);
  console.log('下一步（裸 HTTP API，不走 MCP）: node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "' + outPath.replace(/\\/g, '/') + '"（自动先 /free）');
  console.log('  长视频挂 wait_completion.js 门铃等通知；取回: fetch_output.js --prompt-id <pid> --dest <镜头N.mp4> --kind video（-audio.mp4 才含对白音轨）');
}

main();