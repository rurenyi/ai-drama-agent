# 全景硬切桥接提示词骨架

沿用 `h3-prompt-writing` 的 Ref2VA 六段式（`subject_definitions` / `summary` / `retention_analysis` / `detailed_description` / `overall_soundscape` / `non_diegetic_music`）。下面只给桥接特有的 `detailed_description` 三段骨架，括号里是需要按本镜填写的内容。

## [Shot 1] 开场全景

```
[Shot 1] The video opens exactly on the static high-corner wide shot of the
previous moment, taken from the upper corner of the room near the ceiling and
looking diagonally down across the entire (场景名): (逐项列出陈设与每个角色的位置、
朝向、正在做的事，与上一镜最后一帧完全一致). This high-corner view lasts only one
second: the camera is locked and the picture holds perfectly still, with every
object and every character frozen in exactly the same pose.
```

写之前先抽上一镜最后一帧看图，再逐项写位置。不要凭记忆写。

## [Shot 2] 硬切到新机位

```
[Shot 2] At about one second the video hard-cuts, with no camera movement and no
transition, to a locked (机位方向 + 景别), with (画面里谁在哪). (按时间写动作与台词，
台词用 <d>[Chinese] …</d> 并标注参考音频).
```

## [Shot 3] 硬切回全景（末镜不写）

```
[Shot 3] At about (正片结束时间) seconds the video hard-cuts again, with no camera
movement and no transition, back to the same static high-angle wide shot from
the upper corner of the room near the ceiling, showing the whole room: (列出此刻
所有角色的新站位). This high-corner view lasts only about one second: the camera is
locked and the picture holds perfectly still, with every object and every
character frozen in exactly the same pose until the last frame.
```

## 写法要点

- 全景机位全片同场景只用一种描述（高处角落、贴近天花板、斜向下看整个房间），各镜措辞保持一致。
- 静止要求必须写"机位锁定、画面完全静止、所有物体与角色保持同一姿势直到最后一帧"，不能省。
- 硬切必须写"hard-cuts, with no camera movement and no transition"；写成升镜头就会得到运镜。
- 全景时长不要靠压总时长去逼，压时长会让硬切变成摇臂。
- 提示词不用否定式描述，用肯定句写"保持同一姿势"。
- 参考图与参考音频按长镜头技能的槽位规则填；未用到的槽由构建脚本自动 bypass。
