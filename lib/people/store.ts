/*
 * 사람 탭(/plan/people)의 사람 목록 — 이 기기에만 저장한다(localStorage). 운영 DB 표 · 서버에는 올리지 않는다(2026-12-04 지시: 저장은 이 기기까지만).
 * 묶음은 둘(직원 · 거래처)로 고정 — 참고 앱의 '새 묶음'은 우리에 없다. 직원 연결(업무 이어받기)은 따로 설계 중이라 여기에는 이름과 묶음만 둔다.
 * 저장본이 망가졌거나 모양이 틀린 줄은 버리고 읽는다(화면이 깨지지 않게). 규칙 시험: scripts/five-tabs-measured.test.ts
 * 이름 속 숨은 방향 글자는 저장할 때 · 읽을 때 지운다(명세 05 R-SHARE-2, lib/text/bidi.ts — 규칙 시험 scripts/bidi-names.test.ts)
 */
import { stripBidiControls } from "../text/bidi";

export const PEOPLE_KEY = "oneulstart:people:v1";
export const PEOPLE_GROUPS = [
  { id: "staff", label: "직원" },
  { id: "partner", label: "거래처" },
] as const;
export type PeopleGroupId = (typeof PEOPLE_GROUPS)[number]["id"];
export type Person = { id: string; name: string; group: PeopleGroupId; at: number };
export type PeopleStorage = Pick<Storage, "getItem" | "setItem">;
export const PERSON_NAME_MAX = 40;

const groupIds = new Set<string>(PEOPLE_GROUPS.map((group) => group.id));
const isPerson = (value: unknown): value is Person => {
  const row = value as Partial<Person> | null;
  return !!row && typeof row.id === "string" && typeof row.name === "string" && row.name.trim().length > 0 && typeof row.group === "string" && groupIds.has(row.group) && typeof row.at === "number";
};

export function readPeople(storage: PeopleStorage): Person[] {
  try {
    const rows = JSON.parse(storage.getItem(PEOPLE_KEY) ?? "[]");
    return Array.isArray(rows) ? rows.filter(isPerson).map((person) => ({ ...person, name: stripBidiControls(person.name) })).filter((person) => person.name.trim().length > 0) : [];
  } catch { return []; }
}

function write(storage: PeopleStorage, people: Person[]) {
  try { storage.setItem(PEOPLE_KEY, JSON.stringify(people)); } catch { /* 저장 칸이 꽉 찼으면 이번 화면에만 남는다 */ }
}

/** 이름(앞뒤 빈칸 뺀 1~40자)과 묶음이 맞으면 더하고 그 사람을, 아니면 null */
export function addPerson(storage: PeopleStorage, input: { name: string; group: PeopleGroupId }, now = Date.now()): Person | null {
  const name = stripBidiControls(input.name).trim().replace(/\s+/g, " ");
  if (!name || name.length > PERSON_NAME_MAX || !groupIds.has(input.group)) return null;
  const person: Person = { id: `p_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`, name, group: input.group, at: now };
  write(storage, [...readPeople(storage), person]);
  return person;
}

export function removePerson(storage: PeopleStorage, id: string) {
  write(storage, readPeople(storage).filter((person) => person.id !== id));
}

/** 이름이나 묶음 이름에 찾는 말이 들어 있는 사람만 */
export function searchPeople(people: Person[], query: string): Person[] {
  const words = query.trim().toLowerCase();
  if (!words) return people;
  const label = (group: PeopleGroupId) => PEOPLE_GROUPS.find((item) => item.id === group)?.label ?? "";
  return people.filter((person) => person.name.toLowerCase().includes(words) || label(person.group).includes(words));
}
