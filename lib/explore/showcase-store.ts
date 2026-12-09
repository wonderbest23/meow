import {
  SHOWCASE_COLLAB_KINDS, SHOWCASE_QUESTION_MAX, showcaseById, showcaseCampaignOpen, showcaseCheckPledge, showcaseList, showcaseRewardFor,
  type ShowcaseBusiness, type ShowcaseCollabKind, type ShowcaseQuery,
} from "./showcase-data";

/*
 * 사업 구경의 저장소 — 목록 · 상세 · 반응 저장. 화면은 이 인터페이스만 쓴다.
 *   지금: 목업 사업(showcase-data.ts) + 반응은 이 기기에만(쿠키, 시험은 메모리). 서버 · DB 에는 아무것도 쓰지 않는다.
 *   나중: 실제 손님 사업을 싣게 되면 같은 모양의 구현(예: /api 를 부르는 것)으로 바꾼다 — 화면 코드는 그대로.
 * 반응의 종류
 *   cheer    응원하기(누르면 켜고 다시 누르면 끈다 · 응원 수에 1 더함)
 *   save     관심 저장
 *   regular  단골 관심(영업 중 · 준비 중인 사업만)
 *   pledge   예시 참여(보상형) — 고른 보상의 금액만 남긴다(사업마다 한 건, 다시 고르면 바꾼다). amount=null 이면 취소(마감 전까지).
 *            열린 기간 · 보상 금액 · 남은 모집 금액 · 가득 참을 showcase-data.ts 의 showcaseCheckPledge 로 막는다. 실제 결제는 되지 않는다.
 *            돈 · 계좌 · 연락처 · 본인확인은 받지 않는다
 *            저장 칸은 p. 투자형 시절의 i 칸(모의 투자 · 참여)은 읽을 때 조용히 버린다(2026-12-09 보상형 하나로 — 응원 · 저장은 그대로)
 *   collab   협업 제안 — 종류만 고른다. kind=null 이면 취소
 *   question 질문 남기기 — 글은 이 기기에만 남고 누구에게도 보내지 않는다(목업). 사업마다 최근 3개 · 200자까지
 * 규칙 시험: scripts/explore-showcase.test.ts
 */
export type ShowcaseQuestion = { text: string; at: string };
export type ShowcasePledge = { amount: number; at: string };
export type ShowcaseViewerState = {
  cheered: boolean; saved: boolean; regular: boolean; pledge: ShowcasePledge | null; collab: ShowcaseCollabKind | null; questions: ShowcaseQuestion[];
};
export type ShowcaseReaction =
  | { kind: "cheer" | "save" | "regular" }
  | { kind: "pledge"; amount: number | null }
  | { kind: "collab"; collab: ShowcaseCollabKind | null }
  | { kind: "question"; text: string };
export type ShowcaseReactResult = { ok: true; state: ShowcaseViewerState } | { ok: false; message: string };

export interface ShowcaseRepository {
  list(query?: ShowcaseQuery): Promise<ShowcaseBusiness[]>;
  get(id: string): Promise<ShowcaseBusiness | null>;
  viewer(id: string): Promise<ShowcaseViewerState>;
  /** 이 사람이 응원한 것까지 더한 응원 수 */
  cheers(business: ShowcaseBusiness): Promise<number>;
  /** 이 사람이 응원 · 저장한 사업 번호(목록의 '저장함' 칩) */
  marks(): Promise<{ cheered: string[]; saved: string[] }>;
  /** 이 사람이 예시로 참여한 사업 — 최근 것이 위(사업 구경 '내 참여 · 저장') */
  pledges(): Promise<Array<{ business: ShowcaseBusiness; pledge: ShowcasePledge }>>;
  react(id: string, reaction: ShowcaseReaction): Promise<ShowcaseReactResult>;
}

/** 반응을 담아 두는 곳 — 글 하나를 읽고 쓴다(쿠키 · 메모리) */
export type ShowcaseReactionStorage = { read(): string | null; write(value: string): void };

type Saved = { c: string[]; s: string[]; r: string[]; p: Record<string, ShowcasePledge>; k: Record<string, ShowcaseCollabKind>; q: Record<string, ShowcaseQuestion[]> };
const EMPTY = (): Saved => ({ c: [], s: [], r: [], p: {}, k: {}, q: {} });
const QUESTIONS_KEPT = 3;
const isPledge = (value: unknown): value is ShowcasePledge => Boolean(value) && typeof value === "object" && Number.isInteger((value as ShowcasePledge).amount) && (value as ShowcasePledge).amount > 0 && typeof (value as ShowcasePledge).at === "string";
const isCollab = (value: unknown): value is ShowcaseCollabKind => SHOWCASE_COLLAB_KINDS.some((kind) => kind.id === value);
const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && Boolean(showcaseById(id))) : []);

/** 깨졌거나 손댄 값이 와도 표에 있는 사업 · 허용된 값만 남긴다. 예시 참여는 그 사업 보상 금액과 같은 것만(투자형 시절 i 칸은 읽지 않는다) */
export function parseShowcaseReactions(raw: string | null): Saved {
  if (!raw) return EMPTY();
  let value: Partial<Saved> | null = null;
  try { value = JSON.parse(raw) as Partial<Saved>; } catch { return EMPTY(); }
  if (!value || typeof value !== "object") return EMPTY();
  const out = EMPTY();
  out.c = ids(value.c); out.s = ids(value.s); out.r = ids(value.r);
  for (const [id, pledge] of Object.entries(value.p ?? {})) { const campaign = showcaseById(id)?.campaign; if (campaign && isPledge(pledge) && showcaseRewardFor(campaign, pledge.amount)) out.p[id] = { amount: pledge.amount, at: pledge.at }; }
  for (const [id, kind] of Object.entries(value.k ?? {})) if (showcaseById(id) && isCollab(kind)) out.k[id] = kind;
  for (const [id, list] of Object.entries(value.q ?? {})) {
    if (!showcaseById(id) || !Array.isArray(list)) continue;
    const kept = list.filter((item): item is ShowcaseQuestion => Boolean(item) && typeof item.text === "string" && typeof item.at === "string" && item.text.trim().length > 0).map((item) => ({ text: item.text.slice(0, SHOWCASE_QUESTION_MAX), at: item.at })).slice(-QUESTIONS_KEPT);
    if (kept.length) out.q[id] = kept;
  }
  return out;
}

const viewerOf = (saved: Saved, id: string): ShowcaseViewerState => ({
  cheered: saved.c.includes(id), saved: saved.s.includes(id), regular: saved.r.includes(id), pledge: saved.p[id] ?? null, collab: saved.k[id] ?? null, questions: saved.q[id] ?? [],
});
const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

/** 단골 관심은 열었거나 여는 중인 사업만 */
export const showcaseRegularOpen = (business: Pick<ShowcaseBusiness, "stage">) => business.stage !== "idea";

export function createMockShowcaseRepository(storage: ShowcaseReactionStorage, now: () => Date = () => new Date()): ShowcaseRepository {
  const load = () => parseShowcaseReactions(storage.read());
  return {
    async list(query) { const saved = load(); return showcaseList(query, (business) => business.cheers + (saved.c.includes(business.id) ? 1 : 0)); },
    async get(id) { return showcaseById(id); },
    async viewer(id) { return viewerOf(load(), id); },
    async cheers(business) { return business.cheers + (load().c.includes(business.id) ? 1 : 0); },
    async marks() { const saved = load(); return { cheered: saved.c, saved: saved.s }; },
    async pledges() {
      return Object.entries(load().p).flatMap(([id, pledge]) => { const business = showcaseById(id); return business ? [{ business, pledge }] : []; })
        .sort((a, b) => b.pledge.at.localeCompare(a.pledge.at) || a.business.id.localeCompare(b.business.id));
    },
    async react(id, reaction) {
      const business = showcaseById(id);
      if (!business) return { ok: false, message: "없는 사업이에요." };
      const saved = load();
      switch (reaction.kind) {
        case "cheer": saved.c = toggle(saved.c, id); break;
        case "save": saved.s = toggle(saved.s, id); break;
        case "regular":
          if (!showcaseRegularOpen(business)) return { ok: false, message: "아직 아이디어 단계인 사업이에요." };
          saved.r = toggle(saved.r, id); break;
        case "pledge": {
          const campaign = business.campaign;
          if (!campaign) return { ok: false, message: "모집하지 않는 사업이에요." };
          if (reaction.amount === null) {
            if (!showcaseCampaignOpen(campaign, now())) return { ok: false, message: "모집이 끝나 취소할 수 없어요." };
            delete saved.p[id]; break;
          }
          const check = showcaseCheckPledge(campaign, reaction.amount, now());
          if (!check.ok) return { ok: false, message: check.message };
          saved.p[id] = { amount: reaction.amount, at: now().toISOString() };
          break;
        }
        case "collab":
          if (reaction.collab === null) delete saved.k[id];
          else if (isCollab(reaction.collab)) saved.k[id] = reaction.collab;
          else return { ok: false, message: "제안할 협업을 골라 주세요." };
          break;
        case "question": {
          const text = typeof reaction.text === "string" ? reaction.text.replace(/\s+/g, " ").trim() : "";
          if (!text) return { ok: false, message: "질문을 적어 주세요." };
          if (text.length > SHOWCASE_QUESTION_MAX) return { ok: false, message: `질문은 ${SHOWCASE_QUESTION_MAX}자까지 적을 수 있어요.` };
          saved.q[id] = [...(saved.q[id] ?? []), { text, at: now().toISOString() }].slice(-QUESTIONS_KEPT);
          break;
        }
        default: return { ok: false, message: "알 수 없는 반응이에요." };
      }
      storage.write(JSON.stringify(saved));
      return { ok: true, state: viewerOf(saved, id) };
    },
  };
}

export function memoryShowcaseStorage(initial: string | null = null): ShowcaseReactionStorage {
  let value = initial;
  return { read: () => value, write: (next) => { value = next; } };
}

/*
 * 이 기기(브라우저)의 저장 칸 — 쿠키가 아니라 localStorage: 질문 글(한글 200자 = 쿠키로 약 1.8KB)이 몇 개만 쌓여도 쿠키 한도(4KB)를 넘어
 * 반응이 통째로 사라지고, 쿠키는 요청마다 서버로 실려 가는데 서버는 이 값을 쓰지 않는다. 저장 칸이 막힌 브라우저면 메모리로(새로 열면 사라짐).
 */
export const SHOWCASE_STORAGE_KEY = "oneul_showcase_v1";
export function browserShowcaseStorage(): ShowcaseReactionStorage {
  const fallback = memoryShowcaseStorage();
  return {
    read() {
      try { return window.localStorage.getItem(SHOWCASE_STORAGE_KEY); } catch { return fallback.read(); }
    },
    write(value) {
      try { window.localStorage.setItem(SHOWCASE_STORAGE_KEY, value); } catch { fallback.write(value); }
    },
  };
}
