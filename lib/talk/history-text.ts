import raw from "../../data/talk/card-said-where.json";
import { TALK_LIMITS } from "./config";

/*
 * 기록 한 차례 글 자르기 — 카드 줄은 남기고 본문 가운데를 줄인다(서비스 parseTalkRequest · 엔진 talkMessages 가 같이 쓴다 — 모델과 카드 자리 규칙이 같은 기록을 본다).
 * 2026-12-14 독립 대조 6차: 서비스 · 엔진이 한 차례 글을 앞에서부터 TALK_LIMITS.historyText 자로 잘라, 긴 답 끝에 붙은 카드 줄(lib/talk/storage.ts talkHistory — '(서류 목록 board …)')이 사라졌다.
 *   그러면 모델은 그 카드를 보여 준 줄 모르고, 카드 자리 규칙(lib/talk/card-said-where.ts)은 '앞에서 띄운 카드' · '승인 카드는 위에 떠 있어요' 같은 맞는 문장을 뺐다.
 * 카드 줄 = 기록 줄 머리 표(data/talk/card-said-where.json history — 앞 대화 카드 종류를 읽는 표와 같은 표)에 맞는 줄. 본문은 앞 · 뒤를 남기고 가운데에 표시(HISTORY_CLIP_MARK)를 둔다.
 * 카드 줄만으로 넘치면(드묾) 본문은 표시만 남기고 카드 줄마다 앞(머리 — 종류를 읽는 곳)을 고르게 남긴다.
 * 규칙 시험: scripts/rule-card-said-where.test.ts 19
 */
type HistoryTable = { history: { heads: Array<[string, string]>; shown: string } };
const TABLE = (raw as unknown as HistoryTable).history;
const SHOWN = new RegExp(TABLE.shown);

/** 줄인 자리 표시 — 이 표시가 있는 차례는 카드 줄을 남기고 본문만 줄였다 */
export const HISTORY_CLIP_MARK = "…(가운데 줄임)…";

/** 기록의 카드 줄인가 — talkHistory 가 카드마다 적는 '(… 카드: …)' 줄(머리 표 · 화면에 보여 준 카드 줄) */
export function isHistoryCardLine(line: string): boolean {
  const text = line.trim();
  return text.startsWith("(") && (TABLE.heads.some(([mark]) => text.startsWith(mark)) || SHOWN.test(text));
}

/** 한 차례 글을 limit 자 안으로 — 카드 줄은 그대로, 본문은 앞 · 뒤를 남기고 가운데를 줄인다. 짧으면 같은 글 */
export function clipHistoryText(text: string, limit: number = TALK_LIMITS.historyText): string {
  if (text.length <= limit) return text;
  const lines = text.split("\n");
  const cards = lines.filter(isHistoryCardLine);
  const body = lines.filter((line) => !isHistoryCardLine(line)).join("\n");
  const cardText = cards.join("\n");
  const room = limit - cardText.length - (cards.length ? 1 : 0);
  if (room >= HISTORY_CLIP_MARK.length + 2) {
    const keep = room - HISTORY_CLIP_MARK.length, head = Math.ceil(keep / 2), tail = keep - head;
    const short = body.length <= room ? body : `${body.slice(0, head)}${HISTORY_CLIP_MARK}${tail ? body.slice(body.length - tail) : ""}`;
    return [short, cardText].filter(Boolean).join("\n");
  }
  // 카드 줄만으로 넘친다 — 본문은 표시만, 카드 줄마다 앞(머리)을 고르게
  const each = Math.max(1, Math.floor((limit - HISTORY_CLIP_MARK.length - cards.length) / Math.max(1, cards.length)));
  return [HISTORY_CLIP_MARK, ...cards.map((line) => (line.length <= each ? line : `${line.slice(0, Math.max(1, each - 1))}…`))].join("\n").slice(0, limit);
}

/**
 * 카드 줄을 잃었을 수 있는 차례 — 한 차례 글 상한(TALK_LIMITS.historyText)에 닿았는데 줄인 표시가 없다(이 자르기를 거치지 않고 앞에서부터 잘렸다).
 * 이 자르기를 거친 차례(표시 있음)는 카드 줄이 남아 있다. 카드 자리 규칙은 이런 차례가 있으면 위쪽 후보 '없음'을 모름으로 본다
 */
export const historyTurnCut = (text: string): boolean => text.length >= TALK_LIMITS.historyText && !text.includes(HISTORY_CLIP_MARK);
