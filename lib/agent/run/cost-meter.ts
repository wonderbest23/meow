/*
 * 비용 계량기와 차단기 — 진짜 AI 두뇌(claude-brain.ts)가 부를 때마다 쓴 돈을 세고, 상한을 넘기 직전에 스스로 멈춘다.
 *   · 한 번 부를 때: 응답의 usage(입력 · 출력 · 캐시 쓰기 · 캐시 읽기 토큰) × 모델 단가 = 달러
 *   · 부르기 전: '다음 한 번이 가장 비싸게 나올 때'를 더해도 상한 안인지 본다(check). 넘으면 부르지 않는다
 *   · 장부(Ledger): 실행 횟수와 누적 달러. 프로세스가 여러 번 떠도 합산되게 저장소(LedgerStore)에 부를 때마다 적는다
 *   · 상한은 두 겹: 서버 전체(totalUsd · maxRuns)와 손님 한 명(ownerUsd · ownerRuns — 장부 줄의 owner 로 센다).
 *     손님 A 가 자기 상한을 다 써도 손님 B 는 시작된다. 서버 전체 상한에 닿으면 모두 멈춘다. 멈춘 까닭의 겹은 stopScope 로 읽는다
 * 이 파일은 node · 네트워크를 쓰지 않는다 — 파일 장부는 scripts/agent-runner/claude-client.ts, 시험은 메모리 장부.
 */
import { MODEL_PRICES as PRICE_ROWS } from "../../llm/cost";


/** 백만 토큰당 달러 */
export type ModelPrice = { input: number; output: number; cacheWrite5m: number; cacheWrite1h: number; cacheRead: number };

/**
 * 모델 단가표 — 요금은 lib/llm/cost.ts 한 곳에서 읽는다(두 표를 따로 두었더니 Sonnet 5.5 캐시 읽기 값이 서로 달랐다, 2026-12-26). 1시간 캐시 쓰기는 입력 요금의 두 배.
 * 표에 없는 모델은 돌리지 않는다(값을 모르면 셀 수 없다).
 */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = Object.fromEntries(PRICE_ROWS.map(({ prefix, price }) => [prefix, { input: price.input, output: price.output, cacheWrite5m: price.cacheWrite, cacheWrite1h: price.input * 2, cacheRead: price.cacheRead }]));

/** 응답 usage 가운데 돈 계산에 쓰는 것 — SDK 의 Usage 와 같은 이름 */
export type UsageLike = {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
};

export function priceOf(model: string): ModelPrice {
  const price = MODEL_PRICES[model];
  if (!price) throw new Error(`단가표에 없는 모델이에요: ${model}`);
  return price;
}

/** 한 번 부른 값(달러) */
export function costOf(model: string, usage: UsageLike): number {
  const price = priceOf(model);
  const written = usage.cache_creation_input_tokens ?? 0;
  // 캐시 쓰기는 보관 시간별로 값이 다르다. 나눠 주지 않으면 5분짜리로 본다
  const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const fiveMin = usage.cache_creation ? (usage.cache_creation.ephemeral_5m_input_tokens ?? 0) : written;
  const rest = Math.max(written - hour - fiveMin, 0);
  return (usage.input_tokens * price.input + usage.output_tokens * price.output + (fiveMin + rest) * price.cacheWrite5m + hour * price.cacheWrite1h + (usage.cache_read_input_tokens ?? 0) * price.cacheRead) / 1_000_000;
}

export type LedgerRun = {
  id: string; label: string; model: string; startedAt: number; endedAt: number | null;
  /** 손님 가명(작업 서버) — 손님별 상한을 센다. 예전 줄 · 스크립트 실행에는 없다(서버 전체에만 센다) */
  owner?: string;
  calls: number; inputTokens: number; outputTokens: number; cacheWriteTokens: number; cacheReadTokens: number; usd: number;
  /** 차단기가 멈춘 까닭(멈췄을 때만) */
  stopped: string | null;
};
export type Ledger = { version: 1; totalUsd: number; runs: LedgerRun[] };
/** 장부를 두는 곳 — 파일(스크립트) · 메모리(시험) */
export interface LedgerStore { read(): Ledger | null; write(ledger: Ledger): void }

export function memoryLedger(initial: Ledger | null = null): LedgerStore & { current(): Ledger | null } {
  let saved = initial ? JSON.stringify(initial) : null;
  return { read: () => (saved ? JSON.parse(saved) as Ledger : null), write: (ledger) => { saved = JSON.stringify(ledger); }, current: () => (saved ? JSON.parse(saved) as Ledger : null) };
}

export type CostLimits = {
  /** 한 실행 상한(달러) */
  runUsd: number;
  /** 전체 누적 상한(달러) — 장부 기준 */
  totalUsd: number;
  /** 전체 실행 횟수 상한 — 장부 기준 */
  maxRuns: number;
  /** 손님 한 명의 누적 상한(달러) — 장부에서 그 손님 줄만 더한다. owner 가 없는 계량기에는 쓰지 않는다 */
  ownerUsd: number;
  /** 손님 한 명의 실행 횟수 상한 — 장부에서 그 손님 줄만 센다 */
  ownerRuns: number;
  /** 한 실행에서 AI 를 부르는 횟수 상한 */
  maxCalls: number;
  /** 한 번 부를 때 출력 토큰 상한(요청의 max_tokens) */
  maxOutputTokens: number;
};
export const DEFAULT_COST_LIMITS: CostLimits = { runUsd: 1.5, totalUsd: 10, maxRuns: 10, ownerUsd: Number.POSITIVE_INFINITY, ownerRuns: Number.POSITIVE_INFINITY, maxCalls: 40, maxOutputTokens: 4096 };

/** 멈춘 까닭의 겹 — run: 이 실행 하나(호출 수 · 한 실행 금액) · owner: 그 손님의 하루 · global: 서버 전체의 하루 */
export type LimitScope = "run" | "owner" | "global";

/** 처음 부를 때 입력이 얼마나 될지 모른다 — 넉넉히 잡는 토큰 수(도구 정의 약 4,500 + 지시문 + 첫 화면) */
const FIRST_CALL_INPUT_TOKENS = 12_000;
/** 한 걸음에 입력이 늘어나는 폭(화면 그림 + 요소 목록 + 지난 답)을 넉넉히 */
const STEP_GROWTH_TOKENS = 6_000;

export class BudgetError extends Error {
  /** 어느 겹의 상한인가 — 손님에게 '내 한도'와 '서버 혼잡'을 나눠 말한다 */
  constructor(message: string, readonly scope: "owner" | "global" = "global") { super(message); }
}

export class CostMeter {
  private readonly limits: CostLimits;
  private ledger: Ledger;
  private run: LedgerRun | null = null;
  private lastPromptTokens = 0;
  private scope: LimitScope | null = null;

  constructor(private readonly opts: { store: LedgerStore; model: string; limits?: Partial<CostLimits>; now?: () => number; /** 손님 가명 — 있으면 손님별 상한을 본다 */ owner?: string }) {
    priceOf(opts.model);
    this.limits = { ...DEFAULT_COST_LIMITS, ...opts.limits };
    this.ledger = opts.store.read() ?? { version: 1, totalUsd: 0, runs: [] };
  }

  get model() { return this.opts.model; }
  get maxOutputTokens() { return this.limits.maxOutputTokens; }
  get runUsd() { return this.run?.usd ?? 0; }
  get totalUsd() { return this.ledger.totalUsd; }
  get runCount() { return this.ledger.runs.length; }
  get calls() { return this.run?.calls ?? 0; }
  get current(): LedgerRun | null { return this.run ? { ...this.run } : null; }
  /** 마지막으로 멈춘 까닭의 겹(멈추지 않았으면 null) */
  get stopScope(): LimitScope | null { return this.scope; }
  /** 장부에서 이 손님이 오늘 쓴 돈 · 시작한 횟수(owner 가 없으면 0) */
  get ownerUsdSpent() { return this.ownerLines().reduce((sum, item) => sum + item.usd, 0); }
  get ownerRunCount() { return this.ownerLines().length; }
  private ownerLines(): LedgerRun[] { const owner = this.opts.owner; return owner ? this.ledger.runs.filter((item) => item.owner === owner) : []; }

  /** 실행 하나를 장부에 올린다 — 횟수 · 누적 상한에 이미 닿았으면 던진다(AI 를 한 번도 부르지 않는다) */
  begin(id: string, label: string): void {
    // 다른 프로세스가 그동안 적었을 수 있다 — 다시 읽는다
    this.ledger = this.opts.store.read() ?? this.ledger;
    this.lastPromptTokens = 0;
    const worst = this.worstNext();
    // 손님 한 명의 상한이 먼저 — 그 손님은 서버가 비어도 오늘은 더 못 한다(내 한도). 그다음 서버 전체(모두 거절)
    if (this.opts.owner) {
      if (this.ownerRunCount >= this.limits.ownerRuns) { this.scope = "owner"; throw new BudgetError(`손님 하루 실행 횟수 상한(${this.limits.ownerRuns}번)에 닿았어요`, "owner"); }
      if (this.ownerUsdSpent + worst > this.limits.ownerUsd) { this.scope = "owner"; throw new BudgetError(`손님 하루 비용 상한(${this.limits.ownerUsd}달러)에 닿았어요`, "owner"); }
    }
    if (this.ledger.runs.length >= this.limits.maxRuns) { this.scope = "global"; throw new BudgetError(`실행 횟수 상한(${this.limits.maxRuns}번)에 닿았어요`, "global"); }
    if (this.ledger.totalUsd + worst > this.limits.totalUsd) { this.scope = "global"; throw new BudgetError(`전체 비용 상한(${this.limits.totalUsd}달러)에 닿았어요`, "global"); }
    this.scope = null;
    this.run = { id, label, model: this.opts.model, startedAt: (this.opts.now ?? Date.now)(), endedAt: null, ...(this.opts.owner ? { owner: this.opts.owner } : {}), calls: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, usd: 0, stopped: null };
    this.ledger.runs.push(this.run);
    this.opts.store.write(this.ledger);
  }

  /**
   * 같은 장부를 여러 실행이 함께 쓴다(작업 서버는 동시에 둘이 돈다) — 세거나 적기 전에 장부를 다시 읽어 남이 적은 것을 지우지 않고, 남이 쓴 돈까지 합쳐 상한을 본다.
   * 내 줄은 내가 가진 것이 맞는 값이다.
   */
  private sync(): void {
    if (!this.run) return;
    const fresh = this.opts.store.read();
    if (!fresh) return;
    const at = fresh.runs.findIndex((item) => item.id === this.run!.id);
    if (at >= 0) fresh.runs[at] = this.run; else fresh.runs.push(this.run);
    this.ledger = fresh;
  }

  /** 다음 한 번이 가장 비싸게 나올 때의 값 — 캐시가 하나도 맞지 않고(전부 새로 쓰기) 출력이 상한까지 찬 경우 */
  worstNext(): number {
    const price = priceOf(this.opts.model);
    const input = this.lastPromptTokens ? this.lastPromptTokens + STEP_GROWTH_TOKENS : FIRST_CALL_INPUT_TOKENS;
    return (input * Math.max(price.input, price.cacheWrite5m) + this.limits.maxOutputTokens * price.output) / 1_000_000;
  }

  /** 부르기 전에 — 불러도 되면 null, 아니면 멈추는 까닭. 멈추면 장부에 적는다 */
  check(): string | null {
    if (!this.run) return "실행이 장부에 올라가지 않았어요";
    this.sync();
    const worst = this.worstNext();
    const hit: [string, LimitScope] | null = this.run.calls >= this.limits.maxCalls ? [`한 실행 호출 상한(${this.limits.maxCalls}번)에 닿았어요`, "run"]
      : this.run.usd + worst > this.limits.runUsd ? [`한 실행 비용 상한(${this.limits.runUsd}달러)에 닿기 직전이에요`, "run"]
      : this.opts.owner && this.ownerUsdSpent + worst > this.limits.ownerUsd ? [`손님 하루 비용 상한(${this.limits.ownerUsd}달러)에 닿기 직전이에요`, "owner"]
      : this.ledger.totalUsd + worst > this.limits.totalUsd ? [`전체 비용 상한(${this.limits.totalUsd}달러)에 닿기 직전이에요`, "global"]
      : null;
    this.scope = hit ? hit[1] : null;
    if (hit) { this.run.stopped = hit[0]; this.opts.store.write(this.ledger); }
    return hit ? hit[0] : null;
  }

  /** 부른 뒤에 — usage 를 더하고 장부에 적는다 */
  add(usage: UsageLike): { usd: number; runUsd: number; totalUsd: number } {
    if (!this.run) throw new BudgetError("실행이 장부에 올라가지 않았어요");
    this.sync();
    const usd = costOf(this.opts.model, usage);
    const written = usage.cache_creation_input_tokens ?? 0, read = usage.cache_read_input_tokens ?? 0;
    this.run.calls++;
    this.run.inputTokens += usage.input_tokens; this.run.outputTokens += usage.output_tokens;
    this.run.cacheWriteTokens += written; this.run.cacheReadTokens += read;
    this.run.usd += usd;
    this.ledger.totalUsd += usd;
    this.lastPromptTokens = usage.input_tokens + written + read;
    this.opts.store.write(this.ledger);
    return { usd, runUsd: this.run.usd, totalUsd: this.ledger.totalUsd };
  }

  end(): void {
    if (!this.run || this.run.endedAt) return;
    this.sync();
    this.run.endedAt = (this.opts.now ?? Date.now)();
    this.opts.store.write(this.ledger);
  }
}
