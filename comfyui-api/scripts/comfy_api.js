"use strict";
// comfyui-api 共享库：本机 ComfyUI 裸 HTTP 通道（用户裁定 2026-12-08：所有调用走 API，不走 MCP）。
// 关键类型约定（本机 aki 包 /prompt）：连线原点节点 id 必须是字符串 ["253",0]，控件数值保持数字。
// ui2api.js 产出的 API 图已符合该约定；手工改图时勿把索引写成数字（400 且 error 为空串）。

const fs = require("fs");
const path = require("path");

const SERVER = process.env.COMFY || "http://127.0.0.1:8188";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function j(url, opt) {
  const r = await fetch(url, opt);
  const t = await r.text();
  let b = null;
  try { b = t ? JSON.parse(t) : null; } catch (e) {}
  return { ok: r.ok, status: r.status, body: b, text: t };
}

function post(endpoint, obj) {
  return j(SERVER + endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(obj || {}),
  });
}

// 探活：/system_stats 返回 200 即服务正常
async function probe() {
  const r = await j(SERVER + "/system_stats");
  return { ok: r.ok, status: r.status, server: SERVER, system: r.ok ? r.body : null };
}

// 上传素材（图片/音频/视频都走 /upload/image，multipart 字段名固定 image）
async function upload(localPath, name, mime) {
  const buf = fs.readFileSync(localPath);
  const fd = new FormData();
  fd.append("image", new Blob([buf], { type: mime || "application/octet-stream" }), name);
  fd.append("overwrite", "true");
  const r = await fetch(SERVER + "/upload/image", { method: "POST", body: fd });
  let b = null;
  try { b = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, name: (b && b.name) || name, body: b };
}

// 提交前必须释放模型（用户裁定）：unload_models + free_memory
async function free() {
  const r = await post("/free", { unload_models: true, free_memory: true });
  await sleep(2000);
  return r;
}

// 提交 API 图：整份图内联在请求体里执行，不引用服务端已存 workflow
async function submit(graph, clientId) {
  const r = await post("/prompt", { prompt: graph, client_id: clientId || "ai-drama-api" });
  if (!r.ok) return { ok: false, status: r.status, error: (r.text || "").slice(0, 2000) };
  return { ok: true, prompt_id: r.body.prompt_id || r.body.node_id, number: r.body.number, node_errors: r.body.node_errors };
}

async function history(pid) {
  const r = await j(SERVER + "/history/" + encodeURIComponent(pid));
  return { ok: r.ok, status: r.status, record: r.ok && r.body ? r.body[pid] || null : null };
}

async function queue() {
  const r = await j(SERVER + "/queue");
  const running = (r.body && r.body.queue_running) || [];
  const pending = (r.body && r.body.queue_pending) || [];
  return { ok: r.ok, running, pending };
}

function inQueue(q, pid) {
  return q.running.some((x) => x[1] === pid) || q.pending.some((x) => x[1] === pid);
}

// 中断当前运行（单用户批量场景安全；提交前先确认队列里只有自己的任务）
async function interrupt() {
  return post("/interrupt", {});
}

// history.outputs 第一层键是节点 ID；视频在 gifs/videos/previews，图像在 images——四种都要遍历
function outputsOf(record) {
  const outs = (record && record.outputs) || {};
  let files = [];
  for (const v of Object.values(outs)) {
    if (!v) continue;
    for (const k of ["gifs", "videos", "previews", "images"]) if (Array.isArray(v[k])) files = files.concat(v[k]);
  }
  return files;
}

// 挑产物：视频优先 -audio 后缀（含对白音轨），同前缀多轮序号必须按 prompt_id 定位而非前缀 glob
function pickOutput(files, kind) {
  let pool = files;
  if (kind === "video") pool = files.filter((f) => /\.(mp4|webm|mkv)$/i.test(f.filename));
  else if (kind === "image") pool = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.filename));
  if (!pool.length) return null;
  if (kind !== "image") return pool.find((f) => /-audio/i.test(f.filename)) || pool[0];
  return pool[0];
}

// 取回产物：GET /view 流式下载，直接写进目标路径
async function download(file, dest) {
  const rel = (file.subfolder ? file.subfolder + "/" : "") + file.filename;
  const url = SERVER + "/view?filename=" + encodeURIComponent(rel) + "&type=" + (file.type || "output");
  const r = await fetch(url);
  if (!r.ok) return { ok: false, status: r.status };
  const buf = Buffer.from(await r.arrayBuffer());
  fs.mkdirSync(path.dirname(path.resolve(dest)), { recursive: true });
  fs.writeFileSync(dest, buf);
  return { ok: true, dest: path.resolve(dest), bytes: buf.length, filename: file.filename };
}

// 轮询直到完成：history 优先，queue 消失 3 次后再查一次 history 兜底（服务重启会丢任务）
async function wait(pid, { timeout = 720, interval = 10, onPoll } = {}) {
  const t0 = Date.now();
  let vanish = 0;
  while (Date.now() - t0 < timeout * 1000) {
    const h = await history(pid);
    if (h.record) return { status: "done", record: h.record, elapsed: Math.round((Date.now() - t0) / 1000) };
    const q = await queue();
    if (!inQueue(q, pid)) {
      vanish++;
      if (onPoll) onPoll({ note: "not in queue x" + vanish, elapsed: Math.round((Date.now() - t0) / 1000) });
      if (vanish >= 3) {
        const h2 = await history(pid);
        if (h2.record) return { status: "done", record: h2.record, elapsed: Math.round((Date.now() - t0) / 1000) };
        return { status: "dropped", elapsed: Math.round((Date.now() - t0) / 1000) };
      }
    } else vanish = 0;
    await sleep(interval * 1000);
  }
  return { status: "timeout", elapsed: Math.round((Date.now() - t0) / 1000) };
}

function mimeOf(file) {
  const e = path.extname(file).toLowerCase();
  if (e === ".png") return "image/png";
  if (e === ".jpg" || e === ".jpeg") return "image/jpeg";
  if (e === ".webp") return "image/webp";
  if (e === ".mp3") return "audio/mpeg";
  if (e === ".wav") return "audio/wav";
  if (e === ".mp4") return "video/mp4";
  return "application/octet-stream";
}

module.exports = { SERVER, sleep, j, post, probe, upload, free, submit, history, queue, inQueue, interrupt, outputsOf, pickOutput, download, wait, mimeOf };