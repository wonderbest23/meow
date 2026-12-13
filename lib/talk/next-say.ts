import table from "../../data/talk/next-say.json";
import type { ToolDefinition } from "../llm/tool-turn";
import { widthEm } from "./line-breaks";
import type { TalkCard } from "./protocol";

/*
 * 다음 말 제안 — AI 차례가 끝나면 손님이 다음에 할 만한 말 2~3개를 마지막 답 아래 칩으로(2026-12-12 사장님 '채팅이 끝나면 그다음 채팅을 유도하는 형태').
 *   값    AI 가 답 글과 같은 응답에서 도구 suggest_next 로 함께 낸다 — 보통 추가 AI 호출 없음(엔진이 그 도구만 부른 걸음은 결과를 다시 주지 않고 닫는다 · lib/talk/engine.ts).
 *         빠뜨렸거나(missing) 거른 뒤 모자라면(bad) 확정 답 뒤 가장 싼 모델로 채우기 호출 한 번(표 fill · lib/talk/next-say-fill.ts)
 *   판정  붙일지는 코드가 차례 끝에 정한다(nextSayFor) — 끝 종류 · 이 차례의 카드 · 보기 칩 · 값 있음/없음/나쁨. 표는 data/talk/next-say.json 한 곳
 *         사업 첫마디 · 결과 차례 · 예약 실행에도 붙는다(사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩). 첫마디 · 결과는 서버 기록 줄의 까닭 이름만 다르다(opening · report)
 *   거름  손님 입말 · 한 줄 · 서로 다름 · 방금 손님 말 · 직전 제안과 다름 · 기술 말 없음 · 우리가 하지 않는 일 없음 · 손님이 말한 적 없는 사실 없음(cleanNextSays). 지어낸 줄로 채우지 않는다
 *   자리  보기 칩과 같은 칩 줄(화면 Talk.tsx [data-talk-choices] — 누르면 그 글이 손님 말로). 값은 next 사건 · TalkMessage.next · 기기 저장 · 서버 기록 meta.next(있는 칸 — 표 변경 없음).
 *         보기 칩(질문의 답 — choices)과 따로 둔다: '보기 칩 없음'(접수 질문표 없음) 규칙이 다음 말 제안과 섞이지 않게
 * 규칙 시험: scripts/rule-next-say.test.ts · 화면 scripts/ui-rules.d/next-say.mjs
 */
export const NEXT_SAY = table;
export const NEXT_SAY_TOOL_NAME = table.tool;
/** 답 없는 차례에 AI 를 한 번 더 부를 때 suggest_next 결과에 싣는 말(표 noAnswerNote · 엔진 lib/talk/engine.ts · scripts/rule-no-silent-answer.test.ts) */
export const NO_ANSWER_NOTE = table.noAnswerNote;

/** AI 에게 주는 도구 — 답 글 뒤, 같은 응답에서 */
export const NEXT_SAY_TOOL: ToolDefinition = {
  name: table.tool,
  description: `Offer the founder ${table.min}-${table.max} short things they might say next, shown as tappable chips under your reply (tapping one sends it as their message). Call this at the end of every reply, in the same response, right after your text - long replies too, such as a few options that end by asking which to do first (then the items are the founder picking one of them) - unless in this turn you showed a card the founder must press or reply options (offer_choices); then do not call it. Each item is one short Korean line in the founder's own voice, as they would type it to you (for example "마포구 말고 서대문구도 찾아줘", "준비 서류도 알려줘") - never your voice (no 드릴까요 · 해 보세요 · 궁금하신), never a generic line (궁금한 점 · 고마워요), never the same as what they just said or the chips you showed last turn, and never something this service does not do (moving money, investing, taking passwords). Make them different from each other and specific to this conversation. ${table.answerHint} ${table.inventHint} ${table.answerFirst} Calling this does not end the conversation and is not shown as text.`,
  input_schema: { type: "object", properties: { says: { type: "array", items: { type: "string" }, description: `${table.min}-${table.max} short lines in the founder's voice` } }, required: ["says"] },
};

export type NextSayWhy = "report" | "shown" | "card" | "choices" | "opening" | "steps" | "failed" | "silent" | "fixed" | "missing" | "bad";
export type NextSayDrop = { said: string; why: string };

const squash = (value: string) => value.normalize("NFKC").replace(/[\s.,!?~·"'“”‘’()\-…]/g, "").toLowerCase();
const DROP = new Map(table.drop.map((row) => [row.id, ((row as { patterns?: string[] }).patterns ?? []).map((pattern) => new RegExp(pattern, "u"))]));
/** 지어낸 사실 거르기(표 drop invented) — 부탁 · 아직 모름 줄은 두고, 서술 줄의 숫자 · 따옴표 속 이름 · '이름은 …예요' 값이 손님 말에 없으면 버린다 */
const INVENTED = (() => {
  const row = table.drop.find((item) => item.id === "invented") as unknown as { request: string[]; unsure: string[]; number: string; quoted: string; fact: string };
  return { request: row.request.map((p) => new RegExp(p, "u")), unsure: row.unsure.map((p) => new RegExp(p, "u")), number: new RegExp(row.number, "gu"), quoted: new RegExp(row.quoted, "gu"), fact: new RegExp(row.fact, "gu") };
})();
/** 손님이 한 말(방금 · 앞서)에 없는 구체 값을 서술로 말하면 true */
export function inventsFact(line: string, customer: readonly string[]): boolean {
  if (INVENTED.request.some((pattern) => pattern.test(line))) return false;
  if (INVENTED.unsure.some((pattern) => pattern.test(line))) return false;
  const heard = squash(customer.join(" ")), digits = customer.join(" ").replace(/[,\s]/g, "");
  const values: string[] = [];
  for (const match of line.matchAll(INVENTED.quoted)) values.push(match[1]);
  for (const match of line.matchAll(INVENTED.fact)) values.push(match[1]);
  if ([...line.matchAll(INVENTED.number)].some((match) => !digits.includes(match[0].replace(/[,]/g, "").replace(/\.$/, "")))) return true;
  return values.some((value) => { const flat = squash(value); return flat.length > 0 && !heard.includes(flat); });
}
/** 글자는 그대로 — 앞뒤 빈칸 · 감싼 따옴표 · 그림 글자 · 끝 마침표만 다듬는다 */
function trimLine(value: string): string {
  return value.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").replace(/^[\s"'“”‘’「」\-•·*]+|[\s"'“”‘’「」]+$/gu, "").replace(/(?<![.])\.$/u, "").replace(/[ \t]+/g, " ").trim();
}

/**
 * AI 값 → 칩 글(거른 것). message = 방금 손님 말 · said = 앞서 손님이 한 말들 · shown = 바로 앞 답의 칩.
 * kept 는 많아야 max 개. 버린 줄과 까닭은 dropped 로(서버 기록 줄)
 */
export function cleanNextSays(raw: unknown, context: { message: string; said?: readonly string[]; shown?: readonly string[] }): { kept: string[]; dropped: NextSayDrop[] } {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { says?: unknown }).says) ? (raw as { says: unknown[] }).says : [];
  const kept: string[] = [], dropped: NextSayDrop[] = [];
  const said = new Set([context.message, ...(context.said ?? [])].map(squash).filter(Boolean));
  const shown = new Set((context.shown ?? []).map(squash).filter(Boolean));
  for (const item of list) {
    const original = typeof item === "string" ? item : "";
    const why = ((): string | null => {
      if (!original.trim()) return "empty";
      if (/[\r\n]/.test(original.trim())) return "lines";
      const line = trimLine(original);
      if (!line || !/[\p{L}\p{N}]/u.test(line)) return "empty";
      if (widthEm(line) > table.maxEm) return "long";
      for (const id of ["tech", "ai-voice", "generic", "cannot"]) if (DROP.get(id)!.some((pattern) => pattern.test(line))) return id;
      if (inventsFact(line, [context.message, ...(context.said ?? [])])) return "invented";
      const flat = squash(line);
      if (said.has(flat)) return "said";
      if (shown.has(flat)) return "repeat";
      if (kept.some((other) => { const done = squash(other); return done === flat || done.includes(flat) || flat.includes(done); })) return "same";
      return null;
    })();
    if (why) { dropped.push({ said: original.slice(0, 80), why }); continue; }
    if (kept.length < table.max) kept.push(trimLine(original));
  }
  return { kept, dropped };
}

/** 이 차례에 나온 카드가 손님이 눌러야 하는 것인가(표 cards — field 는 카드 값으로) */
export function cardWaits(card: TalkCard | { kind: string }): boolean {
  const row = (table.cards as Record<string, { waits: string } | undefined>)[card.kind];
  if (!row) return true; // 표에 없는 종류 — 모르면 누를 것이 있다고 본다(칩을 겹치지 않는다). 시험이 표와 카드 종류 목록을 맞춘다
  if (row.waits !== "field") return row.waits === "waits";
  const value = card as Record<string, unknown>;
  switch (card.kind) {
    case "work": return !value.outcome;
    case "task": return value.startable === true && !value.outcome;
    case "approval": case "choice": case "call": return !value.chosen;
    case "vault_login": return !["saved", "sent", "superseded"].includes(String(value.state));
    case "contact": return !value.picked && !(Array.isArray(value.opened) && value.opened.length);
    default: return true;
  }
}

export type NextSayTurn = {
  /** 엔진의 끝(lib/talk/protocol.ts TalkEndReason) */
  end: "end" | "asked" | "steps" | "failed";
  /** 이 차례에 나온 카드 */
  cards: readonly (TalkCard | { kind: string })[];
  /** 이 차례에 보기 칩(offer_choices)이 나갔다 */
  choices: boolean;
  /** 사업 첫마디 차례(lib/talk/biz-opening.ts) — 붙는다(서버 기록 줄의 까닭만 opening) */
  opening?: boolean;
  /** 결과 차례(맡긴 일이 끝나 결과를 전함 — lib/talk/report.ts) — 붙는다(서버 기록 줄의 까닭만 report) */
  report?: boolean;
  /** 코드가 쓴 고정 질문으로 닫은 차례(도구의 before — AI 0회) */
  fixed?: boolean;
  /** 확정 답 글(할 말 없는 차례면 빈 글) */
  final: string;
  /** AI 가 준 값 — 주지 않았으면 undefined */
  raw: unknown;
  message: string;
  said?: readonly string[];
  shown?: readonly string[];
};

/** 차례 끝 판정 — 붙일 칩(없으면 빈 배열)과 까닭. 순서: 실패 → 걸음 상한 → 고정 질문 → 말 없음 → 보기 → 카드 → 값 없음 → 거름. 붙으면 까닭은 결과 차례 report · 첫마디 opening · 그 밖 shown */
export function nextSayFor(turn: NextSayTurn): { says: string[]; why: NextSayWhy; dropped?: NextSayDrop[] } {
  if (turn.end === "failed") return { says: [], why: "failed" };
  if (turn.end === "steps") return { says: [], why: "steps" };
  if (turn.fixed) return { says: [], why: "fixed" };
  if (!turn.final.trim() && !turn.cards.length) return { says: [], why: "silent" };
  if (turn.choices) return { says: [], why: "choices" };
  if (turn.cards.some(cardWaits)) return { says: [], why: "card" };
  if (turn.raw === undefined) return { says: [], why: "missing" };
  const { kept, dropped } = cleanNextSays(turn.raw, { message: turn.message, said: turn.said, shown: turn.shown });
  if (kept.length < table.min) return { says: [], why: "bad", dropped };
  return { says: kept, why: turn.report ? "report" : turn.opening ? "opening" : "shown", ...(dropped.length ? { dropped } : {}) };
}
