---
name: minimax-h3-panorama-bridge
description: 同场景、机位变化较大时的镜头衔接方法：每镜结尾硬切到房间高处角落的静止全景，下一镜用 minimax-h3-long-shot 长镜头工作流把上一镜整段成片作为 guide_video 续写，全景过渡段剪辑时全部剪掉。只用于同一场景内机位或景别变化大、且尾帧图片承接保不住陈设与站位的相邻镜头（镜头说明须写「为什么尾帧 PNG 不够」）；同场景机位变化小的一律做成独立镜头 + 尾帧承接，不合并做长镜头（用户裁定 2026-12-12）；场景切换的独立镜头不用本技能。本技能只管**镜头之间的衔接**，全景是过渡锚点、成片里全部剪掉；要给场景做 360° 环绕背景视频用 h3-360-panorama，两者不是一回事。触发词：全景硬切、高处全景桥接、换机位后房间或站位变了、同场景多镜头不稳定、镜头衔接跳变。
when_to_use: 同一场景内相邻镜头机位变化大、尾帧图片承接会走样，需要保住环境陈设与角色站位时；分镜阶段判断哪些镜头走独立镜头、哪些该走全景桥接时。用户只说「全景」而语境是场景背景/360° 环境锚时，用 h3-360-panorama 而非本技能。
---

# MiniMax H3 全景硬切桥接

用"全景当锚"解决同一场景里换机位后房间陈设、角色站位走样的问题：每个镜头结尾硬切到房间高处角落的静止全景，下一镜用长镜头工作流把这张全景接成开头，再硬切到新机位。

## 先判后用（分镜阶段就要判）

| 相邻镜头的关系 | 用什么 |
|---|---|
| 同场景，机位/景别变化**小**（方向、距离、角度接近） | 两个独立镜头 + 尾帧图片承接，**不合并做长镜头**（用户裁定 2026-12-12：两个各自 ≤15s 的镜头一律不合并） |
| 同场景，机位/景别变化**大**（换面、换景别、换朝向） | 用本技能：全景硬切桥接 |
| 场景切换 | 不用本技能；按独立镜头走 `minimax-h3-video` + 尾帧图片参考 |

分镜时就要把这件事定下来，而不是渲完再补救：同场景小幅机位变化用独立镜头 + 尾帧承接 + 逐镜头专属背景图稳住画面，**不要为了"避免波动"把短镜头串成长镜头链**；只在真正换机位、且尾帧承接保不住站位的地方留桥接点。桥接镜头本身 ≤15s 时只做单段引导锚定（guide_video + guide_frames=22），不做多段续写。

判断"变化大"可以看：新机位是否能一眼看出是另一个视角（换到对面、从中景跳到全景、从平视跳到俯视）。只要观众需要重新定位，就值得桥接。

## 机制

1. **上一镜结尾**：正片演完后**硬切**（无运镜、无过渡）到房间高处角落的斜俯全景，全景里能看到所有角色的站位。
2. **下一镜开头**：用 `minimax-h3-long-shot`，`guide_video` = 上一镜**整段**成片，`guide_frames` = 22；锚定链自动把上一镜最后 22 帧（就是那张全景）注入为新镜头的开头。
3. **新镜头正片**：约 1 秒后硬切到新机位，演新剧情。
4. **新镜头结尾**：再硬切回同一张高处全景（末镜除外）。
5. **剪辑**：所有全景段都是过渡，只为保留站位信息，剪辑时**全部剪掉**，成片里是干净的跳切。

## 硬性要求

- **切到全景之后，角色与画面不能发生任何变化。** 提示词必须写死：机位锁定、画面完全静止、所有物体与所有角色保持同一姿势直到最后一帧。全景里不许有人走动、不许有运镜、不许有光影或陈设漂移——它是下一镜的唯一锚点，一旦动了，锚就废了。
- 全景机位固定用同一个：房间高处角落、贴近天花板、斜向下看整个场景，全片同场景只用这一张构图。
- 最后一镜不做结尾全景。
- 上一镜的结尾全景必须真的静止（末 22 帧帧差很低），否则不能作为下一镜的 guide。
- 长镜头工作流的硬性规则照旧生效（24fps 不可降、`highres_tiling=false`、`upscaler_unload=false`、`ref_image_size` 默认 `match`、`aspect_ratio` 写完整枚举标签、提交前释放模型、guide_frames 只能 5/22/39/56…），细节见 `minimax-h3-long-shot`。

## 提示词结构

沿用 `h3-prompt-writing` 的 Ref2VA 六段式，`detailed_description` 固定三段（完整骨架见 `references/prompt-template.md`）：

- `[Shot 1]` 开场全景：逐个写清每个角色坐在/站在哪、门在哪、谁在做什么，描述必须与上一镜结尾全景**完全一致**（先看上一镜最后一帧再写）。
- `[Shot 2]` 约一秒后硬切到新机位：写清机位方向与景别，再写新剧情与台词。
- `[Shot 3]` 正片结束后硬切回高处全景：列出此刻所有角色的新站位，并写上静止要求。末镜不写这一段。

静止要求的英文写法（实测有效，照抄）：

```
This high-corner view lasts only about one second: the camera is locked and the
picture holds perfectly still, with every object and every character frozen in
exactly the same pose until the last frame.
```

## 制作步骤

1. 上一镜质检通过（硬切干净、结尾全景静止、末 22 帧全在全景内）。
2. 整段上传上一镜成片：
   ```bash
   node .qoder/skills/comfyui-api/scripts/upload_asset.js --file "<项目>/镜头N/镜头N.mp4" --name prev_shotNN.mp4
   ```
3. 写镜头 `config.json`：在长镜头技能字段基础上，`guide_video` 填上传后的文件名、`guide_frames` 填 22。
4. 构建、转换、提交：
   ```bash
   node .qoder/skills/minimax-h3-long-shot/scripts/build_long_workflow.js --config "<项目>/镜头M/config.json"
   node .qoder/skills/comfyui-api/scripts/ui2api.js --in "<项目>/镜头M/workflow.json" --out "<项目>/镜头M/api.json"
   node .qoder/skills/comfyui-api/scripts/submit_workflow.js --in "<项目>/镜头M/api.json"
   ```
5. `run_in_background` 挂 `minimax-h3-video/scripts/wait_completion.js --prompt-id <pid> --timeout 900`，收到通知后 `fetch_output.js --kind video` 取回。

## 质检

定位硬切与静止度（输出每帧与前一帧的亮度差）：

```bash
ffmpeg -v error -i 镜头N.mp4 -vf "tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-" -f null - 2>/dev/null \
  | grep -o "YAVG=[0-9.]*" | awk -F= '{printf "%d %.2f\n", NR-1, $2}'
```

- 硬切：帧差出现单帧尖峰（实测 49–71），尖峰所在的索引 N 就是"第 N 帧 → 第 N+1 帧"的切换点。
- 全景静止：结尾段帧差应在个位数以内；出现连续高帧差说明是运镜而不是硬切，这一镜不能当 guide。
- 末 22 帧必须全部落在结尾全景内。
- 抽帧看图确认：开场帧与上一镜结尾全景一致，结尾全景里每个角色的站位与提示词一致。

## 剪辑

按每镜实测的切换点保留正片、剪掉全景段（首镜保留到硬切前，末镜从开场全景之后保留到片尾），用 `scripts/splice_film.js`：

```bash
node .qoder/skills/minimax-h3-panorama-bridge/scripts/splice_film.js \
  --project "<项目目录>" --out "<项目目录>/<项目名>.mp4" \
  --keeps "1:0:194,2:22:266,3:22:245,4:24:185,7:22:end"
```

`--keeps` 每段是 `镜头号:起始帧(含):结束帧(不含)`，`end` 表示一直到片尾。脚本固定 24fps 输出并回打帧数与时长。

## 实测坑

- **全景时长压不到 1 秒。** H3 的硬切时机由正片动作演完决定，不按提示词里的时间点走；实测全景约 1.7–4.2 秒。把总时长压短反而会让硬切变成摇臂升镜，所以别跟它较劲：留长全景，剪辑剪掉。
- **引导帧长度不固定。** 实测有 22 帧也有 24 帧，剪辑切点必须按每镜实测的帧差位置，不能统一按 22。
- **全景别写成"升上去"。** 提示词里要写硬切、无运镜、无过渡；写成升镜头就会得到运镜，锚定失效。
- 提示词避免否定式描述（H3 会把被否定的东西生成出来），静止要求用肯定句描述"保持同一姿势"。

## 资源

- `references/prompt-template.md` — 三段式提示词骨架与必写句。
- `scripts/splice_film.js` — 按实测切点剪掉全部全景段并拼成成片。
