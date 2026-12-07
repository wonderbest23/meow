import type { FriendView, LinkState } from "./friends-config";
import { personLevel, type Person, type PersonLevel } from "./store";

/*
 * 사람 한 명 = 관계 종류(직원 · 거래처 · 친구) + 공개 단계(1~4) + 말하지 말 것(한 마디) + 막힘 — 한 표.
 *   직원 · 거래처는 이 기기에 적어 둔 사람(lib/people/store.ts), 친구는 계정끼리 맺은 줄(lib/people/friends.ts · 표 people_links).
 *   두 곳에서 온 사람을 여기서 같은 모양으로 맞춘다. AI 가 사람 일을 맡거나 남에게 나를 말할 때는 이 표만 읽는다(사람마다 규칙 따로 없음).
 * 규칙 시험: scripts/people-friends.test.ts 나)
 */
export const PERSON_KINDS = ["staff", "partner", "friend"] as const;
export type PersonKind = (typeof PERSON_KINDS)[number];
export type PeopleRow = {
  key: string;
  kind: PersonKind;
  name: string;
  /** 남이 나에 대해 물을 때 내 AI 가 말하는 범위 — 없으면 가장 좁은 1 */
  level: PersonLevel;
  /** 막은 사람 — AI 가 이 사람 일을 맡지 않고, 나에 대해 아무것도 말하지 않는다 */
  blocked: boolean;
  /** 이 사람에게 말하지 말 것(내가 적은 한 마디) — 단계 안에서도 빼는 것. 친구 줄에만, 없으면 빈 글 */
  brief: string;
  /** device = 이 기기에 적은 사람 · 친구 줄은 그 상태(sent · received · friends · blocked) */
  state: "device" | LinkState;
};

const level = (value: unknown): PersonLevel => personLevel({ level: value as PersonLevel });

export function peopleRows(device: ReadonlyArray<Person>, friends: ReadonlyArray<FriendView>): PeopleRow[] {
  const rows: PeopleRow[] = device.map((person) => ({ key: `d:${person.id}`, kind: person.group, name: person.name, level: personLevel(person), blocked: person.blocked === true, brief: "", state: "device" }));
  for (const friend of friends) {
    const friends = friend.state === "friends";
    rows.push({ key: `f:${friend.link}`, kind: "friend", name: friend.name, level: friends ? level(friend.level) : 1, blocked: friend.state === "blocked", brief: friends ? friend.brief : "", state: friend.state });
  }
  return rows;
}

/** 내 AI 가 이 사람에게 나에 대해 말해도 되는 단계 — 막은 사람 0(아무것도), 친구가 아닌 계정 줄(요청 중)은 가장 좁은 1 */
export const disclosureLevel = (row: Pick<PeopleRow, "blocked" | "level" | "state">): 0 | PersonLevel =>
  row.blocked ? 0 : row.state === "sent" || row.state === "received" ? 1 : row.level;
