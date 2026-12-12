const fs = require('fs');
const path = require('path');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const configPath = arg('config', path.join(process.cwd(), 'config.json'));
const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const outPath = arg('out', path.join(path.dirname(configPath), 'workflow.json'));

const candidates = [
  arg('template', null),
  process.env.MINIMAX_H3_LONG_TEMPLATE,
  path.join(__dirname, '..', 'assets', 'Minimaxh3_video_generator_v2_long.json'),
].filter(Boolean);
const TEMPLATE = candidates.find(p => fs.existsSync(p));
if (!TEMPLATE) { console.error('ERROR: template not found, tried:\n' + candidates.join('\n')); process.exit(1); }

if (!cfg.prompt) { console.error('ERROR: config.prompt required'); process.exit(1); }
if (!cfg.guide_video) { console.error('ERROR: config.guide_video required (whole preceding shot, uploaded to ComfyUI input)'); process.exit(1); }
const dur = cfg.duration_seconds;
if (!(dur >= 2 && dur <= 15)) { console.error('ERROR: duration_seconds must be 2-15, got ' + dur); process.exit(1); }
const guideFrames = cfg.guide_frames ?? 22;
if ((guideFrames - 5) % 17 !== 0 || guideFrames < 5) {
  console.error('ERROR: guide_frames must satisfy (n-5)%17==0 (5/22/39/56...), got ' + guideFrames + '. MiniMaxH3AddGuide trims other lengths.');
  process.exit(1);
}

const g = JSON.parse(fs.readFileSync(TEMPLATE, 'utf8'));
const byId = Object.fromEntries(g.nodes.map(n => [String(n.id), n]));

const IMAGE_SLOT_NODES = { 1: 51, 2: 49, 3: 50, 4: 43, 5: 19, 6: 23, 7: 199, 8: 200, 9: 201 };
const IMAGE_SET_NODES = { 1: 5, 2: 6, 3: 7, 4: 17, 5: 20, 6: 22, 7: 202, 8: 203, 9: 204 };
const AUDIO_SLOT_NODES = { 1: 48, 2: 14, 3: 15 };

function setWidget(id, idxOrKey, value) {
  const n = byId[String(id)];
  if (!n) { console.error('ERROR: node missing in template: ' + id); process.exit(1); }
  n.widgets_values[idxOrKey] = value;
}

setWidget(263, 0, cfg.prompt);
setWidget(259, 0, dur);
// ResolutionSelector 的 aspect_ratio 是 COMBO 枚举，必须写完整标签；写错会在 /prompt 提交时才被队列校验
// 拒绝（node 252 value_not_in_list → submit rejected 400），整批渲染当场 batch_stop。
// 2026-12-10 实测踩坑：写成 "9:16 (Portrait)" 即被拒，正确值是 "9:16 (Portrait Widescreen)"。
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
const aspectRatio = cfg.aspect_ratio || '16:9 (Widescreen)';
if (!ASPECT_RATIOS.includes(aspectRatio)) {
  console.error('ERROR: aspect_ratio 必须是 ResolutionSelector 枚举里的完整标签，当前 ' + JSON.stringify(aspectRatio) + '\n合法值: ' + ASPECT_RATIOS.join(' | '));
  process.exit(1);
}
setWidget(252, 0, aspectRatio);
setWidget(252, 1, cfg.megapixels ?? 0.9);

// 参考图尺寸默认 match（用户裁定 2026-12-08）：模板快照里 265 号节点出厂为 max，
// max 走 2048px 短边参考管线、参考 token 全程参与采样，速度慢数倍且短剧实测效果不佳。
const refSize = cfg.ref_image_size ?? 'match';
if (refSize !== 'match' && refSize !== 'max') { console.error('ERROR: ref_image_size must be "match" or "max", got ' + refSize); process.exit(1); }
setWidget(265, 4, refSize);

for (const img of cfg.images || []) {
  const id = IMAGE_SLOT_NODES[img.slot];
  setWidget(id, 0, img.file);
  byId[String(id)].mode = cfg.bypass_images ? 4 : 0;
  byId[String(IMAGE_SET_NODES[img.slot])].mode = cfg.bypass_images ? 4 : 0;
}
for (const aud of cfg.audios || []) {
  const id = AUDIO_SLOT_NODES[aud.slot];
  setWidget(id, 0, aud.file);
  byId[String(id)].mode = 0;
}

for (const id of [419, 425]) {
  byId[String(id)].widgets_values.video = cfg.guide_video;
  byId[String(id)].mode = 0;
}
byId['425'].widgets_values.frame_load_cap = guideFrames;
setWidget(428, 0, 'a - ' + guideFrames);

const usedImg = new Set((cfg.images || []).map((i) => IMAGE_SLOT_NODES[i.slot]));
const usedSet = new Set((cfg.images || []).map((i) => IMAGE_SET_NODES[i.slot]));
const usedAud = new Set((cfg.audios || []).map((a) => AUDIO_SLOT_NODES[a.slot]));
let bypassed = 0;
for (const id of Object.values(IMAGE_SLOT_NODES)) if (!usedImg.has(id) && byId[String(id)] && byId[String(id)].mode !== 4) { byId[String(id)].mode = 4; bypassed++; }
for (const id of Object.values(IMAGE_SET_NODES)) if (!usedSet.has(id) && byId[String(id)] && byId[String(id)].mode !== 4) { byId[String(id)].mode = 4; bypassed++; }
for (const id of Object.values(AUDIO_SLOT_NODES)) if (!usedAud.has(id) && byId[String(id)] && byId[String(id)].mode !== 4) { byId[String(id)].mode = 4; bypassed++; }
console.log('未使用的参考槽已 bypass (mode=4): ' + bypassed + ' 个节点（模板占位图/占位音频不会混进 ref_images/ref_audios）');

const seed = cfg.seed ?? Math.floor(Math.random() * 2 ** 48);
setWidget(397, 0, seed);
cfg.seed = seed;

const tiling = cfg.highres_tiling ?? false;
if (tiling) console.log('WARN: highres_tiling=true with guide+refs crashes on installed comfyui-SelfLift (cond_video_latents shape mismatch). Keep false unless the node is patched.');
setWidget(397, 9, tiling);
cfg.highres_tiling = tiling;

const unload = cfg.upscaler_unload ?? false;
setWidget(397, 10, unload);
cfg.upscaler_unload = unload;

byId['364'].widgets_values.filename_prefix = cfg.output_prefix || 'long_shot';
// 帧率硬性 24fps（用户裁定）：强制写入，不接受 config 覆盖，不得因设备问题降帧率
byId['364'].widgets_values.frame_rate = 24;
const frameExpr = String(byId['250']?.widgets_values?.[0] ?? '');
if (!/%\s*17/.test(frameExpr) || !/\*\s*24\b/.test(frameExpr)) {
  console.error('ERROR: 节点250 帧数表达式必须按 24fps（round(a * 24)）换算，模板被改动或帧率不是 24，拒绝构建');
  process.exit(1);
}

fs.writeFileSync(outPath, JSON.stringify(g));
fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
console.log('template(readonly):', TEMPLATE);
console.log('out:', outPath);
console.log('duration:', dur, 's; megapixels:', cfg.megapixels ?? 0.9, '; seed:', seed, '; highres_tiling:', tiling, '; upscaler_unload:', unload);
console.log('ref_image_size:', refSize, '(default match; max = 2048px short-edge pipeline, several times slower)');
console.log('fps: 24 (hard requirement; frame_rate=24 enforced, x24 frame expression verified)');
console.log('guide video:', cfg.guide_video, '(419 full load -> 428 "a - ' + guideFrames + '" -> 425 last ' + guideFrames + ' frames + audio -> 404 AddGuide)');