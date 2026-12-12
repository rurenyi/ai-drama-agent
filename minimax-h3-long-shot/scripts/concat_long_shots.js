const fs = require('fs');
const { execFileSync } = require('child_process');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const shots = (arg('shots', '') || '').split(',').map(s => s.trim()).filter(Boolean);
const out = arg('out', 'final.mp4');
const overlap = parseInt(arg('overlap', '22'), 10);
// 帧率硬性 24fps（用户裁定）：不接受其他帧率，不得因设备问题降帧率
const fps = parseFloat(arg('fps', '24'));
if (fps !== 24) { console.error('ERROR: 帧率硬性 24fps，--fps 只接受 24（不得因设备问题降帧率）'); process.exit(1); }
if (shots.length < 2) { console.error('ERROR: --shots needs >=2 comma-separated mp4 paths in play order'); process.exit(1); }
for (const s of shots) if (!fs.existsSync(s)) { console.error('ERROR: missing input: ' + s); process.exit(1); }
for (const s of shots) {
  const r = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', s]).toString().trim();
  const [num, den] = r.split('/').map(Number);
  const val = den ? num / den : num;
  if (!Number.isFinite(val) || val !== 24) {
    console.error('ERROR: input ' + s + ' fps=' + r + '，帧率硬性 24fps，非 24fps 片段拒绝拼接');
    process.exit(1);
  }
}
if ((overlap - 5) % 17 !== 0) console.log('WARN: overlap ' + overlap + ' is not a valid AddGuide length (5/22/39...); make sure it equals guide_frames used at render time.');

const args = ['-y', '-v', 'error'];
for (const s of shots) args.push('-i', s);
const parts = [];
const labels = [];
for (let i = 0; i < shots.length; i++) {
  if (i === 0) { labels.push('[0:v][0:a]'); continue; }
  const t = (overlap / fps).toFixed(6);
  parts.push(`[${i}:v]trim=start_frame=${overlap},setpts=PTS-STARTPTS[v${i}]`);
  parts.push(`[${i}:a]atrim=start=${t},asetpts=PTS-STARTPTS[a${i}]`);
  labels.push(`[v${i}][a${i}]`);
}
parts.push(`${labels.join('')}concat=n=${shots.length}:v=1:a=1[v][a]`);
args.push('-filter_complex', parts.join(';'), '-map', '[v]', '-map', '[a]',
  '-c:v', 'libx264', '-crf', arg('crf', '18'), '-preset', 'medium', '-r', '24', '-c:a', 'aac', '-b:a', '192k', out);

try {
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
} catch (e) { console.error('ERROR: ffmpeg failed'); process.exit(1); }

const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
  '-show_entries', 'stream=width,height,nb_frames,r_frame_rate', '-show_entries', 'format=duration', '-of', 'csv', out]).toString().trim();
console.log('OK:', out);
console.log(probe);
console.log('fps locked to 24; expected frames = sum(frames) - overlap*(n-1); verify against this output.');