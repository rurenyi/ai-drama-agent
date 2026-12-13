---
name: minimax-h3-video
description: 通过本地 ComfyUI 裸 HTTP API（comfyui-api 技能脚本）使用 MiniMax H3 参考图生视频。始终以 Minimaxh3_video_generator_v2.json 为模板复制修改，上传参考图/音频后提交渲染并取回成片，支持 render_batch.js 批量镜头渲染。当用户要用 MiniMax H3 生成视频、做参考图加音频驱动的短剧镜头、或批量渲染镜头视频时使用。
when_to_use: 用户提到 MiniMax H3、参考图生视频、H3 工作流、镜头渲染时。
---

# MiniMax H3 参考图生视频

## 核心原则

- 模板只读：每次都复制 `Minimaxh3_video_generator_v2.json` 再修改，绝不把改动写回模板或 ComfyUI 的 workflow 目录。
- 一个任务产出一份独立的 `workflow.json`，放在对应的镜头/剧集目录里。
- 单次生成不能超过 15 秒。
- **所有 ComfyUI 调用一律走裸 HTTP API（用户裁定 2026-12-08），不再使用 Local ComfyUI MCP 连接器**。上传/转换/提交/等待/取回/释放显存全部用 `comfyui-api` 技能的固化脚本（`upload_asset.js`、`ui2api.js`、`submit_workflow.js`、`wait_completion.js`、`fetch_output.js`、`comfy_ctl.js`），不要临时手写调用代码。MCP 连接器会改写内联大图载荷（带点号的键被提升、数值与连线索引被字符串化）导致队列校验 400 且重发不自愈，这是弃用它的直接原因。
- **API 图类型约定（与 MCP 相反）**：连线源节点 id 必须是字符串（`["253",0]`，数字会 400 且报错为空），控件数值保持数字。`ui2api.js` 的输出已符合约定；`/prompt` 提交的是内联完整 API 图，不引用服务端已存的工作流。
- 提交前必须释放模型（用户裁定）：每次提交之前先 `POST /free {unload_models:true, free_memory:true}`（`submit_workflow.js` 默认自动执行，`--no-free` 才跳过），包括首次提交、超时换种子重提交、批量 retarget 后的每次提交，不得跳过。
- 稳定默认：SelfLiftH3Sampler 的 `highres_tiling` 与 `upscaler_unload` 默认 false（build_workflow.js / retarget_api_graph.js 强制写入，config 可显式覆盖）。实证：《还有一份外卖》镜头2 带参考视频且两开关开启时连续 3 次超 12 分钟超时，关闭后一次成功。
- **输出帧率硬性 24fps（用户裁定）**：`VHS_VideoCombine.frame_rate=24` 与帧数表达式的 ×24 不可改，build_workflow.js / retarget_api_graph.js 强制写入并校验，config 不提供帧率字段。**不得因设备性能、显存或耗时问题降低帧率**——性能问题调 chunks/seq_threshold、分辨率档位或走超时重试。参考视频 `force_rate=12` 只是输入降采样，不影响输出帧率。成片取回后 ffprobe 校验 `r_frame_rate=24/1`，非 24fps 产物不得入库拼接。
- 角色参考图直接上传四视图整图（含三视图+面部特写），不裁单视图（用户裁定）。
- 除第一个镜头外，独立镜头必须带上一镜头的**尾帧图片**作为图片参考（`images` 槽位、`<Picture k>` 标签）：用 ffmpeg 从上一镜头成片截最后一帧存 PNG（`ffmpeg -y -sseof -1 -i 镜头N.mp4 -update 1 -q:v 2 <项目.tmp>/tails/镜头N_尾帧.png`，`-update 1` 持续覆写同一文件、结束时留下的就是最后一帧），上传为 `ref_shotNN_tail.png` 后填入 images 槽位；提示词里写明该图是上一镜头结尾画面，本镜头开头必须从该画面的站位/动作/表情/道具/光照无缝承接。**不再使用尾 ≤3s 参考视频**（用户裁定 2026-12-08：实测效果不佳，且参考视频 token 全程参与采样、显著拖慢渲染）；`videos` 槽位不用于镜头衔接，只保留给两类用途：① 该场景选用 **360° 背景**时的全景环绕视频（全角度背景锚，见「360° 全景视频作背景参考」）；② 确需视频参考的特殊任务（如视频编辑）。与长镜头续写锚定不同：单镜头 >15s 或相邻镜头机位几乎无差别时走 `minimax-h3-long-shot`，续写段的前置承接由其尾 22 帧锚定链承担，不加尾帧图片槽。
- **参考图尺寸默认 `match`（用户裁定 2026-12-08）**：`MiniMaxH3ReferenceToVideo.ref_image_size` 由 build_workflow.js / retarget_api_graph.js / build_long_workflow.js 强制默认 `match`（按生成像素面积等比缩放参考图），config 可显式写 `ref_image_size:"max"` 覆盖。`max` 走参考管线 2048px 短边、参考 token 每一步采样都参与，速度慢数倍且短剧实测效果不佳，仅特殊需要时使用。模板快照出厂值是 `max`，勿信模板原值。
- 每个镜头使用自己的**专属背景图**：以该场景经用户确认的主视角图为参考、按镜头机位生成并检查布景一致后，填入该镜头的背景参考槽（镜头1→背景1、镜头2→背景2……）；长镜头整条共用一张。不再用一套共享环境图喂多个镜头（旧法效果差，已废弃）。**例外**：若该场景在筹备阶段（`video-director` 阶段 4）选用 **360° 场景视频**，则不做逐镜头 2D 背景图，改为把该场景共享的 360° 环绕视频填进 `videos` 槽作背景锚（见「360° 全景视频作背景参考」）。

## 定位模板

- skill 已内嵌模板快照：`assets/Minimaxh3_video_generator_v2.json`，脚本默认使用它，离线也能工作。
- 需要与 ComfyUI 当前模板一致时，显式传 `--template`：直接读 ComfyUI 安装目录下 `user/default/workflows/Minimaxh3_video_generator_v2.json` 文件（本地磁盘读取，不经任何 MCP）。
- 内嵌副本是创建 skill 时的快照；若用户更新过 ComfyUI 里的模板，提醒重新同步（用新版覆盖 assets 文件）。
- 无论用哪份，模板都只读，只复制修改。

## 工作流结构要点

- 提示词：`Text` 节点 → 提示词 bus → `MiniMaxH3ReferenceToVideo.prompt`。用 `<Picture n>`、`<Video k>`、`<Audio j>` 按槽位引用素材。
- 图像槽 1–9：`LoadImage` + `SetNode 图像N` → `GetNode` → `ref_images.ref_image_{N-1}`。模板默认启用 1–3，其余绕过。
- 音频槽 1–3 / 视频槽 1–3：模板里默认全部绕过（`mode=4`）。启用时必须同时把加载节点和它对应的 `SetNode` 改成 `mode=0`，只改一个会导致连线被丢弃。
- 分辨率：`ResolutionSelector(aspect_ratio, megapixels, multiple=32)`。
- 时长：`PrimitiveFloat`「视频时长（秒）」→ `ComfyMathExpression`，帧数对齐到 `(frames-5)%17==0`，24fps（硬性，表达式 ×24 不可改，构建脚本校验）。
- 采样：`SelfLiftH3Sampler`，euler + beta，10 步，cfg=1；模型链含两个 LoRA、注意力后端、`MiniMaxChunkFeedForward` 等。
- 输出：`VHS_VideoCombine`，H.264 mp4，带音频。

## 参考图/音频/视频的忽略逻辑

模板用「分组绕过」实现按需忽略，而不是在提示词里写死：

- 每个参考槽位由加载节点（`LoadImage` / `LoadAudio` / `VHS_LoadVideo`）加 `SetNode 图像N / 参考音频N / 参考视频N` 组成。
- 把同一槽位的加载节点和 SetNode 都设为 `mode=4`（绕过），strip 成 API 图时该槽位的连线会被丢弃，模型等同于「没有这个参考」。
- 必须成对处理：只绕过加载节点或只绕过 SetNode 都无效，`build_workflow.js` 会同时设置。
- 模板现状：参考图像 1–9 中只有 1–3 启用，4–9 已绕过；音频/视频槽默认全部绕过。只给 2 张图时，第 3 槽自动绕过，无需手动操作。
- `忽略多组孤海` 节点（307/308/309/363）是孤海工具箱的 UI 批量开关助手，按分组标题过滤（参考图像/参考音频/参考视频/武打lora），本身没有输入输出、不参与推理。运行时真正生效的是各节点的 `mode`；在生成的副本里以 `mode` 为准，网页里手动调整时才用这些辅助节点。

## 360° 全景视频作背景参考（videos 槽）

当某场景在筹备阶段（`video-director` 阶段 4）选用 **360° 场景视频**而非单张场景图时，该场景的背景锚是一段 360° 环绕视频（由 `h3-360-panorama` 技能生成：文字+参考图 → 2:1 全景图 → 一圈环绕视频），喂进本镜头的 `videos` 槽、提示词用 `<Video k>` 引用。它**替代**该场景的逐镜头 2D 背景图——同场景所有镜头共用这一段 360 视频。

为什么有效：单张背景图只锁一个构图，相机一换机位就得脑补画面外的环境、背景容易漂；360° 环绕视频给模型一套完整的环境球，任意机位都能"转头看到"同一套陈设与光照，正反打、环绕、大幅运镜都不跳景。

用法（在标准生成步骤上叠加）：

1. 该场景的 `场景_360.mp4` 已由 `h3-360-panorama` 生成；上传：`upload_asset.js --file "<场景_360.mp4>" --name scene360_<场景>.mp4`。
2. 镜头 `config.json` 加 `videos` 槽（角色四视图仍走 `images`、非首镜头的尾帧承接仍走 `images`，三者互不冲突）：
   ```json
   { "videos": [{ "file": "scene360_street.mp4", "slot": 1 }] }
   ```
3. 提示词用 `<Video 1>` 引用，写明它是本场景的 360° 环境背景锚、相机在其中某方位取景、环境陈设/光照/画风须与之一致（标签规则见 `h3-prompt-writing` Ref2VA）。
4. `build_workflow.js` 会启用对应 VHS_LoadVideo 槽并接 `ref_videos`，无需手改图。

代价与约束：

- **参考视频 token 全程参与采样，渲染比纯图片参考慢**（这正是镜头衔接当初弃用参考视频的原因）。360 背景是拿时间换背景稳定：`highres_tiling`/`upscaler_unload` 保持 false，超时按 12 分钟判定与换种子重试；抗超时可配 `MiniMaxChunkFeedForward` chunks=4/seq_threshold=2048、VHS_LoadVideo `force_rate=12`/`custom_width=640`/`custom_height=368` 降采样（只降参考输入，输出仍 24fps）。
- **`retarget_api_graph.js` 不支持 videos 槽**：带 360 背景视频的镜头必须走完整 `build_workflow.js` + `ui2api` + `submit_workflow.js` 流程，不能用 retarget 批量改图（对参考视频双向拒斥）。
- 360 环绕视频自身帧率（默认 12fps）**不受 24fps 硬性约束**——它是参考素材不是成片；24fps 只作用于本镜头输出与最终成片。
- `render_batch.js` 是否透传 `videos` 槽以其实现为准；不确定时，带 360 背景的镜头逐镜走完整流程。

## 生成步骤

1. 明确提示词、时长、分辨率和素材（遵守下方限制）。
2. 用 API 上传素材，文件名用 ASCII：
   ```bash
   node .qoder/skills/comfyui-api/scripts/upload_asset.js --file "<素材绝对路径>" --name ref_xxx.png
   ```
   图片/音频/视频都走同一脚本（`/upload/image` 端点通用）。角色图直接上传四视图整图（如 `ref_<角色>_sheet.png`），背景图上传该镜头专属背景（每镜头 1 张，如 `ref_shot01_bg.png`）；非首镜头另上传上一镜头尾帧图（如 `ref_shot01_tail.png`，截帧方法见核心原则）。
3. 在任务目录写 `config.json`（字段见下）。
4. 基于模板生成工作流：
   ```bash
   node .qoder/skills/minimax-h3-video/scripts/build_workflow.js \
     --template "<模板绝对路径>" --config "<任务目录>/config.json"
   ```
   输出 `<任务目录>/workflow.json`；脚本不会修改模板，也不会自行上传。
5. 转 API 图（本地转换器，不经 MCP）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/ui2api.js --in "<任务目录>/workflow.json" --out "<任务目录>/api.json"
   ```
6. 提交（脚本自动先 `POST /free` 释放模型，再 `POST /prompt` 内联提交）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "<任务目录>/api.json"
   ```
   打印 `prompt_id`。`--in` 直接给 UI workflow.json 也可以（自动先转换）。长视频建议不带 `--wait`，改挂第 7 步门铃。
7. 挂起等待（后台门铃）：提交后立即用 `run_in_background` 启动只读等待器，随后即可处理其他事务，脚本退出时会收到通知：
   ```bash
   node .qoder/skills/minimax-h3-video/scripts/wait_completion.js --prompt-id <prompt_id>
   ```
8. 收到 DONE 通知后取回成片（API `/view` 下载，不去 ComfyUI 的 output 目录找文件）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/fetch_output.js --prompt-id <pid> --dest "<镜头目录>/镜头N.mp4" --kind video
   ```
   脚本按 prompt_id 从 `/history` 取本轮确切 filename——同前缀会累积多轮序号文件（_00001/_00002…），不可按前缀取首个；`--kind video` 自动优选带 `-audio` 后缀的 mp4（才含对白音轨，纯视频 `_00001.mp4` 抄错会丢台词）。
   取回后 `ffprobe` 校验时长、分辨率与**帧率（必须 `r_frame_rate=24/1`）**；非 24fps 不得入库拼接，按失败处理查因重渲。

批量镜头（推荐）：整部短剧逐镜头渲染直接用固化批量脚本，不要逐镜手写流程：

```bash
node .qoder/skills/minimax-h3-video/scripts/render_batch.js \
  --project "剧集/<项目名>" --from 1 --to 35 [--total 35] [--timeout 720] [--attempts 3] [--dry-run]
```

自动完成：素材上传（尾帧图 `ref_shotNN_tail.png` 可省略 source，脚本自动从上一镜成片截帧上传）→ build → ui2api → /free → /prompt → 轮询 → 取回 → ffprobe 质检（24fps 硬性、分辨率按 ResolutionSelector 算法、时长 ±0.8s）→ 失败换种子重试（默认 3 次）→ 写 `质检.md` → 截尾帧供下一镜。长镜头单位在镜头目录放 `config_a.json`/`config_b.json`…自动识别多段续写，前置段成片自动上传为 guide，全部段通过后 `concat_long_shots.js` 去重叠拼接。已有合格成片的镜头自动跳过（断点续渲）。日志在 `<项目>/.tmp/batch/render_log.jsonl`。切尾帧以 `--total`（全片末镜）为界，不能用 `--to`（批次末镜）。用 `run_in_background` 挂起整批，退出即收通知。

### 批量挂起的时长上限与中断恢复（2026-12-10 实测踩坑）

- **挂起整批必须显式给长 `timeout`**：`run_in_background` 的后台命令不写 `timeout` 时约 10 分钟就会被停，写了也封顶 7200000 ms（2 小时）。整片 40+ 段（9:16 0.9MP 每段实测 2–5 分钟）单次绝对跑不完，**按 8–12 镜一批分批挂起**，别指望一条命令跑完全片。
- **被停之后直接原样重跑同一 `--project/--from/--to/--total` 即可续渲**：已合格成片的镜头与长镜头的各段会打印 `step:"skip"`，`reason:"clip exists and passes qc"`，秒过不重渲；只有没成片的镜头会重新提交。
- **被停那一刻正在渲染的那一段先查再决定**，别直接重渲白花几分钟：取日志里最后一条 `step:"submitted"` 的 `prompt_id`，跑 `node .qoder/skills/comfyui-api/scripts/comfy_ctl.js history --pid <prompt_id>`——`found:true` 且 `status:"success"` 就用 `fetch_output.js --prompt-id <pid> --dest "<镜头目录>/镜头N.mp4" --kind video` 取回（长镜头的续写段 dest 写成 `镜头Na.mp4`/`镜头Nb.mp4`），ffprobe 验 24fps 后下一次重跑会自动 skip 它；`found:false` 且 `comfy_ctl.js queue` 的 running/pending 都为空，说明该任务根本没被执行（服务重启或任务丢失），直接重跑这一镜即可。
- 区分「续渲」与「重渲」：续渲是保留已有成片；按修改意见重渲某镜必须先把 `镜头N/镜头N.mp4`（连带 `质检.md`）移出镜头目录，否则整批静默 skip、拿到的仍是旧片。

单镜 retarget：多个镜头共用同一条模型链时，用 `scripts/retarget_api_graph.js --base <上一镜头的 API 图> --config <本镜头 config.json>` 直接产出可提交的新 API 图，省掉逐镜头 build+转换往返；随后同样走 `submit_workflow.js`（自动 /free）→ 门铃 → `fetch_output.js`。支持参考图/音频数量与基准不同：缺的槽位自动新建加载节点并接 ref 连线，多的槽位删节点断连线；参考视频槽位不支持增删，走完整流程。

## 渲染等待与超时判定

- 正常一次生成 3–6 分钟；超过 12 分钟判定为超时（等待器 `--timeout` 默认 720 秒）。
- 等待方式：`run_in_background` 挂起 `wait_completion.js`，脚本退出即收到通知，期间不要手动反复轮询。脚本是只读门铃：监听 ComfyUI 的 `status` 队列广播（完成瞬间触发）+ 每 10s 低频 `/history` 兜底，不提交任务、不读写产物。
- 原理约束：`execution_success` 等执行事件只发给提交方 client_id（`submit_workflow.js` 默认 `ai-drama-api`，批量脚本用 `ai-drama-batch`），等待器必须用独立 clientId 靠 status 广播判定，不得与提交方同名。
- 退出码与处置：
  - `0 DONE` → 走生成步骤第 8 步取回成片。
  - `2 ERROR` → `node .qoder/skills/comfyui-api/scripts/comfy_ctl.js history --pid <prompt_id>` 查失败节点与原因。
  - `3 INTERRUPTED` → 任务被中断，确认原因后决定是否重提交。
  - `4 TIMEOUT` → 先 `comfy_ctl.js queue`（可能刚好完成；队列与 history 都没有说明服务重启过、任务从未执行，不能等它的产物）；仍在 running 则 `comfy_ctl.js interrupt`（POST /interrupt），再 `comfy_ctl.js free`，换种子重提交，计入该镜头重试次数（最多 3 次，超过停下汇报）。
- interrupt 前可采样 `nvidia-smi` 利用率留证（满载=仍在计算、低=疑似卡死），但判定标准就是 12 分钟。
- 模板含 `ModelPreviewOverrideKJ`（suppress_default_preview=true），temp 里不会有预览文件，不能拿预览当进度依据。

## config.json 字段

| 字段 | 必需 | 说明 |
|---|---|---|
| prompt | 是 | 用 `<Picture n>` / `<Video k>` / `<Audio j>` 引用槽位 |
| duration_seconds | 是 | 2–15，不能超过 15 |
| images | 视情况 | 数组，元素为 `{file, source?, slot?}`；slot 1–9，省略则按顺序填充 |
| audios | 视情况 | 同上，slot 1–3 |
| videos | 否 | 同上，slot 1–3；**镜头衔接已改用尾帧图片参考，不再填尾段视频**。两类用途：该场景选 360° 背景时填全景环绕视频（背景锚，见「360° 全景视频作背景参考」）；或确需视频参考的特殊任务（视频编辑等） |
| megapixels | 否 | 默认沿用模板值；720p 用 0.9（1280×736） |
| aspect_ratio | 否 | 默认 `16:9 (Widescreen)`。**必须写 ResolutionSelector 枚举里的完整标签**（见「限制与常见问题」），写错会在提交时被队列校验 400 拒绝并让整批 `batch_stop`；三个构建脚本已加前置校验，非法值在构建阶段就报错退出 |
| seed | 否 | 省略则随机并回写 config；提交时按原值执行 |
| output_prefix | 否 | 输出文件前缀 |
| ref_image_size | 否 | 默认 `match`（用户裁定，构建脚本强制写入）；`max` 为 2048px 短边参考管线、速度慢数倍，仅特殊需要显式指定 |
| highres_tiling | 否 | 默认 false（稳定裁定），无特殊需要不开 |
| upscaler_unload | 否 | 默认 false（稳定裁定） |

示例：

```json
{
  "prompt": "<Picture 1> 是三月七，<Picture 2> 是卧室，<Audio 1> 参考音色。夜晚两人坐在地板上吃夜宵。",
  "duration_seconds": 15,
  "megapixels": 0.9,
  "output_prefix": "shot01",
  "images": [
    { "file": "ref_mar7.png", "slot": 1 },
    { "file": "ref_room.png", "slot": 2 }
  ],
  "audios": [{ "file": "ref_mar7_voice.mp3", "slot": 1 }]
}
```

## 限制与常见问题

- 单段生成时长 2–15 秒，硬上限 15 秒。
- 参考图 ≤9 张；音频 ≤3 段且合计 ≤15 秒；视频 ≤3 段（每段 2–15 秒）；图+视频+音频合计 ≤12。音频需与图像或视频搭配。
- 15 秒 → 362 帧（15.08s）；10 秒 → 243 帧；12.5 秒 → 311 帧（12.96s，引擎取正模）。实际时长以对齐后帧数 / ffprobe 实测为准。
- 720p 档：`megapixels=0.9` → 1280×736（宽高按 32 倍数对齐，不是精确 1280×720）；竖屏 `9:16 (Portrait Widescreen)` 配 0.9 → 736×1280。
- **`aspect_ratio` 只能写枚举里的完整标签**（2026-12-10 实测踩坑）：合法值只有 `1:1 (Square)`、`2:3 (Portrait Photo)`、`3:2 (Photo)`、`3:4 (Portrait Standard)`、`4:3 (Standard)`、`9:16 (Portrait Widescreen)`、`16:9 (Widescreen)`、`21:9 (Ultrawide)`。竖屏是 `9:16 (Portrait Widescreen)`——写成 `9:16 (Portrait)` 这类自造简写，build 与 ui2api 都不报错，直到 `/prompt` 提交才被队列校验拒绝（`node_errors` 里节点 252 `value_not_in_list`，`details` 会列出全部合法值），`render_batch` 打印 `submit rejected 400` 并 `batch_stop`，整批渲染停在第一镜。`build_workflow.js`、`retarget_api_graph.js`、`build_long_workflow.js` 已加前置校验：非法值在构建阶段就打印合法值清单并退出码 1，不会再拖到提交才炸。
- 爆显存：把 `MiniMaxChunkFeedForward` 的 `chunks` 调成 4 或 8、`seq_threshold` 调成 2048。
- 参考视频拉长序列（仅特殊任务仍用参考视频时；短剧镜头衔接已改用尾帧图片参考，不再走此路径）：可用 VHS_LoadVideo 的 `force_rate=12`、`custom_width=640`、`custom_height=368` 降采样；与默认关闭 highres_tiling/upscaler_unload 组合是带参考视频镜头的已验证抗超时配方。注意 `force_rate` 只降**参考输入**的采样，输出仍 24fps；不得借它或改 `frame_rate` 降输出帧率（24fps 硬性）。
- `ui2api.js` 提示「N 条连线因源节点被静音/绕过而丢弃」是正常现象，对应未启用的槽位。
- 转换时可能提示音频节点「未安装」，通常是 object_info 缓存滞后；`/prompt` 提交时 ComfyUI 会真正校验，失败就重新上传并确认文件名。
- 种子在提交时按 config 原值执行；重试须显式换新种子（批量脚本自动处理）。
- 武打/动作类 LoRA 默认关闭；只有明确需要打斗、运动修复时才启用，并说明改动。

## 渲染失败先定编码，再谈重渲

成片取回后不合格时，**先按 `references/failure-modes.md` 的分诊树定 F 编码（F1–F19），再按成本阶梯修**，不要默认"换种子再试一次"。要点：

- 一处不对 → 走一遍分诊；两处及以上 → 直接跳到 L5（重排镜头），三处及以上说明它本来就是三个镜头。
- 同一个镜头设计失败三次 → **改镜头不改提示词**（缩短/推近/简化/拆开/换承接/替代/画外，七选一）。
- 本工程的修法阶梯里**没有 v2v 档**，也没有首尾帧插值：承接靠上一镜尾帧 PNG 或长镜头尾 22 帧锚定链。
- 报告失败时引用编码（如"镜头 07 — F5"），并把修复记录写进该镜头 `质检.md`；同一编码在项目里重复出现是流程问题，回分镜或背景图环节修。
- 顿挫（judder）不是 F13，先跑 `motion_judder.js` 判定，见下一节。

## 顿挫（judder）检测与运动重采样

H3 有概率把运动挤成"每 2–3 帧蹦一下"的节拍，肉眼读作卡顿。**这不是帧率问题**：容器 `r_frame_rate` 仍是 24/1、每帧时长仍是 0.041667s、freezedetect 无命中，所以 ffprobe 质检会 PASS，必须靠逐帧运动量指标才能发现。静场 + 极缓推的镜头（慢节奏铺垫、面部特写）最容易触发，运镜充分的镜头基本不会出现；且是**逐次生成的性质**，同一提示词换个种子可能就没有——说明模型本身没有把运动均匀分配到 24 帧里，与 `frame_rate`、时长公式、拼接都无关（2026-12-12《你果然来了》镜头1/2 实测）。

测（渲染完对每一镜都跑一遍）：

```bash
node .qoder/skills/minimax-h3-video/scripts/motion_judder.js "镜头1/镜头1.mp4" "镜头2/镜头2.mp4" ...
```

逐帧取 `tblend=difference` 的 YAVG 运动能量序列，输出 `cv`（变异系数，越大越不均匀）与 `acf1/2/3`（lag 自相关）。判读：**acf1 > 0.65 为正常**；acf1 接近 0 甚至为负、同时 cv > 0.6 即顿挫，acf3 明显偏高说明节拍是每 3 帧一跳。

治（按顺序试）：

1. 换种子重渲（同提示词同素材）。cv 往往能降一大截但未必彻底干净（实测 0.907 → 0.720 仍有可见节拍）。
2. **MCI 运动重采样**——把 24fps 的稀疏运动摊平：`minterpolate` 运动补偿插值到 48fps，取奇数帧（合成出的中间帧）重排为 24fps。输出仍是 24fps，不违反帧率硬性要求。

```bash
node .qoder/skills/minimax-h3-video/scripts/mci_smooth.js "镜头1/镜头1.mp4" ".tmp/sm_s1.mp4"
```

脚本内部：`minterpolate=fps=48:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,select=mod(n,2),setpts=N/24/TB` + `-r 24` + libx264 preset slow crf 18 + yuv420p；画面时间轴整体前移半帧，故音频 `adelay=21:21:all=1`，末尾 `-shortest` 收齐。代价：丢约 2 帧（5.17s → 5.08s），且**运动模糊/形变可能出重影**——处理完必须用 Read 抽几帧（选运动最大的区间）与原片对比确认，并复跑 `motion_judder.js` 看指标。

3. 只有静态镜头才处理；运动充分的镜头跑 MCI 纯属浪费且可能引入重影。原始渲染先复制进 `.tmp/raw_renders/镜头N_raw.mp4` 留档再覆盖 `镜头N/镜头N.mp4`，然后重新 `concat_clips.js --reencode` 拼成片，并在 `镜头N/质检.md` 与 `成片质检.md` 记录处理前后的 cv/acf1 数值。

## 脚本

`scripts/build_workflow.js`：复制模板、按 config 启用/关闭槽位、写入提示词/分辨率/时长/种子/输出前缀、默认关闭 highres_tiling/upscaler_unload、**强制 `ref_image_size` 默认 `match`（config 可显式覆盖 max）**、**校验 `aspect_ratio` 必须是 ResolutionSelector 枚举里的完整标签（非法值列出合法值清单并退出码 1）**、**强制 `frame_rate=24` 并校验帧数表达式按 24fps（不符即报错退出）**，生成 `workflow.json`。输出里会打印所用模板的 sha256 摘要，便于追踪版本。解析出的种子（含随机种子）会回写 config.json 的 `seed` 字段，重生成不必再从 workflow.json 挖种子。

`scripts/retarget_api_graph.js`：以一份已 strip 的 API 图为基准，按新 config 换素材/提示词/时长/种子/前缀，产出可直接 enqueue 的新 API 图；参考图/音频槽位数量变化时自动增删加载节点与 ref 连线，并移除「忽略多组孤海」等 UI 辅助节点；两个稳定开关同样默认 false；**`ref_image_size` 同样强制默认 `match`**；**同样强制 `frame_rate=24` 并校验帧数表达式**。种子同样回写 config。不支持参考视频槽位。

`scripts/concat_clips.js`：拼接多段成片；**逐段校验帧率必须 24fps，非 24fps 拒绝拼接**；重编码路径输出锁定 `-r 24`。

`scripts/wait_completion.js`：只读完成等待器（长镜头技能共用）。`--prompt-id <id>`（必需）、`--timeout <秒>`（默认 720）、`--server`（默认 http://127.0.0.1:8188）、`--poll-interval <秒>`（默认 10）。用 `run_in_background` 启动后挂起等通知；退出时打印一行 JSON（status/prompt_id/elapsed_s/via）。退出码：0 完成、2 执行错误、3 被中断、4 超时、1 参数/运行错误。不提交任务、不取文件；其余 ComfyUI 操作全走 `comfyui-api` 技能的裸 HTTP 脚本。

`scripts/render_batch.js`：短剧逐镜头批量渲染器（用法见「生成步骤」批量节）。自动上传/构建/转换/提交/轮询/取回/质检/重试/截尾帧/长镜头多段拼接/断点续渲，日志与尾帧放项目 `.tmp/`。

- `--template <路径>`：模板文件；省略时依次尝试环境变量 `MINIMAX_H3_TEMPLATE`、skill 内 `assets/Minimaxh3_video_generator_v2.json`、`./工作流/MiniMaxH3_参考图生视频.json`。
- `--config <路径>`：任务配置。
- `--out <路径>`：输出位置，默认与 config 同目录的 `workflow.json`。

`assets/Minimaxh3_video_generator_v2.json`：模板内嵌快照，默认构建源。ComfyUI 里的模板更新后，需要手动同步覆盖该文件。
