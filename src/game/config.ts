import type {
  BurstWindow,
  DayDef,
  DishDef,
  DishId,
  Grade,
  OrderSpec,
  OrderVariant,
  SessionConfig,
  TremorMode,
} from './types';
import { mulberry32 } from './rng';

/** 逻辑舞台与关键物件的位置（单位：390×844 逻辑像素）。 */
export const STAGE = { width: 390, height: 844 } as const;

// v1.2：手机端的运输距离是第一版最明显的“太轻松”来源。把菜盆压到左下角、
// 把餐盘抬到右上角，让对角运输距离从约 187px 增加到约 249px（+33%）。
export const POT = { x: 92, y: 698, r: 86 } as const;
export const POT_CATCH_RADIUS = { mouse: 116, touch: 136 } as const;
/** 餐盘落点范围，椭圆越靠中心越稳。 */
export const PLATE = { x: 322, y: 602, rx: 64, ry: 46 } as const;
export const PLATE_VISUAL = { rx: 66, ry: 48 } as const;
export const GAUGE = { x: 22, y: 500, w: 346, h: 52 } as const;

/**
 * 分量黄金区的半宽比例。调高会让“完美分量”更宽容。
 * v1.1 手感校准：0.05 → 0.07。它和更慢的 fillRate 一起，把黄金区的时间窗口
 * 从最窄约 51ms 拉宽到约 118–260ms（见 feel.test.ts 的防回退约束）。
 */
export const GOLDEN_RATIO = 0.07;
export const MIN_GOLDEN_HALF = 3;

export const TREMOR_LEVELS: Record<
  TremorMode,
  { label: string; mult: number; note: string }
> = {
  easy: { label: '练习', mult: 0.7, note: '手稳一点，慢慢来。' },
  standard: { label: '标准', mult: 1, note: '原汁原味的手抖挑战。' },
  challenge: { label: '挑战', mult: 1.32, note: '给手艺人的硬核考验。' },
};

/**
 * v1.3.1 公平性规则：每日一勺统一按最高难度（挑战 ×1.32）计算，
 * 不读取玩家设置里的手抖强度；练习/标准/挑战只作用于主线五天。
 * 这样“今日榜 / 班级榜”上的分数才是在同一抖幅下比出来的。
 */
export const DAILY_TREMOR_MODE: TremorMode = 'challenge';

export function tremorModeFor(mode: SessionConfig['mode'], setting: TremorMode): TremorMode {
  return mode === 'daily' ? DAILY_TREMOR_MODE : setting;
}

export const DISHES: Record<DishId, DishDef> = {
  rice: {
    id: 'rice',
    name: '白米饭',
    shortName: '米饭',
    fillRate: 95,
    maxFactor: 1.68,
    slosh: 0.55,
    safeSpeed: 395,
    palette: {
      base: '#F1E1C4',
      light: '#FFF9EA',
      accent: '#E2C38F',
      dark: '#9D8057',
      particles: ['#FFF8E8', '#F5E7CC', '#EAD4AD', '#FFFFFF'],
    },
  },
  tomato: {
    id: 'tomato',
    name: '番茄炒蛋',
    shortName: '番茄炒蛋',
    fillRate: 88,
    maxFactor: 1.64,
    slosh: 0.9,
    safeSpeed: 335,
    palette: {
      base: '#F0653F',
      light: '#FFD166',
      accent: '#D8412B',
      dark: '#8C2D20',
      particles: ['#FFD166', '#F26B43', '#FFE3A0', '#CB3C28', '#FFDF7A'],
    },
  },
  mapo: {
    id: 'mapo',
    name: '麻婆豆腐',
    shortName: '麻婆豆腐',
    fillRate: 78,
    maxFactor: 1.64,
    slosh: 1.15,
    safeSpeed: 296,
    palette: {
      base: '#C54A29',
      light: '#FFE6C4',
      accent: '#8F2F1E',
      dark: '#5C1F1A',
      particles: ['#FFE6C4', '#C54A29', '#E88958', '#7FA552', '#F7C98B'],
    },
  },
};

export const DAYS: DayDef[] = [
  {
    id: 'mon',
    index: 0,
    weekday: '周一',
    title: '实习窗口',
    shortTitle: '实习窗口',
    blurb: '先稳住一勺白米饭。',
    tip: '第一位同学不着急，先找找手感。按住菜盆舀饭，拖到餐盘上方再松手。',
    students: 5,
    baseTremor: 6,
    patience: 12,
    acceptHalf: 17,
    dishes: ['rice'],
    targets: [100],
    variants: ['normal'],
    firstStudentNoLeave: true,
    accent: '#BE7918',
    badge: '第 1 天',
  },
  {
    id: 'tue',
    index: 1,
    weekday: '周二',
    title: '小炒窗口',
    shortTitle: '小炒窗口',
    blurb: '番茄炒蛋，汁水有点滑。',
    tip: '番茄炒蛋的汁水更容易洒。拖动的时候慢一点，稳稳地来。',
    students: 6,
    baseTremor: 8,
    patience: 11,
    acceptHalf: 16,
    dishes: ['tomato'],
    targets: [120],
    variants: ['normal'],
    accent: '#D4482F',
    badge: '第 2 天',
  },
  {
    id: 'wed',
    index: 2,
    weekday: '周三',
    title: '硬菜窗口',
    shortTitle: '硬菜窗口',
    blurb: '麻婆豆腐，又滑又烫。',
    tip: '麻婆豆腐最考验手稳。分量宁可少一点点，也别拖太快洒一路。',
    students: 7,
    baseTremor: 10,
    patience: 10,
    acceptHalf: 13,
    dishes: ['mapo'],
    targets: [100],
    variants: ['normal'],
    accent: '#B44628',
    badge: '第 3 天',
  },
  {
    id: 'thu',
    index: 3,
    weekday: '周四',
    title: '午高峰',
    shortTitle: '午高峰',
    blurb: '三个窗口轮着来，后面还排着队。',
    tip: '今天上人更快，三位同学想吃的不一样。看清订单，再舀对菜。',
    students: 8,
    baseTremor: 12,
    patience: 8.6,
    acceptHalf: 12,
    dishes: ['rice', 'tomato', 'mapo'],
    targets: [80, 120, 100, 120, 100, 80, 120, 100],
    variants: ['half', 'extra', 'normal', 'extra', 'normal', 'half', 'more', 'less'],
    accent: '#2A716E',
    badge: '第 4 天',
  },
  {
    id: 'fri',
    index: 4,
    weekday: '周五',
    title: '加餐日',
    shortTitle: '加餐日',
    blurb: '最后一天，手和心都要稳住。',
    tip: '加餐日订单有“多一点”“少一点”，手还会随机发起小脾气。深呼吸，稳住。',
    students: 9,
    baseTremor: 12,
    patience: 8,
    acceptHalf: 10,
    dishes: ['tomato', 'mapo', 'rice'],
    targets: [100, 120, 100, 80, 100, 120, 100, 100, 120],
    variants: ['normal', 'normal', 'more', 'normal', 'less', 'normal', 'more', 'less', 'normal'],
    bursts: true,
    accent: '#AD4128',
    badge: '第 5 天',
  },
];

export const VARIANT_LABEL: Record<OrderVariant, string> = {
  normal: '正常份',
  more: '多一点',
  less: '少一点',
  half: '半份',
  extra: '加量',
};

export function variantMultiplier(variant: OrderVariant): number {
  switch (variant) {
    case 'more':
      return 1.2;
    case 'less':
      return 0.8;
    case 'half':
      return 0.72;
    case 'extra':
      return 1.22;
    default:
      return 1;
  }
}

/** 把一个关卡的数组配置展开成每一位学生的具体订单。 */
export function buildOrders(day: DayDef, seed: number): OrderSpec[] {
  const rng = mulberry32(seed ^ 0xa53c9e17);
  const orders: OrderSpec[] = [];
  for (let i = 0; i < day.students; i += 1) {
    const dishId = day.dishes[i % day.dishes.length];
    const variant = day.variants?.[i % day.variants.length] ?? 'normal';
    // 周四的 target 已经是最终目标；周五的 target 是不含 more/less 的基础目标。
    const rawTarget = day.targets[i % day.targets.length];
    const target =
      day.id === 'fri'
        ? Math.round((rawTarget * variantMultiplier(variant)) / 5) * 5
        : rawTarget;
    const label = VARIANT_LABEL[variant];
    const speech =
      variant === 'more'
        ? `师傅，${DISHES[dishId].name}多一点！`
        : variant === 'less'
          ? `师傅，${DISHES[dishId].name}少一点～`
          : variant === 'half'
            ? `半份${DISHES[dishId].name}，谢谢！`
            : variant === 'extra'
              ? `${DISHES[dishId].name}，加量！`
              : `来份${DISHES[dishId].name}！`;
    orders.push({
      dishId,
      target,
      acceptHalf: day.acceptHalf,
      patience: day.patience,
      noLeave: Boolean(day.firstStudentNoLeave && i === 0),
      variant,
      label,
      speech,
      studentSeed: Math.floor(rng() * 0xffffffff),
    });
  }
  return orders;
}

export function buildBursts(enabled: boolean, seed: number, students: number, patience: number): BurstWindow[] {
  if (!enabled) return [];
  const rng = mulberry32(seed ^ 0xb57a11);
  const bursts: BurstWindow[] = [];
  // 预估一局时长，均匀撒入几次 0.55 秒的“手抖小脾气”。
  const roughDuration = students * (patience * 0.66 + 0.9);
  let cursor = 4.2 + rng() * 1.8;
  while (cursor < roughDuration - 3) {
    bursts.push({ start: cursor, duration: 0.55, strength: 1.65 + rng() * 0.15 });
    cursor += 4.4 + rng() * 2.6;
  }
  return bursts;
}

export function createCampaignConfig(day: DayDef, seed: number): SessionConfig {
  return {
    mode: 'campaign',
    seed,
    dayId: day.id,
    weekday: day.weekday,
    title: day.title,
    shortTitle: day.shortTitle,
    blurb: day.blurb,
    tip: day.tip,
    accent: day.accent,
    orders: buildOrders(day, seed),
    baseTremor: day.baseTremor,
    bursts: buildBursts(Boolean(day.bursts), seed, day.students, day.patience),
    tutorial: day.id === 'mon',
  };
}

export function createDailyConfig(dateKey: string, label: string, seed: number): SessionConfig {
  const rng = mulberry32(seed ^ 0xd4117);
  const dishes: DishId[] = ['rice', 'tomato', 'mapo'];
  const orderCount = 8;
  const orders: OrderSpec[] = [];
  for (let i = 0; i < orderCount; i += 1) {
    const dishId = dishes[i % 3];
    // 今天的订单由日期决定，但每天都会打乱基础份量，让“今日一勺”有新鲜感。
    const baseTargets = [100, 120, 100, 80];
    const raw = baseTargets[(i + Math.floor(rng() * 4)) % 4];
    const variantRoll = rng();
    let variant: OrderVariant =
      i === 0 ? 'normal' : variantRoll < 0.16 ? 'more' : variantRoll < 0.3 ? 'less' : 'normal';
    // 80g 的半份不再“少一点”：减量后只有 65g，会让黄金区的时间窗口短到 0.1 秒以内，
    // 对一个每日挑战来说太苛刻。80g 就是每日挑战的最小目标。
    if (raw === 80) variant = 'normal';
    const target = Math.round((raw * variantMultiplier(variant)) / 5) * 5;
    const label = VARIANT_LABEL[variant];
    const speech =
      variant === 'more'
        ? `师傅，${DISHES[dishId].name}多一点！`
        : variant === 'less'
          ? `师傅，${DISHES[dishId].name}少一点～`
          : `来份${DISHES[dishId].name}！`;
    orders.push({
      dishId,
      target,
      acceptHalf: 12,
      patience: 9.6,
      noLeave: false,
      variant,
      label,
      speech,
      studentSeed: Math.floor(rng() * 0xffffffff),
    });
  }
  return {
    mode: 'daily',
    seed,
    dayId: `daily-${dateKey}`,
    weekday: '今日一勺',
    title: label,
    shortTitle: '今日一勺',
    blurb: '同一天，同一锅，同样的手抖。',
    tip: '今日一勺固定挑战难度 ×1.32：同样的订单、同样的抖动。稳住，看看你能拿几分。',
    accent: '#2F7C78',
    orders,
    baseTremor: 10.5,
    bursts: buildBursts(true, seed, orderCount, 9.6).map((b) => ({ ...b, strength: Math.min(b.strength, 1.5) })),
    tutorial: false,
    dateLabel: label,
    dateKey,
  };
}

export const GRADE_RANK: Record<Grade, number> = { S: 4, A: 3, B: 2, C: 1 };

export const GRADE_COPY: Record<Grade, { title: string; note: string; color: string; bg: string }> = {
  S: { title: '稳得一批！', note: '这双手，食堂窗口抢着要。', color: '#B93A20', bg: '#FFE3B0' },
  A: { title: '有点东西！', note: '手虽抖，心很稳。', color: '#2F6B66', bg: '#DDEFE4' },
  B: { title: '渐入佳境', note: '再慢一点，就是你的主场。', color: '#8C5B16', bg: '#FFF0C9' },
  C: { title: '手抖，但心不抖', note: '食堂师傅都是练出来的，再来一勺。', color: '#6B5445', bg: '#F4E7D4' },
};

/** 给结算页和分享图用的“抖勺指数”评语。 */
export function tremorCopy(index: number): string {
  if (index >= 85) return '这双手有自己的想法';
  if (index >= 70) return '越紧张，越有节目效果';
  if (index >= 55) return '小抖怡情，大勺伤神';
  if (index >= 40) return '稳稳的幸福，偶尔晃一下';
  return '手稳得让勺子怀疑人生';
}
