export type DishId = 'rice' | 'tomato' | 'mapo';
export type Grade = 'S' | 'A' | 'B' | 'C';
export type TremorMode = 'easy' | 'standard' | 'challenge';
export type GameMode = 'campaign' | 'daily';

export interface DishPalette {
  /** 菜盆主色 */
  base: string;
  /** 高光 / 米粒 / 蛋块 */
  light: string;
  /** 配料 / 酱色 */
  accent: string;
  /** 暗部 / 描边 */
  dark: string;
  /** 飞溅粒子色 */
  particles: string[];
}

export interface DishDef {
  id: DishId;
  name: string;
  shortName: string;
  /** 每秒从盆里舀起的克数 */
  fillRate: number;
  /** 一勺最多能装到目标份量的多少倍 */
  maxFactor: number;
  /** 越滑的菜，拖太快洒得越多 */
  slosh: number;
  /** 超过这个移动速度就会掉汁（逻辑像素 / 秒） */
  safeSpeed: number;
  palette: DishPalette;
}

export interface DayDef {
  id: string;
  index: number;
  weekday: string;
  title: string;
  shortTitle: string;
  blurb: string;
  tip: string;
  /** 学生数 */
  students: number;
  /** 390×844 逻辑屏上的基础抖幅（px） */
  baseTremor: number;
  /** 每位学生的耐心（秒） */
  patience: number;
  /** 可接受的分量误差（±g） */
  acceptHalf: number;
  dishes: DishId[];
  /** 基础目标量；不足学生数时循环使用 */
  targets: number[];
  /** 订单变化，不足学生数时循环使用；不填视作 normal */
  variants?: OrderVariant[];
  /** 第一位同学不会走 */
  firstStudentNoLeave?: boolean;
  /** 周五随机手抖发作 */
  bursts?: boolean;
  /** 卡片 / 关卡主题色 */
  accent: string;
  /** 菜单里的标签 */
  badge: string;
}

export type OrderVariant = 'normal' | 'more' | 'less' | 'half' | 'extra';

export interface OrderSpec {
  dishId: DishId;
  target: number;
  acceptHalf: number;
  patience: number;
  noLeave: boolean;
  variant: OrderVariant;
  label: string;
  speech: string;
  studentSeed: number;
}

export interface BurstWindow {
  start: number;
  duration: number;
  strength: number;
}

export interface SessionConfig {
  mode: GameMode;
  /** 用来生成订单和抖动相位的随机种子 */
  seed: number;
  dayId: string;
  weekday: string;
  title: string;
  shortTitle: string;
  blurb: string;
  tip: string;
  accent: string;
  orders: OrderSpec[];
  baseTremor: number;
  bursts: BurstWindow[];
  tutorial: boolean;
  /** 今日一勺用的日期标签，例如 12月20日 */
  dateLabel?: string;
  dateKey?: string;
}

export interface ScoopEval {
  /** 分量得分 0–50 */
  portionPoints: number;
  /** 落点得分 0–30 */
  placementPoints: number;
  /** 速度得分 0–20 */
  speedPoints: number;
  /** 连击加成前的 100 分制得分 */
  base: number;
  comboBefore: number;
  comboAfter: number;
  multiplier: number;
  /** 计入总分（含连击倍率） */
  total: number;
  quality: 'perfect' | 'good' | 'ok' | 'poor';
}

export interface OrderResult {
  index: number;
  order: OrderSpec;
  served: boolean;
  walkout: boolean;
  /** 实际落进餐盘的克数；没出餐为 0 */
  servedWeight: number;
  /** 这一单里洒掉 / 浪费的克数 */
  wastedWeight: number;
  eval: ScoopEval | null;
  satisfied: boolean;
}

export interface TracePoint {
  x: number;
  y: number;
}

export interface Highlight {
  kind: 'golden' | 'disaster' | 'best';
  title: string;
  path: TracePoint[];
  note: string;
}

export interface RunResult {
  mode: GameMode;
  dayId: string;
  weekday: string;
  title: string;
  shortTitle: string;
  dateLabel?: string;
  score: number;
  grade: Grade;
  /** 不含连击加成的平均分，决定评级 */
  avgBase: number;
  avgError: number;
  maxCombo: number;
  satisfactionRate: number;
  /** 惜食分 0–100 */
  savingsScore: number;
  tremorIndex: number;
  totalOrders: number;
  servedCount: number;
  satisfiedCount: number;
  walkouts: number;
  perfectCount: number;
  durationSec: number;
  highlight: Highlight | null;
  orderResults: OrderResult[];
  createdAt: string;
}

export interface ResolveState {
  kind: 'served' | 'miss' | 'walkout';
  timer: number;
  delivered?: number;
  landingFactor?: number;
  landingX?: number;
  landingY?: number;
  dishId?: DishId;
  eval?: ScoopEval;
}

export interface SaveSettings {
  sound: boolean;
  tremor: TremorMode;
  reducedMotion: boolean;
}

export interface DayRecord {
  score: number;
  grade: Grade;
  bestCombo: number;
  updatedAt: string;
}

export interface DailyRecord {
  dateKey: string;
  score: number;
  grade: Grade;
  updatedAt: string;
}

export interface SaveData {
  version: 1;
  settings: SaveSettings;
  results: Record<string, DayRecord>;
  daily: DailyRecord | null;
  stats: {
    totalServed: number;
    totalShifts: number;
    graduated: boolean;
    bestGrade: Grade | null;
  };
}
