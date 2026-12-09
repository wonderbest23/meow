import type { TalkCard, TalkMessage } from "./protocol";

/*
 * 대화 카드를 어느 말 아래에 그릴지 — 한 곳. 카드는 늘 '보이는 말' 아래에 놓인다.
 * 2026-12-09 손님 대화 점검 2차 13: 일 카드(승인 요청)가 시간 순서대로 옮겨 간 자리가 숨은 말(줄 섰던 부탁을 다시 보낸 숨은 차례 · 결과 차례 · 할 말 없는 답)이라
 *   화면이 그 말을 건너뛰며 카드까지 함께 버렸다 — 기다리는 일의 승인 카드가 화면에 없었다.
 *   일 카드(placeAt 이 있는 카드)  카드를 낸 말부터, 그 카드의 마지막 일(placeAt) 이전에 온 말 가운데 마지막 '보이는' 말 아래
 *   그 밖의 카드                  카드를 낸 말이 숨은 말이면 그 앞의 보이는 말(없으면 뒤의 첫 보이는 말) 아래
 *   보이는 말이 하나도 없으면 옮기지 않는다(그릴 자리가 없다)
 * 규칙 시험: scripts/rule-blocked-turn-visible.test.ts
 */
export type CardPlaces = { moved: Map<string, TalkCard[]>; movedOut: Set<string> };

export function cardPlaces(messages: readonly TalkMessage[], opts: { hidden: (message: TalkMessage) => boolean; placeAt: (card: TalkCard) => number }): CardPlaces {
  const moved = new Map<string, TalkCard[]>(), movedOut = new Set<string>();
  const visible = messages.map((message) => !opts.hidden(message));
  const lastVisibleUpTo = (index: number) => { for (let i = index; i >= 0; i--) if (visible[i]) return i; return -1; };
  const firstVisibleFrom = (index: number) => { for (let i = index; i < messages.length; i++) if (visible[i]) return i; return -1; };
  messages.forEach((message, index) => {
    for (const card of message.cards ?? []) {
      const placeAt = card.kind === "work" ? opts.placeAt(card) : 0;
      let last = index;
      if (placeAt) for (let next = index + 1; next < messages.length && messages[next].at <= placeAt; next++) last = next;
      let to = lastVisibleUpTo(last);
      if (to < 0) to = firstVisibleFrom(last);
      if (to >= 0 && to !== index) {
        movedOut.add(card.id);
        const at = messages[to].id;
        moved.set(at, [...(moved.get(at) ?? []), card]);
      }
    }
  });
  return { moved, movedOut };
}
