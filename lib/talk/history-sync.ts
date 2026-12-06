import type { TalkCard, TalkMessage } from "./protocol";
import { cleanTalkMessages, shownTalk, TALK_KEEP } from "./storage";
import { workPlaceAt } from "./thinking";
import { deviceHiddenBefore, rememberHiddenBefore } from "../visibility/hidden-before";

/*
 * 대화 화면이 열릴 때 서버 기록과 이 기기 기록을 합친다(app/plan/talk/Talk.tsx). 서버가 기준이다.
 *   같은 번호의 말은 서버 것(글 · 상태). 단, 일 카드의 작업 번호 · 결과는 화면이 작업 서버에서 받아 적으므로 기기 쪽이 더 나아가 있으면 기기 카드를 쓰고 서버에 올린다.
 *   기기에만 있는 말은 시각 자리에 끼우고 서버에 올린다. 보내지 못한 말(sendError)은 이 기기에만 남는다(올리지 않는다).
 * 서버 기록이 꺼져 있거나(enabled:false) 받지 못하면 화면은 지금처럼 기기 기록만 쓴다.
 * 규칙 시험: scripts/talk-history.test.ts
 */
/** AI 답의 말 번호 — 손님 말 번호에 '-a'. 화면(Talk.tsx)과 서버 기록(/api/talk)이 같은 번호를 써서 두 기록이 한 줄로 맞는다 */
export const talkAnswerId = (clientMsgId: string) => `${clientMsgId}-a`;
/** sending: 아직 만드는 중인 AI 답 번호(lib/talk/finish-turn.ts) · logEpoch: 대화 번호를 켰을 때(TALK_SEQ_ENABLED)만 — lib/talk/seq.ts */
export type ServerTalk = { enabled: true; messages: TalkMessage[]; readSeq: number; lastSeq: number; sending?: string[]; logEpoch?: number } | { enabled: false };

/** 일 카드가 얼마나 나아갔나 — 결과가 있으면 2, 작업 번호가 있으면 1, 같으면 마지막 소식 시각 */
const progress = (cards: readonly TalkCard[] | undefined) => (cards ?? []).reduce((sum, card) => sum + ((card.kind === "work" || card.kind === "task") && card.outcome ? 2 : 0) + (card.kind === "work" && card.runId ? 1 : 0), 0);
/* 일 카드의 생각하는 중 덩어리(걸음)가 더 쌓였어도 기기 쪽이 앞선 것이다(lib/talk/thinking.ts workPlaceAt) */
const lastAt = (cards: readonly TalkCard[] | undefined) => Math.max(0, ...(cards ?? []).map((card) => (card.kind === "work" ? workPlaceAt(card) : 0)));
const deviceAhead = (device: TalkMessage, server: TalkMessage) => {
  if (!device.cards?.length) return false;
  const a = progress(device.cards), b = progress(server.cards);
  return a > b || (a === b && lastAt(device.cards) > lastAt(server.cards));
};

/** cut: 기준 시각(서버가 알려 준 hiddenBefore) — 그 전 기기 말은 합치지도 올리지도 않는다(기기 사본은 lib/talk/storage.ts 가 덮기 전에 남긴다) */
export function mergeTalk(server: readonly TalkMessage[], allDevice: readonly TalkMessage[], cut: Date | null = deviceHiddenBefore()): { merged: TalkMessage[]; upload: TalkMessage[] } {
  const device = shownTalk([...allDevice], cut);
  const onServer = new Map(server.map((message) => [message.id, message]));
  const upload: TalkMessage[] = [];
  const merged: TalkMessage[] = server.map((message) => {
    const mine = device.find((item) => item.id === message.id);
    // 첨부 이름 · 말풍선 반응 · 손님 말의 출처(lib/talk/from.ts)는 이 기기에만 있다(서버 기록에 칸이 없다) — 서버 말에 옮겨 붙인다
    const local = { ...(mine?.files?.length ? { files: mine.files } : {}), ...(mine?.reactions?.length ? { reactions: mine.reactions } : {}),
      // 생각하는 중 덩어리 — 서버 줄에 없으면(예전 답 · 아직 만드는 중) 이 기기 것을 남긴다
      ...(mine?.thinking && !message.thinking ? { thinking: mine.thinking } : {}),
      ...(mine?.from ? { from: mine.from } : {}) };
    if (mine && deviceAhead(mine, message)) { const better = { ...message, cards: mine.cards }; upload.push(better); return { ...better, ...local }; }
    return { ...message, ...local };
  });
  for (const message of device) {
    if (onServer.has(message.id)) continue;
    // 시각 자리에 끼운다(서버 말끼리의 순서는 그대로)
    const at = merged.findIndex((item) => item.at > message.at);
    if (at < 0) merged.push(message); else merged.splice(at, 0, message);
    if (!message.sendError) upload.push(message);
  }
  return { merged: cleanTalkMessages(merged).slice(-TALK_KEEP), upload: cleanTalkMessages(upload) };
}

/* ───────── 화면 → /api/talk/history ───────── */
const query = (planId: string | null) => (planId ? `?planId=${encodeURIComponent(planId)}` : "");
/** 서버 기록이 꺼져 있다고 들었으면 이 화면에서는 더 묻지 않는다 */
let off = false;
export const serverTalkOff = () => off;

export async function fetchServerTalk(planId: string | null): Promise<ServerTalk> {
  if (off) return { enabled: false };
  try {
    const res = await fetch(`/api/talk/history${query(planId)}`, { cache: "no-store" });
    const body = res.ok ? await res.json() as { enabled?: boolean; messages?: unknown; readSeq?: number; lastSeq?: number; sending?: unknown; logEpoch?: unknown } : null;
    if (!body?.enabled) { if (res.ok) off = true; return { enabled: false }; }
    // 기준 시각 — 서버가 숨긴 말을 이 기기 저장본에서도 뺀다(값이 없다는 답이면 기준을 지운다 = 되돌림)
    rememberHiddenBefore((body as { hiddenBefore?: unknown }).hiddenBefore);
    const sending = (Array.isArray(body.sending) ? body.sending : []).filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id)).slice(0, 20);
    return { enabled: true, messages: cleanTalkMessages(body.messages), readSeq: Number(body.readSeq) || 0, lastSeq: Number(body.lastSeq) || 0, sending, ...(Number.isInteger(body.logEpoch) && (body.logEpoch as number) > 0 ? { logEpoch: body.logEpoch as number } : {}) };
  } catch { return { enabled: false }; }
}

/** 올리기 · 읽음 · 되돌리기 — 실패해도 화면은 그대로(기기 기록이 남는다) */
export function pushServerTalk(planId: string | null, body: { messages?: TalkMessage[]; read?: number; rewind?: string }) {
  if (off || (!body.messages?.length && !body.read && !body.rewind)) return;
  void fetch("/api/talk/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(planId ? { planId } : {}), ...body }) }).catch(() => undefined);
}
/** 새 대화(?new=1) — 서버의 '사업 전' 대화도 비운다 */
export function clearServerNewTalk() {
  if (off) return;
  void fetch("/api/talk/history", { method: "DELETE" }).catch(() => undefined);
}
