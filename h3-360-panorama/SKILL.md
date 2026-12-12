---
name: h3-360-panorama
description: 用 ComfyUI 的 MiniMax H3-Image 生成 2:1 等距柱状全景图，再用 360 工具把它转成一圈环绕短视频，作为 MiniMax H3 镜头的背景参考（videos 槽 / <Video k>），把整个场景的背景从各个机位角度锁死。当筹备阶段用户为某场景选择「360 场景视频」而非单张场景图、需要全角度背景锚定、或要生成场景全景图/360 环绕视频时使用。本技能只管**场景背景**；镜头之间换机位走样的衔接问题用 minimax-h3-panorama-bridge（高处全景硬切桥接），两者不是一回事。
when_to_use: 资产筹备阶段（阶段 4）用户为某场景选了 360 视频背景机制，需要在导演阶段 6-B 把场景做成全景图与 360 环绕参考视频、或要为 H3 镜头提供全角度背景锚时。用户只说「全景」而语境是镜头衔接/换机位时，用 minimax-h3-panorama-bridge 而非本技能。
---

# H3 360° 全景场景（背景锚定）

## 这是什么，为什么用它

单张场景图只能锁住**一个构图**：相机一换机位，模型就得凭空脑补画面外的环境，背景容易漂。360° 全景视频换一种思路——先把场景做成一张 **2:1 等距柱状全景图**（水平 360°、垂直 180° 的完整环境），再让它绕一圈生成一段**环绕短视频**，把这段视频作为 MiniMax H3 的**参考视频**（`videos` 槽 / `<Video k>`）喂进去。这样模型在任意机位都能"转头看到"同一套环境，背景从各个角度被锚死，运镜、正反打、环绕都不容易跳景。

一句话：**360 全景视频 = 场景级、全角度的背景参考**，替代该场景的逐镜头 2D 背景图。

## 何时用 / 何时不用

- **用**：资产筹备阶段（`video-director` 阶段 4，在 `manage-drama-assets` 内执行）用户为某个场景选择了「360 场景视频」而不是「单张场景图」，随后在导演阶段 6-B 生成；或场景内镜头机位变化大（正反打、环绕、大幅运镜）、单图背景压不住时，主动建议走 360。
- **不用**：用户选了单张场景图 → 走 `qwen-image-generate` 的逐镜头专属背景图（`video-director` 阶段 6）。两种背景机制**二选一，按场景决定**，不叠加。
- **不是镜头衔接方案**：同一场景内换机位导致陈设/站位走样，要用 `minimax-h3-panorama-bridge` 的高处全景硬切桥接；本技能产出的是场景级背景参考视频，不参与镜头之间的承接。
- 特殊/专属命名场景（缘缘庄、荡魂山等）仍须先由用户提供设定图；拿到设定图后可作为全景生成的参考图之一，但不得凭空 AI 生成顶替设定。

## 核心规则

- **模板只读**：`assets/h3_360_panorama_image.json`（全景图）与 `assets/panorama_to_360_video.json`（全景转视频）都是只读快照，每次复制修改，绝不写回模板或 ComfyUI 的 workflow 目录。
- **两条工作流都是 API 图**（节点 id 键 + `class_type`/`inputs`），由 build 脚本产出后**可直接 `POST /prompt` 提交，不需要 `ui2api` 转换**（`submit_workflow.js` 自动识别 API 图直提，并先 `POST /free`）。
- **所有 ComfyUI 调用一律走裸 HTTP API**（`comfyui-api` 技能脚本），不走 MCP 连接器（用户裁定 2026-12-08）。上传用 `upload_asset.js`、提交用 `submit_workflow.js`、取回用 `fetch_output.js`。
- **连线源节点 id 必须是字符串**（API 图类型约定）；build 脚本产出的已符合，手工改图勿破坏。脚本内置悬空连线校验，删掉的参考槽不会留下断链。
- **全景视频是"参考素材"不是成片**：它自身的帧率（默认 12fps）不受 24fps 硬性约束——24fps 只作用于镜头成片与最终成片；这段视频喂进 H3 时还会按 `force_rate` 降采样。别把它和输出帧率搞混。

## 两步流水线

### 第一步：文字 + 参考图 → 2:1 全景图

模型：MiniMax H3-Image（`minimax_h3_hybrid_fl2va_ref2va` UNet + 尘星全景 LoRA）。模板内置提示词增强 LLM：你只写一句场景描述，它自动扩写成完整的 360° 球面全景提示词（等距柱状投影、左右边缘无缝、天顶天底完整）。接受 **文字 + 最多 4 张参考图**。

1. 先上传参考图（通常就是资产筹备阶段用户确认的**场景主视角图**，提供场景身份/陈设/画风一致性；ASCII 文件名）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/upload_asset.js --file "<场景主视角图.png>" --name scene_ref.png
   ```
2. 写 `config.json`（放场景工作目录或项目 `.tmp/`）：
   ```json
   {
     "prompt": "雨夜的城市街道，霓虹招牌，湿滑路面反射灯光",
     "images": ["scene_ref.png"],
     "output_prefix": "street_pano"
   }
   ```
   - `prompt` 必需，写场景的整体环境描述（不用自己写"等距柱状投影"之类技术词，增强器会补）。
   - `images` 可选，0–4 张已上传文件名；纯文生全景就省略。给几张用几张，未用的槽 build 脚本自动删节点断连线。
   - 全景图固定输出 **5632×2816（2:1）**，无需设尺寸。
3. 构建 API 图（不上传、不改模板；随机种子回写 config）：
   ```bash
   node .qoder/skills/h3-360-panorama/scripts/build_panorama_image.js --config "<目录>/config.json" --out "<目录>/panorama_api.json"
   ```
4. 提交并取回（API 图直提，含增强 LLM + 出图，给足超时）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "<目录>/panorama_api.json" \
     --wait --timeout 420 --fetch "<场景目录>/场景_全景.png" --kind image
   ```
   不带 `--wait` 时记下 `prompt_id`，稍后 `fetch_output.js --prompt-id <pid> --dest <路径> --kind image`。
5. 用 Read 目视全景图：是否是完整环绕环境（左右能接上、有天空和地面、不是一张普通宽幅风景或鱼眼圆图）、场景身份与主视角图一致。不合格换种子/改描述重来（最多 3 版）。

### 第二步：全景图 → 360° 环绕视频

工具：`Create360SweepVideoFramesTensorNode`（comfyui-pytorch360convert-video），把柱状全景按 yaw 0→360 渲染成一圈环绕视频。

1. 上传第一步的全景图：
   ```bash
   node .qoder/skills/comfyui-api/scripts/upload_asset.js --file "<场景_全景.png>" --name scene_pano.png
   ```
2. 写 `config.json`：
   ```json
   { "image": "scene_pano.png", "output_prefix": "street_360" }
   ```
   - `image` 必需（已上传的柱状全景图文件名）。其余全可选：`fps`（默认 12）、`total_duration`（默认 2 秒）、`start_yaw_deg`/`end_yaw_deg`（默认 0→360 一整圈）、`fov_h`/`fov_w`、`aspect_ratio`/`megapixels`（默认 16:9 / 0.6MP，够用）。
3. 构建 + 提交 + 取回（很快，几十秒级）：
   ```bash
   node .qoder/skills/h3-360-panorama/scripts/build_360_video.js --config "<目录>/config.json" --out "<目录>/sweep360_api.json"
   node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "<目录>/sweep360_api.json" \
     --wait --timeout 300 --fetch "<场景目录>/场景_360.mp4" --kind video
   ```
   该视频无音轨（纯环绕画面），`fetch_output --kind video` 会取回普通 mp4。

### 第三步：把 360 视频接到镜头上（交给 minimax-h3-video）

这段 `场景_360.mp4` 就是该场景所有镜头共用的**背景参考视频**。渲染每个镜头时（见 `minimax-h3-video`）：

1. 上传：`upload_asset.js --file "<场景_360.mp4>" --name scene360_<场景>.mp4`。
2. 写进镜头 `config.json` 的 `videos` 槽（不是 `images`）：
   ```json
   { "videos": [{ "file": "scene360_street.mp4", "slot": 1 }] }
   ```
3. 提示词里用 `<Video 1>` 引用它，写明这是本场景的 360° 环境背景锚，相机在其中的某个方位取景，环境陈设/光照/画风须与该全景视频一致。
4. **该场景不再生成逐镜头 2D 背景图**（`video-director` 阶段 6 对 360 场景跳过）；全景视频就是全角度背景。角色四视图仍照常走 `images` 槽，尾帧承接仍走 `images` 槽，互不冲突。

## 落盘约定

- 全景图与 360 视频是**项目级**场景素材：一律存 `剧集/<项目名>/场景/<场景名>_全景.png` 与 `剧集/<项目名>/场景/<场景名>_360.mp4`。**不写根目录 `场景/`（只读旧库存），也不询问是否保存入库**（用户裁定 2026-12-09）。
- build 产物（`panorama_api.json` / `sweep360_api.json` / config）放对应工作目录或项目 `.tmp/`，不散落工程根。

## 注意与代价

- **参考视频会拖慢渲染**：`videos` 槽的参考 token 全程参与采样，比纯图片参考慢（这正是当初镜头衔接弃用参考视频的原因）。360 背景是拿渲染时间换背景稳定性——机位变化大的场景值回票价，机位几乎不动的场景用单图背景更划算。稳定前提不变：`highres_tiling`/`upscaler_unload` 保持 false，超时按 `minimax-h3-video` 的 12 分钟判定与换种子重试处理。
- **retarget 不支持 videos 槽**：带 360 背景视频的镜头必须走完整 `build_workflow.js` + `ui2api`/直提流程，不能用 `retarget_api_graph.js` 批量改图（它对参考视频双向拒斥）。`render_batch.js` 能否带 videos 槽以脚本实际支持为准，不确定时逐镜走完整流程。
- **全景图必须是等距柱状**（2:1、左右边缘同一方向可无缝衔接），不是鱼眼圆图/立方体六面图/普通宽幅风景；否则第二步环绕会撕裂。第一步目视重点查这个。
- 全景图分辨率很高（5632×2816），出图吃显存与时间属正常；第二步的环绕视频分辨率用模板默认 0.6MP 即可，不必拉高。

## 资源

- `scripts/build_panorama_image.js` — config → 全景图 API 图（写场景描述进增强器、装参考图并删未用槽、设种子/前缀、悬空连线校验、回写 seed）。
- `scripts/build_360_video.js` — config → 360 环绕视频 API 图（装全景图、可选覆盖 fps/时长/yaw/fov/画幅、合成帧率与 sweep 同步、悬空连线校验）。
- `assets/h3_360_panorama_image.json` — MiniMax H3-Image 360° 全景文生图模板快照（只读，API 格式）。
- `assets/panorama_to_360_video.json` — 柱状全景转 360° 环绕视频模板快照（只读，API 格式）。
- `../comfyui-api/scripts/` — 上传/提交/取回/队列控制全套裸 HTTP API 脚本。
- `../minimax-h3-video/` — 消费端：把 360 视频填进镜头 `videos` 槽渲染。
