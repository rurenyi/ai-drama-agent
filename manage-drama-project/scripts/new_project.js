#!/usr/bin/env node
"use strict";

// 用法: node new_project.js <工程根目录> <项目名>
// 在 剧集/ 下创建以项目名命名的文件夹（含项目内 角色/、场景/、道具/ 子目录），并生成 总剧本.md 模板；已存在则不覆盖。
// 形象变体与项目新角色放项目内 角色/；所有场景放项目内 场景/；重要道具设定图放项目内 道具/，均不写根目录库存。

const fs = require("fs");
const path = require("path");

const root = path.resolve(process.argv[2] || process.cwd());
const name = (process.argv[3] || "").trim();

if (!name) {
  console.error("错误: 请提供项目名，例如: node new_project.js <工程根目录> 开拓者和三月七的夜宵");
  process.exit(1);
}
if (name === "." || name === ".." || /[\\/:*?"<>|]/.test(name) || /[\x00-\x1f]/.test(name)) {
  console.error("错误: 项目名不能包含路径分隔符或非法字符: " + name);
  process.exit(1);
}
if (/^镜头\d+$/.test(name)) {
  console.error("错误: 项目名不能命名为 镜头N: " + name);
  process.exit(1);
}

const epDir = path.join(root, "剧集");
if (!fs.existsSync(epDir) || !fs.statSync(epDir).isDirectory()) {
  console.error("错误: 找不到 剧集/ 目录，请先运行 init_project.js: " + root);
  process.exit(1);
}

const projectDir = path.join(epDir, name);
if (fs.existsSync(projectDir)) {
  console.error("错误: 项目文件夹已存在，未做任何修改: 剧集/" + name + "/");
  process.exit(1);
}

fs.mkdirSync(projectDir, { recursive: true });
fs.mkdirSync(path.join(projectDir, "角色"), { recursive: true });
fs.mkdirSync(path.join(projectDir, "场景"), { recursive: true });
fs.mkdirSync(path.join(projectDir, "道具"), { recursive: true });

const scriptFile = path.join(projectDir, "总剧本.md");
const template = [
  "# " + name,
  "",
  "## 基本信息",
  "",
  "- 项目/集名：" + name,
  "- 预计时长：",
  "- 画幅/分辨率：",
  "- 风格：",
  "",
  "## 角色表",
  "",
  "（基本角色用根目录库存 角色/<角色名>/；形象变体与项目新角色放本项目的 角色/<角色名>/，不写根目录库存）",
  "",
  "| 角色 | 形象（默认/变体标签） | 四视图文件 | 语音 |",
  "|---|---|---|---|",
  "|  | 默认 | 角色/<角色名>/<角色名>_四视图.png | 角色/<角色名>/ |",
  "|  | 变体<标签> | 剧集/" + name + "/角色/<角色名>/<角色名>_四视图_<标签>.png | 角色/<角色名>/ |",
  "",
  "## 场景表",
  "",
  "（所有场景在本项目 场景/ 内创建；根目录 场景/ 仅为旧库存，可复用但不写入）",
  "",
  "| 场景 | 主视角图 | 背景机制（单图/360） |",
  "|---|---|---|",
  "|  | 剧集/" + name + "/场景/<场景名>.png |  |",
  "",
  "## 道具表",
  "",
  "（重要道具：伏笔载体/多次出现需锁外观/关键动作道具/特写对象；设定图放本项目 道具/，经用户确认后全片锁定外观）",
  "",
  "| 道具 | 重要性（伏笔/关键动作/特写/多次出现） | 设定图 | 已确认 |",
  "|---|---|---|---|",
  "|  |  | 剧集/" + name + "/道具/<道具名>.png |  |",
  "",
  "## 分镜表",
  "",
  "| 镜头 | 内容概要 | 时长 | 对应文件夹 |",
  "|---|---|---|---|",
  "| 镜头1 |  |  | 剧集/" + name + "/镜头1/ |",
  "",
  "## 备注",
  "",
].join("\n");

fs.writeFileSync(scriptFile, template, "utf8");

const existingProjects = fs
  .readdirSync(epDir)
  .filter((f) => fs.statSync(path.join(epDir, f)).isDirectory() && !/^镜头\d+$/.test(f));

console.log("已创建: 剧集/" + name + "/");
console.log("已创建: 剧集/" + name + "/角色/（本项目变体与新角色素材）");
console.log("已创建: 剧集/" + name + "/场景/（本项目全部场景）");
console.log("已创建: 剧集/" + name + "/道具/（本项目重要道具设定图）");
console.log("已创建: 剧集/" + name + "/总剧本.md");
console.log("现有项目: " + (existingProjects.length ? existingProjects.join("、") : "无"));
console.log("下一步: 用 new_shot.js 创建镜头，例如 node new_shot.js <工程根目录> \"" + name + "\"");
