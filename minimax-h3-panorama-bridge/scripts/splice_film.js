// 按实测切点剪掉各镜头的全景过渡段并拼成成片（固定 24fps）。
// 用法：node splice_film.js --project <项目目录> --out <输出.mp4> --keeps "1:0:194,2:22:266,7:22:end"
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : null;
}

const project = arg('project');
const out = arg('out');
const keeps = arg('keeps');
if (!project || !out || !keeps) {
  console.error('ERROR: 需要 --project <项目目录> --out <输出.mp4> --keeps "镜头号:起始帧:结束帧,..."（结束帧写 end 表示到片尾）');
  process.exit(1);
}

const FPS = 24;
const segs = keeps.split(',').map(s => {
  const [n, a, b] = s.trim().split(':');
  const num = Number(n);
  const start = Number(a);
  const end = b === 'end' ? null : Number(b);
  if (!Number.isInteger(num) || !Number.isInteger(start) || (end !== null && !Number.isInteger(end))) {
    console.error('ERROR: 无法解析片段: ' + s);
    process.exit(1);
  }
  const file = path.join(project, '镜头' + num, '镜头' + num + '.mp4');
  if (!fs.existsSync(file)) { console.error('ERROR: 找不到 ' + file); process.exit(1); }
  return { num, start, end, file };
});

const parts = [];
const labels = [];
segs.forEach((s, i) => {
  const aT = s.start / FPS;
  const dur = s.end === null ? null : (s.end - s.start) / FPS;
  const vTrim = `[${i}:v]trim=start_frame=${s.start}${s.end === null ? '' : ':end_frame=' + s.end},setpts=PTS-STARTPTS[v${i}]`;
  const fadeIn = i > 0 ? ',afade=t=in:st=0:d=0.06' : '';
  const aTrim = dur === null
    ? `[${i}:a]atrim=start=${aT},asetpts=PTS-STARTPTS${fadeIn}[a${i}]`
    : `[${i}:a]atrim=start=${aT}:end=${aT + dur},asetpts=PTS-STARTPTS${fadeIn},afade=t=out:st=${(dur - 0.1).toFixed(4)}:d=0.1[a${i}]`;
  parts.push(vTrim, aTrim);
  labels.push(`[v${i}][a${i}]`);
});

const filter = parts.join(';') + ';' + labels.join('') + `concat=n=${segs.length}:v=1:a=1[v][a]`;
const inputs = segs.flatMap(s => ['-i', s.file]);

try {
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[v]', '-map', '[a]',
    '-r', String(FPS), '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', out],
    { stdio: ['ignore', 'inherit', 'inherit'] });
} catch (e) {
  console.error('ERROR: ffmpeg 拼接失败');
  process.exit(1);
}

const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames',
  '-show_entries', 'stream=r_frame_rate,width,height,nb_read_frames,duration', '-of', 'default=nw=1', out],
  { encoding: 'utf8' }).trim().split(/\r?\n/);
const info = Object.fromEntries(probe.map(l => l.split('=')));
console.log('out: ' + out);
console.log(`frames=${info.nb_read_frames} duration=${info.duration}s size=${info.width}x${info.height} fps=${info.r_frame_rate}`);
if (info.r_frame_rate !== '24/1') { console.error('ERROR: 输出帧率不是 24fps'); process.exit(1); }
