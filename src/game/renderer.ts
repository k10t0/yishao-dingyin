import { DISHES, GAUGE, GOLDEN_RATIO, MIN_GOLDEN_HALF, PLATE, PLATE_VISUAL, POT, STAGE } from './config';
import { clamp, clamp01, landingFactor } from './scoring';
import { mulberry32 } from './rng';
import type { DishId } from './types';
import type { GameEvent } from './session';
import { SERVE_DELAY } from './session';
import type { GameSession } from './session';

export const INK = '#2F2A26';
export const CREAM = '#FFF6E5';
export const DISPLAY_FONT = '"ZCOOL KuaiLe", "Microsoft YaHei", sans-serif';
export const BODY_FONT = '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif';

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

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

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const p = clamp01(t);
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - clamp01(t)) ** 3;
}

function starPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  points = 5,
  rotation = -Math.PI / 2,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: string,
  fill: string,
  stroke = '#FFF8EA',
  lineWidth = 5,
): void {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 预生成的装饰素材
// ---------------------------------------------------------------------------

interface WallMark {
  x: number;
  y: number;
  size: number;
  kind: 0 | 1 | 2;
  rot: number;
}

function makeWallMarks(): WallMark[] {
  const rng = mulberry32(20261220);
  const marks: WallMark[] = [];
  for (let i = 0; i < 72; i += 1) {
    marks.push({
      x: rng() * 390,
      y: 104 + rng() * 392,
      size: 1.4 + rng() * 2.5,
      kind: Math.floor(rng() * 3) as 0 | 1 | 2,
      rot: rng() * Math.PI,
    });
  }
  return marks;
}

const WALL_MARKS = makeWallMarks();
const FLAG_COLORS = ['#E6543A', '#F4B740', '#3B8580', '#F8E4C5'];
const HAIR_COLORS = ['#332722', '#4B3028', '#5A3B2D', '#252B33', '#6A4531'];
const SKIN_COLORS = ['#FFD8B6', '#F8C99F', '#EEB58A', '#E3A67B', '#D89A70'];
const SHIRT_COLORS = ['#EBA33E', '#3C8580', '#E2694B', '#6689B9', '#D8A33F', '#7EA268', '#B77C9C'];
const DETAIL_COLORS = {
  tomato: ['#E3482D', '#F0643F', '#C63A26', '#F27B4E'],
  egg: ['#FFD35F', '#FFE08A', '#FFC94A', '#FFE8A6'],
  green: ['#7DA451', '#5F8E47', '#9AB85D'],
  tofu: ['#FFE9CC', '#FCE0BA', '#FFF1DA', '#F7D9AF'],
  mince: ['#6D2B1D', '#8D3A25', '#532219', '#A64B30'],
};

type DetailKind = 'grain' | 'tomato' | 'egg' | 'tofu' | 'mince' | 'scallion';

interface Detail {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  color: string;
  kind: DetailKind;
}

function scatterDetails(
  rng: () => number,
  count: number,
  kind: DetailKind,
  colors: string[],
  rxRange: [number, number],
  ryRange: [number, number],
  maxRadius = 0.86,
): Detail[] {
  const out: Detail[] = [];
  for (let i = 0; i < count; i += 1) {
    const radius = Math.sqrt(rng()) * maxRadius;
    const angle = rng() * TAU;
    out.push({
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      rx: rxRange[0] + rng() * (rxRange[1] - rxRange[0]),
      ry: ryRange[0] + rng() * (ryRange[1] - ryRange[0]),
      rot: rng() * TAU,
      color: colors[Math.floor(rng() * colors.length)],
      kind,
    });
  }
  return out;
}

function makePotDetails(): Record<DishId, Detail[]> {
  const riceRng = mulberry32(1101);
  const rice: Detail[] = [];
  const riceColors = ['#FFF9EB', '#F8ECD4', '#F3E1C1', '#FFF4DE', '#EAD6B1'];
  for (let i = 0; i < 165; i += 1) {
    const radius = Math.sqrt(riceRng()) * 0.88;
    const angle = riceRng() * TAU;
    rice.push({
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      rx: 2.3 + riceRng() * 2.1,
      ry: 1.15 + riceRng() * 0.9,
      rot: riceRng() * TAU,
      color: riceColors[Math.floor(riceRng() * riceColors.length)],
      kind: 'grain',
    });
  }
  // 先铺番茄块，再铺蛋，最后撒葱花，层次更自然。
  const tomatoRng = mulberry32(2202);
  const tomato = [
    ...scatterDetails(tomatoRng, 24, 'tomato', DETAIL_COLORS.tomato, [7, 12], [5, 8.5]),
    ...scatterDetails(tomatoRng, 36, 'egg', DETAIL_COLORS.egg, [5, 10], [4, 7.5]),
    ...scatterDetails(tomatoRng, 20, 'scallion', DETAIL_COLORS.green, [2.2, 4.2], [1.1, 2]),
  ];
  const mapoRng = mulberry32(3303);
  const mapo = [
    ...scatterDetails(mapoRng, 34, 'mince', DETAIL_COLORS.mince, [1.8, 3.6], [1.3, 2.6]),
    ...scatterDetails(mapoRng, 26, 'tofu', DETAIL_COLORS.tofu, [5.5, 8.6], [4.6, 7.4], 0.76),
    ...scatterDetails(mapoRng, 24, 'scallion', DETAIL_COLORS.green, [2, 4], [1, 2], 0.82),
  ];
  return { rice, tomato, mapo };
}

const POT_DETAILS = makePotDetails();

function makeSpoonDetails(): Record<DishId, { x: number; y: number; rx: number; ry: number; rot: number; color: string }[]> {
  const make = (seed: number, palette: string[], count: number, rx: number, ry: number) => {
    const rng = mulberry32(seed);
    return Array.from({ length: count }, () => {
      const r = Math.sqrt(rng()) * 0.82;
      const a = rng() * TAU;
      return {
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        rx: rx * (0.7 + rng() * 0.5),
        ry: ry * (0.7 + rng() * 0.5),
        rot: rng() * TAU,
        color: palette[Math.floor(rng() * palette.length)],
      };
    });
  };
  return {
    rice: make(4101, ['#FFF9EB', '#F7EAD1', '#F1DDB9', '#FFFFFF'], 16, 2.7, 1.55),
    tomato: make(4202, ['#E85632', '#FFD35F', '#FFE08A', '#C73D29', '#7DA451'], 15, 3.2, 2.3),
    mapo: make(4303, ['#FFE8C9', '#F7D7AE', '#8B3523', '#7DA451', '#FFE8C9'], 15, 3, 2.4),
  };
}

const SPOON_DETAILS = makeSpoonDetails();

// ---------------------------------------------------------------------------
// 学生
// ---------------------------------------------------------------------------

interface StudentLook {
  hairStyle: 0 | 1 | 2 | 3;
  hairColor: string;
  skin: string;
  shirt: string;
  glasses: boolean;
  glassesColor: string;
  clip: boolean;
  freckles: boolean;
}

function makeLook(seed: number): StudentLook {
  const rng = mulberry32(seed || 1);
  const hairStyle = Math.floor(rng() * 4) as 0 | 1 | 2 | 3;
  const hairColor = HAIR_COLORS[Math.floor(rng() * HAIR_COLORS.length)];
  const skin = SKIN_COLORS[Math.floor(rng() * SKIN_COLORS.length)];
  const shirt = SHIRT_COLORS[Math.floor(rng() * SHIRT_COLORS.length)];
  const glasses = rng() < 0.27;
  const clip = !glasses && rng() < 0.3;
  const freckles = rng() < 0.25;
  return {
    hairStyle,
    hairColor,
    skin,
    shirt,
    glasses,
    glassesColor: hairStyle === 0 ? '#3A3632' : '#4E3C33',
    clip,
    freckles,
  };
}

function drawHairBack(ctx: CanvasRenderingContext2D, look: StudentLook): void {
  ctx.save();
  ctx.fillStyle = look.hairColor;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  if (look.hairStyle === 0) {
    ellipse(ctx, 0, -9, 56, 57);
    ctx.fill();
    ctx.stroke();
  } else if (look.hairStyle === 1) {
    // 齐耳短发，两侧发尾垂到耳朵下面
    ellipse(ctx, 0, -4, 63, 63);
    ctx.fill();
    ctx.stroke();
    rr(ctx, -66, -10, 25, 58, 12);
    ctx.fill();
    ctx.stroke();
    rr(ctx, 41, -10, 25, 58, 12);
    ctx.fill();
    ctx.stroke();
  } else if (look.hairStyle === 2) {
    // 丸子头
    ellipse(ctx, 0, -8, 57, 58);
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, -4, -70, 24, 22);
    ctx.fill();
    ctx.stroke();
    // 发圈
    ctx.strokeStyle = '#E6A23C';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(-2, -50, 15, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else {
    // 蓬松短发
    ellipse(ctx, 0, -10, 58, 57);
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, -41, -28, 25, 23);
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, 39, -29, 25, 23);
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, 0, -52, 31, 22);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawHairFront(ctx: CanvasRenderingContext2D, look: StudentLook): void {
  ctx.save();
  ctx.fillStyle = look.hairColor;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (look.hairStyle === 0) {
    // 利落短发：顶部弧形 + 三撮不规则刘海
    ctx.moveTo(-52, -8);
    ctx.bezierCurveTo(-57, -46, -34, -68, -2, -69);
    ctx.bezierCurveTo(31, -70, 54, -47, 52, -10);
    ctx.quadraticCurveTo(46, -24, 36, -25);
    ctx.quadraticCurveTo(27, -8, 14, -27);
    ctx.quadraticCurveTo(0, -6, -14, -29);
    ctx.quadraticCurveTo(-27, -10, -39, -27);
    ctx.quadraticCurveTo(-45, -20, -52, -8);
  } else if (look.hairStyle === 1) {
    // 齐刘海
    ctx.moveTo(-60, -8);
    ctx.bezierCurveTo(-64, -48, -38, -67, 0, -67);
    ctx.bezierCurveTo(38, -67, 64, -48, 60, -8);
    ctx.quadraticCurveTo(58, -28, 43, -31);
    ctx.quadraticCurveTo(22, -24, 10, -33);
    ctx.quadraticCurveTo(-5, -25, -19, -33);
    ctx.quadraticCurveTo(-38, -24, -48, -32);
    ctx.quadraticCurveTo(-55, -23, -60, -8);
  } else if (look.hairStyle === 2) {
    // 斜分刘海
    ctx.moveTo(-55, -8);
    ctx.bezierCurveTo(-58, -48, -35, -68, -3, -68);
    ctx.bezierCurveTo(32, -68, 56, -45, 54, -9);
    ctx.quadraticCurveTo(43, -27, 21, -28);
    ctx.bezierCurveTo(2, -34, -23, -23, -45, -27);
    ctx.quadraticCurveTo(-50, -19, -55, -8);
  } else {
    // 卷卷的蓬松刘海
    ctx.moveTo(-53, -8);
    ctx.bezierCurveTo(-58, -44, -36, -66, -4, -68);
    ctx.bezierCurveTo(31, -69, 55, -44, 53, -9);
    ctx.quadraticCurveTo(43, -29, 31, -25);
    ctx.quadraticCurveTo(22, -11, 9, -29);
    ctx.quadraticCurveTo(-2, -12, -14, -28);
    ctx.quadraticCurveTo(-25, -11, -36, -28);
    ctx.quadraticCurveTo(-45, -23, -53, -8);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 一点头发高光
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(-12, -34, 30, Math.PI * 1.12, Math.PI * 1.38);
  ctx.stroke();
  ctx.restore();
}

function drawFace(
  ctx: CanvasRenderingContext2D,
  look: StudentLook,
  mood: 'waiting' | 'worried' | 'happy' | 'sad',
  time: number,
): void {
  // 耳朵
  for (const side of [-1, 1]) {
    ctx.fillStyle = look.skin;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    ellipse(ctx, side * 51, 7, 11, 14, side * -0.15);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(111,62,45,0.32)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(side * 51, 7, 5, side === 1 ? -0.8 : Math.PI - 0.8, side === 1 ? 0.8 : Math.PI + 0.8);
    ctx.stroke();
  }
  // 脸
  ctx.fillStyle = look.skin;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.8;
  ellipse(ctx, 0, 0, 51, 55);
  ctx.fill();
  ctx.stroke();
  // 下巴阴影
  ctx.save();
  ellipse(ctx, 0, 0, 51, 55);
  ctx.clip();
  const shade = ctx.createLinearGradient(0, 10, 0, 58);
  shade.addColorStop(0, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(121,66,42,0.16)');
  ctx.fillStyle = shade;
  ctx.fillRect(-55, -10, 110, 75);
  ctx.restore();

  // 腮红
  ctx.fillStyle = `rgba(240,117,97,${mood === 'happy' ? 0.42 : 0.26})`;
  ellipse(ctx, -31, 21, 9, 4.5);
  ctx.fill();
  ellipse(ctx, 31, 21, 9, 4.5);
  ctx.fill();

  // 雀斑
  if (look.freckles) {
    ctx.fillStyle = 'rgba(129,73,42,0.42)';
    for (const [fx, fy] of [
      [-30, 14],
      [-24, 18],
      [-34, 19],
      [30, 14],
      [24, 18],
      [34, 19],
    ]) {
      ellipse(ctx, fx, fy, 1.3, 1.3);
      ctx.fill();
    }
  }

  // 眉毛
  ctx.strokeStyle = look.hairStyle === 1 ? '#4A3229' : look.hairColor;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (mood === 'worried' || mood === 'sad') {
    ctx.moveTo(-31, -11);
    ctx.quadraticCurveTo(-23, -16, -11, -12);
    ctx.moveTo(31, -11);
    ctx.quadraticCurveTo(23, -16, 11, -12);
  } else if (mood === 'happy') {
    ctx.moveTo(-31, -12);
    ctx.quadraticCurveTo(-22, -19, -11, -12);
    ctx.moveTo(31, -12);
    ctx.quadraticCurveTo(22, -19, 11, -12);
  } else {
    ctx.moveTo(-31, -8);
    ctx.quadraticCurveTo(-22, -13, -11, -9);
    ctx.moveTo(31, -8);
    ctx.quadraticCurveTo(22, -13, 11, -9);
  }
  ctx.stroke();

  // 眼睛
  ctx.fillStyle = '#2D2521';
  ctx.strokeStyle = '#2D2521';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  if (mood === 'happy') {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * 19, 6, 8.2, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
  } else if (mood === 'worried') {
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#FFFDF8';
      ellipse(ctx, side * 19, 4, 8.4, 9.4);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.fillStyle = '#2D2521';
      ellipse(ctx, side * 19 + 1.6, 3.4, 4.2, 5.2);
      ctx.fill();
      ellipse(ctx, side * 19 + 0.2, 1.7, 1.5, 1.8);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
  } else if (mood === 'sad') {
    for (const side of [-1, 1]) {
      ellipse(ctx, side * 19, 6, 5, 5.6);
      ctx.fill();
      ctx.strokeStyle = '#8A5F4D';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(side * 24, 1);
      ctx.lineTo(side * 14, 2);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ellipse(ctx, side * 19 - 1.2, 4.2, 1.3, 1.5);
      ctx.fill();
    }
  } else {
    for (const side of [-1, 1]) {
      ellipse(ctx, side * 19, 4, 5.4, 6.6);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ellipse(ctx, side * 19 - 1.6, 2, 1.7, 2);
      ctx.fill();
      ctx.fillStyle = '#2D2521';
    }
  }

  // 眼镜
  if (look.glasses) {
    ctx.strokeStyle = look.glassesColor;
    ctx.lineWidth = 3.2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * 19, 4.5, 16.5, 0, TAU);
      ctx.stroke();
      ell(ctx, side * 19, 4.5, 15.2, 15.2, 'rgba(210,238,240,0.16)');
      ctx.beginPath();
      ctx.moveTo(side * 35.4, 3);
      ctx.lineTo(side * 48, 0);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-2.8, 3);
    ctx.quadraticCurveTo(0, 0.5, 2.8, 3);
    ctx.stroke();
  }

  // 发夹
  if (look.clip) {
    ctx.save();
    ctx.translate(34, -36);
    ctx.rotate(0.42);
    rr(ctx, -8, -3, 16, 6, 3);
    ctx.fillStyle = '#FFC247';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // 嘴巴
  ctx.strokeStyle = '#7A3E32';
  ctx.fillStyle = '#7A3E32';
  ctx.lineWidth = 3.5;
  if (mood === 'happy') {
    ctx.beginPath();
    ctx.moveTo(-17, 22);
    ctx.quadraticCurveTo(0, 26, 17, 22);
    ctx.quadraticCurveTo(8, 43, 0, 43);
    ctx.quadraticCurveTo(-9, 43, -17, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F1837B';
    ellipse(ctx, 0, 38, 8, 4.5);
    ctx.fill();
  } else if (mood === 'worried') {
    ctx.beginPath();
    ctx.moveTo(-9, 29);
    ctx.quadraticCurveTo(-4, 25, 0, 29);
    ctx.quadraticCurveTo(4, 33, 9, 28);
    ctx.stroke();
  } else if (mood === 'sad') {
    ctx.beginPath();
    ctx.arc(0, 41, 11, Math.PI * 1.16, Math.PI * 1.84);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, 24, 10.5, Math.PI * 0.16, Math.PI * 0.84);
    ctx.stroke();
  }

  // 担心时额角的汗珠
  if (mood === 'worried') {
    const dy = Math.sin(time * 7) * 1.6;
    ctx.save();
    ctx.translate(45, -26 + dy);
    ctx.rotate(0.25);
    ctx.fillStyle = '#86CDE3';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.quadraticCurveTo(8, 2, 4, 6);
    ctx.quadraticCurveTo(0, 10, -4, 6);
    ctx.quadraticCurveTo(-8, 2, 0, -9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ellipse(ctx, -1.5, 2, 1.3, 2.4);
    ctx.fill();
    ctx.restore();
  }
}

function ell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string,
): void {
  ellipse(ctx, x, y, rx, ry);
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawStudent(ctx: CanvasRenderingContext2D, session: GameSession, look: StudentLook, time: number): void {
  const mood = session.currentMood;
  const bounce = mood === 'happy' ? Math.sin(time * 13) * 2.2 : 0;
  ctx.save();
  ctx.translate(278, 333 + bounce);

  // 卫衣身体（下半部分会被餐台挡住）
  ctx.fillStyle = look.shirt;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-100, 236);
  ctx.bezierCurveTo(-94, 160, -74, 100, -30, 82);
  ctx.lineTo(30, 82);
  ctx.bezierCurveTo(74, 100, 94, 160, 100, 236);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 卫衣阴影 / 侧边
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-100, 236);
  ctx.bezierCurveTo(-94, 160, -74, 100, -30, 82);
  ctx.lineTo(30, 82);
  ctx.bezierCurveTo(74, 100, 94, 160, 100, 236);
  ctx.closePath();
  ctx.clip();
  const shirtShade = ctx.createLinearGradient(-90, 90, 90, 210);
  shirtShade.addColorStop(0, 'rgba(255,255,255,0.16)');
  shirtShade.addColorStop(0.55, 'rgba(255,255,255,0)');
  shirtShade.addColorStop(1, 'rgba(35,28,22,0.2)');
  ctx.fillStyle = shirtShade;
  ctx.fillRect(-110, 70, 220, 180);
  ctx.restore();

  // 帽子
  ctx.fillStyle = look.shirt;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.moveTo(-44, 88);
  ctx.quadraticCurveTo(-30, 122, 0, 126);
  ctx.quadraticCurveTo(30, 122, 44, 88);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(38,27,20,0.22)';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(-30, 96);
  ctx.quadraticCurveTo(0, 110, 30, 96);
  ctx.stroke();

  // 抽绳
  ctx.strokeStyle = '#FFF5DD';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 13, 108);
    ctx.quadraticCurveTo(side * 17, 130, side * 13, 148);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(47,42,38,0.25)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(side * 13, 108);
    ctx.quadraticCurveTo(side * 17, 130, side * 13, 148);
    ctx.stroke();
    ctx.strokeStyle = '#FFF5DD';
    ctx.lineWidth = 4;
  }
  // 胸口的小碗徽章
  ctx.save();
  ctx.translate(47, 152);
  ellipse(ctx, 0, 0, 12, 12);
  ctx.fillStyle = '#FFF6E5';
  ctx.fill();
  ctx.strokeStyle = 'rgba(47,42,38,0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 1, 6, 0.1, Math.PI - 0.1);
  ctx.strokeStyle = '#C35032';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();

  // 脖子
  ctx.fillStyle = look.skin;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.6;
  rr(ctx, -15, 42, 30, 50, 11);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(100,55,35,0.16)';
  ellipse(ctx, 0, 48, 15, 7);
  ctx.fill();

  // 头发后层
  drawHairBack(ctx, look);

  // 脸
  drawFace(ctx, look, mood, time);

  // 头发前层
  drawHairFront(ctx, look);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 各种视觉特效
// ---------------------------------------------------------------------------

interface Steam {
  x: number;
  y: number;
  age: number;
  life: number;
  size: number;
  phase: number;
  rise: number;
}

interface Decal {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  color: string;
  alpha: number;
}

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  landed: boolean;
  landY: number;
}

interface FoodBit {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x: number;
  y: number;
  t: number;
  delay: number;
  dur: number;
  height: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
  landed: boolean;
  insidePlate: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
  rot: number;
  vr: number;
  shape: 0 | 1 | 2; // 0 星，1 圆点，2 小纸片
}

interface Ring {
  x: number;
  y: number;
  age: number;
  life: number;
  color: string;
  startR: number;
  endR: number;
  width: number;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  font: string;
  color: string;
  age: number;
  life: number;
  delay: number;
  drift: number;
  stroke: string;
  strokeWidth: number;
}

export interface RendererOptions {
  reducedMotion?: boolean;
}

/**
 * Canvas 2D 场景渲染器：只负责“好看”，不改游戏规则。
 * 它自己管理蒸汽、飞溅、星星、飘字等纯视觉粒子。
 */
export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private readonly looks = new Map<number, StudentLook>();
  private steam: Steam[] = [];
  private decals: Decal[] = [];
  private drops: Drop[] = [];
  private foodBits: FoodBit[] = [];
  private sparks: Spark[] = [];
  private rings: Ring[] = [];
  private popups: Popup[] = [];
  private clock = 0;
  private bubbleAge = 1;
  private lastOrderIndex = -1;
  private steamTimer = 0;
  private shake = 0;
  private shakeTime = 0;
  private shakeDuration = 0.18;
  private shakeX = 0;
  private shakeY = 0;
  private reduce = false;
  private session: GameSession | null = null;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法获取 Canvas 2D 上下文');
    this.ctx = ctx;
    this.reduce = Boolean(options.reducedMotion);
    this.setupCanvas();
  }

  private setupCanvas(): void {
    this.dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
    this.canvas.width = Math.round(STAGE.width * this.dpr);
    this.canvas.height = Math.round(STAGE.height * this.dpr);
  }

  setReducedMotion(value: boolean): void {
    this.reduce = value;
  }

  attach(session: GameSession): void {
    this.session = session;
    this.steam = [];
    this.decals = [];
    this.drops = [];
    this.foodBits = [];
    this.sparks = [];
    this.rings = [];
    this.popups = [];
    this.clock = 0;
    this.bubbleAge = 1;
    this.lastOrderIndex = session.currentIndex;
    this.steamTimer = 0;
    this.shake = 0;
    this.shakeTime = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  private lookFor(seed: number): StudentLook {
    let look = this.looks.get(seed);
    if (!look) {
      look = makeLook(seed);
      this.looks.set(seed, look);
    }
    return look;
  }

  update(dt: number): void {
    this.clock += dt;
    this.bubbleAge += dt;
    this.updateShake(dt);
    const session = this.session;
    if (session) {
      if (this.lastOrderIndex !== session.currentIndex) {
        this.lastOrderIndex = session.currentIndex;
        this.bubbleAge = 0;
      }
      this.steamTimer += dt;
      const interval = this.reduce ? 0.26 : 0.135;
      while (this.steamTimer >= interval) {
        this.steamTimer -= interval;
        this.steam.push({
          x: POT.x + (Math.random() - 0.5) * 96,
          y: POT.y - 34 + (Math.random() - 0.5) * 24,
          age: 0,
          life: 1.15 + Math.random() * 0.65,
          size: 7 + Math.random() * 8,
          phase: Math.random() * TAU,
          rise: 25 + Math.random() * 16,
        });
      }
    }
    for (const s of this.steam) s.age += dt;
    this.steam = this.steam.filter((s) => s.age < s.life && s.age < 2.4);
    if (this.steam.length > 28) this.steam.splice(0, this.steam.length - 28);

    for (const d of this.drops) {
      d.x += d.vx * dt;
      d.vy += 980 * dt;
      d.y += d.vy * dt;
      if (d.y >= d.landY) {
        d.landed = true;
        this.addDecal(d.x, d.landY, d.size * 1.7, d.size * 0.75, d.color, 0.94);
      }
    }
    this.drops = this.drops.filter((d) => !d.landed && d.y < STAGE.height + 30);

    for (const bit of this.foodBits) {
      bit.t += dt;
      const local = bit.t - bit.delay;
      if (local >= 0) {
        const p = clamp01(local / bit.dur);
        bit.x = bit.x0 + (bit.x1 - bit.x0) * p;
        bit.y = bit.y0 + (bit.y1 - bit.y0) * p - bit.height * Math.sin(Math.PI * p) * (1 - 0.25 * p);
        bit.rot += bit.vr * dt;
        if (p >= 1 && !bit.landed) {
          bit.landed = true;
          if (!bit.insidePlate) {
            this.addDecal(bit.x1, bit.y1, bit.size * 1.55, bit.size * 0.82, bit.color, 0.92, bit.rot);
          }
        }
      }
    }
    this.foodBits = this.foodBits.filter((b) => !b.landed);
    if (this.foodBits.length > 160) this.foodBits.splice(0, this.foodBits.length - 160);

    for (const sp of this.sparks) {
      sp.age += dt;
      sp.vy += 360 * dt;
      sp.vx *= 1 - 0.9 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.rot += sp.vr * dt;
    }
    this.sparks = this.sparks.filter((s) => s.age < s.life);
    if (this.sparks.length > 150) this.sparks.splice(0, this.sparks.length - 150);

    for (const ring of this.rings) ring.age += dt;
    this.rings = this.rings.filter((r) => r.age < r.life);

    for (const p of this.popups) p.age += dt;
    this.popups = this.popups.filter((p) => p.age < p.life + p.delay);
    if (this.popups.length > 14) this.popups.splice(0, this.popups.length - 14);
  }

  private addDecal(x: number, y: number, rx: number, ry: number, color: string, alpha: number, rot = 0): void {
    this.decals.push({ x, y, rx, ry, rot, color, alpha });
    if (this.decals.length > 80) this.decals.splice(0, this.decals.length - 80);
  }

  private addShake(amount: number): void {
    if (this.reduce) return;
    if (amount >= this.shake || this.shakeTime <= 0) {
      this.shake = amount;
      this.shakeTime = 0.18;
      this.shakeDuration = 0.18;
    }
  }

  private updateShake(dt: number): void {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const k = this.shakeTime / this.shakeDuration;
      const a = this.shake * k * k;
      this.shakeX = (Math.random() * 2 - 1) * a;
      this.shakeY = (Math.random() * 2 - 1) * a;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  private popup(
    x: number,
    y: number,
    text: string,
    options: Partial<Omit<Popup, 'x' | 'y' | 'text' | 'age'>> = {},
  ): void {
    this.popups.push({
      x,
      y,
      text,
      font: options.font ?? `34px ${DISPLAY_FONT}`,
      color: options.color ?? '#B8462B',
      age: 0,
      life: options.life ?? 1.05,
      delay: options.delay ?? 0,
      drift: options.drift ?? (this.reduce ? 8 : 28),
      stroke: options.stroke ?? '#FFF8EA',
      strokeWidth: options.strokeWidth ?? 6,
    });
  }

  handleEvent(evt: GameEvent, session: GameSession): void {
    switch (evt.type) {
      case 'begin':
        this.bubbleAge = 0;
        break;
      case 'scoop-start':
        this.bubbleAge = Math.max(this.bubbleAge, 0.5);
        break;
      case 'drip': {
        const dish = DISHES[evt.dishId];
        const count = evt.amount > 2.2 ? 2 : 1;
        for (let i = 0; i < count; i += 1) {
          this.drops.push({
            x: evt.x + (Math.random() - 0.5) * 16,
            y: evt.y + 8,
            vx: (Math.random() - 0.5) * 55 + session.spoon.vx * 0.08,
            vy: -20 - Math.random() * 40,
            size: 3 + Math.random() * 2.4,
            color: dish.palette.particles[Math.floor(Math.random() * Math.min(3, dish.palette.particles.length))],
            landed: false,
            landY: 770 + Math.random() * 20,
          });
        }
        break;
      }
      case 'release':
        this.spawnFoodBits(evt, session);
        break;
      case 'served': {
        const { eval: result, perfect } = evt;
        this.addShake(perfect ? 2.6 : 1.1);
        // v1.2 的餐盘抬高了，成功飘字统一放到分量条上方的空白处，别盖住“目标 / 黄金区”。
        const x = clamp(evt.landingX, 148, 326);
        const y = 448;
        const mainColor =
          result.quality === 'perfect'
            ? '#B4690E'
            : result.quality === 'good'
              ? '#226F65'
              : result.quality === 'ok'
                ? '#76512C'
                : '#92492F';
        this.popup(x, y, `+${result.total}`, {
          color: mainColor,
          font: `${perfect ? 40 : 34}px ${DISPLAY_FONT}`,
          delay: 0.12,
          life: 1.08,
        });
        const sub =
          result.quality === 'perfect'
            ? '黄金一勺！'
            : result.quality === 'good'
              ? '稳稳的！'
              : result.quality === 'ok'
                ? '差一点就完美'
                : '这份……有点随缘';
        this.popup(x, y + 31, sub, {
          color: mainColor,
          font: `${perfect ? 23 : 19}px ${DISPLAY_FONT}`,
          delay: 0.16,
          life: 1.02,
          strokeWidth: 5,
          drift: 22,
        });
        // 分数拆解的小亮点
        const dish = DISHES[evt.dishId];
        this.rings.push({
          x: evt.landingX,
          y: evt.landingY,
          age: 0,
          life: perfect ? 0.55 : 0.4,
          color: perfect ? '#F4B53F' : '#FFF3D7',
          startR: perfect ? 12 : 16,
          endR: perfect ? 70 : 46,
          width: perfect ? 6 : 3.5,
        });
        const sparkCount = perfect ? 18 : result.quality === 'good' ? 5 : result.quality === 'ok' ? 2 : 0;
        for (let i = 0; i < sparkCount; i += 1) {
          const a = Math.random() * TAU;
          const speed = (perfect ? 90 : 60) + Math.random() * (perfect ? 170 : 80);
          this.sparks.push({
            x: evt.landingX + Math.cos(a) * 8,
            y: evt.landingY - 6 + Math.sin(a) * 6,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed - (perfect ? 150 : 80),
            age: 0,
            life: 0.55 + Math.random() * 0.48,
            size: 5 + Math.random() * (perfect ? 9 : 4),
            color: [dish.palette.light, '#F7BE39', '#FFF1C4', '#E6543A'][Math.floor(Math.random() * 4)],
            rot: Math.random() * TAU,
            vr: (Math.random() - 0.5) * 10,
            shape: perfect ? (Math.random() < 0.55 ? 0 : 2) : 1,
          });
        }
        if (perfect) {
          for (let i = 0; i < 6; i += 1) {
            this.sparks.push({
              x: clamp(evt.landingX, 70, 320) + (Math.random() - 0.5) * 110,
              y: 590 + Math.random() * 70,
              vx: (Math.random() - 0.5) * 40,
              vy: -30 - Math.random() * 40,
              age: 0,
              life: 0.9 + Math.random() * 0.4,
              size: 8 + Math.random() * 6,
              color: '#FFD36B',
              rot: Math.random() * TAU,
              vr: (Math.random() - 0.5) * 2,
              shape: 0,
            });
          }
        }
        break;
      }
      case 'miss': {
        this.addShake(5);
        const x = clamp(evt.landingX, 118, 280);
        const y = 448;
        this.popup(x, y, '全洒了！', {
          color: '#B43B28',
          font: `38px ${DISPLAY_FONT}`,
          delay: 0.1,
          life: 1.05,
        });
        this.popup(x, y + 31, '别慌，再舀一勺', {
          color: '#8E4C32',
          font: `18px ${DISPLAY_FONT}`,
          delay: 0.14,
          life: 1.0,
          strokeWidth: 5,
          drift: 20,
        });
        this.rings.push({
          x: evt.landingX,
          y: evt.landingY,
          age: 0,
          life: 0.42,
          color: '#D8563C',
          startR: 10,
          endR: 52,
          width: 5,
        });
        const dish = DISHES[evt.dishId];
        for (let i = 0; i < 8; i += 1) {
          const a = Math.random() * TAU;
          this.sparks.push({
            x: evt.landingX,
            y: evt.landingY,
            vx: Math.cos(a) * (50 + Math.random() * 110),
            vy: Math.sin(a) * (50 + Math.random() * 90) - 60,
            age: 0,
            life: 0.45 + Math.random() * 0.25,
            size: 3 + Math.random() * 4,
            color: dish.palette.particles[Math.floor(Math.random() * dish.palette.particles.length)],
            rot: Math.random() * TAU,
            vr: (Math.random() - 0.5) * 8,
            shape: 1,
          });
        }
        break;
      }
      case 'walkout': {
        this.addShake(2.2);
        this.popup(300, 278, '等不及，走了…', {
          color: '#9B4A2F',
          font: `22px ${DISPLAY_FONT}`,
          delay: 0.02,
          life: 1.15,
          strokeWidth: 5,
          drift: 16,
        });
        break;
      }
      case 'burst': {
        this.addShake(3.2);
        this.popup(195, 462, '手抖发作！', {
          color: '#236E78',
          font: `25px ${DISPLAY_FONT}`,
          delay: 0,
          life: 0.95,
          strokeWidth: 5,
          drift: 12,
        });
        break;
      }
      case 'finished':
        this.bubbleAge = Math.max(1, this.bubbleAge);
        break;
      default:
        break;
    }
  }

  private spawnFoodBits(
    evt: Extract<GameEvent, { type: 'release' }>,
    session: GameSession,
  ): void {
    const dish = DISHES[evt.dishId];
    const count = Math.round(clamp(evt.weight / 9, 7, 18));
    const slack = (1 - evt.landingFactor) * 30;
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * TAU;
      const dist = Math.random() * (10 + slack);
      const inside = landingFactor({ x: evt.landingX + Math.cos(a) * dist, y: evt.landingY + Math.sin(a) * dist });
      const insidePlate = inside > 0.3;
      this.foodBits.push({
        x0: evt.x + (Math.random() - 0.5) * 12,
        y0: evt.y + (Math.random() - 0.5) * 8,
        x: evt.x,
        y: evt.y,
        x1: evt.landingX + Math.cos(a) * dist,
        y1: evt.landingY + Math.sin(a) * dist * 0.65,
        t: 0,
        delay: Math.random() * 0.05,
        dur: 0.23 + Math.random() * 0.12,
        height: 32 + Math.random() * 52 + clamp(evt.speed * 0.02, 0, 22),
        size: 2.7 + Math.random() * 3.5,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 14,
        color: dish.palette.particles[Math.floor(Math.random() * dish.palette.particles.length)],
        landed: false,
        insidePlate,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 绘制
  // -------------------------------------------------------------------------

  draw(session: GameSession | null = this.session): void {
    if (!session) return;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, STAGE.width, STAGE.height);
    ctx.save();
    ctx.translate(this.shakeX, this.shakeY);

    this.drawBackground(ctx);
    this.drawWallClock(ctx);
    this.drawBunting(ctx);
    const displayOrder = session.order ?? session.orders[session.orders.length - 1] ?? null;
    if (displayOrder) {
      this.drawStudent(ctx, session, displayOrder.studentSeed);
    }
    this.drawCounter(ctx);
    this.drawCounterDecals(ctx);
    this.drawPot(ctx, session);
    this.drawPlate(ctx, session);
    this.drawFoodBits(ctx);
    this.drawSteam(ctx);
    this.drawGauge(ctx, session);
    if (displayOrder) this.drawBubble(ctx, session, displayOrder);
    this.drawDrops(ctx);
    this.drawRings(ctx);
    this.drawSpoon(ctx, session);
    this.drawSparks(ctx);
    this.drawPopups(ctx);
    ctx.restore();
  }

  private drawBackground(ctx: CanvasRenderingContext2D): void {
    const bg = ctx.createLinearGradient(0, 0, 0, 540);
    bg.addColorStop(0, '#FFEDD1');
    bg.addColorStop(0.55, '#FFE4BA');
    bg.addColorStop(1, '#F7D2A0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, STAGE.width, 540);
    // 左侧暖光
    const glow = ctx.createRadialGradient(60, 260, 10, 60, 260, 290);
    glow.addColorStop(0, 'rgba(255,250,231,0.68)');
    glow.addColorStop(1, 'rgba(255,250,231,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, STAGE.width, 540);
    // 墙纸上的小图案
    for (const mark of WALL_MARKS) {
      ctx.save();
      ctx.translate(mark.x, mark.y);
      ctx.rotate(mark.rot);
      ctx.fillStyle = 'rgba(190,134,74,0.16)';
      ctx.strokeStyle = 'rgba(190,134,74,0.17)';
      if (mark.kind === 0) {
        ellipse(ctx, 0, 0, mark.size, mark.size);
        ctx.fill();
      } else if (mark.kind === 1) {
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-mark.size, 0);
        ctx.lineTo(mark.size, 0);
        ctx.moveTo(0, -mark.size);
        ctx.lineTo(0, mark.size);
        ctx.stroke();
      } else {
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, mark.size, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 墙裙
    ctx.fillStyle = 'rgba(246,226,196,0.62)';
    ctx.fillRect(0, 450, STAGE.width, 96);
    ctx.strokeStyle = 'rgba(178,127,76,0.25)';
    ctx.lineWidth = 1.5;
    for (let y = 450; y <= 540; y += 30) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(STAGE.width, y);
      ctx.stroke();
    }
    for (let x = 28; x < STAGE.width; x += 56) {
      ctx.beginPath();
      ctx.moveTo(x, 450);
      ctx.lineTo(x, 540);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(157,105,58,0.34)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 450);
    ctx.lineTo(STAGE.width, 450);
    ctx.stroke();
    // 墙裙下方的软阴影
    const baseShade = ctx.createLinearGradient(0, 516, 0, 546);
    baseShade.addColorStop(0, 'rgba(110,64,30,0)');
    baseShade.addColorStop(1, 'rgba(110,64,30,0.16)');
    ctx.fillStyle = baseShade;
    ctx.fillRect(0, 516, STAGE.width, 30);
  }

  private drawBunting(ctx: CanvasRenderingContext2D): void {
    const startX = -8;
    const endX = 398;
    const yAt = (x: number) => 113 + Math.sin(((x - startX) / (endX - startX)) * Math.PI) * 11;
    ctx.save();
    ctx.strokeStyle = 'rgba(80,54,32,0.6)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let x = startX; x <= endX; x += 10) {
      const y = yAt(x);
      if (x === startX) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const count = 11;
    for (let i = 0; i < count; i += 1) {
      const x = 12 + i * 36.5;
      const y = yAt(x);
      const color = FLAG_COLORS[i % FLAG_COLORS.length];
      const wobble = Math.sin(this.clock * 1.8 + i * 1.2) * (this.reduce ? 0 : 1.5);
      ctx.fillStyle = color;
      ctx.strokeStyle = 'rgba(47,42,38,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x - 12, y + 1);
      ctx.lineTo(x + 12, y + 1);
      ctx.lineTo(x + wobble, y + 27);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawWallClock(ctx: CanvasRenderingContext2D): void {
    const cx = 347;
    const cy = 181;
    ctx.save();
    ellipse(ctx, cx + 2, cy + 4, 23, 23);
    ctx.fillStyle = 'rgba(104,65,32,0.16)';
    ctx.fill();
    ellipse(ctx, cx, cy, 22, 22);
    ctx.fillStyle = '#FFF9EC';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = '#E1B97F';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * TAU;
      const r0 = i % 3 === 0 ? 16 : 17.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * 19.5, cy + Math.sin(a) * 19.5);
      ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy - 11);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + 8, cy + 3);
    ctx.stroke();
    ellipse(ctx, cx, cy, 2.5, 2.5);
    ctx.fillStyle = '#E6543A';
    ctx.fill();
    ctx.restore();
  }

  private drawStudent(ctx: CanvasRenderingContext2D, session: GameSession, seed: number): void {
    const look = this.lookFor(seed);
    drawStudent(ctx, session, look, this.clock);
  }

  private drawCounter(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const grad = ctx.createLinearGradient(0, 526, 0, 844);
    grad.addColorStop(0, '#EAF1EC');
    grad.addColorStop(0.36, '#D5E3E3');
    grad.addColorStop(1, '#B5CCD0');
    rr(ctx, -46, 526, 482, 370, 46);
    ctx.fillStyle = grad;
    ctx.fill();
    // 拉丝纹理
    ctx.save();
    rr(ctx, -46, 526, 482, 370, 46);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.34)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i += 1) {
      const y = 560 + i * 47;
      ctx.beginPath();
      ctx.moveTo(10, y);
      ctx.bezierCurveTo(120, y - 7, 270, y + 9, 382, y - 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(53,79,84,0.12)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i += 1) {
      const y = 582 + i * 50;
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.bezierCurveTo(130, y + 6, 260, y - 6, 372, y + 2);
      ctx.stroke();
    }
    // 顶部高光
    const topLight = ctx.createLinearGradient(0, 526, 0, 558);
    topLight.addColorStop(0, 'rgba(255,255,255,0.65)');
    topLight.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = topLight;
    ctx.fillRect(0, 526, 390, 36);
    ctx.restore();
    // 台面下的暖色反光
    const warm = ctx.createLinearGradient(0, 770, 0, 844);
    warm.addColorStop(0, 'rgba(255,224,167,0)');
    warm.addColorStop(1, 'rgba(255,224,167,0.22)');
    ctx.fillStyle = warm;
    rr(ctx, -46, 760, 482, 140, 40);
    ctx.fill();
    // 描边
    rr(ctx, -46, 526, 482, 370, 46);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    // 内沿高光线
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(4, 532);
    ctx.lineTo(386, 532);
    ctx.stroke();
    // 小小的厨房胶带标签： Lunch
    ctx.save();
    ctx.translate(331, 562);
    ctx.rotate(0.055);
    rr(ctx, -27, -9, 54, 18, 4);
    ctx.fillStyle = 'rgba(255,248,225,0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(47,42,38,0.3)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(81,68,50,0.65)';
    ctx.font = `10px ${BODY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('今日窗口 · 12:00', 0, 1);
    ctx.restore();
    ctx.restore();
  }

  private drawCounterDecals(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const d of this.decals) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.globalAlpha = d.alpha;
      ellipse(ctx, 0, 0, d.rx, d.ry);
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawPot(ctx: CanvasRenderingContext2D, session: GameSession): void {
    const dish = session.currentDish;
    const x = POT.x;
    const y = POT.y;
    const r = POT.r;
    ctx.save();
    // 阴影
    ellipse(ctx, x + 4, y + 13, r + 7, r * 0.38);
    ctx.fillStyle = 'rgba(32,47,49,0.2)';
    ctx.fill();
    // 外沿
    ellipse(ctx, x, y, r + 5, r + 5);
    const rim = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    rim.addColorStop(0, '#6F9C9D');
    rim.addColorStop(0.45, '#42686B');
    rim.addColorStop(1, '#243E44');
    ctx.fillStyle = rim;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.4;
    ctx.stroke();
    // 内沿暗圈
    ellipse(ctx, x, y, r - 3, r - 3);
    ctx.fillStyle = '#22363A';
    ctx.fill();
    // 菜盆内容
    const ir = r - 9;
    ctx.save();
    ellipse(ctx, x, y, ir, ir);
    ctx.clip();
    const g = ctx.createRadialGradient(x - 24, y - 28, 8, x, y, ir + 6);
    if (dish.id === 'rice') {
      g.addColorStop(0, '#FFF7E4');
      g.addColorStop(0.65, '#F2E2C3');
      g.addColorStop(1, '#D8BC8D');
    } else if (dish.id === 'tomato') {
      g.addColorStop(0, '#FF8A55');
      g.addColorStop(0.55, dish.palette.base);
      g.addColorStop(1, '#B73A24');
    } else {
      g.addColorStop(0, '#E06E42');
      g.addColorStop(0.58, dish.palette.base);
      g.addColorStop(1, '#7E2A1A');
    }
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    for (const d of POT_DETAILS[dish.id]) {
      this.drawDishDetail(ctx, x + d.x * (ir - 1), y + d.y * (ir - 1), d);
    }
    // 边缘阴影，让菜看起来装在盆里
    const edge = ctx.createRadialGradient(x, y, ir * 0.6, x, y, ir + 2);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(46,24,13,0.32)');
    ctx.fillStyle = edge;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    // 高光
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, ir - 10, Math.PI * 1.09, Math.PI * 1.32);
    ctx.stroke();
    ctx.restore();
    // 内沿描边
    ellipse(ctx, x, y, ir + 1.5, ir + 1.5);
    ctx.strokeStyle = 'rgba(20,38,41,0.9)';
    ctx.lineWidth = 3;
    ctx.stroke();
    // 金属外沿高光
    ctx.strokeStyle = 'rgba(225,242,238,0.52)';
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.arc(x, y, r + 1, Math.PI * 1.06, Math.PI * 1.33);
    ctx.stroke();
    // 盆的小耳朵
    ctx.fillStyle = '#35565A';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    rr(ctx, x - r - 15, y - 12, 22, 25, 9);
    ctx.fill();
    ctx.stroke();
    rr(ctx, x + r - 7, y - 12, 20, 25, 9);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawDishDetail(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    d: Detail | { x: number; y: number; rx: number; ry: number; rot: number; color: string },
  ): void {
    const kind = 'kind' in d ? d.kind : 'grain';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(d.rot);
    if (kind === 'grain') {
      ellipse(ctx, 0, 0, d.rx, d.ry);
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(151,119,74,0.28)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ellipse(ctx, -d.rx * 0.25, -d.ry * 0.28, d.rx * 0.36, d.ry * 0.28);
      ctx.fill();
    } else if (kind === 'tomato') {
      ellipse(ctx, 0, 0, d.rx, d.ry);
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(115,32,22,0.34)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,231,190,0.38)';
      ellipse(ctx, -d.rx * 0.25, -d.ry * 0.3, d.rx * 0.4, d.ry * 0.26);
      ctx.fill();
    } else if (kind === 'egg') {
      ellipse(ctx, 0, 0, d.rx, d.ry);
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.fillStyle = 'rgba(255,250,210,0.5)';
      ellipse(ctx, -d.rx * 0.18, -d.ry * 0.25, d.rx * 0.46, d.ry * 0.3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(177,115,23,0.22)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    } else if (kind === 'tofu') {
      rr(ctx, -d.rx, -d.ry, d.rx * 2, d.ry * 2, 3);
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(103,38,25,0.52)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      rr(ctx, -d.rx + 2.2, -d.ry + 1.8, d.rx * 0.8, d.ry * 0.42, 1.5);
      ctx.fill();
      ctx.fillStyle = 'rgba(185,59,37,0.5)';
      ellipse(ctx, d.rx * 0.32, d.ry * 0.28, 1.5, 1.1);
      ctx.fill();
    } else if (kind === 'mince') {
      ellipse(ctx, 0, 0, d.rx, d.ry);
      ctx.fillStyle = d.color;
      ctx.fill();
    } else {
      ellipse(ctx, 0, 0, d.rx, d.ry);
      ctx.fillStyle = d.color;
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSteam(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const s of this.steam) {
      const p = s.age / s.life;
      const sway = Math.sin(s.age * 2.2 + s.phase) * (4 + p * 7) * (this.reduce ? 0.45 : 1);
      const x = s.x + sway;
      const y = s.y - s.age * s.rise;
      const radius = s.size * (0.6 + p * 0.9);
      const alpha = Math.sin(Math.PI * clamp01(p)) * 0.27;
      ctx.fillStyle = `rgba(255,252,244,${alpha})`;
      ellipse(ctx, x, y, radius * 0.86, radius);
      ctx.fill();
      ellipse(ctx, x + radius * 0.5, y + 4, radius * 0.56, radius * 0.72);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPlate(ctx: CanvasRenderingContext2D, session: GameSession): void {
    const x = PLATE.x;
    const y = PLATE.y;
    ctx.save();
    ellipse(ctx, x + 5, y + 11, PLATE_VISUAL.rx + 2, PLATE_VISUAL.ry * 0.55);
    ctx.fillStyle = 'rgba(32,47,49,0.2)';
    ctx.fill();
    // 外沿
    ellipse(ctx, x, y, PLATE_VISUAL.rx, PLATE_VISUAL.ry);
    ctx.fillStyle = '#FBF7EA';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.stroke();
    // 青花边
    ellipse(ctx, x, y, PLATE_VISUAL.rx - 7, PLATE_VISUAL.ry - 6);
    ctx.strokeStyle = '#72A9A7';
    ctx.lineWidth = 3;
    ctx.stroke();
    // 盘心
    ellipse(ctx, x, y + 1, PLATE.rx - 14, PLATE.ry - 11);
    ctx.fillStyle = '#FFFDF6';
    ctx.fill();
    ctx.strokeStyle = 'rgba(188,180,158,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // 盘沿小装饰
    ctx.fillStyle = 'rgba(114,169,167,0.65)';
    for (const a of [0.25, Math.PI - 0.25, Math.PI + 0.25, TAU - 0.25]) {
      const px = x + Math.cos(a) * (PLATE_VISUAL.rx - 5.5);
      const py = y + Math.sin(a) * (PLATE_VISUAL.ry - 5);
      ellipse(ctx, px, py, 2.2, 2.2);
      ctx.fill();
    }
    // 勺子落下之前，在盘子中央画一个小小的瞄准提示
    if (!session.resolve && session.weight === 0) {
      ctx.save();
      ctx.globalAlpha = 0.32 + Math.sin(this.clock * 3) * 0.08;
      ctx.strokeStyle = '#7C9C99';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 6]);
      ellipse(ctx, x, y, 14, 10);
      ctx.stroke();
      ctx.restore();
    }
    // 刚盛好的菜
    const r = session.resolve;
    if (r?.kind === 'served' && r.dishId && session.order) {
      const dish = DISHES[r.dishId];
      const age = clamp01((SERVE_DELAY - r.timer) / 0.24);
      const scale = 0.55 + 0.45 * easeOutBack(age);
      const ratio = clamp((r.delivered ?? 0) / Math.max(1, session.order.target), 0, 1.35);
      const mx = x + clamp((r.landingX ?? x) - x, -24, 24) * 0.45;
      const my = y + clamp((r.landingY ?? y) - y, -12, 12) * 0.4;
      ctx.save();
      ellipse(ctx, x, y + 1, PLATE.rx - 16, PLATE.ry - 13);
      ctx.clip();
      ctx.translate(mx, my);
      ctx.scale(scale, scale);
      const rr0 = (15 + 24 * Math.sqrt(clamp01(ratio))) * (0.78 + Math.min(ratio, 1.1) * 0.2);
      ellipse(ctx, 0, 6, rr0 * 1.18, rr0 * 0.58);
      ctx.fillStyle = dish.palette.base;
      ctx.fill();
      ctx.strokeStyle = dish.palette.dark;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ellipse(ctx, -rr0 * 0.28, -rr0 * 0.06, rr0 * 0.55, rr0 * 0.25);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fill();
      // 用盆里的细节缩小后撒在盘中，形成同款菜的质感
      const details = POT_DETAILS[dish.id];
      const step = Math.max(1, Math.floor(details.length / 24));
      for (let i = 0; i < details.length; i += step) {
        const d = details[i];
        ctx.save();
        ctx.translate(d.x * rr0 * 0.86, d.y * rr0 * 0.46 + 4);
        ctx.scale(0.7, 0.5);
        this.drawDishDetail(ctx, 0, 0, { ...d, x: 0, y: 0 });
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawGauge(ctx: CanvasRenderingContext2D, session: GameSession): void {
    const o = session.order ?? session.orders[session.orders.length - 1];
    if (!o) return;
    const dish = DISHES[o.dishId];
    const { x, y, w, h } = GAUGE;
    const max = o.target * dish.maxFactor;
    const innerX = x + 16;
    const trackW = w - 32;
    const trackY = y + 27;
    const trackH = 13;
    const weight = clamp(session.weight, 0, max);
    const ratio = weight / max;
    const goldenHalf = Math.max(MIN_GOLDEN_HALF, o.target * GOLDEN_RATIO);
    const xOf = (v: number) => innerX + clamp01(v / max) * trackW;
    ctx.save();
    // 面板阴影 + 面板
    rr(ctx, x, y + 3.5, w, h, 22);
    ctx.fillStyle = 'rgba(71,51,31,0.22)';
    ctx.fill();
    rr(ctx, x, y, w, h, 22);
    ctx.fillStyle = 'rgba(255,250,238,0.97)';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    // 顶部文字
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `11px ${BODY_FONT}`;
    ctx.fillStyle = '#8C6A4B';
    ctx.fillText('这一勺', innerX, y + 15);
    ctx.font = `20px ${DISPLAY_FONT}`;
    ctx.fillStyle = '#2F7C78';
    const weightText = `${Math.round(weight)}`;
    ctx.fillText(weightText, innerX + 41, y + 15);
    const weightW = ctx.measureText(weightText).width;
    ctx.font = `11px ${BODY_FONT}`;
    ctx.fillStyle = '#8C6A4B';
    ctx.fillText('g', innerX + 45 + weightW, y + 16);
    // 右侧目标
    ctx.textAlign = 'right';
    ctx.font = `12px ${BODY_FONT}`;
    ctx.fillStyle = '#725538';
    ctx.fillText(`目标 ${Math.round(o.target)}g`, x + w - 17, y + 15);
    // 标签
    ctx.textAlign = 'right';
    ctx.font = `10px ${BODY_FONT}`;
    ctx.fillStyle = '#A07644';
    // 轨道
    rr(ctx, innerX, trackY, trackW, trackH, trackH / 2);
    ctx.fillStyle = '#EFE0C8';
    ctx.fill();
    ctx.save();
    rr(ctx, innerX, trackY, trackW, trackH, trackH / 2);
    ctx.clip();
    // 可接受区 / 黄金区
    const accA = xOf(o.target - o.acceptHalf);
    const accB = xOf(o.target + o.acceptHalf);
    ctx.fillStyle = 'rgba(255,207,119,0.7)';
    ctx.fillRect(accA, trackY, accB - accA, trackH);
    const goldA = xOf(o.target - goldenHalf);
    const goldB = xOf(o.target + goldenHalf);
    ctx.fillStyle = '#F5B43B';
    ctx.fillRect(goldA, trackY, goldB - goldA, trackH);
    // 当前份量
    if (ratio > 0.004) {
      rr(ctx, innerX, trackY, Math.max(trackH, ratio * trackW), trackH, trackH / 2);
      ctx.fillStyle = 'rgba(47,124,120,0.72)';
      ctx.fill();
      // 重新叠一层金色区域，保证还是看得清“黄金区”
      ctx.fillStyle = 'rgba(255,207,119,0.3)';
      ctx.fillRect(accA, trackY, accB - accA, trackH);
      ctx.fillStyle = 'rgba(245,166,35,0.82)';
      ctx.fillRect(goldA, trackY, goldB - goldA, trackH);
    }
    // 黄金区边线
    ctx.strokeStyle = 'rgba(128,82,22,0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(goldA, trackY);
    ctx.lineTo(goldA, trackY + trackH);
    ctx.moveTo(goldB, trackY);
    ctx.lineTo(goldB, trackY + trackH);
    ctx.stroke();
    // 当前指针
    const needleX = innerX + ratio * trackW;
    ctx.fillStyle = '#FFFDF7';
    rr(ctx, needleX - 2, trackY - 2.5, 4, trackH + 5, 2);
    ctx.fill();
    ctx.strokeStyle = '#294F52';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
    // 轨道描边
    rr(ctx, innerX, trackY, trackW, trackH, trackH / 2);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // 目标位置小三角
    const targetX = xOf(o.target);
    ctx.fillStyle = '#6F4B22';
    ctx.beginPath();
    ctx.moveTo(targetX - 5, trackY - 7);
    ctx.lineTo(targetX + 5, trackY - 7);
    ctx.lineTo(targetX, trackY - 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawBubble(ctx: CanvasRenderingContext2D, session: GameSession, order: NonNullable<GameSession['order']>): void {
    const age = clamp01(this.bubbleAge / 0.34);
    const scale = age < 1 ? easeOutBack(age) : 1;
    if (scale <= 0.01) return;
    const dish = DISHES[order.dishId];
    const bx = 18;
    const by = 148;
    const bw = 238;
    const bh = 92;
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.012);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
    // 尾巴
    ctx.fillStyle = '#FFFBF0';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(196, by + bh - 6);
    ctx.lineTo(263, 281);
    ctx.lineTo(231, by + bh - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 阴影
    rr(ctx, bx + 3, by + 4, bw, bh, 24);
    ctx.fillStyle = 'rgba(110,70,34,0.22)';
    ctx.fill();
    // 气泡主体
    rr(ctx, bx, by, bw, bh, 24);
    ctx.fillStyle = '#FFFBF0';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();
    // 左侧一截彩色胶带
    ctx.save();
    ctx.translate(bx + 27, by - 1);
    ctx.rotate(-0.15);
    rr(ctx, -17, -7, 34, 14, 3);
    ctx.fillStyle = dish.palette.base;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.strokeStyle = 'rgba(47,42,38,0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
    // 第一行：菜名 · 份量
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK;
    ctx.font = `23px ${DISPLAY_FONT}`;
    ctx.fillText(`${dish.shortName} · ${order.label}`, bx + 20, by + 42);
    // 第二行：目标克数
    ctx.font = `600 13px ${BODY_FONT}`;
    ctx.fillStyle = '#7E5A3A';
    ctx.fillText(`目标 ${Math.round(order.target)}g`, bx + 20, by + 69);
    // 耐心
    if (order.noLeave) {
      ctx.textAlign = 'right';
      ctx.font = `12px ${BODY_FONT}`;
      ctx.fillStyle = '#408164';
      ctx.fillText('第一位同学不着急', bx + bw - 20, by + 68);
    } else {
      const ratio = session.patienceRatio;
      ctx.textAlign = 'left';
      ctx.font = `11px ${BODY_FONT}`;
      ctx.fillStyle = '#997655';
      ctx.fillText('耐心', bx + 112, by + 68);
      const barX = bx + 143;
      const barY = by + 58;
      const barW = 74;
      const barH = 8;
      rr(ctx, barX, barY, barW, barH, barH / 2);
      ctx.fillStyle = '#EAD9BF';
      ctx.fill();
      ctx.save();
      rr(ctx, barX, barY, barW, barH, barH / 2);
      ctx.clip();
      ctx.fillStyle = ratio > 0.42 ? '#5CA07B' : ratio > 0.22 ? '#E9A338' : '#DB5A40';
      ctx.fillRect(barX, barY, barW * clamp01(ratio), barH);
      ctx.restore();
      rr(ctx, barX, barY, barW, barH, barH / 2);
      ctx.strokeStyle = 'rgba(47,42,38,0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawFoodBits(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const bit of this.foodBits) {
      if (bit.t < bit.delay) continue;
      const p = clamp01((bit.t - bit.delay) / bit.dur);
      const shadowAlpha = 0.14 * (1 - p * 0.3);
      ctx.fillStyle = `rgba(40,30,20,${shadowAlpha})`;
      ellipse(ctx, bit.x + 3, bit.y1 + 4, bit.size * 1.2, bit.size * 0.55);
      ctx.fill();
      ctx.save();
      ctx.translate(bit.x, bit.y);
      ctx.rotate(bit.rot);
      ellipse(ctx, 0, 0, bit.size * 1.15, bit.size * 0.72);
      ctx.fillStyle = bit.color;
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ellipse(ctx, -bit.size * 0.25, -bit.size * 0.2, bit.size * 0.4, bit.size * 0.22);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawDrops(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const d of this.drops) {
      ellipse(ctx, d.x, d.y, d.size * 0.8, d.size * 1.25);
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(47,42,38,0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRings(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const ring of this.rings) {
      const p = clamp01(ring.age / ring.life);
      const r = ring.startR + (ring.endR - ring.startR) * easeOutCubic(p);
      ctx.globalAlpha = (1 - p) * 0.9;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.width * (1 - 0.5 * p);
      ctx.beginPath();
      ctx.ellipse(ring.x, ring.y, r, r * 0.72, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSpoon(ctx: CanvasRenderingContext2D, session: GameSession): void {
    const { x, y, vx } = session.spoon;
    const order = session.order;
    const dish = session.currentDish;
    const weight = session.weight;
    const ratio = order ? clamp01(weight / Math.max(1, order.target * 1.22)) : 0;
    // 触屏的指尖位置提示
    if (session.pointerType === 'touch' && session.pointerDown) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#FFF8EA';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 5]);
      ellipse(ctx, session.pointerX, session.pointerY, 17, 17);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.4;
      ellipse(ctx, session.pointerX, session.pointerY, 3.4, 3.4);
      ctx.fillStyle = '#FFF8EA';
      ctx.fill();
      ctx.restore();
    }
    // 汤勺的投影
    ctx.save();
    ctx.fillStyle = 'rgba(33,46,48,0.18)';
    ellipse(ctx, x + 9, y + 15, 37, 17, 0.28);
    ctx.fill();
    ctx.translate(x, y);
    // 手指的移动让勺子前倾，没停稳的菜则把勺斗往晃动的方向压。
    ctx.rotate(clamp(-vx / 2600 + session.swayX * 0.016, -0.36, 0.36));
    // 勺柄
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.moveTo(5, 8);
    ctx.lineTo(63, 80);
    ctx.stroke();
    ctx.strokeStyle = '#C6D8DA';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(5, 8);
    ctx.lineTo(63, 80);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.58)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(7, 5);
    ctx.lineTo(58, 72);
    ctx.stroke();
    // 袖口
    ctx.save();
    ctx.translate(70, 86);
    ctx.rotate(-0.66);
    rr(ctx, -13, -4, 34, 34, 13);
    ctx.fillStyle = '#E6543A';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();
    rr(ctx, 1, 4, 20, 26, 7);
    ctx.fillStyle = '#FFF4DB';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();
    // 手
    ctx.save();
    ctx.translate(64, 80);
    ellipse(ctx, 0, 0, 18, 16, 0.75);
    ctx.fillStyle = '#F9C89D';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();
    // 手指
    for (let i = 0; i < 3; i += 1) {
      ellipse(ctx, -8 + i * 8, -7 + i * 3, 6.6, 9.2, 0.5);
      ctx.fillStyle = '#F9C89D';
      ctx.fill();
      ctx.strokeStyle = 'rgba(47,42,38,0.65)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
    ctx.restore();
    // 勺斗
    ellipse(ctx, 0, 0, 34, 25);
    const steel = ctx.createLinearGradient(-30, -22, 28, 22);
    steel.addColorStop(0, '#E8F1EE');
    steel.addColorStop(0.5, '#B8CFD2');
    steel.addColorStop(1, '#8BA9AE');
    ctx.fillStyle = steel;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.3;
    ctx.stroke();
    ellipse(ctx, 0, 1, 27, 18);
    ctx.fillStyle = '#7F9FA5';
    ctx.fill();
    ctx.strokeStyle = '#456268';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    ellipse(ctx, 0, 1, 26, 17);
    ctx.clip();
    if (ratio > 0.015) {
      ctx.save();
      // 汤汁/菜在勺斗里比勺柄晚半拍：菜堆的位移就是可玩性的视觉线索。
      ctx.translate(clamp(session.swayX * 0.55, -12, 12), clamp(session.swayY * 0.45, -7, 7));
      const pr = Math.sqrt(clamp01(ratio));
      ellipse(ctx, 0, 2, 6 + 23 * pr, 4 + 13 * pr);
      ctx.fillStyle = dish.palette.base;
      ctx.fill();
      ctx.strokeStyle = dish.palette.dark;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ellipse(ctx, -4 - 5 * pr, 1 - 2 * pr, 3 + 8 * pr, 1.6 + 4 * pr);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fill();
      const details = SPOON_DETAILS[dish.id];
      const show = Math.min(details.length, Math.ceil(ratio * details.length * 1.8));
      for (let i = 0; i < show; i += 1) {
        const d = details[i];
        this.drawDishDetail(ctx, d.x * 22 * (0.35 + pr * 0.65), 1 + d.y * 12 * (0.35 + pr * 0.65), {
          ...d,
          x: 0,
          y: 0,
        });
      }
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.19)';
      ellipse(ctx, -11, -6, 9, 3.2, -0.55);
      ctx.fill();
    }
    ctx.restore();
    // 金属高光
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 29, Math.PI * 1.08, Math.PI * 1.34);
    ctx.stroke();
    ctx.restore();

    // 高速移动的提醒线
    if (order && session.isCarrying && session.weight > 0.5) {
      const excess = session.spoon.speed - dish.safeSpeed;
      if (excess > 0) {
        ctx.save();
        ctx.globalAlpha = clamp(excess / 240, 0.25, 0.9);
        ctx.strokeStyle = '#E7793A';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i += 1) {
          const oy = i * 11 - 11;
          ctx.beginPath();
          ctx.moveTo(x - 52 - i * 5, y + oy);
          ctx.quadraticCurveTo(x - 66 - i * 5, y + oy - 4, x - 79 - i * 5, y + oy);
          ctx.stroke();
        }
        ctx.restore();
      }
      // 晃过头的提醒：在勺斗两侧画出向外飞散的小弧线，配合底部提示“等它停稳”。
      if (session.swayOver > 0.35) {
        ctx.save();
        ctx.globalAlpha = clamp(session.swayOver / 7, 0.25, 0.9);
        ctx.strokeStyle = '#F4B53F';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        for (const side of [-1, 1]) {
          for (let i = 0; i < 2; i += 1) {
            const ox = x + side * (40 + i * 8);
            ctx.beginPath();
            ctx.moveTo(ox, y - 15 + i * 5);
            ctx.quadraticCurveTo(ox + side * 9, y - 3, ox + side * 2, y + 12 + i * 3);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // 手抖发作的波纹
    if (session.burstActive && !session.resolve) {
      ctx.save();
      ctx.strokeStyle = 'rgba(47,124,132,0.75)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (const side of [-1, 1]) {
        for (let i = 0; i < 2; i += 1) {
          const ox = x + side * (45 + i * 9);
          const wob = Math.sin(this.clock * 16 + i) * 4;
          ctx.beginPath();
          ctx.moveTo(ox, y - 22 + wob);
          ctx.quadraticCurveTo(ox + side * 7, y - 12, ox, y - 2 + wob);
          ctx.quadraticCurveTo(ox - side * 7, y + 8, ox, y + 18 + wob);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawSparks(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const sp of this.sparks) {
      const p = clamp01(sp.age / sp.life);
      ctx.save();
      ctx.globalAlpha = 1 - p * p;
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sp.rot);
      if (sp.shape === 0) {
        starPath(ctx, 0, 0, sp.size, sp.size * 0.44, 5);
        ctx.fillStyle = sp.color;
        ctx.fill();
      } else if (sp.shape === 1) {
        ellipse(ctx, 0, 0, sp.size, sp.size * 0.8);
        ctx.fillStyle = sp.color;
        ctx.fill();
      } else {
        rr(ctx, -sp.size, -sp.size * 0.42, sp.size * 2, sp.size * 0.84, 2);
        ctx.fillStyle = sp.color;
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawPopups(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const p of this.popups) {
      if (p.age < p.delay) continue;
      const age = p.age - p.delay;
      const t = clamp01(age / p.life);
      const appear = easeOutBack(clamp01(age / 0.16));
      const alpha = t > 0.68 ? 1 - (t - 0.68) / 0.32 : 1;
      ctx.save();
      ctx.globalAlpha = clamp01(alpha);
      ctx.translate(p.x, p.y - p.drift * easeOutCubic(t));
      ctx.scale(0.7 + 0.3 * appear, 0.7 + 0.3 * appear);
      drawOutlinedText(ctx, p.text, 0, 0, p.font, p.color, p.stroke, p.strokeWidth);
      ctx.restore();
    }
    ctx.restore();
  }
}
