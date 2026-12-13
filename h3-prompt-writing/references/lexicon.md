# H3 提示词用词工具箱

> 改编自 DirectorSKILL（MIT License，© 2026 wangzhang-wu）的 `references/prompt-lexicon.md`，按本工程 MiniMax H3 流程改写：
> - **负向纪律改写**——原文的 negative 清单在这里**不适用**：H3 实测无否定语义，写"不要 X"反而把 X 画出来。本文件只保留"把约束写成正面事实"的做法。
> - **时间写法按本工程改写**——原文主张"别写秒数"，我们的镜头说明硬性要求逐条带时序，所以动作时序照写；改的是**不要指望时间点当剪辑点**，以及**不要为塞内容压时长**。
> - 术语表按 H3 的英文 prose 写法保留英文主词，中文对照只用于对齐分镜措辞。
> 本文件管**用词**；提示词结构（六段格式、槽位标签）由 `references/ref-en.txt` 与 `base-en.txt` 拥有。

## 一、论点

1. 生成模型渲染的是"摄影机拍得到的东西"。它拍不到意图、情绪和品质。
2. "挣扎""意识到""很伤心"携带零像素信息——模型要么忽略，要么发明一个套路。
3. "cinematic""dramatic""8K""masterpiece"稳定地返回"所有被这样标注的东西的平均值"，而平均值是糊。
4. 脑子里每一个抽象词，进提示词之前都要换算成一个身体部位、一个方向、一个幅度、一个时长。
5. **你说不出什么在动，就还没有镜头，只有一个氛围。**

### 转化程序（每个抽象词都跑一遍）

1. 把抽象词念出来（"她犹豫了"）。
2. 问：如果一台摄影机在一米外、没有声音，三秒内画面会记录到什么？
3. **只选一个**身体部位或物件的状态变化。不是脸加手加肩膀。
4. 给它一个动词、一个方向、一个幅度（"抬起的手在离门五厘米处停住，然后落回身侧"）。
5. **删掉抽象词。**不要"为了上下文"留着它——它会和你刚写的描述抢位置。

检验：把写好的这句念给没看过剧本的人听。他能照着演出来，模型就能渲出来；他问"怎么演"，你还在写意图。

## 二、动词库（每个动词都改变像素）

**位移**：walks, strides, paces, shuffles, limps, staggers, stumbles, jogs, sprints, halts mid-stride, pivots on the ball of the foot, backs away, sidesteps, edges forward, crouches, kneels, rises, climbs, descends, wades, crawls, skids to a stop, plants both feet, drifts to a stop

**手与臂**：reaches, grips, clenches, unclenches, flexes the fingers, drums the fingers, taps twice, wipes, brushes off, presses the palm flat, pushes, pulls, lifts, sets down, drops, fumbles, turns it over, twists, wrings, points, beckons, folds the arms, lets the arm hang, tightens the grip until the knuckles pale, releases

**头与视线**：turns the head, tilts the head, lowers the head, lifts the chin, glances, scans left to right, tracks a moving object, locks eyes, looks away, looks down at the hands, looks past the lens, blinks, blinks hard, squints, widens the eyes, closes the eyes, holds the gaze, flicks the eyes left then back, nods once, shakes the head slowly

**躯干与姿态**：straightens, slumps, leans in, leans back, rocks, sways, twists at the waist, hunches, squares the shoulders, drops the shoulders, shifts weight to the other hip, braces a hand against the doorframe, settles, sags, stiffens, arches the back, curls forward over the knees

**面部微动作**：the jaw tightens, the jaw drops slightly, the lips press together, the lips part, one corner of the mouth lifts, the mouth twitches, the nostrils flare, the brow furrows, the brow lifts, the eyelids flutter, the eye twitches, a cheek muscle jumps, swallows, the throat moves, tears well at the lower lid, a tear breaks and runs, the chin dimples, the tongue wets the lower lip

**与物件**：picks up, sets down, slides it across, hands it over, snatches, catches, throws, unfolds, folds, opens, closes, unwraps, tears, pours, stirs, spills, balances it on the edge, pockets it, extends it toward the other person, withdraws it, turns the key, presses the button, wipes the surface clear

**倒地与冲击**：the knee buckles, the knee gives, collapses, drops to both knees, topples, pitches forward, slams into the wall, glances off, bounces once, skids, lands flat, sprawls, rolls onto the back, slumps against the wall, slides down the wall to the floor, crumples, catches themself on one hand

**呼吸**：inhales sharply, exhales slowly, the chest rises, the chest falls, the shoulders lift with the breath, the breath fogs, the breath shudders, holds the breath, gasps, pants, the breathing slows and evens, mist leaves the mouth in one plume

**衣料与头发**：the hem lifts, the coat flares, the sleeve slides back, the fabric ripples, the cloth snaps in the wind, the collar flutters, the scarf trails, the hair lifts, a strand falls across the face, wet hair sticks to the cheek, the hair whips sideways, the skirt sways with each step, the shoulder seam pulls taut, the fabric darkens as it soaks, water beads and runs off the oilcloth, dust puffs out of the cloth

## 三、环境元素动词表（一镜一个主导元素）

只在第一个元素物理上引出第二个时才加第二个（雾与它显出的光柱、风与它掀起的下摆）。三个互不相关的元素会平均成一片闪烁，哪个都读不出来。

| 元素 | 能渲出来的动词 |
|---|---|
| 雨 | pelts, streaks down the glass, sheets across, spatters, beads, runs, drips off the brim, pools, dimples the puddle, ricochets off the stone, drums on the tin, rolls off the coat |
| 烟 | curls, coils, drifts, plumes, rolls along the floor, thins, banks against the wall, seeps under the door, billows, hangs, disperses, feathers apart |
| 尘 | drifts, hangs, swirls, settles, puffs up underfoot, motes turn inside the light shaft, kicks up, sifts down from the beam, streams off the ledge |
| 水 | ripples, laps, swells, surges, churns, spills, sluices, trickles, sheets off the roof, breaks, eddies, glasses over as it stills |
| 火 | flickers, gutters, licks up the log, leaps, sputters, throws visible sparks, embers rise, the flame bends in the draught, the coals pulse, the flame ducks and recovers |
| 枝叶 | sways, shivers, rustles, bends, tosses, drops a leaf, branches dip, the grass lays over in a gust, the canopy shifts |
| 布（陈设） | billows, snaps, sags, flutters, lifts and settles, drapes, twists on the line |
| 杯中液体 | swirls, sloshes, settles, films the glass, beads on the rim, a skin forms on the surface, steam curls off |
| 光变 | brightens, dims, sweeps across the wall, rakes, flares, stutters, a shadow crosses, a bar of light travels the floor, headlights sweep through, a cloud passes and the key drops |
| 人群 | parts, closes, surges, drifts past, stalls, turns as one, a body crosses the foreground, heads turn in sequence, the queue shuffles forward one place |

## 四、低产词 → 可观察行为

左列不要进提示词，右列是"正确的形状"的示例（按你的节拍改写，不是固定替换）。

| 低产词 | 换成的可观察行为 |
|---|---|
| struggles | the knee gives; the hand slips off the wet ledge; he catches himself on his forearm and stops moving |
| realizes | the eyes stop scanning and fix on one point; the hand holding the cup lowers to the table |
| feels | 删掉这个词，点名哪个身体部位的状态变了 |
| is scared | the shoulders lift and stay lifted; the breathing goes shallow and fast; she does not blink |
| is sad | the head lowers about fifteen degrees; the mouth stays closed; a tear breaks at the lower lid and runs |
| is angry | the jaw sets; the fist closes at the side until the knuckles pale; he does not raise his voice or move |
| hesitates | the raised hand stops 5 cm from the door and lowers back to the side without touching it |
| contemplates | the gaze holds on one object for the whole shot while the fingers turn a small object over twice |
| becomes emotional | the throat moves once on a swallow; the lower lid fills; the face otherwise stays still |
| reacts | 点名具体的反应动词：flinches, steps back, freezes mid-reach, turns the head toward the sound |
| moves dramatically | 只一个动作，带速度与方向：steps forward once and stops squarely in front of him |
| gracefully | the motion is continuous with no pause, and decelerates to a stop rather than snapping |
| powerfully | the whole body commits: the rear foot plants, the hip turns, the shoulder drives forward |
| beautifully | 删掉；描述光源和它落在什么材质上 |
| cinematic | 点名镜头、画幅与光：eye-level medium shot, single hard source from the window side |
| dramatic | 点名对比：the face is lit on one side only, the other side falls to black |
| epic | 点名尺度参照：the figure occupies one-twelfth of frame height against the wall behind |
| masterpiece / high quality / stunning / professional / award-winning | 删掉；它们在画面里没有对应物 |
| 8K / ultra-detailed | 删掉分辨率词；点名你真正想看清的细节：pores and stubble on the jaw; the weave of the coat |
| atmospheric | 点名空气里的介质：mist between the trunks; smoke hanging at chest height; dust in the shaft |
| moody | 点名光源与明暗：a single practical lamp, the far side of the face falls to black, everything beyond 2 m drops off |
| intense | 点名压力：the framing tightens; neither figure moves; the gap between them is 40 cm |
| mysterious | 点名被藏住的：the face stays in shadow below the brow; the figure never turns fully to camera |
| hyper-realistic | 点名材质与光的行为：skin with visible pores under soft north light |
| detailed face | 把景别收紧；更紧的景别比任何形容词都更能换来脸部细节 |
| tension builds | 同一主体上画幅收紧——一个具名运镜（如缓慢推近）——而没有人动 |
| the mood shifts | 点名变化：the practical behind her switches off and the fill drops to the window only |
| she is nervous | she taps the ring against the table twice, stops, and puts the hand under the table |
| he is exhausted | he leans both forearms on the counter and lets his head hang between his shoulders |
| chaos ensues | 点名三个具体同时事件，或拆成三镜——混乱渲不出来 |
| dynamic / energetic | 给镜头一个带速度词的运镜，给主体一个带方向的动作 |
| somber | 把列出的每个动作放慢，并从画面里去掉所有次要运动 |

## 五、运镜措辞

### 推镜 ≠ 变焦；摇 ≠ 移

很多模型把 dolly-in 和 zoom-in 塌成同一个操作（中心裁切）。它们不是一回事：透视只由机位距离决定——**推**改变近大远小的关系，因为机位在动；**变焦**只改变同一视野里看到多少，所有东西等比放大，近远关系不变。这是"我们走近她"和"我们更用力地看她"的区别。写清几何上什么在变，不只写运镜名字。

| 运镜 | 物理上什么在变 | 这样写 | 别这样写 |
|---|---|---|---|
| Dolly in / 推镜 | 机位向前平移；近处长得比远处快，背景向画外铺开 | "the camera moves forward through the space toward her; she grows faster than the wall behind her, which spreads out past the frame edges; the focal length does not change" | "zoom in", "push closer" |
| Dolly out / 拉镜 | 机位后退；更多环境从画缘进入 | "the camera moves backward, revealing more of the room at the frame edges; focal length unchanged" | "zoom out" |
| Zoom in / 变焦 | 焦距变长；视野变窄；所有东西等比放大，机位不动 | "the camera stays put and the lens zooms in; every object magnifies by the same amount, so her size relative to the background does not change" | "camera moves in" |
| Truck / 横移 | 机位横向平移；近远物件位移速率不同 | "the camera slides left along a line parallel to the wall; foreground posts pass faster than the far wall" | "pan left" |
| Pan / 摇 | 机位不动，绕垂直轴转；无视差 | "the camera stays in place and rotates left" | "moves left" |
| Tilt / 纵摇 | 机位不动，绕水平轴俯仰 | "the camera stays in place and rotates upward from her hands to her face" | "camera goes up" |
| Pedestal / 升降 | 机位垂直升降，角度不变 | "the camera rises straight up about one metre, staying level" | "tilt up" |
| Orbit / 环绕 | 机位绕主体走；背景扫过，主体保持构图 | "the camera circles her clockwise about 30 degrees while keeping her centered; the background sweeps behind her" | "rotate the camera" |
| Handheld follow / 手持跟拍 | 跟拍 + 持续小幅位置抖动 | "handheld, level with his shoulders, drifting right with him; small natural instability, no whips" | "shaky cam" |
| Static / 固定 | 什么都不变 | "the camera is locked on a tripod and does not move" | 不写运镜（沉默会被读成"可以漂"） |
| Rack focus / 移焦 | 焦平面移动，构图不变 | "focus shifts from the glass in the foreground to her face behind it; the framing does not change" | "focus on her" |

### 速度档（相对量，不是刻度）

同一个工具、同一个序列里，"very slow" 一般渲得比 "slow" 少，"slow" 比 "fast" 少。跨镜头表比较着用，别当单位。括号里是 5 秒片子上的导演意图，不是模型承诺。

| 词 | 意图 | 5 秒内画面变化 |
|---|---|---|
| almost imperceptible | 观众不该察觉的压力 | 5% 以内 |
| very slow | 恐惧、醒悟、绷住 | 5–10% |
| slow | 标准叙事推近 | 10–20% |
| steady / even | 读作"有意为之" | 20–35% |
| brisk | 紧迫但不乱 | 35–50% |
| fast | 追逐、冲击、恐慌 | 50%+ |

本工程的中慢速硬规则：平常剧只用 slow / steady 一档；**极快运镜全片不超过 1–2 处**且必须在镜头意图写明理由。fast 以上脸和手通常会劣化——真需要速度又需要认得出脸时，拆成"一镜快动作拍身体、一镜慢动作拍脸"，在剪辑点相接。

### 一镜一个主导运镜（H3 写法）

一个生成的片段只给一个运镜。两个运镜意味着模型会取两者的混合或来回摆动，读作漂移。写法上**用正面锁定句，不要堆禁令**：

```text
Camera: one move only — a slow push-in along the lens axis, eased start and stop.
The camera is locked on its axis for the rest of the shot: no pan, no tilt, no roll, no orbit.
```

禁令里只有"动词性禁令"（does not pan / no tilt）相对安全，因为它点名的是一个操作而不是一个物件，模型没有名词可以实例化；**名词性否定（no red umbrella）会把它画出来**，不要用。把所有运镜都写成正面锁定（"the camera stays locked on a tripod"）比列禁令更稳。

## 六、材质与光

材质词比风格词有用，因为它约束反射、粗糙度与光在表面的行为。"cinematic"回来的是平均值，"wet asphalt"回来的是具体的高光响应。材质词还免费夹带年代、阶层、天气与财富——"waxed cotton"同时说了年代、户外和钱。

| 家族 | 扛得住生成的短语 |
|---|---|
| 湿与天气 | wet asphalt, rain-slicked cobblestone, standing water on concrete, damp plaster, water-darkened timber, salt-crusted stone, frost on the pane, mud churned to slick |
| 织物 | rough-woven hemp, waxed cotton, coarse linen, raw silk, worn corduroy, felted wool, starched cotton, oiled canvas, threadbare velvet, unbleached muslin |
| 金属 | patinated brass, cold-rolled steel, pitted iron, tarnished silver, brushed aluminium, blued gunmetal, hammered copper, galvanised sheet |
| 玻璃与陶瓷 | hazed glass, wired safety glass, chipped enamel, crazed glaze, frosted pane, smoked glass, unglazed terracotta |
| 木石土 | split oak, lacquered rosewood, sun-bleached pine, limewashed brick, rough granite, packed earth, cracked screed |
| 皮肤与头发 | wind-chapped cheeks, oiled hair, sweat-flattened hair, sunburnt forearms, powdered face, stubble catching the sidelight, wet hair stuck to the temple |
| 空气 | mist between the trunks, smoke hanging at chest height, dust in the light shaft, heat shimmer off the road, steam off the pot, cold breath in the air |

**光本身是材质问题**：点名光源和它落在的表面，不要点名情绪。"a single gas-mantle lamp behind him throws a hard rim on his wet shoulders" 胜过 "moody backlight"。

## 七、时间与节奏（按 H3 校准）

- **动作时序照写**——我们的镜头说明硬性要求逐条带时序（`0.0–1.2s …`、`1.2–3.5s …`），改写时不得合并、不得丢时序。多个动作压成一句是 H3 最常见的失败来源之一。
- **但不要指望时间点当剪辑点**：H3 不遵守切镜时间点，写了"在 3 秒处切到"也不会切。
- **不要为塞内容压时长**：压时长会让本该有的硬切退化成画面漂移。动作需要多久就给多久，时长不够就拆镜头。
- **用动作的完整性表达时长**：与其写"持续 4 秒"，不如写"门从完全关着转到完全敞开，撞到墙上停住"——模型看得见两个端点，时长自然被定住。优先选起止状态都在画内可见的动作。

| 写法 | 作用 | 可靠度 |
|---|---|---|
| "the motion decelerates to a stop" | 定义一个模型能收敛的结束状态 | 高 |
| "one continuous action, no repeats" | 抑制循环与重复触发 | 中高 |
| "over the full length of the shot" | 把一个变化摊满全片 | 中高 |
| "in the last moment" / "at the very end" | 把变化压到后段 | 中 |
| "holds still for a beat, then" | 动作前插一个停顿 | 中 |
| "for two seconds" / "at 00:03" | 要求模型数秒 | 低（除非工具本身有时戳语法） |
| "quickly but not rushed" | 自相矛盾，模型取平均等于没说 | 无 |

## 八、提示词太长时按这个顺序删

删到够用就停。**本工程的硬例外：站位、入镜时机与逐条动作时序不可删**（删了就等于丢掉分镜的硬门槛）。

1. 风格与品质形容词（零收益，还抢位置）。
2. 参考图已经给定的内容——四视图已定的长相服装、背景图已定的陈设光照画风。只留一句短的"保持一致"类不变句。
3. 主导环境运动之外的次要环境运动。
4. 运镜细节里除"一个具名运镜 + 一个速度词"之外的部分。
5. 复合句结构：改成短陈述句，从句会稀释里面的动词。
6. 动作的情绪包装（"as if he had just remembered"）——有用，但物理描述必须先活下来。

**永不删**：主动作动词、它的方向、结束状态。没有结束状态的提示词出漂移；没有主动作的提示词出静帧。

## 九、禁用写法（H3 负向纪律）

1. **不写名词性否定。**H3 没有否定语义："no red umbrella"会渲出红伞，"没有第二个人"会多出一个人。约束一律写成正面事实——"桌上只有一只杯子还冒着热气""街道空无一人""画面中只有她一个人"。
2. **不写类别型否定。**"no modern objects"这类类别词无法解析成实例，等于没写；要么点名具体物件并写成正面状态（"只有煤气灯与裸露钨丝灯泡照明"），要么不写。
3. **动词性禁令谨慎用。**"does not pan / no tilt"点名的是操作不是物件，风险低于名词性否定，但优先仍用正面锁定句（"the camera stays locked on a tripod"）。
4. **不要写"与参考图保持一致""不要改变她的脸"这类对记忆说话的句子。**参考图绑定是素材槽的事，不是句子的事；正面描述才保得住一致性。

## 十、中英术语对照（写英文 prose 时用）

### 景别

六阶是分镜的阶梯，别把别名当新的一阶（全景/中全景是远景这一阶内部的叫法）。

| 阶 | 英文 | 中文 |
|---|---|---|
| EWS | extreme wide | 大远景 |
| WS | wide | 远景（全景/中全景是这一阶内部） |
| MS | medium | 中景 |
| MCU | medium close | 近景 |
| CU | close-up | 特写 |
| ECU | extreme close | 大特写 |

双人镜头（two-shot）、插入镜头/细节镜头（insert / detail shot）说的是"画面里有什么"，不是"多大"，必须再配一个景别。

### 机位与角度

eye level 平视 · low angle 仰拍 · high angle 俯拍 · overhead / top-down 顶拍 · bird's eye 鸟瞰 · dutch angle 斜角 · over-the-shoulder 过肩 · point of view 主观

### 运镜

static / locked 固定镜头 · dolly in 推镜 · dolly out 拉镜 · pan 横摇（机位不动，水平转） · tilt 纵摇（机位不动，俯仰） · truck / crab 移镜头/横移 · pedestal 升降 · crane / boom 摇臂 · orbit / arc 环绕 · tracking / follow 跟拍 · handheld 手持 · steadicam 稳定器 · zoom 变焦 · rack focus 移焦 · whip pan 甩镜 · dolly zoom 滑动变焦 · long take 长镜头

三个坑：**摇镜头**只说了家族没说轴，别发这个词——横摇是 pan、纵摇是 tilt；**长镜头**是 long take（时长长），不是长焦（telephoto）；**推 / 拉**动机位，**变焦**动焦距，只写"推近"模型会随机挑一个。

### 灯光

key light 主光 · fill light 辅光 · backlight 逆光 · rim light 轮廓光 · practical light 画内光源/实用光 · motivated light 动机光 · low-key 低调布光 · high-key 高调布光 · hard light 硬光 · soft light 柔光 · sidelight 侧光 · toplight 顶光 · underlight 底光 · silhouette 剪影 · light shafts 光束 · golden hour 黄金时刻 · blue hour 蓝调时刻 · overcast diffuse 阴天散射光 · flicker 闪烁光

**光比别写数字**：写"脸的一侧受光、另一侧落进阴影"这类可见后果，H3 认可见几何不认数字。

### 构图

negative space 留白 · frame within a frame 框中框 · symmetry 对称构图 · rule of thirds 三分法 · leading lines 引导线 · foreground obstruction 前景遮挡 · deep staging 纵深调度 · headroom 头部空间 · looking room 视线空间 · eyeline 视线方向 · 180-degree rule 轴线原则 · screen direction 银幕方向 · blocking 走位 · staging 场面调度

### 剪辑（写提示词时基本不用，但读分镜时常见）

hard cut 硬切 · match cut 匹配剪辑 · jump cut 跳切 · cross-cut 交叉剪辑 · cutaway / empty shot 空镜头 · dissolve 叠化 · fade in/out 淡入淡出 · J-cut / L-cut 声音先入/延续 · establishing shot 定场镜头 · reaction shot 反应镜头

### 一个镜头，两种写法（说明"中文不是把英文名词换一下"）

```text
EN: Static medium shot, camera at waist height. A man in a waxed cotton overcoat walks left to
right across wet cobblestone at an unhurried pace, the coat hem swinging with each step. A
single gas-mantle streetlamp behind him throws a hard rim on his shoulders. Rain beads on the
coat and runs off. He exits frame right and the empty wet street holds.

中文：固定中景，机位齐腰高度。一名身穿蜡棉大衣的男子从左向右走过湿漉漉的石板路，步速不紧
不慢，衣摆随步伐摆动。身后一盏煤气路灯作逆光硬光，在他肩上勾出一道亮边。雨水在大衣上结成
水珠并滑落。他走出画右，画面留在空荡的湿街上。
```
