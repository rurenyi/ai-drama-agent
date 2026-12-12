#!/usr/bin/env node
// 只读等待器：监听 ComfyUI 队列广播 + 兜底轮询，不提交任务、不读写产物文件。
// 提交/释放模型/取回文件一律走 comfyui-api 技能的裸 HTTP 脚本，本脚本仅充当后台"门铃"。
// 原理：执行事件(execution_success 等)只发给提交方 client_id(submit_workflow.js 用 ai-drama-api)，
// 等待器用独立 sid（不得与提交方同名）；但 status 队列变更是全员广播，
// 任务完成瞬间即触发，收到后按 prompt_id 查 /history 确认，另有低频轮询兜底。
// 用法: node wait_completion.js --prompt-id <id> [--timeout 720] [--server http://127.0.0.1:8188] [--poll-interval 10]
// 退出码: 0=完成 2=执行错误 3=被中断 4=超时 1=参数/运行错误

const args = process.argv.slice(2);
function getArg(name, def) {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
}
const promptId = getArg('prompt-id');
const timeoutS = Number(getArg('timeout', '720'));
const server = getArg('server', 'http://127.0.0.1:8188').replace(/\/$/, '');
const pollIntervalS = Number(getArg('poll-interval', '10'));

if (!promptId || !Number.isFinite(timeoutS) || timeoutS <= 0) {
  console.error('用法: node wait_completion.js --prompt-id <id> [--timeout 720] [--server http://127.0.0.1:8188]');
  process.exit(1);
}

const startedAt = Date.now();
const deadline = startedAt + timeoutS * 1000;
let settled = false;

function finish(status, code, via, detail) {
  if (settled) return;
  settled = true;
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(JSON.stringify({ status, prompt_id: promptId, elapsed_s: Number(elapsed), via, ...(detail ? { detail } : {}) }));
  process.exit(code);
}

let checking = false;
async function checkHistory(via) {
  if (settled || checking) return;
  checking = true;
  try {
    const res = await fetch(`${server}/history/${promptId}`);
    if (res.ok) {
      const j = await res.json();
      const entry = j && j[promptId];
      if (entry) {
        const statusStr = entry.status && entry.status.status_str;
        if (statusStr === 'error') {
          finish('ERROR', 2, via, '执行失败，用 comfy_ctl.js history --pid <prompt_id> 查原因');
        } else {
          finish('DONE', 0, via);
        }
      }
    }
  } catch { /* 服务瞬断，等下一轮 */ }
  checking = false;
}

async function onTimeout() {
  if (settled) return;
  await checkHistory('timeout-final-check'); // 可能刚好完成
  if (!settled) finish('TIMEOUT', 4, 'deadline', `超过 ${timeoutS}s 未完成；用 comfy_ctl.js queue 判断后续处理`);
}

async function main() {
  // 先查一次 history：任务可能在监听启动前就已完成
  await checkHistory('startup-history');
  if (settled) return;

  // 兜底轮询（本地 HTTP，开销可忽略），同时覆盖 WS 断连场景
  const poll = setInterval(() => {
    if (Date.now() >= deadline) {
      clearInterval(poll);
      onTimeout();
    } else {
      checkHistory('poll');
    }
  }, pollIntervalS * 1000);

  const wsUrl = server.replace(/^http/, 'ws') + '/ws?clientId=wait-' + promptId.slice(0, 8) + '-' + Date.now();
  let ws;
  try {
    ws = new WebSocket(wsUrl);
  } catch (e) {
    console.error(`[wait] WebSocket 创建失败（${e.message}），仅靠轮询`);
    return;
  }
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === 'status') {
      checkHistory('ws-status'); // 队列变更广播：完成/入队瞬间触发
      return;
    }
    const d = m.data || {};
    if (d.prompt_id !== promptId) return;
    if (m.type === 'execution_success') finish('DONE', 0, 'ws-event');
    else if (m.type === 'execution_error') finish('ERROR', 2, 'ws-event', `${d.node_type || ''}: ${d.exception_message || '未知错误'}`);
    else if (m.type === 'execution_interrupted') finish('INTERRUPTED', 3, 'ws-event');
  };
  ws.onerror = () => { /* close 里统一记录 */ };
  ws.onclose = () => {
    if (!settled) console.error('[wait] WebSocket 关闭，继续轮询兜底');
  };
}

main().catch((e) => finish('FAIL', 1, 'exception', e.message));