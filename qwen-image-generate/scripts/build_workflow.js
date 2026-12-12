#!/usr/bin/env node
// 生成 Qwen-Image 2.1 API 工作流（只写任务临时目录，绝不写 ComfyUI workflow 目录）。
// 用法: node build_workflow.js --config <config.json> [--mode generic|four-view] [--out <workflow_api.json>]
//   generic   文生图 / 单张参考图通用出图（默认）
//   four-view 角色四视图：必须有参考图，画布固定 2048x1024，提示词默认取 assets/four_view_prompt.txt
'use strict';

const fs = require('fs');
const path = require('path');

const SKILL_ROOT = path.resolve(__dirname, '..');
const DEFAULT_FOUR_VIEW_PROMPT_FILE = path.join(SKILL_ROOT, 'assets', 'four_view_prompt.txt');

// 512 起步、8 的倍数；16:9 等比例贴近常见出图尺寸
const ASPECTS = {
  '16:9': [1536, 864],
  '3:2': [1536, 1024],
  '4:3': [1280, 960],
  '1:1': [1024, 1024],
  '9:16': [864, 1536],
  '2:3': [1024, 1536],
  '3:4': [960, 1280],
  '2:1': [2048, 1024],
  '21:9': [2016, 864],
};

const MODES = ['generic', 'four-view'];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--config') out.config = argv[++i];
    else if (a === '--mode') out.mode = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`未知参数: ${a}`);
  }
  return out;
}

function fail(msg) {
  console.error(`错误: ${msg}`);
  process.exit(1);
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    fail(e.message);
  }
  if (args.help || !args.config) {
    console.log('用法: node build_workflow.js --config <config.json> [--mode generic|four-view] [--out <workflow_api.json>]');
    process.exit(args.help ? 0 : 1);
  }

  const mode = args.mode || 'generic';
  if (!MODES.includes(mode)) fail(`不支持的 mode: ${mode}（可选 ${MODES.join(', ')}）`);
  const fourView = mode === 'four-view';

  const cfgPath = path.resolve(args.config);
  if (!fs.existsSync(cfgPath)) fail(`找不到 config: ${cfgPath}`);
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  } catch (e) {
    fail(`config.json 解析失败: ${e.message}`);
  }

  const image = (cfg.image || '').trim();
  if (fourView && !image) fail('config.json 缺少 image（已上传到 ComfyUI input/ 的文件名）');
  if (image && /[^\x20-\x7e]/.test(image)) {
    console.warn(`警告: image 不是 ASCII 文件名（${image}），上传时建议指定 ASCII 文件名`);
  }

  let prompt = (cfg.prompt || '').trim();
  let width;
  let height;
  if (fourView) {
    // 画布固定 2048x1024（4 区块各约 512 宽），不接受 config 覆盖，避免尺寸随机导致验收阈值失配
    width = 2048;
    height = 1024;
    if (cfg.width !== undefined || cfg.height !== undefined) {
      console.warn('警告: 画布固定 2048x1024，config 的 width/height 已忽略');
    }
    if (!prompt) {
      if (!fs.existsSync(DEFAULT_FOUR_VIEW_PROMPT_FILE)) fail(`找不到默认提示词: ${DEFAULT_FOUR_VIEW_PROMPT_FILE}`);
      prompt = fs.readFileSync(DEFAULT_FOUR_VIEW_PROMPT_FILE, 'utf8').trim();
    }
  } else {
    if (!prompt) fail('config.json 缺少 prompt');
    width = Number(cfg.width || 0);
    height = Number(cfg.height || 0);
    if (!width || !height) {
      const aspect = String(cfg.aspect || '16:9');
      const preset = ASPECTS[aspect];
      if (!preset) fail(`不支持的 aspect: ${aspect}（可选 ${Object.keys(ASPECTS).join(', ')}）`);
      [width, height] = preset;
    }
    if (width % 8 || height % 8) fail('width/height 必须是 8 的倍数');
    if (width < 512 || height < 512) fail('width/height 过小');
  }

  const steps = Number(cfg.steps || 25);
  const seed = cfg.seed !== undefined && cfg.seed !== null && Number.isFinite(Number(cfg.seed))
    ? Number(cfg.seed)
    : Math.floor(Math.random() * 2 ** 31);
  const prefix = (cfg.output_prefix || (fourView ? 'character_four_view' : 'qwen_image')).trim();
  const resolution = fourView ? Math.min(width, height) : Number(cfg.resolution || Math.min(width, height));

  const graph = {
    507: {
      class_type: 'UNETLoader',
      inputs: { unet_name: 'qwen_image_2.1_int8_convrot.safetensors', weight_dtype: 'default' },
    },
    508: {
      class_type: 'CLIPLoader',
      inputs: { clip_name: 'qwen3vl_8b_int8_convrot.safetensors', type: 'qwen_image', device: 'default' },
    },
    509: { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_2.1_vae_bf16.safetensors' } },
    510: { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    514: { class_type: 'QwenImage21Cache', inputs: { device: 'auto', dtype: 'default', model: ['507', 0] } },
    515: {
      class_type: 'TextEncodeQwenImage21',
      inputs: {
        prompt,
        negative_prompt: fourView ? '' : (cfg.negative_prompt || '').trim(),
        resolution,
        clip: ['508', 0],
        vae: ['509', 0],
      },
    },
    513: {
      class_type: 'ComfySwitchNode',
      inputs: fourView
        ? { switch: true, on_false: ['515', 2], on_true: ['510', 0] }
        : { switch: true, on_true: ['510', 0] },
    },
    512: {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps,
        cfg: 1,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1,
        model: ['514', 0],
        positive: ['515', 0],
        negative: ['515', 1],
        latent_image: ['513', 0],
      },
    },
    511: { class_type: 'VAEDecode', inputs: { samples: ['512', 0], vae: ['509', 0] } },
    506: {
      class_type: 'SaveImageAdvanced',
      inputs: {
        filename_prefix: prefix,
        format: 'png',
        'format.bit_depth': '8-bit',
        'format.input_color_space': 'sRGB',
        images: ['511', 0],
      },
    },
  };

  if (image) {
    graph[470] = {
      class_type: 'LoadImage',
      inputs: { image },
      _meta: { title: fourView ? '角色原图' : '参考图' },
    };
    graph[515].inputs['images.image_1'] = ['470', 0];
  }

  const outPath = path.resolve(args.out || path.join(path.dirname(cfgPath), 'workflow_api.json'));
  try {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(graph, null, 2) + '\n', 'utf8');
  } catch (e) {
    fail(`写入失败: ${e.message}`);
  }

  console.log(`已生成: ${outPath}`);
  console.log(`模式: ${fourView ? '四视图' : image ? `参考图生成（参考图 ${image}）` : '文生图'}`);
  console.log(`画布: ${width}x${height}（${((width * height) / 1e6).toFixed(2)} MP）/ 种子: ${seed} / 步数: ${steps}`);
  if (fourView) {
    console.log(`参考图: ${image}`);
  } else {
    const preview = prompt.length > 60 ? `${prompt.slice(0, 60)}…` : prompt;
    console.log(`提示词: ${preview}`);
  }
  console.log(`输出前缀: ${prefix}（实际文件为 ${prefix}_00001.png）`);
  console.log('下一步（裸 HTTP API，不走 MCP）: node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "' + outPath.replace(/\\/g, '/') + '" --wait --timeout 300 --fetch "<候选.png>" --kind image');
  console.log('  参考图先上传: node .qoder/skills/comfyui-api/scripts/upload_asset.js --file <图> --name <ASCII名>.png');
  console.log(`  完成后运行 ${fourView ? 'check_four_view.js' : 'check_image.js'}`);
}

main();
