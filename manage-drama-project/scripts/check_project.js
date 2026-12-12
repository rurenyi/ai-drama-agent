#!/usr/bin/env node
"use strict";

// 用法: node check_project.js [工程根目录]
// 校验短剧工程结构：根目录基本角色库存（只读）、剧集下的项目文件夹（含项目内 角色/、场景/、道具/）、
// 每个项目的镜头文件与项目内成片（<项目名>.<扩展名>）。场景/ 为旧库存，可选。
// 发现错误时退出码为 1；只有警告时退出码为 0。

const fs = require("fs");
const path = require("path");

const root = path.resolve(process.argv[2] || process.cwd());
const errors = [];
const warnings = [];

const IMAGE_EXT = /\.(png|jpe?g|webp|bmp)$/i;
const AUDIO_EXT = /\.(mp3|wav|flac|ogg|m4a|aac)$/i;
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi)$/i;

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const list = (p) => fs.readdirSync(p);

if (!isDir(root)) {
  console.error("错误: 工程根目录不存在或不是文件夹: " + root);
  process.exit(1);
}

for (const d of ["角色", "剧集"]) {
  if (!isDir(path.join(root, d))) errors.push("缺少目录: " + d + "/");
}

// 角色（根目录 = 只读基本角色库：仅设定图/默认四视图/语音，不放变体与新角色）
const charDir = path.join(root, "角色");
let charCount = 0;
if (isDir(charDir)) {
  for (const name of list(charDir)) {
    const p = path.join(charDir, name);
    if (!isDir(p)) {
      warnings.push("角色/ 下的文件应放入角色子文件夹: " + name);
      continue;
    }
    charCount++;
    const files = list(p);
    if (!files.some((f) => IMAGE_EXT.test(f))) errors.push("角色/" + name + "/ 缺少设定图（png/jpg）");
    if (!files.some((f) => AUDIO_EXT.test(f))) warnings.push("角色/" + name + "/ 没有语音文件（可选）");
    const variants = files.filter((f) => /_四视图_.+\.(png|jpe?g|webp)$/i.test(f));
    for (const f of variants) {
      warnings.push("角色/" + name + "/ 有形象变体 " + f + "（根目录只留基本设定；变体应放 剧集/<项目名>/角色/" + name + "/）");
    }
  }
  if (!charCount) warnings.push("角色/ 下还没有角色子文件夹");
}

// 场景（根目录 = 旧库存，只读复用，可选；新场景一律在 剧集/<项目名>/场景/ 内创建）
const sceneDir = path.join(root, "场景");
let legacySceneCount = 0;
if (isDir(sceneDir)) {
  for (const f of list(sceneDir)) {
    const p = path.join(sceneDir, f);
    if (IMAGE_EXT.test(f)) legacySceneCount++;
    else if (isDir(p)) legacySceneCount += list(p).filter((x) => IMAGE_EXT.test(x)).length;
  }
}

// 剧集：每个项目一个子文件夹，项目内含 总剧本 与 镜头N
const epDir = path.join(root, "剧集");
const projectInfos = [];
if (isDir(epDir)) {
  const entries = list(epDir);
  for (const f of entries) {
    if (!isDir(path.join(epDir, f))) {
      warnings.push("剧集/ 根下有散落文件: " + f + "（应放入对应项目文件夹）");
    }
  }

  const dirs = entries.filter((f) => isDir(path.join(epDir, f)));
  const directShots = dirs.filter((f) => /^镜头\d+$/.test(f));
  const directScript = entries.some((f) => /^总剧本\.(md|txt|docx)$/i.test(f));
  if (directShots.length || directScript) {
    warnings.push("检测到旧版布局：镜头或总剧本直接放在 剧集/ 下；新版应放入 剧集/<项目名>/ 内");
  }

  const projects = dirs.filter((f) => !/^镜头\d+$/.test(f));
  if (!projects.length) warnings.push("剧集/ 下还没有项目文件夹（用 new_project.js 创建）");

  for (const name of projects) {
    const projDir = path.join(epDir, name);
    const projEntries = list(projDir);
    const hasScript = projEntries.some((f) => /^总剧本\.(md|txt|docx)$/i.test(f));
    if (!hasScript) errors.push("剧集/" + name + "/ 缺少 总剧本.md");

    for (const f of projEntries) {
      if (isDir(path.join(projDir, f)) && f !== ".tmp" && f !== "角色" && f !== "场景" && f !== "道具" && !/^镜头\d+$/.test(f)) {
        warnings.push("剧集/" + name + "/ 下有非标准命名的子文件夹: " + f + "/（应为 镜头N、角色、场景、道具 或 .tmp）");
      }
    }

    // 项目内 角色/：本项目变体与项目新角色（每个角色一个子文件夹，至少一张图）
    const projCharDir = path.join(projDir, "角色");
    let projCharCount = 0;
    if (isDir(projCharDir)) {
      for (const cn of list(projCharDir)) {
        const cp = path.join(projCharDir, cn);
        if (!isDir(cp)) {
          warnings.push("剧集/" + name + "/角色/ 下的文件应放入角色子文件夹: " + cn);
          continue;
        }
        projCharCount++;
        if (!list(cp).some((f) => IMAGE_EXT.test(f))) {
          warnings.push("剧集/" + name + "/角色/" + cn + "/ 还没有图片素材（变体四视图或新角色设定图/四视图）");
        }
      }
    }

    // 项目内 场景/：本项目全部场景素材（主视角图/全景图/360 视频）
    const projSceneDir = path.join(projDir, "场景");
    let projSceneCount = 0;
    if (isDir(projSceneDir)) {
      projSceneCount = list(projSceneDir).filter((f) => IMAGE_EXT.test(f) || VIDEO_EXT.test(f)).length;
    }

    // 项目内 道具/：重要道具设定图（manage-drama-assets 补齐，经用户确认后全片锁定外观）
    const projPropDir = path.join(projDir, "道具");
    let projPropCount = 0;
    if (isDir(projPropDir)) {
      projPropCount = list(projPropDir).filter((f) => IMAGE_EXT.test(f)).length;
    }
    if (!projEntries.some((f) => f.startsWith(name + ".") && VIDEO_EXT.test(f) && fs.statSync(path.join(projDir, f)).isFile())) {
      warnings.push("剧集/" + name + "/ 还没有项目成片 " + name + ".mp4（剪辑后输出到项目文件夹内）");
    }

    const shotNums = projEntries
      .filter((f) => /^镜头\d+$/.test(f) && isDir(path.join(projDir, f)))
      .map((f) => Number(f.slice(2)))
      .sort((a, b) => a - b);

    if (!shotNums.length) warnings.push("剧集/" + name + "/ 还没有镜头文件夹");
    if (shotNums.length && !projSceneCount) {
      warnings.push("剧集/" + name + "/场景/ 还没有场景素材（所有场景应在项目内 场景/ 创建，不写根目录 场景/）");
    }
    for (let i = 1; i <= (shotNums[shotNums.length - 1] || 0); i++) {
      if (!shotNums.includes(i)) warnings.push("剧集/" + name + "/ 镜头编号不连续，缺少: 镜头" + i);
    }

    for (const n of shotNums) {
      const dir = path.join(projDir, "镜头" + n);
      const files = list(dir);
      const base = "剧集/" + name + "/镜头" + n + "/";
      const noteName = files.find((f) => /^镜头说明\./i.test(f) && fs.statSync(path.join(dir, f)).isFile());
      if (!noteName) {
        errors.push(base + " 缺少 镜头说明.md");
      } else if (/\.md$/i.test(noteName)) {
        const note = fs.readFileSync(path.join(dir, noteName), "utf8");
        const missing = ["机位", "站位", "入镜", "动作", "表情", "台词", "衔接"].filter((k) => !note.includes(k));
        if (missing.length) warnings.push(base + "镜头说明.md 缺少必填字段: " + missing.join("、") + "（起始站位与入镜时机、逐条动作时间轴、上一镜衔接核对为用户硬性要求）");
        // 长镜头/桥接必须写必要性（用户裁定 2026-12-12）：两个各自 ≤15s 的镜头不得合并成长镜头
        const hasLongCfg = files.some((f) => /^config_[a-z]\.json$/i.test(f));
        const usesLong = hasLongCfg || /长镜头续写|全景硬切桥接/.test(note);
        if (usesLong && !/长镜头必要性|为什么尾帧/.test(note)) {
          warnings.push(base + "镜头说明.md 标注了长镜头续写/全景硬切桥接，但没有写「长镜头必要性」或「为什么尾帧 PNG 不够」（两个各自 ≤15s 的镜头应拆成独立镜头 + 尾帧承接）");
        }
      }
      if (!files.some((f) => /workflow.*\.json$/i.test(f))) warnings.push(base + " 还没有 workflow.json");
      if (!files.some((f) => VIDEO_EXT.test(f))) warnings.push(base + " 还没有视频文件");
    }

    projectInfos.push({ name, shotNums, projCharCount, projSceneCount, projPropCount });
  }
}

// 根目录不应再有视频：成片一律放 剧集/<项目名>/<项目名>.<扩展名>
const rootVideos = list(root).filter((f) => VIDEO_EXT.test(f) && fs.statSync(path.join(root, f)).isFile());
for (const f of rootVideos) {
  warnings.push("工程根目录有视频文件: " + f + "（成片应放 剧集/<项目名>/<项目名>.<扩展名>，临时文件放项目 .tmp/）");
}

// 输出
console.log("工程: " + root);
console.log("基本角色库存: " + charCount + " 个");
console.log("旧场景库存: " + (isDir(sceneDir) ? legacySceneCount + " 张（只读复用）" : "无 场景/ 目录（可选）"));
if (!projectInfos.length) console.log("项目: 无");
for (const p of projectInfos) {
  console.log(
    "项目: " + p.name +
    "（" + (p.shotNums.length ? p.shotNums.map((n) => "镜头" + n).join(", ") : "无镜头") +
    "；项目角色 " + p.projCharCount + " 个；项目场景素材 " + p.projSceneCount + " 个；道具设定图 " + p.projPropCount + " 张）"
  );
}
if (errors.length) {
  console.log("");
  console.log("错误 " + errors.length + " 项:");
  for (const e of errors) console.log("  ✗ " + e);
}
if (warnings.length) {
  console.log("");
  console.log("警告 " + warnings.length + " 项:");
  for (const w of warnings) console.log("  ! " + w);
}
console.log("");
if (errors.length) {
  console.log("结果: 不合格，请先修复错误");
  process.exit(1);
}
console.log("结果: 通过" + (warnings.length ? "（有警告，可继续推进）" : ""));
