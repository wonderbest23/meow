/*
 * 대화 칸 한 줄 목록(timeline) — 대화 칸에 보이는 모든 말을 한 목록으로 세우는 규칙.
 *
 * 대화에 보이는 말은 두 군데서 온다.
 *  - 저장된 말(stored): 서버 대화 기록(snapshot.coach.messages). 서버가 정한 순서가 곧 순서다.
 *  - 화면 전용 말(local): AI 한마디 · '대화로 고치기' 카드 · 기다리는 요청 · 단계 안내 · 작업 기록 · 마무리 카드 등.
 *    서버에 저장하지 않아 대화 기록에 자리가 없다.
 * 예전엔 화면 전용 말을 '대화 기록 뒤' 같은 고정 자리에 따로 그려서, 나중에 저장된 답이 먼저 생긴 화면 전용 말 위로 끼어들었다
 * (2026-11-30 '메이플': 첫 말에 바로 흐른 AI 한마디 위로 '이런 사업을 잡아 봤어요'가 올라왔다). 이제 둘을 이 함수 하나로 섞는다.
 *
 * 화면 전용 말의 자리:
 *  1. after — 생길 때 대화 기록의 마지막 말(없으면 TIMELINE_START)(또는 '이 말에 대한 답'인 그 말) 번호. 그 말 바로 뒤, 그 뒤에 저장된 말보다 앞.
 *     기기 시계와 서버 시계가 달라도 순서가 틀리지 않는다(번호로 잇기 때문).
 *  2. at — after 가 없거나 그 말이 사라졌으면 시각으로: 그 시각보다 늦게 저장된 첫 말 앞.
 *  3. 둘 다 없으면 저장된 말 맨 뒤.
 *  같은 자리의 화면 전용 말끼리는 rank → at → 넣은 순서.
 * 끝(end) 고정: 지금 질문 카드 · 입력 중 표시 · 상태 줄 — 늘 목록 맨 끝, rank 순서.
 */

export type TimelinePlace =
  | { kind: "stored"; at: number }
  | { kind: "local"; after?: string | null; at?: number | null; rank?: number }
  | { kind: "end"; rank: number };

export type TimelineEntry<T> = { key: string; place: TimelinePlace; value: T };

/** after 이름표 — 저장된 말이 하나도 없을 때 생긴 화면 전용 말(저장된 말 맨 앞) */
export const TIMELINE_START = "@start";

/** 시각 글('2026-11-30T…')을 숫자로 — 못 읽으면 NaN(시각 규칙을 쓰지 않는다) */
export function timelineTime(at: string | number | null | undefined): number {
  if (typeof at === "number") return at;
  return at ? Date.parse(at) : NaN;
}

export function orderTimeline<T>(entries: ReadonlyArray<TimelineEntry<T>>): Array<TimelineEntry<T> & { region: "history" | "end" }> {
  const stored = entries.filter(entry => entry.place.kind === "stored");
  const index = new Map(stored.map((entry, position) => [entry.key, position]));
  // slot: 이 저장된 말(번호) 바로 뒤에 온다. -1 은 저장된 말 맨 앞
  const slots = new Map<number, Array<{ entry: TimelineEntry<T>; order: number }>>();
  entries.forEach((entry, order) => {
    const place = entry.place;
    if (place.kind !== "local") return;
    let slot = stored.length - 1;
    const anchored = place.after != null ? index.get(place.after) : undefined;
    if (place.after === TIMELINE_START) slot = -1;
    else if (anchored !== undefined) slot = anchored;
    else if (place.at != null && Number.isFinite(place.at)) {
      const later = stored.findIndex(item => (item.place as { at: number }).at > place.at!);
      slot = later < 0 ? stored.length - 1 : later - 1;
    }
    const list = slots.get(slot) ?? [];
    list.push({ entry, order });
    slots.set(slot, list);
  });
  const sortKey = (item: { entry: TimelineEntry<T>; order: number }) => {
    const place = item.entry.place as Extract<TimelinePlace, { kind: "local" }>;
    return { rank: place.rank ?? 0, at: place.at != null && Number.isFinite(place.at) ? place.at : Infinity, order: item.order };
  };
  const sorted = (slot: number) => (slots.get(slot) ?? []).sort((a, b) => {
    const x = sortKey(a), y = sortKey(b);
    return x.rank - y.rank || (x.at === y.at ? 0 : x.at < y.at ? -1 : 1) || x.order - y.order;
  }).map(item => ({ ...item.entry, region: "history" as const }));
  const result: Array<TimelineEntry<T> & { region: "history" | "end" }> = [...sorted(-1)];
  stored.forEach((entry, position) => { result.push({ ...entry, region: "history" }, ...sorted(position)); });
  const ends = entries.map((entry, order) => ({ entry, order })).filter(item => item.entry.place.kind === "end")
    .sort((a, b) => (a.entry.place as { rank: number }).rank - (b.entry.place as { rank: number }).rank || a.order - b.order);
  for (const item of ends) result.push({ ...item.entry, region: "end" });
  return result;
}

/**
 * 사업 방향 결과 카드의 자리(2026-12-01 사장님: "채팅 다시 치면 기존 내용들 다 사라지고… 그대로 채팅이 이어져야 하는데").
 * 예전엔 결과 카드가 '지금 차례'라서 늘 대화 맨 끝(end)에 붙었다 — 결과를 본 뒤 묻는 말을 보내면 그 말과 답이 카드 위로 쌓이고,
 * 카드는 답이 끝날 때 맨 아래에 새로 그려졌다. 이제 카드는 정리를 마친 그 자리에 남고, 뒤에 나눈 대화는 카드 아래로 이어진다.
 *  - madeAt(정리를 마친 시각)이 있으면 그 시각 자리.
 *  - 예전 기록(madeAt 없음): 마지막으로 답한 질문의 말 뒤, 그다음 손님 말 앞 — 정리는 마지막 답 뒤에 시작되고, 결과 뒤 대화는 손님 말로 시작한다.
 *  - 둘 다 못 찾으면 예전처럼 끝.
 */
export function designResultPlace(snapshot: {
  coach: { design?: { madeAt?: string } | null; messages: ReadonlyArray<{ id: string; role: string }> };
  intake: { answers: Record<string, { messageId?: string } | undefined> };
}): TimelinePlace {
  const madeAt = timelineTime(snapshot.coach.design?.madeAt);
  if (Number.isFinite(madeAt)) return { kind: "local", at: madeAt, rank: 0 };
  const answered = new Set(Object.values(snapshot.intake.answers).map(answer => answer?.messageId).filter((id): id is string => !!id));
  const messages = snapshot.coach.messages;
  let last = -1;
  messages.forEach((message, index) => { if (answered.has(message.id)) last = index; });
  if (last < 0) return { kind: "end", rank: 18 };
  // 답과 함께 적은 말('<답 번호>:context')은 그 답의 일부라 건너뛴다
  const nextUser = messages.findIndex((message, index) => index > last && message.role === "user" && !message.id.endsWith(":context"));
  return { kind: "local", after: messages[(nextUser < 0 ? messages.length : nextUser) - 1].id, rank: 0 };
}
