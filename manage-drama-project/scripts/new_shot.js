#!/usr/bin/env node
"use strict";

// 用法: node new_shot.js <工程根目录> <项目名> [镜头号]
// 在 剧集/<项目名>/ 下创建 镜头N/ 与 镜头说明.md 模板；省略镜头号时自动取下一个编号；已存在则不覆盖。

const fs = require("fs");
const path = require("path");

const root = path.resolve(process.argv[2] || process.cwd());
const project = (process.argv[3] || "").trim();

if (!project || /^\d+$/.test(project)) {
  console.error("错误: 需要先指定项目名。用法: node new_shot.js <工程根目录> <项目名> [镜头号]");
  console.error("如果还没有项目文件夹，先用 new_project.js 创建。");
  process.exit(1);
}

const projectDir = path.join(root, "剧集", project);
if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
  console.error("错误: 找不到 剧集/" + project + "/，请先运行 new_project.js 创建项目");
  process.exit(1);
}

function shotNumber(name) {
  const m = /^镜头(\d+)$/.exec(name);
  return m ? Number(m[1]) : null;
}

const existingNums = fs
  .readdirSync(projectDir)
  .filter((n) => fs.statSync(path.join(projectDir, n)).isDirectory())
  .map(shotNumber)
  .filter((n) => n !== null)
  .sort((a, b) => a - b);

let num;
if (process.argv[4] === undefined) {
  num = existingNums.length ? existingNums[existingNums.length - 1] + 1 : 1;
} else {
  num = Number(process.argv[4]);
  if (!Number.isInteger(num) || num < 1) {
    console.error("错误: 镜头号必须是正整数，收到: " + process.argv[4]);
    process.exit(1);
  }
}

const shotDir = path.join(projectDir, "镜头" + num);
if (fs.existsSync(shotDir)) {
  console.error("错误: 剧集/" + project + "/镜头" + num + "/ 已存在，未做任何修改");
  process.exit(1);
}

fs.mkdirSync(shotDir, { recursive: true });

const noteFile = path.join(shotDir, "镜头说明.md");
const noteTemplate = [
  "# 镜头" + num,
  "",
  "## 基本信息",
  "",
  "- 所属项目：" + project,
  "- 时长（秒）：",
  "- 画幅/分辨率：",
  "- 机位：（机位方向 + 景别 + 机位高度，如「正面平视中景」；必填。机位相同不构成合并理由——两个各自 ≤15s 的镜头一律独立渲染）",
  "- 运镜：固定 / 推 / 拉 / 摇 / 移 / 跟随（写清速度与起止画面，平常剧一律中慢速、缓起缓停，一个镜头一次主运动；急推急拉、甩镜、快速环绕等极快运镜会让观众眩晕，除非镜头意图写明理由否则不用）",
  "- 渲染方式：独立镜头 / 长镜头续写（写明段数与每段时长）/ 全景硬切桥接",
  "- 长镜头必要性：（独立镜头写「无」；长镜头续写必填——连续内容 >15s 装不下 / 无正常剪辑点可切 / 每段 ≥5s 且扣掉 22 帧锚定后仍有 ≥4s 表演，并写出具体时长数字；桥接镜头改写「为什么尾帧 PNG 不够」；两个各自 ≤15s 的镜头一律不得合并成长镜头）",
  "- 背景图：镜头" + num + "_背景.png（本镜头专属背景，分镜确认后以场景主视角图为参考按机位生成后回填）",
  "",
  "## 画面内容",
  "",
  "（场景、光线、陈设；同场景与其他镜头保持同一套描述）",
  "",
  "## 角色与表演（每个出镜角色一行，缺一不可）",
  "",
  "- <角色名>：形象（默认/变体标签，对应阶段确认的四视图文件）｜起始站位（t=0 在画内还是画外；画内写画面位置、朝向、与场景参照物的关系；画外写此刻在场景何处）｜入镜时机（开场即在画内 / 第几秒从画左、画右、画外或遮挡后入画）｜站位变化（起点 → 终点与时序）｜动作（逐条时间轴：0.0–1.2s ……，每条写全姿势、视线方向、位移、起止时序与触发点）｜表情（起始情绪与变化）",
  "",
  "## 台词与音频",
  "",
  "- 台词：（口语化、标说话人；无台词显式写「无台词」）",
  "- 参考音频：角色/<角色名>/<文件名>.mp3（基本角色用根目录库存；项目新角色的语音在 剧集/" + project + "/角色/<角色名>/）",
  "",
  "## 衔接",
  "",
  "- 上一镜头结尾状态：（站位 / 动作 / 表情 / 手持道具；首镜头写「无」）",
  "- 本镜头开头承接：（逐项对应上一镜头结尾；首镜头写「无」）",
  "- 机位切换动机：（动作 / 视线 / 台词引导；首镜头或长镜头续写段写「无」）",
  "- 无跳跃核对（逐项写结论，对不上就改分镜）：出场角色与人数 / 起始站位与上镜结尾一致 / 道具状态 / 动作接续 / 视线与银幕方向 / 表情情绪 / 时间与光线；有意的跳跃写明理由与视觉交代",
  "",
  "## 参考素材",
  "",
  "- 角色：<Picture 1> = 四视图整图（默认形象：角色/<角色名>/<角色名>_四视图.png；变体/项目新角色：剧集/" + project + "/角色/<角色名>/<角色名>_四视图[_形象标签].png）",
  "- 背景：<Picture 2> = 剧集/" + project + "/镜头" + num + "/镜头" + num + "_背景.png（本镜头专属背景，以本项目 场景/<场景名>.png 主视角图为参考按机位生成；长镜头续写段指向首段背景文件；360 场景改填 videos 槽 = 剧集/" + project + "/场景/<场景名>_360.mp4）",
  "- 承接：<Picture 3> = 上一镜头尾帧图（ffmpeg 从上一镜头成片截最后一帧，存 .tmp/tails/ 后上传；首镜头写「无」；长镜头续写段走尾 22 帧锚定链，不填此槽。不再使用尾 3s 参考视频）",
  "- 道具：<Picture k> = 剧集/" + project + "/道具/<道具名>.png（本镜头出镜的重要道具设定图，经用户确认全片锁定外观；无重要道具出镜写「无」）",
  "",
  "## 生成参数",
  "",
  "- 种子：",
  "- 时长 / 分辨率：",
  "- 输出文件名：镜头" + num + ".mp4",
  "",
  "## 重试与质检",
  "",
  "- 重试记录：（版本 / 种子 / 失败项，如 v1 种子 xxx 门外空白；无重试写「无」）",
  "- 质检结论：（时长 ≤15.08s / 分辨率一致 / 身份与场景匹配 / 站位与表情符合说明 / 动作连贯 / 口型合理 / 与上一镜头衔接不突兀）",
  "",
  "## 备注",
  "",
].join("\n");

fs.writeFileSync(noteFile, noteTemplate, "utf8");

console.log("已创建: 剧集/" + project + "/镜头" + num + "/");
console.log("已创建: 剧集/" + project + "/镜头" + num + "/镜头说明.md");
console.log("该镜头目录最终应包含: 镜头说明.md、workflow.json、视频文件（镜头" + num + ".mp4）");
if (existingNums.length) console.log("项目内现有镜头编号: " + existingNums.join(", "));
