#!/usr/bin/env node
"use strict";

// 用法: node init_project.js [工程根目录]
// 创建 角色/（只读基本角色库）、剧集/；已存在的目录不覆盖。
// 场景/ 为旧库存（只读复用），不再新建；新场景一律在 剧集/<项目名>/场景/ 内创建。
// 项目与总剧本由 new_project.js 创建。

const fs = require("fs");
const path = require("path");

const root = path.resolve(process.argv[2] || process.cwd());

if (fs.existsSync(root) && !fs.statSync(root).isDirectory()) {
  console.error("错误: 目标路径是文件而不是文件夹: " + root);
  process.exit(1);
}

const dirs = ["角色", "剧集"];
const created = [];
const existed = [];

for (const d of dirs) {
  const p = path.join(root, d);
  if (fs.existsSync(p)) existed.push(d);
  else {
    fs.mkdirSync(p, { recursive: true });
    created.push(d);
  }
}

console.log("工程目录: " + root);
console.log("目录: 新建 [" + (created.join(", ") || "-") + "] / 已存在 [" + (existed.join(", ") || "-") + "]");
if (fs.existsSync(path.join(root, "场景"))) {
  console.log("场景/ 为旧库存（只读复用）；新场景一律在 剧集/<项目名>/场景/ 内创建");
}
console.log("下一步: 确认基本角色素材在 角色/<角色名>/，然后用 new_project.js 创建项目文件夹");
