#!/usr/bin/env node
"use strict";
// 短剧逐镜头批量渲染器（裸 HTTP API 通道，固化脚本，勿逐镜手写）。
// 流程：上传素材 -> build -> ui2api -> /free -> /prompt -> 轮询 -> /view 取回 -> ffprobe 质检 -> 截尾帧上传（供下一镜图片参考）
// 长镜头：镜头目录放 config_a.json / config_b.json ... 自动识别为多段续写单位；
//         后续段的 guide_video 自动上传前一段成片；全部段通过后 concat_long_shots.js 去重叠拼接。
// 衔接规则（用户裁定 2026-12-08）：独立镜头用上一镜尾帧 PNG（images 槽），不用尾段参考视频。
//   config.images 里 {file:"ref_shotNN_tail.png"} 可省略 source——脚本自动从镜头NN成片截帧并上传。
// 用法:
//   node render_batch.js --project "剧集/<项目名>" --from 1 --to 35 [--total 35]
//        [--timeout 720] [--attempts 3] [--expect-res 1280x736] [--overlap 22] [--dry-run]
// 切尾帧以 --total（全片末镜）为界，不能用 --to（批次末镜），否则下一批首镜缺承接参考。
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const ROOT = path.resolve(path.join(__dirname, "..", "..", "..", ".."));
const SKV = __dirname;
const SKL = path.join(ROOT, ".qoder/skills/minimax-h3-long-shot/scripts");
const API = path.join(ROOT, ".qoder/skills/comfyui-api/scripts");
const api = require(path.join(API, "comfy_api.js"));

function arg(k, d) { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; }
function has(k) { return process.argv.includes("--" + k); }
function sh(cmd, args) { return cp.execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28 }); }

const PROJ = path.resolve(arg("project", ""));
if (!arg("project") || !fs.existsSync(PROJ)) { console.error("用法: node render_batch.js --project <剧集/项目目录> --from N --to M [--total T] [--dry-run]"); process.exit(1); }
const shotDirs = fs.readdirSync(PROJ).filter((d) => /^镜头\d+$/.test(d)).map((d) => +d.slice(2));
const TOTAL = +arg("total", Math.max(...shotDirs));
const FROM = +arg("from", 1), TO = +arg("to", TOTAL);
const TMO0 = +arg("timeout", 720), ATT = +arg("attempts", 3);
const OVERLAP = +arg("overlap", 22);
const DRY = has("dry-run");
const TMPB = path.join(PROJ, ".tmp/batch");
const TAILDIR = path.join(PROJ, ".tmp/tails");
const LOG = path.join(TMPB, "render_log.jsonl");
fs.mkdirSync(TMPB, { recursive: true });
fs.mkdirSync(TAILDIR, { recursive: true });

// 百度网盘同步会瞬时锁文件（EBUSY），IO 一律带重试
function ioRetry(fn) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (e.code !== "EBUSY" || i >= 5) throw e;
      cp.execSync("ping -n 4 127.0.0.1 > nul", { shell: "cmd.exe" });
    }
  }
}
function log(o) { const s = JSON.stringify(o); ioRetry(() => fs.appendFileSync(LOG, s + "\n")); console.log(s); }

function probe(f) {
  const out = sh("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate,width,height,duration", "-show_entries", "format=duration", "-of", "json", f]);
  const jj = JSON.parse(out);
  const s = (jj.streams || [])[0] || {};
  const a = sh("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", f]);
  return { fps: s.r_frame_rate, w: s.width, h: s.height, dur: parseFloat(jj.format && jj.format.duration) || parseFloat(s.duration) || 0, audio: /audio/.test(a) };
}

// 期望分辨率：ResolutionSelector 同款算法（长边=sqrt(MP*ratio) 对齐32，短边=长边/ratio 对齐32）
function expectRes(cfg) {
  const ov = arg("expect-res");
  if (ov) { const [w, h] = ov.split("x").map(Number); return { w, h }; }
  const m = String(cfg.aspect_ratio || "16:9").match(/(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)/);
  const r = m ? Math.max(+m[1], +m[2]) / Math.min(+m[1], +m[2]) : 16 / 9;
  const mp = Number(cfg.megapixels ?? 0.9);
  const long = Math.round(Math.sqrt(mp * 1e6 * r) / 32) * 32;
  const short = Math.round(long / r / 32) * 32;
  const portrait = m && +m[1] < +m[2];
  return portrait ? { w: short, h: long } : { w: long, h: short };
}

function unitsOf(dir) {
  const segs = fs.readdirSync(dir).filter((f) => /^config_[a-z0-9]+\.json$/.test(f)).map((f) => f.slice(7, -5)).sort();
  return segs.length ? segs : [null];
}
function tailFrameName(N) { return "ref_shot" + String(N).padStart(2, "0") + "_tail.png"; }
function tailFramePath(N) { return path.join(TAILDIR, "镜头" + N + "_尾帧.png"); }

// 截最后一帧（-update 1 持续覆写，结束时留下的即末帧；已实测与 select=eq(n,N-1) MD5 一致）
function cutTailFrame(N, clip) {
  const dest = tailFramePath(N);
  sh("ffmpeg", ["-y", "-loglevel", "error", "-sseof", "-1", "-i", clip, "-update", "1", "-q:v", "2", dest]);
  return dest;
}

function qcWrite(dir, label, p, cfg, attempt) {
  fs.writeFileSync(path.join(dir, "质检.md"),
    "# 镜头" + label + " 质检\n\n- 帧率：" + p.fps + "\n- 分辨率：" + p.w + "x" + p.h + "\n- 时长：" + p.dur.toFixed(2) + "s（目标 " + cfg.duration_seconds + "s）\n- 音轨：" + (p.audio ? "有" : "无") + "\n- 尝试次数：" + attempt + "\n- 生成时间：" + new Date().toISOString() + "\n", "utf8");
}

const uploaded = new Set();
async function uploadOnce(local, name) {
  if (uploaded.has(name)) return true;
  const r = await api.upload(local, name, api.mimeOf(local));
  if (r.ok) uploaded.add(name);
  return r.ok;
}

async function submitAndFetch({ dir, cfgPath, cfg, tag, long, dest }) {
  const wf = path.join(dir, "workflow" + (tag ? "_" + tag : "") + ".json");
  const ap = path.join(dir, "api" + (tag ? "_" + tag : "") + ".json");
  sh("node", [path.join(long ? SKL : SKV, long ? "build_long_workflow.js" : "build_workflow.js"), "--config", cfgPath, "--out", wf]);
  sh("node", [path.join(API, "ui2api.js"), "--in", wf, "--out", ap]);
  if (DRY) { log({ unit: cfg.output_prefix, step: "dry-run", workflow: path.basename(wf), api: path.basename(ap) }); return { dry: true }; }
  const graph = JSON.parse(fs.readFileSync(ap, "utf8"));
  await api.free();
  const sub = await api.submit(graph, "ai-drama-batch");
  if (!sub.ok) { log({ unit: cfg.output_prefix, step: "submit", status: sub.status, error: sub.error }); throw new Error("submit rejected " + sub.status); }
  const pid = sub.prompt_id;
  log({ unit: cfg.output_prefix, step: "submitted", prompt_id: pid, seed: cfg.seed });
  const TMO = TMO0 + (cfg.duration_seconds >= 10 ? 300 : 0);
  const w = await api.wait(pid, { timeout: TMO, interval: 15 });
  if (w.status !== "done") {
    log({ unit: cfg.output_prefix, step: "fail", reason: w.status, elapsed: w.elapsed });
    try { await api.interrupt(); } catch (e) {}
    return null;
  }
  const st = (w.record.status && w.record.status.status_str) || "";
  if (st && st !== "success") log({ unit: cfg.output_prefix, step: "history_status", status: st, messages: JSON.stringify(w.record.status.messages || "").slice(0, 900) });
  const files = api.outputsOf(w.record);
  const pick = api.pickOutput(files, "video");
  if (!pick) { log({ unit: cfg.output_prefix, step: "fail", reason: "no mp4 in outputs", files: files.map((f) => f.filename), elapsed: w.elapsed }); return null; }
  const d = await api.download(pick, dest);
  if (!d.ok) { log({ unit: cfg.output_prefix, step: "fail", reason: "download " + d.status }); return null; }
  const p = probe(dest);
  const exp = expectRes(cfg);
  const okFps = p.fps === "24/1", okRes = p.w === exp.w && p.h === exp.h, okDur = Math.abs(p.dur - cfg.duration_seconds) <= 0.8;
  log({ unit: cfg.output_prefix, step: "fetched", file: pick.filename, dest: path.basename(dest), fps: p.fps, res: p.w + "x" + p.h, dur: +p.dur.toFixed(2), audio: p.audio, qc: okFps && okRes && okDur ? "pass" : "fail", size_kb: Math.round(d.bytes / 1024), elapsed: w.elapsed });
  if (!okFps) { fs.rmSync(dest, { force: true }); return null; }
  if (!okRes || !okDur) log({ unit: cfg.output_prefix, note: "qc warning res/duration", expect: exp.w + "x" + exp.h });
  return { dest, p, pick: pick.filename };
}

async function runUnit(N, seg, prevSeg) {
  const dir = path.join(PROJ, "镜头" + N);
  const cfgPath = path.join(dir, seg ? "config_" + seg + ".json" : "config.json");
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  const clipName = seg ? "镜头" + N + seg + ".mp4" : "镜头" + N + ".mp4";
  const clip = path.join(dir, clipName);
  const exp = expectRes(cfg);
  if (fs.existsSync(clip)) {
    const p = probe(clip);
    if (p.fps === "24/1" && p.w === exp.w && p.h === exp.h && Math.abs(p.dur - cfg.duration_seconds) <= 0.8) {
      log({ unit: cfg.output_prefix, step: "skip", reason: "clip exists and passes qc", dur: +p.dur.toFixed(2) });
      return true;
    }
    log({ unit: cfg.output_prefix, step: "skip_reset", reason: "existing clip failed qc", fps: p.fps, dur: +p.dur.toFixed(2) });
    if (!DRY) fs.rmSync(clip, { force: true });
  }
  if (!DRY) {
    for (const im of cfg.images || []) {
      let src = im.source;
      const tm = String(im.file).match(/^ref_shot(\d+)_tail\.png$/);
      if (!src && tm) {
        const k = +tm[1];
        src = tailFramePath(k);
        if (!fs.existsSync(src)) {
          const prevClip = path.join(PROJ, "镜头" + k, "镜头" + k + ".mp4");
          if (!fs.existsSync(prevClip)) throw new Error("缺上一镜成片，无法截尾帧: " + prevClip);
          cutTailFrame(k, prevClip);
        }
      }
      if (!src) { log({ unit: cfg.output_prefix, step: "upload_skip", file: im.file, note: "无 source，视为已上传" }); continue; }
      if (!(await uploadOnce(path.resolve(PROJ, src), im.file))) throw new Error("图片上传失败 " + im.file);
    }
    for (const au of cfg.audios || []) {
      if (!au.source) throw new Error("config 缺 source: " + au.file);
      if (!(await uploadOnce(path.resolve(PROJ, au.source), au.file))) throw new Error("音频上传失败 " + au.file);
    }
    for (const vd of cfg.videos || []) {
      if (!vd.source) throw new Error("videos 槽仅特殊任务使用，且必须给 source: " + vd.file);
      if (!(await uploadOnce(path.resolve(PROJ, vd.source), vd.file))) throw new Error("视频上传失败 " + vd.file);
    }
    if (cfg.guide_video) {
      const src = cfg.guide_source
        ? path.resolve(PROJ, cfg.guide_source)
        : path.join(dir, prevSeg ? "镜头" + N + prevSeg + ".mp4" : "镜头" + (N - 1) + ".mp4");
      if (!fs.existsSync(src)) throw new Error("缺长镜头前置段: " + src);
      if (!(await uploadOnce(src, cfg.guide_video))) throw new Error("前置段上传失败 " + cfg.guide_video);
      log({ unit: cfg.output_prefix, step: "guide_upload", file: cfg.guide_video, src: path.basename(src) });
    }
  }
  for (let attempt = 1; attempt <= ATT; attempt++) {
    const res = await submitAndFetch({ dir, cfgPath, cfg, tag: seg || "", long: !!cfg.guide_video, dest: path.join(dir, ".tmp_" + clipName) });
    if (res && res.dry) return true;
    if (res) {
      fs.renameSync(res.dest, clip);
      qcWrite(dir, N + (seg || ""), probe(clip), cfg, attempt);
      return true;
    }
    fs.rmSync(path.join(dir, ".tmp_" + clipName), { force: true });
    cfg.seed = Math.floor(Math.random() * 1e15) + "";
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), "utf8");
    log({ unit: cfg.output_prefix, attempt, step: "retry", note: "new seed " + cfg.seed });
  }
  return false;
}

async function renderShot(N) {
  const dir = path.join(PROJ, "镜头" + N);
  const units = unitsOf(dir);
  let prevSeg = null;
  for (const seg of units) {
    const ok = await runUnit(N, seg, prevSeg);
    if (!ok) throw new Error("镜头" + N + (seg || "") + " 渲染失败（已重试 " + ATT + " 次）");
    prevSeg = seg;
  }
  const clip = path.join(dir, "镜头" + N + ".mp4");
  if (units.length > 1 && !fs.existsSync(clip) && !DRY) {
    sh("node", [path.join(SKL, "concat_long_shots.js"),
      "--shots", units.map((s) => path.join(dir, "镜头" + N + s + ".mp4")).join(","),
      "--out", clip, "--overlap", String(OVERLAP)]);
    log({ shot: N, step: "concat", units: units.join("+"), out: path.basename(clip) });
  }
  if (DRY) { log({ shot: N, step: "dry_done" }); return true; }
  const p = probe(clip);
  if (N < TOTAL) {
    const tail = cutTailFrame(N, clip);
    const up = await uploadOnce(tail, tailFrameName(N));
    log({ shot: N, step: "tail_frame", file: tailFrameName(N), upload: up });
  }
  log({ shot: N, step: "shot_done", fps: p.fps, res: p.w + "x" + p.h, dur: +p.dur.toFixed(2), audio: p.audio });
  return true;
}

(async () => {
  log({ step: "batch_start", project: PROJ, from: FROM, to: TO, total: TOTAL, dry: DRY });
  const busyRetry = {};
  for (let N = FROM; N <= TO; N++) {
    const t0 = Date.now();
    log({ shot: N, step: "shot_start" });
    try {
      await renderShot(N);
      log({ shot: N, step: "batch_ok", minutes: +((Date.now() - t0) / 60000).toFixed(1) });
    } catch (e) {
      if (/EBUSY/.test(String(e.message || e)) && (busyRetry[N] = (busyRetry[N] || 0) + 1) <= 3) {
        log({ shot: N, step: "busy_retry", attempt: busyRetry[N], note: "同步盘瞬时锁，整镜重试" });
        N--; continue;
      }
      log({ shot: N, step: "batch_stop", error: String(e.message || e).slice(0, 400) });
      console.error("停止于镜头" + N + ": " + e.message);
      process.exitCode = 1;
      break;
    }
  }
  log({ step: "batch_end", from: FROM, to: TO });
})();