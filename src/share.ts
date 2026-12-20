import { GRADE_COPY, tremorCopy } from './game/config';
import type { Highlight, RunResult, TracePoint } from './game/types';

const INK = '#2F2A26';
const CREAM = '#FFF6E5';
const DISPLAY = '"ZCOOL KuaiLe", "Microsoft YaHei", "PingFang SC", sans-serif';
const BODY = '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif';
const TEAL = '#245F5D';
const TEAL_DARK = '#184B4B';
/** 分享卡右下角二维码与网址文字指向的线上地址（二维码图片：public/share-qr.png）。 */
const GAME_SHARE_LABEL = 'xuzhiyu001.github.io/yishao-dingyin';

export interface ShareCardData {
  dataUrl: string;
  blob: Blob;
  text: string;
  filename: string;
}

export interface ShareCardOptions {
  /** 玩家在浏览器里保存的班级码；没有就不显示，改成引导语。 */
  classCode?: string | null;
}

function shareClassCode(raw?: string | null): string {
  const code = (raw ?? '').trim().toUpperCase();
  return /^[A-Z0-9_-]{4,12}$/.test(code) ? code : '';
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function star(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outer: number,
  inner: number,
  points = 5,
  rot = -Math.PI / 2,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawTracePath(
  ctx: CanvasRenderingContext2D,
  path: TracePoint[],
  x: number,
  y: number,
  w: number,
  h: number,
  kind: Highlight['kind'],
  lineWidth = 9,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (path.length < 2) {
    // 没有轨迹时画一条装饰性的小波浪，让卡片不显得空。
    ctx.strokeStyle = 'rgba(255,246,226,0.45)';
    ctx.lineWidth = lineWidth;
    ctx.setLineDash([12, 15]);
    ctx.beginPath();
    ctx.moveTo(x + 18, y + h / 2);
    for (let i = 1; i <= 24; i += 1) {
      const px = x + 18 + ((w - 36) * i) / 24;
      const py = y + h / 2 + Math.sin(i * 0.85) * h * 0.17;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    star(ctx, x + w - 32, y + h / 2, 15, 7);
    ctx.fillStyle = '#FFD166';
    ctx.fill();
    ctx.restore();
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of path) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const pad = lineWidth * 2.6 + 6;
  const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const pts = path.map((p) => ({
    x: x + w / 2 + (p.x - cx) * scale,
    y: y + h / 2 + (p.y - cy) * scale,
  }));
  const color = kind === 'disaster' ? '#FF8D70' : kind === 'golden' ? '#FFD166' : '#A9E5D9';
  const soft = kind === 'disaster' ? 'rgba(52,19,14,0.32)' : 'rgba(11,44,43,0.32)';
  // 阴影描边让曲线从深色底上跳出来
  ctx.strokeStyle = soft;
  ctx.lineWidth = lineWidth + 6;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, i === pts.length - 2 ? pts[pts.length - 1].x : midX, i === pts.length - 2 ? pts[pts.length - 1].y : midY);
  }
  ctx.stroke();
  // 主线
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.setLineDash(kind === 'best' ? [lineWidth * 1.5, lineWidth * 1.25] : []);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, i === pts.length - 2 ? pts[pts.length - 1].x : midX, i === pts.length - 2 ? pts[pts.length - 1].y : midY);
  }
  ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  ctx.stroke();
  ctx.setLineDash([]);
  // 起点的小圆点
  ctx.beginPath();
  ctx.arc(pts[0].x, pts[0].y, lineWidth * 0.82, 0, Math.PI * 2);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.strokeStyle = soft;
  ctx.lineWidth = lineWidth * 0.42;
  ctx.stroke();
  // 拐点上几颗小星星，强调手抖的节奏
  const dotEvery = Math.max(4, Math.floor(pts.length / 6));
  for (let i = dotEvery; i < pts.length - 1; i += dotEvery) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, lineWidth * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,246,229,0.8)';
    ctx.fill();
  }
  // 终点
  const end = pts[pts.length - 1];
  if (kind === 'golden') {
    star(ctx, end.x, end.y, lineWidth * 2.1, lineWidth * 0.9);
    ctx.fillStyle = '#FFD166';
    ctx.fill();
    ctx.strokeStyle = soft;
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (kind === 'disaster') {
    ctx.fillStyle = '#FF8D70';
    ctx.beginPath();
    ctx.ellipse(end.x, end.y, lineWidth * 2.3, lineWidth * 1.25, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    for (const [dx, dy, r] of [
      [-18, 9, 5],
      [17, -11, 6],
      [22, 7, 4],
      [-13, -15, 4],
    ]) {
      ctx.beginPath();
      ctx.arc(end.x + dx, end.y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    ctx.arc(end.x, end.y, lineWidth * 1.2, 0, Math.PI * 2);
    ctx.fillStyle = '#A9E5D9';
    ctx.fill();
    ctx.strokeStyle = soft;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.restore();
}

/** 把“黄金一勺 / 名场面”的路径画到结算页的小 Canvas 上（660×180 像素）。 */
export function drawResultTrace(canvas: HTMLCanvasElement, highlight: Highlight | null): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!highlight) {
    drawTracePath(ctx, [], 50, 12, canvas.width - 100, canvas.height - 24, 'best', 8);
    ctx.fillStyle = 'rgba(255,246,229,0.72)';
    ctx.font = `500 22px ${BODY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('这一局还没来得及画出轨迹', canvas.width / 2, canvas.height - 20);
    return;
  }
  drawTracePath(ctx, highlight.path, 64, 8, canvas.width - 128, canvas.height - 16, highlight.kind, 8);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

function buildShareText(result: RunResult, includeUrl: boolean, classCode = ''): string {
  const where = result.mode === 'daily' ? `今日一勺（${result.dateLabel ?? ''}）` : `${result.weekday} · ${result.title}`;
  const lines = [
    `我在《一勺定音》${where}拿到了 ${result.grade} 级！`,
    `综合得分 ${result.score}，抖勺指数 ${result.tremorIndex}，最高连击 ×${result.maxCombo}。`,
    '手可以抖，饭不能洒——来跟我比一勺？',
  ];
  if (classCode) lines.push(`班级码 ${classCode}，来我们班比一勺？`);
  if (includeUrl && typeof location !== 'undefined') lines.push(location.href.split('?')[0]);
  return lines.join('\n');
}

/**
 * 画一张 1080×1440 的竖版战绩卡。所有文字都在本地 Canvas 上绘制，不上传任何数据。
 */
export async function createShareCard(result: RunResult, options: ShareCardOptions = {}): Promise<ShareCardData> {
  const classCode = shareClassCode(options.classCode);
  try {
    await document.fonts.load(`64px "ZCOOL KuaiLe"`, '一勺定音手可以抖饭不能洒');
    await document.fonts.ready;
  } catch {
    // 字体加载失败就用系统字体，卡片仍然能生成。
  }
  // 二维码加载失败时卡片仍会生成，只是右下角少一个码（网址与班级码文字仍在）。
  const qrImg = await loadImage('./share-qr.png');
  const W = 1080;
  const H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建分享卡片画布');
  const gradeInfo = GRADE_COPY[result.grade];
  const where = result.mode === 'daily' ? `今日一勺 · ${result.dateLabel ?? ''}` : `${result.weekday} · ${result.title}`;

  // 背景
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#FFF4DD');
  bg.addColorStop(0.55, '#FFEAC7');
  bg.addColorStop(1, '#F7D5A4');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // 装饰大圆
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.beginPath();
  ctx.arc(990, 80, 250, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(230,84,58,0.10)';
  ctx.beginPath();
  ctx.arc(70, 1310, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(47,124,120,0.12)';
  ctx.beginPath();
  ctx.arc(1020, 1090, 140, 0, Math.PI * 2);
  ctx.fill();
  // 背景小点
  ctx.fillStyle = 'rgba(183,128,67,0.2)';
  for (let i = 0; i < 44; i += 1) {
    const x = (i * 197 + 31) % W;
    const y = (i * 277 + 79) % H;
    ctx.beginPath();
    ctx.arc(x, y, i % 3 === 0 ? 4 : 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 顶部品牌
  ctx.save();
  ctx.translate(84, 72);
  ctx.fillStyle = '#E6543A';
  ctx.beginPath();
  ctx.arc(34, 34, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.fillStyle = '#FFF7E7';
  ctx.font = `44px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('勺', 34, 36);
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = `56px ${DISPLAY}`;
  ctx.fillText('一勺定音', 88, 38);
  ctx.restore();

  // 右上角：模式标签
  ctx.save();
  ctx.translate(W - 84, 82);
  ctx.font = `600 28px ${BODY}`;
  const whereW = Math.min(430, ctx.measureText(where).width + 54);
  rr(ctx, -whereW, -32, whereW, 64, 32);
  ctx.fillStyle = 'rgba(255,250,238,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(47,42,38,0.75)';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#604831';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(fitText(ctx, where, whereW - 42), -24, 1);
  ctx.restore();

  // ---------- 主卡：评级 + 分数 ----------
  const cardX = 72;
  const cardW = W - 144;
  ctx.save();
  rr(ctx, cardX + 5, 172, cardW, 400, 56);
  ctx.fillStyle = 'rgba(99,63,29,0.2)';
  ctx.fill();
  rr(ctx, cardX, 162, cardW, 400, 56);
  ctx.fillStyle = '#FFFBF0';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.stroke();
  // 顶部横条
  ctx.save();
  rr(ctx, cardX, 162, cardW, 400, 56);
  ctx.clip();
  ctx.fillStyle = gradeInfo.bg;
  ctx.fillRect(cardX, 162, cardW, 18);
  ctx.restore();

  // 评级印章
  ctx.save();
  ctx.translate(cardX + 195, 380);
  ctx.rotate(-0.1);
  ctx.beginPath();
  ctx.arc(8, 10, 165, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(77,47,22,0.16)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 165, 0, Math.PI * 2);
  ctx.fillStyle = gradeInfo.bg;
  ctx.fill();
  ctx.strokeStyle = gradeInfo.color;
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 143, 0, Math.PI * 2);
  ctx.strokeStyle = gradeInfo.color;
  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.42;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = gradeInfo.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `238px ${DISPLAY}`;
  ctx.fillText(result.grade, 0, -12);
  ctx.font = `600 26px ${BODY}`;
  ctx.fillText('打 饭 评 级', 0, 112);
  // 小星星
  star(ctx, -118, -102, 18, 8);
  ctx.fillStyle = gradeInfo.color;
  ctx.fill();
  star(ctx, 124, 78, 13, 6);
  ctx.fill();
  ctx.restore();

  // 右侧文字
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#93643D';
  ctx.font = `600 28px ${BODY}`;
  ctx.fillText(result.mode === 'daily' ? '今日得分' : '本日综合得分', 488, 262);
  ctx.fillStyle = gradeInfo.color;
  ctx.font = `500 154px ${DISPLAY}`;
  ctx.fillText(String(result.score), 474, 412);
  ctx.fillStyle = gradeInfo.color;
  ctx.font = `54px ${DISPLAY}`;
  ctx.fillText(gradeInfo.title, 486, 490);
  ctx.fillStyle = '#71543A';
  ctx.font = `500 26px ${BODY}`;
  ctx.fillText(fitText(ctx, gradeInfo.note, 420), 488, 530);
  ctx.restore();

  // ---------- 数据条 ----------
  const stats = [
    { value: `${result.satisfactionRate}%`, label: '好评率' },
    { value: `${Math.round(result.avgError)}g`, label: '平均误差' },
    { value: `×${result.maxCombo}`, label: '最高连击' },
    { value: `${result.savingsScore}`, label: '惜食分' },
  ];
  const statGap = 20;
  const statW = (cardW - statGap * 3) / 4;
  stats.forEach((st, i) => {
    const x = cardX + i * (statW + statGap);
    const y = 592;
    rr(ctx, x, y, statW, 138, 30);
    ctx.fillStyle = i === 2 ? '#FFE6B1' : 'rgba(255,252,244,0.92)';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `64px ${DISPLAY}`;
    ctx.fillText(st.value, x + statW / 2, y + 55);
    ctx.fillStyle = '#8D6A4B';
    ctx.font = `600 25px ${BODY}`;
    ctx.fillText(st.label, x + statW / 2, y + 108);
  });

  // ---------- 抖勺指数 ----------
  const tremY = 760;
  const tremH = 150;
  rr(ctx, cardX, tremY, cardW, tremH, 34);
  ctx.fillStyle = 'rgba(255,251,240,0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(47,42,38,0.9)';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#62482F';
  ctx.font = `600 28px ${BODY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('抖勺指数', cardX + 34, tremY + 42);
  ctx.fillStyle = '#2F7C78';
  ctx.font = `60px ${DISPLAY}`;
  ctx.fillText(String(result.tremorIndex), cardX + 204, tremY + 41);
  ctx.fillStyle = '#87664A';
  ctx.font = `500 26px ${BODY}`;
  ctx.textAlign = 'right';
  ctx.fillText(tremorCopy(result.tremorIndex), cardX + cardW - 34, tremY + 43);
  // 刻度条
  const meterX = cardX + 34;
  const meterY = tremY + 90;
  const meterW = cardW - 68;
  rr(ctx, meterX, meterY, meterW, 22, 11);
  ctx.fillStyle = '#EAD8BA';
  ctx.fill();
  ctx.save();
  rr(ctx, meterX, meterY, meterW, 22, 11);
  ctx.clip();
  const grad = ctx.createLinearGradient(meterX, 0, meterX + meterW, 0);
  grad.addColorStop(0, '#62A78A');
  grad.addColorStop(0.55, '#F0B545');
  grad.addColorStop(1, '#E6543A');
  ctx.fillStyle = grad;
  ctx.fillRect(meterX, meterY, meterW * Math.min(1, Math.max(0.08, result.tremorIndex / 100)), 22);
  ctx.restore();
  rr(ctx, meterX, meterY, meterW, 22, 11);
  ctx.strokeStyle = 'rgba(47,42,38,0.65)';
  ctx.lineWidth = 3;
  ctx.stroke();
  // 指针
  const knobX = meterX + meterW * Math.min(1, Math.max(0.04, result.tremorIndex / 100));
  ctx.beginPath();
  ctx.arc(knobX, meterY + 11, 16, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF9EC';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.stroke();

  // ---------- 高光轨迹 ----------
  const highY = 938;
  const highH = 318;
  rr(ctx, cardX + 5, highY + 6, cardW, highH, 48);
  ctx.fillStyle = 'rgba(77,47,22,0.22)';
  ctx.fill();
  rr(ctx, cardX, highY, cardW, highH, 48);
  ctx.fillStyle = TEAL;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.stroke();
  // 面板里的底色装饰弧
  ctx.save();
  rr(ctx, cardX, highY, cardW, highH, 48);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.arc(cardX + cardW - 50, highY + 20, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.beginPath();
  ctx.arc(cardX + 70, highY + highH, 150, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const hl = result.highlight;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFD166';
  ctx.font = `600 26px ${BODY}`;
  ctx.fillText(hl?.kind === 'disaster' ? '本局名场面' : '本局高光', cardX + 38, highY + 58);
  ctx.fillStyle = CREAM;
  ctx.font = `56px ${DISPLAY}`;
  ctx.fillText(hl?.title ?? '稳稳的一勺', cardX + 36, highY + 118);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,246,229,0.8)';
  ctx.font = `500 25px ${BODY}`;
  ctx.fillText(`最高连击 ×${result.maxCombo} · 完美 ${result.perfectCount} 勺`, cardX + cardW - 38, highY + 76);
  if (hl) {
    drawTracePath(ctx, hl.path, cardX + 26, highY + 128, cardW - 52, 142, hl.kind, 10);
  } else {
    drawTracePath(ctx, [], cardX + 26, highY + 128, cardW - 52, 142, 'best', 10);
    ctx.fillStyle = 'rgba(255,246,229,0.68)';
    ctx.font = `500 25px ${BODY}`;
    ctx.textAlign = 'center';
    ctx.fillText('稳定的发挥，也是一门手艺', cardX + cardW / 2, highY + 206);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,246,229,0.75)';
  ctx.font = `500 25px ${BODY}`;
  ctx.fillText(fitText(ctx, hl?.note ?? '行云流水，一勺一饭。', cardW - 76), cardX + 38, highY + 294);

  // ---------- 底部：二维码 + 网址 + 班级码（每一张转发图都自带入口） ----------
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.font = `48px ${DISPLAY}`;
  ctx.fillText('手可以抖，饭不能洒。', cardX, 1308);
  ctx.fillStyle = '#6B4527';
  ctx.font = `700 27px ${BODY}`;
  const invite = classCode ? `扫码来跟我比一勺 · 班级码 ${classCode}` : '扫码来跟我比一勺 · 和同学约个班级码';
  ctx.fillText(fitText(ctx, invite, 730), cardX, 1352);
  ctx.fillStyle = '#735432';
  ctx.font = `600 22px ${BODY}`;
  ctx.fillText(fitText(ctx, GAME_SHARE_LABEL, 730), cardX, 1388);
  ctx.fillStyle = 'rgba(95,71,47,0.82)';
  ctx.font = `500 20px ${BODY}`;
  ctx.fillText(fitText(ctx, '一勺一饭，都不容易 · 记得谢谢食堂的师傅们', 730), cardX, 1422);

  // 右下二维码：白底圆角卡片 + 墨线描边，和弹窗里的风格一致。
  const qrSize = 160;
  const qrX = W - cardX - qrSize - 8;
  const qrY = 1264;
  rr(ctx, qrX - 8 + 3, qrY - 8 + 4, qrSize + 16, qrSize + 16, 22);
  ctx.fillStyle = 'rgba(77,47,22,0.18)';
  ctx.fill();
  rr(ctx, qrX - 8, qrY - 8, qrSize + 16, qrSize + 16, 22);
  ctx.fillStyle = '#FFFDF8';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.stroke();
  if (qrImg) {
    const smoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
    ctx.imageSmoothingEnabled = smoothing;
  } else {
    ctx.fillStyle = '#8C6A4A';
    ctx.font = `700 22px ${BODY}`;
    ctx.textAlign = 'center';
    ctx.fillText('扫码入口', qrX + qrSize / 2, qrY + qrSize / 2);
  }
  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('生成图片失败'));
    }, 'image/png');
  });
  return {
    dataUrl,
    blob,
    text: buildShareText(result, true, classCode),
    filename: `yishao-dingyin-${result.dayId}-${result.grade}.png`,
  };
}
