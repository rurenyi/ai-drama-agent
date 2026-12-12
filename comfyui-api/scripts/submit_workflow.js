#!/usr/bin/env node
"use strict";
// 提交工作流到本机 ComfyUI（裸 HTTP，整份 API 图内联执行，不引用服务端已存 workflow）。
// 用法:
//   node submit_workflow.js --in <api.json 或 UI workflow.json> [--client-id x] [--no-free]
//                           [--wait [--timeout 720] [--interval 10]] [--fetch <目标路径>] [--kind video|image|any]
//                           [--dry-run]
// --in 为 UI 图（含 nodes 数组）时自动调 ui2api.js 转成 API 图（落盘 <in 同目录>.api.json）。
// 提交前默认先 /free 释放模型（用户裁定，--no-free 仅用于连续小图省时间时自行斟酌）。
// 退出码: 0 成功 / 1 参数或提交被拒 / 2 执行错误 / 4 超时或任务丢失。
// 长视频（>3 分钟）建议不带 --wait，改用 run_in_background 挂 wait_completion.js 门铃等通知。
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const api = require("./comfy_api.js");

function arg(k, d) { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; }
function has(k) { return process.argv.includes("--" + k); }
const inPath = arg("in");
if (!inPath) { console.error("用法: node submit_workflow.js --in <api.json|workflow.json> [--wait] [--fetch <dest>] [--kind video|image|any] [--timeout 720] [--dry-run]"); process.exit(1); }

(async () => {
  let graphPath = path.resolve(inPath);
  let graph = JSON.parse(fs.readFileSync(graphPath, "utf8"));
  if (Array.isArray(graph.nodes)) {
    const apiPath = arg("api-out") || graphPath.replace(/\.json$/i, "") + ".api.json";
    cp.execFileSync("node", [path.join(__dirname, "ui2api.js"), "--in", graphPath, "--out", apiPath], { encoding: "utf8" });
    console.log(JSON.stringify({ step: "ui2api", out: apiPath }));
    graphPath = apiPath;
    graph = JSON.parse(fs.readFileSync(apiPath, "utf8"));
  }
  const nNodes = Object.keys(graph).length;
  if (!nNodes || !Object.values(graph).every((n) => n && n.class_type)) { console.error("错误: 不是合法 API 图（每个节点须有 class_type）"); process.exit(1); }
  if (has("dry-run")) { console.log(JSON.stringify({ step: "dry-run", nodes: nNodes, graph: graphPath })); return; }

  if (!has("no-free")) { await api.free(); }
  const sub = await api.submit(graph, arg("client-id", "ai-drama-api"));
  if (!sub.ok) { console.error(JSON.stringify({ step: "submit", ok: false, status: sub.status, error: sub.error })); process.exit(1); }
  const pid = sub.prompt_id;
  console.log(JSON.stringify({ step: "submitted", prompt_id: pid, nodes: nNodes, node_errors: sub.node_errors || {} }));

  if (!has("wait")) return;
  const w = await api.wait(pid, { timeout: +arg("timeout", 720), interval: +arg("interval", 10) });
  if (w.status !== "done") {
    console.error(JSON.stringify({ step: "wait", status: w.status, prompt_id: pid, elapsed_s: w.elapsed }));
    if (w.status === "timeout") { try { await api.interrupt(); } catch (e) {} }
    process.exit(4);
  }
  const st = (w.record.status && w.record.status.status_str) || "";
  if (st && st !== "success") {
    console.error(JSON.stringify({ step: "exec", status: st, prompt_id: pid, messages: JSON.stringify(w.record.status.messages || "").slice(0, 1200) }));
    process.exit(2);
  }
  console.log(JSON.stringify({ step: "done", prompt_id: pid, elapsed_s: w.elapsed }));

  const dest = arg("fetch");
  if (dest) {
    const files = api.outputsOf(w.record);
    const pick = api.pickOutput(files, arg("kind", "any"));
    if (!pick) { console.error(JSON.stringify({ step: "fetch", ok: false, reason: "no output files", files: files.map((f) => f.filename) })); process.exit(2); }
    const target = fs.existsSync(dest) && fs.statSync(dest).isDirectory() ? path.join(dest, pick.filename) : dest;
    const d = await api.download(pick, target);
    if (!d.ok) { console.error(JSON.stringify({ step: "fetch", ok: false, status: d.status })); process.exit(1); }
    console.log(JSON.stringify({ step: "fetched", file: pick.filename, dest: d.dest, bytes: d.bytes }));
  }
})().catch((e) => { console.error("FAIL " + e.message); process.exit(1); });