---
name: comfyui-api
description: 用裸 HTTP API 直连本机 ComfyUI（http://127.0.0.1:8188）完成上传素材、UI图转API图、提交渲染、轮询等待、取回产物、释放显存与队列控制。所有 ComfyUI 调用一律走本技能的 API 通道与脚本，不再使用 Local ComfyUI MCP 连接器（用户裁定 2026-12-08）。当需要向 ComfyUI 提交任何图像/视频工作流、上传参考素材、取回生成产物、或排查队列与执行错误时使用。
when_to_use: 任何 ComfyUI 生成任务（Qwen-Image 出图、四视图、MiniMax H3 视频、批量镜头渲染）的上传/提交/等待/取回环节。
---

# ComfyUI 裸 HTTP API 通道

## 核心规则（用户裁定 2026-12-08）

- **所有 ComfyUI 调用走 API，不走 MCP**。原因：MCP 连接器会改写内联大图载荷（带点号键被提升、连线索引与控件数值字符串化、丢字段），队列校验 400 且重发不自愈；大图过对话上下文还要多耗十几万 token。本技能脚本在本地构建/转换/提交，图不进对话。
- **工作流是内联载荷，不是服务端存档**：`POST /prompt` 的 body 里装整份 API 图当场执行；不引用、不上传、不修改 ComfyUI `user/default/workflows/` 里的任何已存 workflow。模板快照在各技能 assets 内只读复制。
- **有的技能 build 脚本直接产 API 图**（如 `qwen-image-generate`、`h3-360-panorama` 的 360° 全景图与全景转视频两条工作流），`submit_workflow.js` 识别后直提，无需 `ui2api`；只有 UI 格式（含 `nodes` 数组）的 workflow.json 才要先转 API 图。
- **类型约定（本机 aki 包，与 MCP 通道相反）**：连线原点节点 id 必须是**字符串**（`"images": ["253", 0]`），写成数字会 400 且 error 为空串；控件数值保持**数字**。`ui2api.js` 产出已符合约定，手工改图后勿破坏。
- **每次提交前必须释放模型**：`POST /free {unload_models:true, free_memory:true}`（`submit_workflow.js` 默认自动做，`--no-free` 才跳过）。
- 服务地址 `process.env.COMFY || http://127.0.0.1:8188`；换端口先 `comfy_ctl.js probe` 探活（/system_stats 返回 200 为准）。
- 上传文件名必须 ASCII；素材（图/音/视频）都走 `POST /upload/image`（multipart 字段名固定 `image`，`overwrite=true`）。
- 产物按 **prompt_id** 定位，不可按输出前缀 glob 取首个（同前缀累积多轮序号文件）。history.outputs 第一层键是**节点 ID**；视频在 `gifs/videos/previews` 数组、图像在 `images`——四种都要遍历。带 `-audio` 后缀的 mp4 才含对白音轨。

## 端点速查

| 操作 | 端点 | 说明 |
|---|---|---|
| 探活 | GET /system_stats | 200 即正常 |
| 上传素材 | POST /upload/image | multipart：image=<文件>、overwrite=true；图/音/视频通用 |
| 释放显存 | POST /free | {unload_models:true, free_memory:true}，提交前必做 |
| 提交 | POST /prompt | {prompt:<整份API图>, client_id:"..."}；返回 prompt_id |
| 查执行 | GET /history/<pid> | outputs 按节点 ID 键；status.status_str=success/error |
| 查队列 | GET /queue | queue_running / queue_pending，元素[1]是 prompt_id |
| 中断 | POST /interrupt | 中断当前运行；先确认队列里只有自己的任务 |
| 取产物 | GET /view?filename=<subfolder/file>&type=output | 流式下载，直接写目标路径 |
| 节点定义 | GET /object_info/<NodeType> | 查控件顺序/可选值（ui2api 缓存也用它） |

## 脚本（全部本地执行，复制即用，勿重新手写）

```bash
API=.qoder/skills/comfyui-api/scripts

# 探活 / 队列 / 释放显存 / 中断 / history 诊断
node $API/comfy_ctl.js probe
node $API/comfy_ctl.js queue
node $API/comfy_ctl.js history --pid <prompt_id>

# 上传素材（返回上传后的文件名）
node $API/upload_asset.js --file "<本地绝对路径>" --name ref_xxx.png

# UI 图转 API 图（前端 workflow.json → api.json；objinfo 缓存在脚本旁 objinfo.json）
node $API/ui2api.js --in "<镜头目录>/workflow.json" --out "<镜头目录>/api.json" [--digest]

# 提交（--in 给 UI 图会自动先转换）；短任务可一条命令等完并取回：
node $API/submit_workflow.js --in "<api.json>" --wait --timeout 300 --fetch "<目标.png>" --kind image
# 长视频提交后立即返回 prompt_id，等待用门铃（见下），取回用 fetch_output：
node $API/submit_workflow.js --in "<api.json>"
node $API/fetch_output.js --prompt-id <pid> --dest "<镜头目录>/镜头N.mp4" --kind video
node $API/fetch_output.js --prompt-id <pid> --list   # 只列本轮产物
```

`submit_workflow.js` 退出码：0 成功 / 1 参数或提交被拒 / 2 执行错误 / 4 超时或任务丢失（超时会先 /interrupt）。被拒时打印 status 与 error 正文，按类型约定查图。

## 长任务等待（>3 分钟的视频）

提交后**不要前台轮询**，用 `run_in_background` 挂只读门铃，退出即收通知：

```bash
node .qoder/skills/minimax-h3-video/scripts/wait_completion.js --prompt-id <pid> [--timeout 720]
```

该等待器是纯 HTTP 只读脚本（ws status 广播 + /history 兜底），与本通道完全兼容；退出码 0 完成 / 2 错误 / 3 中断 / 4 超时。超时值按分辨率档位设：16:9 0.9MP 单段 12–15s 约 4 分钟；9:16 2MP 单段 12s 实测 10–12 分钟，须给 ~840s。TIMEOUT 处置：`comfy_ctl.js history --pid` 复核（可能刚好完成）→ 仍在跑则 `comfy_ctl.js interrupt` → free → 换种子重提交（最多 3 次）。

## 批量镜头渲染

短剧逐镜头批量（上传→build→转换→提交→轮询→取回→ffprobe 质检→截尾帧供下一镜）用固化脚本，勿逐镜手写：

```bash
node .qoder/skills/minimax-h3-video/scripts/render_batch.js --project "剧集/<项目名>" --from 1 --to 35 --total 35
```

详见 minimax-h3-video 技能「批量渲染」节。

## 资源

- `scripts/comfy_api.js` — 共享库（probe/upload/free/submit/history/queue/interrupt/outputsOf/pickOutput/download/wait），自写脚本时 require 它，不要重造。
- `scripts/ui2api.js` — UI 图→API 图本地转换器（处理 Reroute/Set-Get 总线/bypass 节点/伴生控件；mode=4 节点剔除）。
- `scripts/upload_asset.js` / `submit_workflow.js` / `fetch_output.js` / `comfy_ctl.js` — 上述 CLI。