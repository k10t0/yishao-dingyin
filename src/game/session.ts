import {
  DAILY_TREMOR_MODE,
  DISHES,
  PLATE,
  POT,
  POT_CATCH_RADIUS,
  TREMOR_LEVELS,
} from './config';
import { clamp, clamp01, evaluateScoop, gradeFromAverage, isPerfectScoop, landingFactor, round1, satisfied, savingsScore, tremorIndex } from './scoring';
import { TremorModel, fatigueFactor, stressFactor } from './tremor';
import type {
  DishId,
  GameMode,
  Grade,
  Highlight,
  OrderResult,
  OrderSpec,
  ResolveState,
  RunResult,
  ScoopEval,
  SessionConfig,
  TracePoint,
  TremorMode,
} from './types';

/** 触屏时让勺尖略高于手指，既少遮挡又不改变瞄准直觉。 */
export const TOUCH_LIFT = 30;
/** 勺子跟随指针的弹簧速度（越大越跟手）。 */
export const SPOON_FOLLOW = 19;
/** 移动速度超过这个比例后开始滴漏的基础系数（克 / 秒）。 */
export const DRIP_RATE = 36;
export const SERVE_DELAY = 1.1;
export const WALKOUT_DELAY = 1.08;
export const MISS_DELAY = 0.56;
/** 落点系数低于此值视作“全洒了”，这一勺不供应，需要重舀。 */
export const MISS_THRESHOLD = 0.3;

// ---------------------------------------------------------------------------
// v1.2 端稳物理：汤汁 / 菜的惯性晃动
//
// 只加长拖动距离仍然可以“慢慢直线拖过去”；真正让运输段有技巧的是起停的惯性：
// 猛地起步、在盘子上方急停、或手指乱甩，勺里的菜会晚半拍才跟上，晃到超过
// 界限就滴漏；松手时还在晃，落点会顺着晃动的方向偏出去。平稳加减速、在盘心
// 停一停再松手，是这一版想教的“端稳”。
// ---------------------------------------------------------------------------
export const SWAY_STIFFNESS = 220; // 约 2.4Hz 的阻尼弹簧
export const SWAY_DAMPING = 5.5;
export const SWAY_GAIN = 1.2; // 加速度 → 晃动幅度
export const SWAY_LANDING = 2.0; // 松手时晃动对落点的放大系数
export const SWAY_SPILL_GAIN = 5.0; // 超过该勺晃动上限后的滴漏强度

export type GameEvent =
  | { type: 'begin' }
  | { type: 'scoop-start'; orderIndex: number }
  | { type: 'scoop-tick'; weight: number }
  | { type: 'carry-start' }
  | { type: 'drip'; x: number; y: number; dishId: DishId; amount: number }
  | {
      type: 'release';
      x: number;
      y: number;
      landingX: number;
      landingY: number;
      landingFactor: number;
      weight: number;
      dishId: DishId;
      speed: number;
    }
  | {
      type: 'served';
      eval: ScoopEval;
      order: OrderSpec;
      orderIndex: number;
      delivered: number;
      landingFactor: number;
      landingX: number;
      landingY: number;
      perfect: boolean;
      combo: number;
      dishId: DishId;
      score: number;
      totalStudents: number;
    }
  | {
      type: 'miss';
      weight: number;
      landingFactor: number;
      landingX: number;
      landingY: number;
      dishId: DishId;
      orderIndex: number;
    }
  | {
      type: 'walkout';
      order: OrderSpec;
      orderIndex: number;
      servedCount: number;
      totalStudents: number;
    }
  | { type: 'next'; orderIndex: number; order: OrderSpec; totalStudents: number }
  | { type: 'cancel' }
  | { type: 'burst'; strength: number }
  | { type: 'finished'; result: RunResult };

export type SessionListener = (event: GameEvent) => void;

export interface SessionOptions {
  tremorMode?: TremorMode;
  onEvent?: SessionListener;
  now?: () => Date;
}

interface HighlightCandidate extends Highlight {
  priority: number;
}

/**
 * 一局游戏的全部逻辑。它不碰 DOM、不碰 Canvas，方便单元测试和确定性回放。
 */
export class GameSession {
  readonly config: SessionConfig;
  readonly tremor: TremorModel;
  readonly tremorMode: TremorMode;
  phase: 'briefing' | 'playing' | 'finished' = 'briefing';
  time = 0;
  currentIndex = 0;
  patienceLeft = 0;
  resolve: ResolveState | null = null;
  score = 0;
  combo = 0;
  maxCombo = 0;
  weight = 0;
  scoopedTotal = 0;
  wastedTotal = 0;
  orderWasted = 0;
  orderResults: OrderResult[] = [];
  scoreEvents: { total: number; x: number; y: number }[] = [];
  result: RunResult | null = null;
  /** 当前这一勺的路径采样，用于“名场面”分享。 */
  trace: TracePoint[] = [];
  highlight: Highlight | null = null;
  isScooping = false;
  isCarrying = false;
  isDripping = false;
  pointerType: 'mouse' | 'touch' | 'pen' = 'mouse';
  pointerDown = false;
  pointerId: number | null = null;
  pointerX: number = POT.x;
  pointerY: number = POT.y;
  pointerSpeed = 0;
  spoon: { x: number; y: number; vx: number; vy: number; speed: number; ax: number; ay: number } = {
    x: POT.x,
    y: POT.y,
    vx: 0,
    vy: 0,
    speed: 0,
    ax: 0,
    ay: 0,
  };
  /** 勺里菜相对勺柄的晃动位移（逻辑像素），以及它的速度。 */
  swayX = 0;
  swayY = 0;
  swayVx = 0;
  swayVy = 0;
  swayMag = 0;
  tremorAmp = 0;
  burstFactor = 1;
  burstActive = false;
  holdSeconds = 0;

  private listener?: SessionListener;
  private now: () => Date;
  private tickTimer = 0;
  private traceTimer = 0;
  private dripTimer = 0;
  private dripAccum = 0;
  private baseSum = 0;
  private servedCount = 0;
  private satisfiedCount = 0;
  private walkoutCount = 0;
  private perfectCount = 0;
  private errorSum = 0;
  private tremorAmpSum = 0;
  private tremorTime = 0;
  private lastBurstShown = -1;
  private candidates: HighlightCandidate[] = [];
  private lastPointerX: number = POT.x;
  private lastPointerY: number = POT.y;
  private prevSpoonVx = 0;
  private prevSpoonVy = 0;

  constructor(config: SessionConfig, options: SessionOptions = {}) {
    this.config = config;
    // 每日一勺统一最高难度：即使调用方传了练习/标准，也强制挑战 ×1.32。
    this.tremorMode = config.mode === 'daily' ? DAILY_TREMOR_MODE : (options.tremorMode ?? 'standard');
    this.tremor = new TremorModel(config.seed, config.baseTremor, TREMOR_LEVELS[this.tremorMode].mult);
    this.listener = options.onEvent;
    this.now = options.now ?? (() => new Date());
    this.patienceLeft = config.orders[0]?.patience ?? 0;
  }

  onEvent(listener: SessionListener | undefined): void {
    this.listener = listener;
  }

  private emit(event: GameEvent): void {
    this.listener?.(event);
  }

  get order(): OrderSpec | null {
    return this.orders[this.currentIndex] ?? null;
  }

  get orders(): OrderSpec[] {
    return this.config.orders;
  }

  /** 当前应显示的勺子位置：指针 + 抖动，触屏则上移 30px。 */
  get targetX(): number {
    return this.pointerX;
  }

  get spoonTargetY(): number {
    return this.pointerY - (this.pointerType === 'touch' ? TOUCH_LIFT : 0);
  }

  get patienceRatio(): number {
    const o = this.order;
    if (!o) return 0;
    return clamp01(this.patienceLeft / Math.max(0.01, o.patience));
  }

  get currentDish() {
    const o = this.order;
    return DISHES[o?.dishId ?? this.config.orders[0]?.dishId ?? 'rice'];
  }

  /** 当前这盘菜允许的晃动上限：米饭最宽容，麻婆豆腐最敏感。 */
  get swayLimit(): number {
    const slosh = this.currentDish.slosh;
    return 10.5 - clamp((slosh - 0.55) / 0.6, 0, 1) * 2.0;
  }

  /** 晃过头的像素数；0 表示还端得稳。 */
  get swayOver(): number {
    return Math.max(0, this.swayMag - this.swayLimit);
  }

  get totalStudents(): number {
    return this.orders.length;
  }

  get currentMood(): 'waiting' | 'worried' | 'happy' | 'sad' {
    const r = this.resolve;
    if (r?.kind === 'served') return 'happy';
    if (r?.kind === 'walkout') return 'sad';
    if (this.phase === 'finished') return 'happy';
    if (this.order && !this.order.noLeave && this.patienceRatio < 0.34) return 'worried';
    return 'waiting';
  }

  get currentResolved(): boolean {
    return this.resolve?.kind === 'served' || this.resolve?.kind === 'walkout';
  }

  get burstRemaining(): number {
    return this.burstFactor > 1.05 ? 1 : 0;
  }

  beginPlay(): void {
    if (this.phase !== 'briefing') return;
    this.phase = 'playing';
    this.patienceLeft = this.order?.patience ?? 0;
    this.emit({ type: 'begin' });
  }

  pointerDownAt(x: number, y: number, type: 'mouse' | 'touch' | 'pen' = 'mouse', id = 1): void {
    if (this.phase !== 'playing' || this.resolve) return;
    if (this.pointerDown) return;
    this.pointerId = id;
    this.pointerType = type;
    this.pointerX = x;
    this.pointerY = y;
    this.lastPointerX = x;
    this.lastPointerY = y;
    this.pointerSpeed = 0;
    this.pointerDown = true;
    this.holdSeconds = 0;
    this.resetSway();
    this.trace = [];
    this.traceTimer = 0;
    this.isDripping = false;
  }

  pointerMoveTo(x: number, y: number, id?: number): void {
    if (this.pointerDown && id !== undefined && this.pointerId !== null && id !== this.pointerId) return;
    if (this.pointerType === 'touch' && !this.pointerDown) return;
    this.pointerX = clamp(x, 0, 390);
    this.pointerY = clamp(y, 0, 844);
  }

  pointerUp(id?: number): void {
    if (!this.pointerDown) return;
    if (id !== undefined && this.pointerId !== null && id !== this.pointerId) return;
    if (this.phase !== 'playing' || this.resolve) {
      this.resetPointerState();
      return;
    }
    this.pointerDown = false;
    this.pointerId = null;
    if (this.weight <= 0.25) {
      this.resetScoopFlags();
      this.resetSway();
      return;
    }
    if (this.isPointerOverPot()) {
      // 放回盆里：原封不动，不扣分也不计入浪费。
      this.scoopedTotal = Math.max(0, this.scoopedTotal - this.weight);
      this.weight = 0;
      this.resetScoopFlags();
      this.resetSway();
      this.trace = [];
      this.emit({ type: 'cancel' });
      return;
    }
    this.dropScoop();
  }

  /** 指针被系统打断（比如来电、滑动切出）。宽容处理：不扣分，不供应。 */
  pointerCancel(id?: number): void {
    if (!this.pointerDown) return;
    if (id !== undefined && this.pointerId !== null && id !== this.pointerId) return;
    this.cancelHold();
  }

  /** 暂停时调用：把正在端着的这一勺放回盆里，不扣分。 */
  cancelHold(): void {
    if (this.weight > 0) {
      this.scoopedTotal = Math.max(0, this.scoopedTotal - this.weight);
    }
    this.weight = 0;
    this.resetScoopFlags();
    this.resetSway();
    this.trace = [];
    this.resetPointerState();
    if (this.phase === 'playing') this.emit({ type: 'cancel' });
  }

  private resetPointerState(): void {
    this.pointerDown = false;
    this.pointerId = null;
    this.holdSeconds = 0;
    this.isDripping = false;
    this.pointerSpeed = 0;
    this.resetSway();
  }

  private resetScoopFlags(): void {
    this.isScooping = false;
    this.isCarrying = false;
    this.isDripping = false;
    this.tickTimer = 0;
    this.traceTimer = 0;
  }

  /** 把勺里那点“还在晃的菜”清空；换下一勺或把菜放回盆里时调用。 */
  private resetSway(): void {
    this.swayX = 0;
    this.swayY = 0;
    this.swayVx = 0;
    this.swayVy = 0;
    this.swayMag = 0;
    this.spoon.ax = 0;
    this.spoon.ay = 0;
    this.prevSpoonVx = this.spoon.vx;
    this.prevSpoonVy = this.spoon.vy;
  }

  /** 用指针原始位置判断是否在菜盆的“可舀区”。触屏手指略靠下，所以判定区更大。 */
  isPointerOverPot(): boolean {
    const radius = this.pointerType === 'touch' ? POT_CATCH_RADIUS.touch : POT_CATCH_RADIUS.mouse;
    return Math.hypot(this.pointerX - POT.x, this.pointerY - POT.y) <= radius;
  }

  /** 每帧推进。dt 由固定步长循环传入（秒）。 */
  update(dt: number): void {
    if (this.phase !== 'playing') return;
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;

    if (this.resolve) {
      this.updateSpoon(dt, true);
      this.updateSway(dt, false);
      this.resolve.timer -= dt;
      if (this.resolve.timer <= 0) {
        if (this.resolve.kind === 'miss') {
          this.resolve = null;
          // 失败的一勺已经洒完了，下一勺从空勺开始。
          this.weight = 0;
        } else {
          this.advanceOrder();
        }
      }
      return;
    }

    const order = this.order;
    if (!order) {
      this.finish();
      return;
    }

    // 1) 学生耐心
    if (!order.noLeave) {
      this.patienceLeft = Math.max(0, this.patienceLeft - dt);
      if (this.patienceLeft <= 0) {
        this.handleWalkout(order);
        this.updateSpoon(dt, false);
        this.updateSway(dt, false);
        return;
      }
    }

    // 2) 勺子与抖动
    this.updateSpoon(dt, false);

    // 3) 舀取、运输、滴漏
    const dish = DISHES[order.dishId];
    if (this.pointerDown) {
      this.holdSeconds += dt;
      const pointerVx = (this.pointerX - this.lastPointerX) / dt;
      const pointerVy = (this.pointerY - this.lastPointerY) / dt;
      const rawPointerSpeed = Math.hypot(pointerVx, pointerVy);
      // 指针事件可能比屏幕刷新稀疏（触屏、合成事件都会这样）。用“最近移动速度”
      // 加一条温和的衰减曲线，避免在两帧事件之间误以为手停住了。
      const pointerDecay = Math.exp(-dt / 0.135);
      this.pointerSpeed = Math.max(rawPointerSpeed, this.pointerSpeed * pointerDecay);
      this.lastPointerX = this.pointerX;
      this.lastPointerY = this.pointerY;
      const overPot = this.isPointerOverPot();
      // 手停稳的时候才会继续往勺里装；一旦开始拖动，就停止加量。
      // 这样“分量差不多就拖走”不会因为滑出锅边而多出一大勺。
      const gathering = overPot && this.pointerSpeed < 96;
      if (gathering) {
        if (!this.isScooping) {
          this.isScooping = true;
          this.emit({ type: 'scoop-start', orderIndex: this.currentIndex });
        }
        this.isCarrying = false;
        this.isDripping = false;
        this.dripTimer = 0;
        const maxWeight = order.target * dish.maxFactor;
        if (this.weight < maxWeight) {
          const add = Math.min(dish.fillRate * dt, maxWeight - this.weight);
          this.weight += add;
          this.scoopedTotal += add;
          this.tickTimer += dt;
          if (this.tickTimer >= 0.085) {
            this.tickTimer = 0;
            this.emit({ type: 'scoop-tick', weight: this.weight });
          }
        }
      } else {
        if (this.isScooping) {
          this.isScooping = false;
          this.tickTimer = 0;
        }
        if (this.weight > 0.5) {
          if (!this.isCarrying) {
            this.isCarrying = true;
            this.emit({ type: 'carry-start' });
          }
          // 两种“洒”叠加：拖太快（相对安全速度）与晃太狠（惯性超过这盘菜的容忍度）。
          const excess = Math.max(0, (this.spoon.speed - dish.safeSpeed) / dish.safeSpeed);
          const speedLoss = excess > 0.015 ? excess * dish.slosh * DRIP_RATE * dt : 0;
          const swayOver = this.swayOver;
          const swayLoss =
            swayOver > 0.05
              ? swayOver * (0.55 + dish.slosh * 0.85) * SWAY_SPILL_GAIN * dt
              : 0;
          const loss = Math.min(this.weight, speedLoss + swayLoss);
          if (loss > 0.0001) {
            this.weight -= loss;
            this.wastedTotal += loss;
            this.orderWasted += loss;
            this.dripAccum += loss;
            this.isDripping = true;
            this.dripTimer += dt;
            if (this.dripAccum >= 1.1 || this.dripTimer >= 0.085) {
              const amount = this.dripAccum;
              this.dripAccum = 0;
              this.dripTimer = 0;
              this.emit({
                type: 'drip',
                x: this.spoon.x,
                y: this.spoon.y,
                dishId: order.dishId,
                amount,
              });
            }
          } else {
            this.isDripping = false;
            this.dripTimer = 0;
          }
        } else {
          this.isCarrying = false;
          this.isDripping = false;
        }
      }

      // 4) 记录“名场面”轨迹
      this.traceTimer += dt;
      if (this.traceTimer >= 0.045) {
        this.traceTimer = 0;
        this.trace.push({ x: round1(this.spoon.x), y: round1(this.spoon.y) });
        if (this.trace.length > 180) this.trace.shift();
      }
    } else if (this.isScooping || this.isCarrying) {
      this.resetScoopFlags();
    }

    // 5) 端稳的惯性：只有真正把菜端在空中（离开盆、还没松手）时才晃动。
    this.updateSway(dt, this.pointerDown && this.weight > 0.5 && !this.isScooping);
  }

  private updateSpoon(dt: number, resolving: boolean): void {
    const order = this.order;
    let noLeave = false;
    let ratio = 1;
    if (order && !resolving) {
      noLeave = order.noLeave;
      ratio = this.patienceRatio;
    }
    const fatigue = fatigueFactor(this.pointerDown ? this.holdSeconds : 0);
    const stress = resolving ? 1 : order ? stressFactor(ratio, noLeave) : 1;
    const burst = this.burstFactorAt(this.time, true);
    const fatigueSafe = resolving || this.pointerDown ? fatigue : 1;
    const sample = this.tremor.sample(this.time, {
      fatigue: fatigueSafe,
      stress,
      burst: burst.factor,
    });
    this.tremorAmp = sample.amp;
    this.burstFactor = burst.factor;
    this.burstActive = burst.factor > 1.08;
    this.tremorAmpSum += sample.amp * dt;
    this.tremorTime += dt;

    const tx = this.pointerX + sample.x;
    const ty = this.pointerY - (this.pointerType === 'touch' ? TOUCH_LIFT : 0) + sample.y;
    const follow = 1 - Math.exp(-SPOON_FOLLOW * dt);
    const prevX = this.spoon.x;
    const prevY = this.spoon.y;
    this.spoon.x += (tx - this.spoon.x) * follow;
    this.spoon.y += (ty - this.spoon.y) * follow;
    const rawVx = (this.spoon.x - prevX) / dt;
    const rawVy = (this.spoon.y - prevY) / dt;
    const velocityBlend = 1 - Math.exp(-14 * dt);
    this.spoon.vx += (rawVx - this.spoon.vx) * velocityBlend;
    this.spoon.vy += (rawVy - this.spoon.vy) * velocityBlend;
    this.spoon.speed = Math.hypot(this.spoon.vx, this.spoon.vy);
    const rawAx = (this.spoon.vx - this.prevSpoonVx) / dt;
    const rawAy = (this.spoon.vy - this.prevSpoonVy) / dt;
    this.prevSpoonVx = this.spoon.vx;
    this.prevSpoonVy = this.spoon.vy;
    const accelBlend = 1 - Math.exp(-18 * dt);
    this.spoon.ax += (rawAx - this.spoon.ax) * accelBlend;
    this.spoon.ay += (rawAy - this.spoon.ay) * accelBlend;
  }

  /**
   * 阻尼弹簧：勺里那团菜的位移被勺子的加速度甩向反方向。
   * 有菜时由惯性驱动；空勺/结算时快速回中。
   */
  private updateSway(dt: number, carrying: boolean): void {
    if (carrying) {
      this.swayVx +=
        (-SWAY_STIFFNESS * this.swayX - SWAY_DAMPING * this.swayVx - SWAY_GAIN * this.spoon.ax) * dt;
      this.swayVy +=
        (-SWAY_STIFFNESS * this.swayY - SWAY_DAMPING * this.swayVy - SWAY_GAIN * this.spoon.ay) * dt;
    } else {
      // 空勺没有东西可晃，快速回中，避免下一勺带着残余晃动开始。
      const relaxK = SWAY_STIFFNESS * 1.5;
      const relaxD = SWAY_DAMPING * 2.6;
      this.swayVx += (-relaxK * this.swayX - relaxD * this.swayVx) * dt;
      this.swayVy += (-relaxK * this.swayY - relaxD * this.swayVy) * dt;
    }
    this.swayX += this.swayVx * dt;
    this.swayY += this.swayVy * dt;
    const limit = 32;
    if (Math.abs(this.swayX) > limit) {
      this.swayX = Math.sign(this.swayX) * limit;
      this.swayVx *= 0.35;
    }
    if (Math.abs(this.swayY) > limit) {
      this.swayY = Math.sign(this.swayY) * limit;
      this.swayVy *= 0.35;
    }
    this.swayMag = Math.hypot(this.swayX, this.swayY * 1.25);
  }

  private burstFactorAt(time: number, allowEmit = false): { factor: number; index: number } {
    for (let i = 0; i < this.config.bursts.length; i += 1) {
      const b = this.config.bursts[i];
      if (time >= b.start && time <= b.start + b.duration) {
        const p = (time - b.start) / b.duration;
        const factor = 1 + (b.strength - 1) * Math.sin(Math.PI * p);
        if (allowEmit && this.lastBurstShown !== i) {
          this.lastBurstShown = i;
          this.emit({ type: 'burst', strength: b.strength });
        }
        return { factor, index: i };
      }
    }
    return { factor: 1, index: -1 };
  }

  private dropScoop(): void {
    const order = this.order;
    if (!order) return;
    const dish = DISHES[order.dishId];
    const weight = this.weight;
    // 松手时还没停稳的晃动会把落点带偏：急停后在盘子上方多等半拍，是对“端稳”的奖励。
    const landingX =
      this.spoon.x + clamp(this.spoon.vx * 0.055, -46, 46) + clamp(this.swayX * SWAY_LANDING, -48, 48);
    const landingY =
      this.spoon.y +
      clamp(this.spoon.vy * 0.04, -28, 28) +
      clamp(this.swayY * SWAY_LANDING * 0.85, -38, 38);
    const landing = landingFactor({ x: landingX, y: landingY });
    const speed = this.spoon.speed;
    this.resetSway();
    this.emit({
      type: 'release',
      x: this.spoon.x,
      y: this.spoon.y,
      landingX,
      landingY,
      landingFactor: landing,
      weight,
      dishId: order.dishId,
      speed,
    });
    this.weight = 0;
    this.resetScoopFlags();

    const trace = this.trace.slice();
    this.trace = [];

    if (landing < MISS_THRESHOLD) {
      this.wastedTotal += weight;
      this.orderWasted += weight;
      this.combo = 0;
      this.resolve = { kind: 'miss', timer: MISS_DELAY };
      this.registerCandidate('disaster', trace, weight, landing, 0, order);
      this.emit({
        type: 'miss',
        weight,
        landingFactor: landing,
        landingX,
        landingY,
        dishId: order.dishId,
        orderIndex: this.currentIndex,
      });
      return;
    }

    const delivered = weight * landing;
    const dropWaste = weight - delivered;
    this.wastedTotal += dropWaste;
    this.orderWasted += dropWaste;
    const patienceRatio = order.noLeave ? 1 : this.patienceRatio;
    const evalResult = evaluateScoop({
      servedWeight: delivered,
      target: order.target,
      acceptHalf: order.acceptHalf,
      landing,
      patienceRatio,
      comboBefore: this.combo,
    });
    this.combo = evalResult.comboAfter;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.baseSum += evalResult.base;
    this.servedCount += 1;
    this.errorSum += Math.abs(delivered - order.target);
    this.score += evalResult.total;
    const perfect = isPerfectScoop(delivered, order.target, landing, order.acceptHalf);
    if (perfect) this.perfectCount += 1;
    const isSat = satisfied(evalResult);
    if (isSat) this.satisfiedCount += 1;

    this.orderResults.push({
      index: this.currentIndex,
      order,
      served: true,
      walkout: false,
      servedWeight: round1(delivered),
      wastedWeight: round1(this.orderWasted),
      eval: evalResult,
      satisfied: isSat,
    });
    this.orderWasted = 0;
    this.resolve = {
      kind: 'served',
      timer: SERVE_DELAY,
      delivered,
      landingFactor: landing,
      landingX,
      landingY,
      dishId: order.dishId,
      eval: evalResult,
    };
    this.scoreEvents.push({ total: evalResult.total, x: landingX, y: landingY });
    this.registerCandidate(
      perfect ? 'golden' : 'best',
      trace,
      weight,
      landing,
      evalResult.total,
      order,
      delivered,
    );
    this.emit({
      type: 'served',
      eval: evalResult,
      order,
      orderIndex: this.currentIndex,
      delivered,
      landingFactor: landing,
      landingX,
      landingY,
      perfect,
      combo: this.combo,
      dishId: order.dishId,
      score: this.score,
      totalStudents: this.totalStudents,
    });
  }

  private registerCandidate(
    kind: Highlight['kind'],
    trace: TracePoint[],
    weight: number,
    landing: number,
    total: number,
    order: OrderSpec,
    delivered = 0,
  ): void {
    if (trace.length < 2) return;
    let candidate: HighlightCandidate | null = null;
    if (kind === 'disaster') {
      candidate = {
        kind: 'disaster',
        title: '本局名场面',
        note: '这一勺，大部分都去见了地板',
        path: trace,
        priority: 100 + (1 - landing) * 40 + weight * 0.05,
      };
    } else if (kind === 'golden') {
      candidate = {
        kind: 'golden',
        title: '黄金一勺',
        note: `分量刚刚好，${Math.round(delivered)}g 稳稳落进餐盘`,
        path: trace,
        priority: 40 + total * 0.02,
      };
    } else if (landing >= 0.55) {
      candidate = {
        kind: 'best',
        title: '本局最稳一勺',
        note: '差一点点就完美，手感已经在了',
        path: trace,
        priority: 10 + total * 0.02,
      };
    }
    if (candidate) this.candidates.push(candidate);
  }

  private handleWalkout(order: OrderSpec): void {
    const weight = this.weight;
    if (weight > 0) {
      this.wastedTotal += weight;
      this.orderWasted += weight;
    }
    this.weight = 0;
    this.combo = 0;
    this.walkoutCount += 1;
    this.resetScoopFlags();
    this.resetPointerState();
    this.trace = [];
    this.orderResults.push({
      index: this.currentIndex,
      order,
      served: false,
      walkout: true,
      servedWeight: 0,
      wastedWeight: round1(this.orderWasted),
      eval: null,
      satisfied: false,
    });
    this.orderWasted = 0;
    this.resolve = { kind: 'walkout', timer: WALKOUT_DELAY, dishId: order.dishId };
    this.emit({
      type: 'walkout',
      order,
      orderIndex: this.currentIndex,
      servedCount: this.servedCount,
      totalStudents: this.totalStudents,
    });
  }

  private advanceOrder(): void {
    this.resolve = null;
    this.currentIndex += 1;
    this.weight = 0;
    this.resetScoopFlags();
    this.resetPointerState();
    this.trace = [];
    if (this.currentIndex >= this.orders.length) {
      this.finish();
      return;
    }
    const order = this.orders[this.currentIndex];
    this.patienceLeft = order.patience;
    this.emit({
      type: 'next',
      orderIndex: this.currentIndex,
      order,
      totalStudents: this.totalStudents,
    });
  }

  private finish(): void {
    if (this.phase === 'finished') return;
    const totalOrders = this.orders.length;
    const avgBase = totalOrders > 0 ? this.baseSum / totalOrders : 0;
    const grade: Grade = gradeFromAverage(avgBase);
    const avgTremorAmp = this.tremorTime > 0 ? this.tremorAmpSum / this.tremorTime : 0;
    const highlight = this.pickHighlight();
    this.highlight = highlight;
    this.result = {
      mode: this.config.mode,
      dayId: this.config.dayId,
      weekday: this.config.weekday,
      title: this.config.title,
      shortTitle: this.config.shortTitle,
      dateLabel: this.config.dateLabel,
      score: this.score,
      grade,
      avgBase: round1(avgBase),
      avgError: this.servedCount > 0 ? round1(this.errorSum / this.servedCount) : 0,
      maxCombo: this.maxCombo,
      satisfactionRate:
        totalOrders > 0 ? Math.round((this.satisfiedCount / totalOrders) * 100) : 0,
      savingsScore: savingsScore(this.wastedTotal, this.scoopedTotal),
      tremorIndex: tremorIndex(avgTremorAmp),
      totalOrders,
      servedCount: this.servedCount,
      satisfiedCount: this.satisfiedCount,
      walkouts: this.walkoutCount,
      perfectCount: this.perfectCount,
      durationSec: round1(this.time),
      highlight,
      orderResults: this.orderResults.slice(),
      createdAt: this.now().toISOString(),
    };
    this.phase = 'finished';
    this.resolve = null;
    this.emit({ type: 'finished', result: this.result });
  }

  private pickHighlight(): Highlight | null {
    if (this.candidates.length === 0) return null;
    const cands = [...this.candidates];
    // 黄金一勺是奖励；只有洒得比较惨的时候才让“名场面”抢镜。
    const disasters = cands.filter((c) => c.kind === 'disaster');
    const goldens = cands.filter((c) => c.kind === 'golden');
    const bests = cands.filter((c) => c.kind === 'best');
    if (goldens.length > 0 && disasters.length === 0) {
      goldens.sort((a, b) => b.priority - a.priority);
      return stripCandidate(goldens[0]);
    }
    if (disasters.length > 0 && goldens.length === 0) {
      disasters.sort((a, b) => b.priority - a.priority);
      return stripCandidate(disasters[0]);
    }
    if (disasters.length > 0 && goldens.length > 0) {
      // 有完美也有翻车：让最有节目效果的那个上头条。
      const d = disasters.sort((a, b) => b.priority - a.priority)[0];
      if (d.priority >= 118) return stripCandidate(d);
      goldens.sort((a, b) => b.priority - a.priority);
      return stripCandidate(goldens[0]);
    }
    if (bests.length > 0) {
      bests.sort((a, b) => b.priority - a.priority);
      return stripCandidate(bests[0]);
    }
    return stripCandidate(cands[0]);
  }
}

function stripCandidate(c: HighlightCandidate): Highlight {
  return { kind: c.kind, title: c.title, note: c.note, path: c.path.map((p) => ({ ...p })) };
}

export function modeFromLabel(mode: GameMode): string {
  return mode === 'daily' ? '今日一勺' : '主线';
}

export type { ScoopEval };
