import { SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_STAGES, showcaseById, showcaseCategoryLabel, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseStage } from "../explore/showcase-data";
import { STARTUP_REGIONS } from "../startup-info/domain";

/*
 * 열린 사업 — 사람들이 자기 사업을 올리고, 남의 사업을 가져와 고치고, 고칠 점을 하나씩 적어 준다(2026-12-25 사장님 "사람들끼리 사업공유하고 개선도 쉽게").
 *   화면 · 서버가 함께 읽는 꼴 · 한도 · 글(서버 것을 가져오지 않는다). 판단은 open-businesses.ts, 서버 연결은 open-server.ts.
 *   스위치 OPEN_BUSINESSES_ENABLED 가 "1" 이면 켜진다(기본 꺼짐 — 새 표 적용 전). 합성 미리보기에서는 시험 쿠키 syn_open=1 로도 켠다.
 *   꺼져 있으면 '사람들' 칸 · 길이 없다. 우리가 지은 예시와 창업 정보를 내보내는 열린 자료(lib/open/catalog.ts)는 스위치와 상관없이 있다.
 * 올리는 글에는 사람 이름 · 연락처가 없다: 칸은 고르는 값과 짧은 글뿐이고, 전화 · 메일 · 주소가 든 글은 서버가 받지 않는다.
 * 규칙 시험: scripts/open-businesses.test.ts · 화면 규칙 scripts/ui-rules.d/open-businesses.mjs
 */
type Env = Record<string, string | undefined>;
export const OPEN_BUSINESSES_ENV = "OPEN_BUSINESSES_ENABLED";
export const OPEN_PREVIEW_COOKIE = "syn_open";
export const openBusinessesOn = (input: { env?: Env; previewCookie?: boolean } = {}) => (input.env ?? process.env)[OPEN_BUSINESSES_ENV] === "1" || input.previewCookie === true;

export const OPEN_LIMITS = {
  name: 40, line: 60, learned: 300, suggestion: 200,
  /** 한 계정이 올려 둘 수 있는 사업 */
  perAccount: 10,
  sharesPerDay: 5, suggestionsPerDay: 20, editsPerDay: 20, marksPerDay: 100,
  /** 목록에 싣는 줄 · 한 사업에 보이는 제안 */
  list: 200, suggestions: 100,
  /** 서로 다른 계정 셋이 신고하면 운영팀이 볼 때까지 가려진다 */
  holdAfterReports: 3,
} as const;

/** 지역은 시 · 도까지만 — 가게 자리를 짚을 수 없게 */
export const OPEN_REGIONS = STARTUP_REGIONS;
export type OpenRegion = (typeof OPEN_REGIONS)[number];

/** 고친 제안의 처지 — new 새 제안 · used 사업에 반영함 · hidden 올린 사람이 숨김(남에게 안 보임) */
export type OpenSuggestionState = "new" | "used" | "hidden";
/** 화면 · 열린 자료로 나가는 줄 — 계정을 가리키는 값이 없다 */
export type OpenBusinessView = {
  id: string; name: string; category: ShowcaseCategoryId; stage: ShowcaseStage; region: OpenRegion; line: string;
  costBand: ShowcaseCostBand | null; /** 해 보니 */ learned: string;
  /** 어느 사업에서 시작했나 — 예시는 sample:<번호>, 사람들 사업은 그 번호. 내려간 사업이면 null */
  from: { id: string; name: string } | null;
  /** 이 사업에서 시작한 사업 수 */
  started: number;
  /** 반영한 제안 수 */
  used: number;
  createdAt: string; updatedAt: string; /** 내가 올렸나 */ mine: boolean;
  /** 신고로 가려짐 — 올린 사람과 운영자에게만 간다 */ held: boolean;
};
export type OpenSuggestionView = { id: string; text: string; state: OpenSuggestionState | "held"; at: string; mine: boolean };
export type OpenDetailView = { business: OpenBusinessView; suggestions: OpenSuggestionView[]; signedIn: boolean; /** 우리 운영자 — 가려진 글을 되돌릴 수 있다 */ operator: boolean };
export type OpenShareInput = { name: string; category: string; stage: string; region: string; line: string; costBand: string | null; learned: string; from: string | null };

export const OPEN_API = "/api/open/businesses";
export const OPEN_NEW_HREF = "/plan/explore/open/new";
export const OPEN_LIST_HREF = "/plan/explore#showcase/people";
export const OPEN_BACK = { href: OPEN_LIST_HREF, label: "찾아보기로 돌아가기" } as const;
export const openLoginHref = (next: string) => `/account?next=${encodeURIComponent(next)}`;
export const openDetailHref = (id: string) => `/plan/explore/open/${encodeURIComponent(id)}`;
export const openEditHref = (id: string) => `${OPEN_NEW_HREF}?edit=${encodeURIComponent(id)}`;

/** 다른 AI 가 열린 자료를 읽는 주소(lib/open/mcp.ts) — 찾아보기 맨 아래에서 복사한다 */
export const OPEN_MCP_URL = "https://oneulstart.com/open/mcp";

/** 예시 사업을 가리키는 번호 */
export const SAMPLE_PREFIX = "sample:";
export const sampleFrom = (id: string) => `${SAMPLE_PREFIX}${id}`;
export const OPEN_ID = /^[a-z2-9]{10}$/;
/** 시작한 곳의 이름 — 예시는 표에서 바로(사람들 사업은 서버가 찾는다) */
export const sampleOf = (from: string | null) => (from?.startsWith(SAMPLE_PREFIX) ? showcaseById(from.slice(SAMPLE_PREFIX.length)) : null);

/** 어디서 가져왔는지 · 대화에 넣을 초안 — 이 기기에만(주소에 글을 싣지 않는다: 남이 만든 링크로 손님 말을 지어 넣지 못하게) */
export const OPEN_FROM_KEY = "oneul-open-from";
export const OPEN_DRAFT_KEY = "oneul-open-draft";
export const TALK_OPEN_PARAM = "open";
export const OPEN_TALK_HREF = `/plan/talk?${TALK_OPEN_PARAM}=1`;
export const OPEN_DRAFT_MAX = 400;
/** 대화에 넣을 초안 — 손님이 읽고 고친 뒤 직접 보낸다 */
export const openDraft = (business: Pick<OpenBusinessView, "name" | "category" | "region" | "line">) =>
  `사업 구경에서 본 '${business.name}'(${showcaseCategoryLabel(business.category)} · ${business.region} · ${business.line}) 같은 사업을 해 보고 싶어요. 저한테 맞게 같이 정리해 줘`.slice(0, OPEN_DRAFT_MAX);
export const isOpenDraft = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= OPEN_DRAFT_MAX && !/[\u0000-\u001f\u007f]/.test(value);

/** 어디서 가져왔나 — [가져와서 고치기]를 누른 사업. 올리기 화면이 '○○에서 시작'을 미리 채운다 */
export type OpenFrom = { id: string; name: string };
export function readFrom(raw: string | null): OpenFrom | null {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<OpenFrom> | null;
    if (!value || typeof value.id !== "string" || typeof value.name !== "string") return null;
    const sample = sampleOf(value.id);
    if (sample) return { id: value.id, name: sample.name };
    return OPEN_ID.test(value.id) && value.name.length > 0 && value.name.length <= OPEN_LIMITS.name ? { id: value.id, name: value.name } : null;
  } catch { return null; }
}

/** 숨긴 사업 · 제안 — 이 기기에만 */
export const OPEN_HIDDEN_KEY = "oneul-open-hidden";
export const OPEN_HIDDEN_MAX = 200;
export function readHidden(raw: string | null): string[] {
  try { const value: unknown = JSON.parse(raw ?? "[]"); return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && /^[a-z]:[a-z0-9-]{1,64}$/.test(id)).slice(-OPEN_HIDDEN_MAX) : []; }
  catch { return []; }
}

export const OPEN_OPTIONS = { categories: SHOWCASE_CATEGORIES, stages: SHOWCASE_STAGES, costs: SHOWCASE_COST_BANDS, regions: OPEN_REGIONS.map((id) => ({ id, label: id })) } as const;

export const OPEN_TEXT = {
  tab: "사람들 사업", tabLine: "다른 사장님이 올린 사업이에요", title: "사람들 사업",
  share: "내 사업 올리기", edit: "고치기", save: "저장", close: "내리기", closeConfirm: "사업과 받은 제안이 모두 지워져요", closeYes: "내리기", keep: "그대로 두기",
  empty: "아직 올라온 사업이 없어요", failed: "불러오지 못했어요", retry: "다시",
  take: "가져와서 고치기", send: "공유", copied: "주소를 복사했어요", shareFailed: "공유하지 못했어요",
  from: (name: string) => `${name}에서 시작`, started: (count: number) => `여기서 시작한 사업 ${count}`, used: (count: number) => `반영한 제안 ${count}`,
  mcp: "다른 AI에서 쓰기", mcpCopied: "주소를 복사했어요. 쓰는 AI의 연결 추가에 붙여 넣으세요", mcpFailed: "복사하지 못했어요",
  learned: "해 보니", cost: "시작 비용",
  suggestions: "고칠 점", noSuggestions: "아직 없어요", suggest: "이렇게 하면 더 좋아요", suggestSend: "보내기", suggested: "보냈어요",
  markUsed: "반영했어요", usedTag: "반영됨", unmark: "반영 풀기", unhide: "다시 보이기", hiddenTag: "숨김", heldTag: "신고로 가려짐", restore: "다시 보이기", remove: "지우기",
  login: "로그인하고 적기", loginShare: "로그인하고 올리기", report: "신고", hide: "숨기기",
  all: "전체", none: "맞는 사업이 없어요", reset: "조건 지우기", more: "더 보기", note: "사람들이 직접 적은 사업이에요", busy: "올리는 중",
  form: { name: "사업 이름", category: "업종", stage: "단계", region: "지역", line: "한 줄 소개", lineHint: "예: 동네 1인 가구에 저녁 반찬을 배달해요", cost: "시작 비용", learned: "해 보니", learnedHint: "겪어 보고 알게 된 것", pick: "고르기", optional: "선택", need: "필수", from: "시작한 곳",
    agree: "누구나 보고 가져다 고칠 수 있게 올려요", submit: "올리기", removeFrom: "빼기" },
  hidden: "숨긴 사업이에요", show: "그래도 보기", held: "신고가 들어와 확인 중이에요", missing: "내려간 사업이에요", toList: "사업 구경으로",
} as const;

/** 브라우저 창 제목 */
export const openTitle = (name: string) => `${name} | 오늘창업`;
/** 열린 자료의 없는 번호 */
export const OPEN_DATA_MISSING = "없는 사업이에요.\n";

export const OPEN_ERROR: Record<string, string> = {
  OPEN_LOGIN: "로그인해 주세요.",
  OPEN_NAME: "사업 이름을 적어 주세요.",
  OPEN_LINE: "한 줄 소개를 적어 주세요.",
  OPEN_PICK: "업종 · 단계 · 지역을 골라 주세요.",
  OPEN_AGREE: "올려도 되는지 눌러 주세요.",
  OPEN_TEXT: "글을 적어 주세요.",
  OPEN_CONTACT: "전화번호 · 메일 · 주소 링크는 빼 주세요.",
  OPEN_MONEY: "투자를 모으는 글은 올릴 수 없어요.",
  OPEN_MANY: "사업은 열 개까지 올릴 수 있어요.",
  OPEN_OWN: "내 사업에는 적을 수 없어요.",
  OPEN_DAILY: "오늘은 더 할 수 없어요. 내일 다시 해 주세요.",
  OPEN_SAME: "같은 글을 이미 올렸어요.",
  OPEN_HELD: "신고가 들어와 확인 중인 글이에요.",
  OPEN_AGAIN: "전에 내린 글이에요. 새로 올려 주세요.",
  OPEN_REMOVED: "운영팀이 내린 글이에요.",
  OPEN_MISSING: "내려간 사업이에요.",
};
export const openError = (code: string | null | undefined) => (code && OPEN_ERROR[code]) || "잠시 뒤 다시 해 주세요.";
