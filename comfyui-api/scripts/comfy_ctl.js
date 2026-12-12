#!/usr/bin/env node
"use strict";
// ComfyUI 服务控制（只读为主）：探活 / 释放显存 / 队列 / 中断 / history 诊断。
// 用法: node comfy_ctl.js <probe|free|queue|interrupt|history> [--pid <prompt_id>]
//   probe     GET /system_stats，确认服务与端口（换端口时设环境变量 COMFY）
//   free      POST /free {unload_models:true, free_memory:true}（每次提交前必做）
//   queue     列出 running/pending 的 prompt_id
//   interrupt POST /interrupt（中断当前运行；先 queue 确认只有自己的任务）
//   history   --pid 必需：执行状态、产物文件名、失败节点消息（截断）
const api = require("./comfy_api.js");

function arg(k, d) { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; }
const cmd = process.argv[2];

(async () => {
  if (cmd === "probe") {
    const p = await api.probe();
    console.log(JSON.stringify({ ok: p.ok, server: p.server, status: p.status }));
    process.exit(p.ok ? 0 : 1);
  } else if (cmd === "free") {
    const r = await api.post("/free", { unload_models: true, free_memory: true });
    console.log(JSON.stringify({ ok: r.ok, status: r.status }));
  } else if (cmd === "queue") {
    const q = await api.queue();
    console.log(JSON.stringify({ running: q.running.map((x) => x[1]), pending: q.pending.map((x) => x[1]) }));
  } else if (cmd === "interrupt") {
    const r = await api.interrupt();
    console.log(JSON.stringify({ ok: r.ok, status: r.status }));
  } else if (cmd === "history") {
    const pid = arg("pid");
    if (!pid) { console.error("history 需要 --pid <prompt_id>"); process.exit(1); }
    const h = await api.history(pid);
    if (!h.record) { console.log(JSON.stringify({ found: false, prompt_id: pid })); return; }
    const st = h.record.status || {};
    console.log(JSON.stringify({
      found: true, prompt_id: pid, status: st.status_str,
      files: api.outputsOf(h.record).map((f) => f.filename),
      messages: JSON.stringify(st.messages || "").slice(0, 1500),
    }));
  } else {
    console.error("用法: node comfy_ctl.js <probe|free|queue|interrupt|history> [--pid <id>]");
    process.exit(1);
  }
})().catch((e) => { console.error("FAIL " + e.message); process.exit(1); });