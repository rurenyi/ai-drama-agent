---
name: minimax-h3-long-shot
description: 用本地 ComfyUI 的「Minimaxh3_video_generator_v2 (长镜头生成)」工作流做长镜头续写：以上一镜头完整视频为前置输入，截取尾 22 帧画面+音频作为新镜头开头，多段 15s 拼接成 30s 以上的长视频。**只在一条连续、不可切分的内容超过 15s（单段生成装不下）时使用**，并在镜头说明写「长镜头必要性」；两个各自 ≤15s 的相邻镜头无论机位多接近一律不合并成长镜头（用户裁定 2026-12-12），各自独立渲染走 minimax-h3-video（带上一镜头尾帧图片参考）。
---

# MiniMax H3 长镜头续写

## 适用边界

- **准入三条（用户裁定 2026-12-12，必须同时满足才允许用本技能）**：① 存在一条连续、不可切分的表演或运镜，时长 **> 15s**，单段生成装不下；② 无法用正常剪辑点切开（动作切点、正反打、景别落差、静默刹车都不成立）；③ 每个续写段 ≥ 5s，且扣掉开头 22 帧锚定（约 0.9s）后仍有 ≥ 4s 有效表演。镜头说明必须写一行**「长镜头必要性」**，逐条对应这三条并给出具体时长数字。
- 用：符合上面三条的 >15s 连续内容拆段续写；用户明确要求"以前一个镜头为前置输入"延长视频或验证长镜头质量。
- **不用（硬性禁止无意义长镜头）**：任何两个各自 ≤15s 的相邻镜头，无论机位多接近 → 各自独立渲染，走 `minimax-h3-video` + 上一镜头**尾帧图片参考**（`<Picture k>` 槽位；尾 ≤3s 参考视频已废弃，用户裁定 2026-12-08）。合并后总时长 ≤15s 的一律不合并——**能一次生成就不续写**。旧版"机位相同/几乎无差别就合并成长镜头"的口径已作废。
- 已知代价（写必要性时一并权衡）：续写段开头会重放上一镜尾 22 帧（约 0.9s 重复画面），该段有效表演时间被吃掉；首段若有瑕疵，整条长镜头都要重渲。
- 承接分工：续写段的前置承接由本技能锚定链承担（上一段尾 22 帧≈0.9s 画面+音频），不再另加尾帧图片槽或 `<Video k>` 参考视频槽；尾帧图片参考只用于 minimax-h3-video 的独立镜头。两种机制不得混用。
- **360° 背景视频当前与本技能不兼容**：本技能的视频参考通道被前置引导链（`guide_video` → 419/425/428/404 AddGuide）独占，`build_long_workflow.js` 不接受单独的 360 背景 `videos` 槽。场景若选用 360° 背景视频（`h3-360-panorama`），优先把该场景拆成独立镜头走 `minimax-h3-video`（其 `videos` 槽支持 360 背景锚）；确需在同机位长镜头里用 360 背景时，当前只能退回单图背景，或先扩展模板/脚本腾出一个空闲 `ref_videos` 槽（尚未支持）。
- 提示词写法沿用 `h3-prompt-writing` 的 Ref2VA 六段式；本技能只负责长镜头特有的前置引导与拼接。

## 硬性规则（踩坑结论，勿改）

1. **highres_tiling 必须 false**。当前安装的 comfyui-SelfLift 分块路径与「AddGuide 引导 + 任意参考（含纯音频参考）」组合必崩：`h3_tiling.py` 只在 payload.refs 为空时按 tile 重建 cond_video_latents，导致 `shape mismatch [N,96] cannot be broadcast`。关闭分块走全帧路径，15s/720p 在 24G 显存下稳定。不要为此改节点代码。`upscaler_unload` 同样默认 false（与 minimax-h3-video 同一稳定裁定，构建脚本强制写入）。
2. **前置镜头上传整段视频**，不是尾帧片段。模块逻辑：节点419 全量加载取总帧数 → 节点428 表达式 `a - 22` → 节点425 `skip_first_frames` 接 428、`frame_load_cap=22` 取最后 22 帧（画面+音频）→ 节点404 MiniMaxH3AddGuide(frame_idx=0) 注入为新视频开头。
3. **guide_frames 只能是 17k+5**（5/22/39/56…）。AddGuide 会静默裁剪不合规长度（24→22），且 428 表达式必须与 cap 一致，否则丢尾帧。默认 22。
4. **单段仍 ≤15s**（362 帧 @24fps，15.083s）。长视频靠多段续写：N 段总帧数 = 362×N − 22×(N−1)。3 段 ≈ 43.4s，4 段 ≈ 57.7s。
5. 模板只读；每镜头一份独立 workflow.json 放镜头目录。**素材上传/转换/提交/取回全走裸 HTTP API（`comfyui-api` 技能脚本，用户裁定 2026-12-08，不再使用 MCP）**；等待用只读本地脚本 `wait_completion.js`（与 minimax-h3-video 共用，不提交、不碰产物）。
6. **提交前必须释放模型**（用户裁定）：每次提交之前先 `POST /free {unload_models:true, free_memory:true}`（`submit_workflow.js` 默认自动执行），包括每段续写的首次提交和超时换种子重提交，不得跳过。
7. **输出帧率硬性 24fps（用户裁定）**：节点 364 `frame_rate=24`、节点 250 帧数表达式 ×24 不可改（build_long_workflow.js 强制写入并校验）；**不得因设备性能、显存或耗时问题降低帧率**，性能问题按 chunks/seq_threshold、分辨率档位或超时重试处理。`concat_long_shots.js` 固定 24fps 并校验输入/输出帧率，`--fps` 只接受 24。每段成片 ffprobe 校验 `r_frame_rate=24/1`。
8. **参考图尺寸默认 `match`（用户裁定 2026-12-08）**：节点 265 `MiniMaxH3ReferenceToVideo.ref_image_size`（widgets idx4）由 build_long_workflow.js 强制默认 `match`，config 可显式写 `ref_image_size:"max"` 覆盖。模板快照出厂值是 `max`（2048px 短边参考管线、参考 token 全程参与采样，速度慢数倍且短剧实测效果不佳），勿信模板原值。前置引导链（419/425 整段视频加载）不受此参数影响，锚定机制保持不变。
9. **`aspect_ratio` 只能写 ResolutionSelector 枚举里的完整标签**（2026-12-10 实测踩坑）：合法值为 `1:1 (Square)`、`2:3 (Portrait Photo)`、`3:2 (Photo)`、`3:4 (Portrait Standard)`、`4:3 (Standard)`、`9:16 (Portrait Widescreen)`、`16:9 (Widescreen)`、`21:9 (Ultrawide)`。竖屏是 `9:16 (Portrait Widescreen)`；写成 `9:16 (Portrait)` 这类自造简写不会在构建时报错，直到 `/prompt` 提交才被队列校验拒绝（节点 252 `value_not_in_list`），`render_batch` 打印 `submit rejected 400` 并 `batch_stop`，整批停在第一镜。`build_long_workflow.js` 已加前置校验，非法值构建阶段即列出合法值并退出码 1。

## 关键节点（长镜头模板特有）

| 节点 | 作用 |
|---|---|
| 419 VHS_LoadVideo | 整段前置视频，out[1]=总帧数 |
| 428 ComfyMathExpression | `a - 22`，a 接 419 out[1] |
| 425 VHS_LoadVideo | 同一前置文件，skip_first_frames 接 428 out[1]，cap=22 |
| 404 MiniMaxH3AddGuide | image=425 out[0]，audio=425 out[2]，frame_idx=0，positive/latent 接 265 |
| 397 SelfLiftH3Sampler | widgets idx9=highres_tiling（必须 false）、idx10=upscaler_unload（默认 false）、idx0=seed |
| 259 PrimitiveFloat | 时长秒数 → 250 帧数对齐 (frames−5)%17==0 |
| 364 VHS_VideoCombine | 输出 `<前缀>_0000N-audio.mp4` 才含对白音轨 |

图像/音频槽位与标准 v2 相同：图 1–3 = 节点 51/49/50（SetNode 5/6/7），音频 1–2 = 48/14。绕过槽位必须同时把 LoadImage 和 SetNode 设 mode=4。模板里 419/425 可能指向不同旧文件、cap=1、标题写"24帧"——构建脚本会统一覆盖，勿信模板原值。

模板出厂时图槽 51/49/50 三个 LoadImage 全是启用态（mode=0）且带着原作者的占位图（女医生/男患者/首帧场景4.jpg），音频 48/14 也是启用态；只用到 2 图 1 音时若漏置 mode=4，占位图会作为 `ref_image_2` 混进生成、占位音频作为 `ref_audio_1` 参与校验。`build_long_workflow.js` 已自动把未使用的图槽/SetNode/音频槽置 mode=4 并打印「未使用的参考槽已 bypass (mode=4): N 个节点」，转换后仍应在 api 图里确认装载节点数量等于 config 的图+音数量。

## 生成步骤（每个续写镜头）

1. 上一镜头成片质检通过后，整段上传（API，ASCII 名）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/upload_asset.js --file "<上一镜头.mp4>" --name prev_shotNN.mp4
   ```
2. 写镜头目录 `config.json`：在 minimax-h3-video 的字段基础上增加
   - `guide_video`（必需，上传后的文件名）、`guide_frames`（默认 22）、`highres_tiling`（默认 false）、`upscaler_unload`（默认 false）。
   - 提示词 detailed_description 开头必须写明"opening continues exactly from the previous moment with …"，描述与上一镜头结尾帧一致的人物姿态/位置，否则续写会跳状态。
3. 构建：`node .qoder/skills/minimax-h3-long-shot/scripts/build_long_workflow.js --config <镜头目录>/config.json`（模板默认用 assets 快照；ComfyUI 模板更新后可 `--template` 指定并同步覆盖 assets）。脚本校验时长/引导帧数、强制写 419/425/428/425cap、回写 seed。
4. 转 API 图并提交（脚本自动先 `POST /free` 释放模型，再内联 `POST /prompt`；连线源 id 为字符串、控件数值为数字，ui2api 输出已符合）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/ui2api.js --in "<镜头目录>/workflow.json" --out "<镜头目录>/api.json"
   node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "<镜头目录>/api.json"
   ```
   记下打印的 `prompt_id`。不要走 MCP 连接器——内联大图载荷会被改写导致 400，见 minimax-h3-video 核心原则。
5. 挂起等待：提交后立即用 `run_in_background` 启动共用只读等待器，退出即收通知，期间不手动轮询：
   ```bash
   node .qoder/skills/minimax-h3-video/scripts/wait_completion.js --prompt-id <prompt_id>
   ```
   正常 3–6 分钟，默认 12 分钟超时。退出码处置同 minimax-h3-video「渲染等待与超时判定」：TIMEOUT 先 `comfy_ctl.js queue` 确认，仍 running 则 `comfy_ctl.js interrupt` → `comfy_ctl.js free` → 换种子重提交，最多重试 3 次；ERROR 用 `comfy_ctl.js history --pid <prompt_id>` 查因。
6. 收到 DONE 通知后取回（API `/view` 下载，不去 ComfyUI 的 output 目录找文件）：
   ```bash
   node .qoder/skills/comfyui-api/scripts/fetch_output.js --prompt-id <pid> --dest "<镜头目录>/镜头N.mp4" --kind video
   ```
   脚本按 prompt_id 取本轮确切 filename（同前缀累积多轮序号，不可按前缀取首个；自动优选 `-audio.mp4`，才含对白音轨）。ffprobe 校验 362 帧/15.083s/音轨/**24fps（`r_frame_rate=24/1`，硬性）**；抽帧质检：开头帧必须与上一镜头结尾状态一致（这是长镜头的核心验收项），再看中段动作与结尾。
7. 若还有下一段：把本镜头成片上传为 `prev_shotNN.mp4`，重复 1–6。

## 拼接成片

```bash
node .qoder/skills/minimax-h3-long-shot/scripts/concat_long_shots.js \
  --shots "镜头1/镜头1.mp4,镜头2/镜头2.mp4,镜头3/镜头3.mp4" \
  --out 镜头N/镜头N.mp4 --overlap 22
```

输出为该镜头完整视频（`镜头N/镜头N.mp4`）；中间产物放项目 `.tmp/`。项目最终成片由 `video-director` 拼接为 `剧集/<项目名>/<项目名>.mp4`。

脚本对除第一段外的每段 `trim=start_frame=22` + `atrim=start=22/24`，concat 后 libx264/aac 重编码，**帧率固定 24fps：逐段校验输入必须 24fps（否则拒绝拼接），输出锁定 `-r 24`**。校验输出帧数 = 362×N − 22×(N−1)，并抽拼接点前后帧（如 361/362、701/702）目视确认动作连续。

## 质量预期（写进验收结论）

- 衔接：22 帧画面+音频引导能锁住开头状态，拼接点几乎逐帧连续，是该工作流最大优点。
- 一致性：角色/场景参考图全程保持稳定。
- 机位：固定视角约束在剧烈动作段会轻微漂移（缓慢推近），提示词写 "locked tripod, no camera movement" 只能部分抑制；严格固定机位需求要限制人物活动范围。
- 构图代价：固定全景下人物起身会头部出画，属正常现象，分镜时预留。

## 资源

- `scripts/build_long_workflow.js`：复制模板、写提示词/时长/分辨率/种子/前缀、统一前置引导链（419/428/425/404）、校验 guide_frames 与时长、**强制 `ref_image_size` 默认 `match`（节点 265 idx4）**、**校验 `aspect_ratio` 必须是 ResolutionSelector 枚举里的完整标签（非法值列出合法值清单并退出码 1）**、强制 `frame_rate=24` 并校验帧数表达式按 24fps。
- `scripts/concat_long_shots.js`：去重叠帧拼接多段成片并 ffprobe 校验；帧率硬性 24fps（输入校验 + 输出 `-r 24`）。
- `../minimax-h3-video/scripts/wait_completion.js`：共用只读完成等待器（用法与退出码见 minimax-h3-video 的脚本节）。
- `../minimax-h3-video/scripts/render_batch.js`：短剧批量渲染器；镜头目录放 `config_a.json`/`config_b.json`… 即自动按多段续写处理（前置段成片自动上传为 guide、全段通过后自动 concat），整部片含长镜头时优先用它。整片 40+ 段单次挂起跑不完（后台命令封顶 2 小时、不写 timeout 约 10 分钟就被停），按 8–12 镜分批挂起；被停后原样重跑即可续渲（已合格成片与各段自动 skip），被停时正在渲染的那一段先用 `comfy_ctl.js history --pid <prompt_id>` 查、成功就 `fetch_output.js` 取回再重跑，细节见 minimax-h3-video「批量挂起的时长上限与中断恢复」。
- `../comfyui-api/scripts/`：上传/转换/提交/取回/队列控制全套 API 脚本（upload_asset / ui2api / submit_workflow / fetch_output / comfy_ctl）。
- `assets/Minimaxh3_video_generator_v2_long.json`：长镜头模板快照（只读构建源）。ComfyUI 里模板更新后需手动同步覆盖。