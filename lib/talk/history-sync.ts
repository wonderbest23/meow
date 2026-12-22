import type { TalkCard, TalkMessage } from "./protocol";
import { cleanTalkMessages, shownTalk, TALK_KEEP } from "./storage";
import { workPlaceAt } from "./thinking";
import { TALK_OWNER_CHANGED_CODE, TALK_OWNER_HEADER } from "./device-owner";
import { deviceHiddenBefore, rememberHiddenBefore } from "../visibility/hidden-before";

/*
 * 대화 화면이 열릴 때 서버 기록과 이 기기 기록을 합친다(app/plan/talk/Talk.tsx). 서버가 기준이다.
 *   같은 번호의 말은 서버 것(글 · 상태). 단, 일 카드의 작업 번호 · 결과는 화면이 작업 서버에서 받아 적으므로 기기 쪽이 더 나아가 있으면 기기 카드를 쓰고 서버에 올린다.
 *   기기에만 있는 말은 시각 자리에 끼우고 서버에 올린다. 보내지 못한 말(sendError)은 이 기기에만 남는다(올리지 않는다).
 *   서버가 꽉 찬 창을 줬으면 그보다 앞선 기기 말(서버가 덜어 낸 줄)은 버린다 · 시각이 한참 앞선 서버 줄은 그 시각 자리에 그린다(inTimeOrder — 12차).
 * 서버 기록이 꺼져 있거나(enabled:false) 받지 못하면 화면은 지금처럼 기기 기록만 쓴다.
 * 규칙 시험: scripts/talk-history.test.ts
 */
/** AI 답의 말 번호 — 손님 말 번호에 '-a'. 화면(Talk.tsx)과 서버 기록(/api/talk)이 같은 번호를 써서 두 기록이 한 줄로 맞는다 */
export const talkAnswerId = (clientMsgId: string) => `${clientMsgId}-a`;
/** sending: 아직 만드는 중인 AI 답 번호(lib/talk/finish-turn.ts) · logEpoch: 대화 번호를 켰을 때(TALK_SEQ_ENABLED)만 — lib/talk/seq.ts */
export type ServerTalk = { enabled: true; messages: TalkMessage[]; readSeq: number; lastSeq: number; sending?: string[]; logEpoch?: number; /** 번호로 이어 받을 때(afterSeq) 한 쪽보다 더 있다 */ hasMore?: boolean } | { enabled: false };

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
      // 이 기기가 끝까지 잰 덩어리가 있으면 그것이 이긴다 — 'N초 동안 생각함'은 손님이 보낸 때부터 답이 보인 때까지 이 기기가 잰 값 하나(서버 줄은 서버가 받은 때부터 재서 더 짧다 ·
      // 합칠 때 서버 값으로 바뀌어 다 끝난 답의 숫자가 7초 → 4초로 바뀌었다, 2026-12-09 점검 5차 H — scripts/rule-thinking-time-fixed.test.ts)
      ...(mine?.thinking && (!message.thinking || mine.thinking.endedAt) ? { thinking: mine.thinking } : {}),
      // 줄 선 부탁 — 서버 줄에 없으면(서버가 적기 전 · 예전 줄) 이 기기 것을 남긴다(lib/talk/work-line-keep.ts)
      ...(mine?.queued?.length && !message.queued?.length ? { queued: mine.queued } : {}),
      ...(mine?.from ? { from: mine.from } : {}) };
    if (mine && deviceAhead(mine, message)) { const better = { ...message, cards: mine.cards }; upload.push(better); return { ...better, ...local }; }
    return { ...message, ...local };
  });
  // 서버가 꽉 찬 창(상한 200줄)을 줬으면 그보다 앞선 기기 말은 서버가 덜어 낸 줄이다 — 올리지도 그리지도 않고 기기 사본에서도 뺀다(보내지 못한 말만 남는다).
  //   경계는 서버의 가장 낮은 번호 줄(server[0])의 시각 — 서버 올리기(lib/talk/history.ts upload)와 같은 경계(2026-12-10 점검 12차 · scripts/rule-trimmed-lines-stay-gone.test.ts)
  const floor = server.length >= TALK_KEEP ? server[0]!.at : -Infinity;
  for (const message of device) {
    if (onServer.has(message.id)) continue;
    if (message.at < floor && !message.sendError) continue;
    // 시각 자리에 끼운다(서버 말끼리의 순서는 그대로)
    const at = merged.findIndex((item) => item.at > message.at);
    if (at < 0) merged.push(message); else merged.splice(at, 0, message);
    if (!message.sendError) upload.push(message);
  }
  return { merged: inTimeOrder(cleanTalkMessages(merged)).slice(-TALK_KEEP), upload: cleanTalkMessages(upload) };
}

/** 기기 · 서버 시계가 어긋날 수 있는 만큼 — 이보다 작게 앞선 줄은 번호 차례 그대로(답이 질문 위로 올라가지 않게) */
export const TALK_RENDER_SKEW_MS = 2 * 60_000;
/**
 * 그리는 차례 — 서버 번호 차례를 지키되, 시각이 앞 줄보다 TALK_RENDER_SKEW_MS 넘게 앞선 줄(늦게 올라와 새 번호를 받은 기기 말)은 그 시각 자리로 옮긴다.
 * 기기가 올린 줄은 그보다 새 줄 아래에 그려지지 않는다(2026-12-10 점검 12차 — 옛 손님 말 · 옛 답이 대화 맨 아래에 보였다)
 */
export function inTimeOrder(messages: readonly TalkMessage[]): TalkMessage[] {
  const out: TalkMessage[] = [];
  for (const message of messages) {
    const at = out.findIndex((item) => item.at > message.at + TALK_RENDER_SKEW_MS);
    if (at < 0) out.push(message); else out.splice(at, 0, message);
  }
  return out;
}

/**
 * 빈 곳만 받은 말(실시간 — lib/talk/live-apply.ts)을 지금 대화에. 같은 번호의 말은 서버 것으로(이 기기에만 있는 첨부 이름 · 반응 · 덩어리 · 더 나아간 일 카드는 mergeTalk 그대로),
 * 새 말은 번호 차례 자리에(번호 없는 이 기기 말과는 시각으로 견준다). 올리지 않는다 — 올릴 것은 다음 합치기(syncServer)가 맡는다
 */
export function mergeTalkDelta(current: readonly TalkMessage[], delta: readonly TalkMessage[]): TalkMessage[] {
  const ids = new Set(delta.map((message) => message.id));
  const { merged } = mergeTalk(delta, current.filter((message) => ids.has(message.id)), null);
  const byId = new Map(merged.map((message) => [message.id, message]));
  const out = current.map((message) => byId.get(message.id) ?? message);
  for (const message of merged) {
    if (current.some((item) => item.id === message.id)) continue;
    const before = (item: TalkMessage) => (item.seq !== undefined && message.seq !== undefined ? item.seq < message.seq : item.at <= message.at);
    let at = out.length;
    while (at > 0 && !before(out[at - 1])) at -= 1;
    out.splice(at, 0, message);
  }
  return cleanTalkMessages(out).slice(-TALK_KEEP);
}

/* ───────── 화면 → /api/talk/history ───────── */
const query = (planId: string | null, afterSeq?: number) => { const params = new URLSearchParams(); if (planId) params.set("planId", planId); if (afterSeq) params.set("afterSeq", String(afterSeq)); const text = params.toString(); return text ? `?${text}` : ""; };
/** 서버 기록이 꺼져 있다고 들었으면 이 화면에서는 더 묻지 않는다 */
let off = false;
export const serverTalkOff = () => off;
/*
 * 이 화면이 올리는 대화의 주인 — 서버가 확인해 준 지금 계정(대화 화면이 열 때 정한다 · lib/talk/device-owner.ts).
 * 정해지지 않았으면 올리지도 지우지도 않는다. 올릴 때는 주인을 함께 보내, 그사이 로그인이 다른 계정으로 바뀌었으면 서버가 받지 않는다
 * (이 기기에 남긴 계정의 것이 다른 계정의 서버 기록으로 올라가지 않게 — scripts/rule-device-talk-owner.test.ts).
 */
let owner: string | null = null;
export function talkUploadsAs(account: string | null) { owner = account; }

/*
 * 주인을 싣는 한 길 — 화면에 있던 대화 내용을 서버로 싣거나(POST /api/talk 의 history) 계정의 대화 기록을 바꾸는(/api/talk/history 올리기 · 지우기) 요청은 모두 이 함수로 보낸다.
 *   싣는 값   그 화면의 주인(서버가 화면을 그릴 때 확인한 계정) — 대화 화면은 위 talkUploadsAs 가 정한 값 한 곳, 다른 화면(내 설정의 지우기)은 자기가 받은 값을 as 로 넘긴다.
 *             머리줄에 싣는다(주소에는 싣지 않는다). 주인이 정해지지 않았으면 싣지 않는다 — 서버는 지금처럼 받는다
 *   서버      그 주인이 지금 로그인한 계정과 다르면 받지 않는다(409 TALK_OWNER_CHANGED — lib/talk/owner-refusal.ts)
 *   그 답에는 서버 확인을 다시 받아, 정말 계정이 바뀌었으면 기존 계정 바뀜 처리로 화면이 스스로 지금 계정 화면이 된다
 *             (lib/plan-builder/plan-store.ts recheckScreenOwner — 한 화면에서 새로 고침은 많아야 한 번 · 같은 계정이면 그대로 둔다)
 * 답은 그대로 돌려준다(부른 쪽이 상태 · 몸통을 읽는다). 이 파일은 서버 코드도 읽으므로(talkAnswerId) 화면 저장소 모듈은 그때 가서 부른다.
 * 빠뜨린 자리는 규칙 시험이 소스에서 찾는다: scripts/rule-device-talk-owner.test.ts 규칙 6 · scripts/talk-write-scan.ts
 */
export async function talkWrite(url: string, init: RequestInit, as: string | null = owner): Promise<Response> {
  const headers = new Headers(init.headers);
  if (as) headers.set(TALK_OWNER_HEADER, as);
  const res = await fetch(url, { ...init, headers });
  if (as && res.status === 409) {
    void res.clone().json()
      .then((body: { error?: { code?: unknown } } | null) => (body?.error?.code === TALK_OWNER_CHANGED_CODE ? import("../plan-builder/plan-store").then((store) => store.recheckScreenOwner(as)) : false))
      .catch(() => false);
  }
  return res;
}

/** afterSeq: 그 번호 뒤만(실시간 빈 곳 받기 — 대화 번호가 켜졌을 때만 서버가 따른다) */
export async function fetchServerTalk(planId: string | null, afterSeq?: number): Promise<ServerTalk> {
  if (off) return { enabled: false };
  try {
    const res = await fetch(`/api/talk/history${query(planId, afterSeq)}`, { cache: "no-store" });
    const body = res.ok ? await res.json() as { enabled?: boolean; messages?: unknown; readSeq?: number; lastSeq?: number; sending?: unknown; logEpoch?: unknown; hasMore?: unknown } : null;
    if (!body?.enabled) { if (res.ok) off = true; return { enabled: false }; }
    // 기준 시각 — 서버가 숨긴 말을 이 기기 저장본에서도 뺀다(값이 없다는 답이면 기준을 지운다 = 되돌림)
    rememberHiddenBefore((body as { hiddenBefore?: unknown }).hiddenBefore);
    const sending = (Array.isArray(body.sending) ? body.sending : []).filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id)).slice(0, 20);
    return { enabled: true, messages: cleanTalkMessages(body.messages), readSeq: Number(body.readSeq) || 0, lastSeq: Number(body.lastSeq) || 0, sending, ...(Number.isInteger(body.logEpoch) && (body.logEpoch as number) > 0 ? { logEpoch: body.logEpoch as number } : {}), ...(body.hasMore === true ? { hasMore: true } : {}) };
  } catch { return { enabled: false }; }
}

/** 올리기 · 읽음 · 되돌리기 — 실패해도 화면은 그대로(기기 기록이 남는다) */
export function pushServerTalk(planId: string | null, body: { messages?: TalkMessage[]; read?: number; rewind?: string }) {
  if (off || !owner || (!body.messages?.length && !body.read && !body.rewind)) return;
  void talkWrite("/api/talk/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(planId ? { planId } : {}), ...body, owner }) }).catch(() => undefined);
}
/** 새 대화(?new=1) — 서버의 '사업 전' 대화도 비운다. 주인을 싣는다: 로그인이 다른 계정으로 바뀐 줄 모르는 옛 화면이 지금 계정의 대화를 비우지 않게 */
export function clearServerNewTalk() {
  if (off || !owner) return;
  void talkWrite("/api/talk/history", { method: "DELETE" }).catch(() => undefined);
}
