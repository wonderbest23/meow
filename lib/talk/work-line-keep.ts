import type { TalkMessage } from "./protocol";
import type { QueuedAsk } from "./queued-asks";
import { QUEUED_GOAL_CHARS, QUEUED_PER_TURN } from "./work-line";

/*
 * 줄 선 부탁을 대화 기록에 남긴다 — 앱을 닫았다 열어도(다른 기기 · 새로 고침 · 서버가 끝까지 한 차례) 줄이 사라지지 않게.
 * 줄은 화면 메모리(Talk.tsx asks)가 아니라 대화 기록에서 나온다:
 *   손님 말 queued   그 말에서 줄 선 부탁들(앞 일 번호 · 목표 문장 · 순서). 화면이 queued 흐름을 받을 때 적고(기기 저장본),
 *                    서버도 같은 흐름을 보고 그 손님 말 줄의 meta 에 적는다(lib/talk/history.ts talkTurnRecorder — 새 표 · 칸 없음, 있는 meta 칸).
 *   숨은 차례 again  다시 보낸 차례는 again.key = "{줄 선 말 번호}:{순서}" 를 단다 — 이 열쇠가 기록에 있으면 그 항목은 이미 다시 갔다.
 *                    (글로 견주지 않는다: 서버는 손님 글의 번호를 가려 적으므로 기기 글과 다를 수 있다. 열쇠가 없는 예전 차례만 글로 견준다)
 *   다시 세우기       기록에서 아직 다시 가지 않은 항목(keptAsks)을 줄에 다시 세운다. 하루(QUEUED_KEEP_MS)가 지난 부탁은 손님이 잊었을 수 있어 다시 세우지 않는다.
 * DB meta 칸은 2048바이트 상한(supabase/migrations/20261205130000_talk_history.sql) — 줄 항목은 남은 자리에 맞게 목표 문장을 줄이고, 그래도 안 들면 뒤 항목부터 뺀다.
 * 규칙 시험: scripts/talk-work-line-keep.test.ts
 */
export type TalkQueued = { runId: string; /** 다시 보낼 목표 문장(120자 안팎) */ goal?: string; /** 그 차례에서 줄 선 순서(1부터) */ order: number };
export type TalkAgain = { of: string; /** 다시 보낸 항목 — "{줄 선 말 번호}:{순서}" */ key?: string };

/** 이만큼 지난 줄 선 부탁은 앱을 다시 열어도 다시 보내지 않는다(하루) */
export const QUEUED_KEEP_MS = 24 * 60 * 60_000;
/** 서버 meta 칸 상한(2048바이트) 안에서 meta 전체가 쓸 자리 — jsonb 글로 바뀔 때 붙는 빈칸 몫을 남긴다 */
export const QUEUED_META_BYTES = 1900;

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const KEY = /^[A-Za-z0-9_-]{1,80}:[1-9]\d?$/;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export const againKey = (holderId: string, order: number) => `${holderId}:${order}`;

/** 숨은 차례 표시 — 처음 말 번호 + (있으면) 다시 보낸 항목 열쇠. 모양이 틀리면 null */
export function cleanAgain(raw: unknown): TalkAgain | null {
  const again = (raw ?? {}) as Record<string, unknown>;
  if (typeof again.of !== "string" || !ID.test(again.of)) return null;
  return { of: again.of, ...(typeof again.key === "string" && KEY.test(again.key) ? { key: again.key } : {}) };
}

/**
 * 줄 항목 — 모양 · 순서(1~한 차례 상한, 겹치면 앞 것) · 목표 문장 길이를 거른다. mask: 서버에 적을 때 번호 가리기.
 * room: 쓸 수 있는 바이트(서버 meta 칸) — 넘으면 목표 문장을 줄이고, 그래도 넘으면 뒤 항목부터 뺀다
 */
export function cleanQueued(raw: unknown, mask: (text: string) => string = (text) => text, room = QUEUED_META_BYTES): TalkQueued[] {
  const seen = new Set<number>();
  const items = (Array.isArray(raw) ? raw : []).flatMap((item): TalkQueued[] => {
    const entry = (item ?? {}) as Record<string, unknown>;
    const order = entry.order;
    if (typeof entry.runId !== "string" || !ID.test(entry.runId) || typeof order !== "number" || !Number.isInteger(order) || order < 1 || order > QUEUED_PER_TURN || seen.has(order)) return [];
    seen.add(order);
    const goal = typeof entry.goal === "string" ? mask(entry.goal.replace(/\s+/g, " ").trim()).slice(0, QUEUED_GOAL_CHARS) : "";
    return [{ runId: entry.runId, ...(goal ? { goal } : {}), order }];
  }).sort((a, b) => a.order - b.order);
  // 자리에 맞추기 — 목표 문장을 고르게 줄이다가(40자까지), 그래도 넘으면 뒤 항목을 뺀다
  for (let chars = QUEUED_GOAL_CHARS; bytes(items) > room && chars > 40; chars -= 20) for (const item of items) if (item.goal && item.goal.length > chars) item.goal = item.goal.slice(0, chars).trimEnd();
  while (items.length && bytes(items) > room) items.pop();
  return items;
}

/** 손님 말에 줄 항목 하나를 더한다(같은 순서면 바꾼다) */
export function withQueued(message: TalkMessage, item: TalkQueued): TalkMessage {
  if (message.role !== "user") return message;
  const queued = cleanQueued([...(message.queued ?? []).filter((entry) => entry.order !== item.order), item]);
  return queued.length ? { ...message, queued } : message;
}

/** 다시 보낼 글 — 목표 문장, 없으면(예전 항목) 처음 그 말의 글 */
const resendText = (holder: TalkMessage, item: TalkQueued) => item.goal?.trim() || holder.text.trim();

/**
 * 대화 기록에서 아직 다시 가지 않은 줄 항목 — 줄 선 순서대로. 하루가 지났거나 다시 보낼 글이 없는 항목은 빼고,
 * 다시 보낸 차례(again.key 가 같음 · 열쇠 없는 예전 차례는 처음 말 번호 + 글이 같음)가 기록에 있으면 뺀다
 */
export function keptAsks(messages: readonly TalkMessage[], now: number): QueuedAsk[] {
  if (!messages.some((message) => message.queued?.length)) return [];
  const keys = new Set(messages.flatMap((message) => (message.role === "user" && message.again?.key ? [message.again.key] : [])));
  return messages.flatMap((holder, index): QueuedAsk[] => {
    if (holder.role !== "user" || !holder.queued?.length || now - holder.at > QUEUED_KEEP_MS) return [];
    const root = holder.again?.of ?? holder.id;
    return holder.queued.flatMap((item): QueuedAsk[] => {
      const text = resendText(holder, item);
      if (!text || keys.has(againKey(holder.id, item.order))) return [];
      const sentOld = messages.some((later, at) => at > index && later.role === "user" && later.again?.of === root && !later.again.key && later.text.trim() === text);
      return sentOld ? [] : [{ runId: item.runId, id: holder.id, ...(item.goal ? { goal: item.goal } : {}), order: item.order }];
    });
  });
}

/** 지금 줄(화면 메모리)에 없는 항목만 — 같은 말 번호 · 같은 순서면 같은 항목 */
export function newAsks(kept: readonly QueuedAsk[], current: readonly QueuedAsk[]): QueuedAsk[] {
  return kept.filter((ask) => !current.some((item) => item.id === ask.id && item.order === ask.order));
}
