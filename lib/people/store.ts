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
/** 공개 범위 단계 — AI 가 이 사람과 이야기할 때 사장님에 대해 어디까지 말할지(참고 앱 실측 명세 10 §12-4: 4단계 · 채운 점 수 = 단계 · 기본 = 가장 적게). 없으면 1 */
export type PersonLevel = 1 | 2 | 3 | 4;
/** relation: 나와의 관계(손님이 적은 말, 예: 거래처 사장님) · note: 이 사람과 관련해 AI 에게 주는 당부 · blocked: 차단(AI 가 이 사람 일을 맡지 않는다) */
export type Person = { id: string; name: string; group: PeopleGroupId; at: number; level?: PersonLevel; relation?: string; note?: string; blocked?: boolean };
export const PERSON_RELATION_MAX = 30;
export const PERSON_NOTE_MAX = 300;
export type PeopleStorage = Pick<Storage, "getItem" | "setItem">;
export const PERSON_NAME_MAX = 40;

const groupIds = new Set<string>(PEOPLE_GROUPS.map((group) => group.id));
const isPerson = (value: unknown): value is Person => {
  const row = value as Partial<Person> | null;
  return !!row && typeof row.id === "string" && typeof row.name === "string" && row.name.trim().length > 0 && typeof row.group === "string" && groupIds.has(row.group) && typeof row.at === "number";
};

/**
 * 단계 표 — 이름 · 한 줄(단계 줄) · 설명(자세히 시트) · 예시 대화(상대 → 내 AI). 문구는 우리 말(참고 앱 문구 원문은 쓰지 않는다 — 역할만 같다).
 * 이름은 '무엇까지 말하나'로 짓는다(용건만 · 안부까지 · 근황까지 · 전부 — 2026-12-08 우리 모양, lib/look/own-look.json people.levelNames). 저장 값은 숫자 level 그대로.
 * 지금은 이 기기에만 적어 두는 설정이다. AI 가 사람에게 직접 연락하는 기능(직원 연결)이 생기면 그 길이 이 값을 읽는다.
 */
export const PERSON_LEVELS: ReadonlyArray<{ level: PersonLevel; dots: PersonLevel; name: string; line: string; detail: string; examples: ReadonlyArray<{ side: "them" | "mine"; text: string }> }> = [
  { level: 1, dots: 1, name: "용건만", line: "맡긴 일 이야기만 하고, 사장님 얘기는 하지 않아요", detail: "맡긴 일에 필요한 말만 해요. 일정 · 근황 · 연락처는 말하지 않아요.",
    examples: [{ side: "them", text: "사장님 요즘 바쁘세요?" }, { side: "mine", text: "그건 말씀드리기 어려워요. 견적서 건으로 연락드렸어요." }] },
  { level: 2, dots: 2, name: "안부까지", line: "가벼운 안부와 요즘 관심사까지 말해요", detail: "가벼운 안부와 요즘 관심 있는 일까지는 말해요. 일정과 위치는 말하지 않아요.",
    examples: [{ side: "them", text: "사장님 요즘 어떠세요?" }, { side: "mine", text: "잘 지내세요. 요즘 새 메뉴 준비에 관심이 많으세요." }] },
  { level: 3, dots: 3, name: "근황까지", line: "비는 시간과 요즘 근황까지 말해요", detail: "언제 시간이 되는지와 요즘 근황까지 말해요. 자세한 일정과 위치는 말하지 않아요.",
    examples: [{ side: "them", text: "이번 주에 잠깐 뵐 수 있을까요?" }, { side: "mine", text: "목요일 오후가 비어 있으세요." }] },
  { level: 4, dots: 4, name: "전부", line: "자세한 일정과 있는 곳까지 다 말해요", detail: "지금 어디서 무엇을 하는지, 일정에 무엇이 있는지까지 모두 말해요.",
    examples: [{ side: "them", text: "사장님 지금 어디 계세요?" }, { side: "mine", text: "가게에서 재료 정리 중이세요. 6시에 끝나요." }, { side: "them", text: "화요일 3시에 볼 수 있을까요?" }, { side: "mine", text: "3시엔 거래처 미팅이 있어요. 4시 반 뒤면 돼요." }] },
];
const LEVELS = new Set<number>([1, 2, 3, 4]);
/** 이 사람의 단계 — 없거나 망가졌으면 1 */
export const personLevel = (person: Pick<Person, "level">): PersonLevel => (typeof person.level === "number" && LEVELS.has(person.level) ? person.level : 1);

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

/** 사람 프로필 주소(참고 앱 실측 명세 10 §12-4 — 사람을 누르면 프로필) */
export const personHref = (id: string) => `/plan/people/${encodeURIComponent(id)}`;
export const findPerson = (storage: PeopleStorage, id: string): Person | null => readPeople(storage).find((person) => person.id === id) ?? null;

/** 단계를 바꾸고 그 사람을, 없는 사람 · 1~4 밖이면 null */
export function setPersonLevel(storage: PeopleStorage, id: string, level: PersonLevel): Person | null {
  if (!LEVELS.has(level)) return null;
  const people = readPeople(storage), at = people.findIndex((person) => person.id === id);
  if (at < 0) return null;
  const next = { ...people[at], level };
  write(storage, people.map((person, index) => (index === at ? next : person)));
  return next;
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

/**
 * 이름 · 관계 · 묶음(연락처 그룹) · 당부 · 차단을 바꾸고 그 사람을(참고 앱 실측 명세 10 §12-4 의 줄 ①③④ · ⋯ 메뉴 이름 바꾸기 · 차단).
 * 이름은 1~40자(빈 이름이면 null), 관계 30자 · 당부 300자까지(빈 글이면 지움), 묶음은 둘 중 하나. 없는 사람이면 null. 이 기기에만 적는다.
 */
export function updatePerson(storage: PeopleStorage, id: string, patch: { name?: string; relation?: string; note?: string; group?: PeopleGroupId; blocked?: boolean }): Person | null {
  const people = readPeople(storage), at = people.findIndex((person) => person.id === id);
  if (at < 0) return null;
  const next: Person = { ...people[at] };
  const tidy = (text: string, max: number) => text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  if (patch.name !== undefined) { const name = tidy(patch.name, PERSON_NAME_MAX + 1); if (!name || name.length > PERSON_NAME_MAX) return null; next.name = name; }
  if (patch.relation !== undefined) { const relation = tidy(patch.relation, PERSON_RELATION_MAX); if (relation) next.relation = relation; else delete next.relation; }
  if (patch.note !== undefined) { const note = patch.note.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, PERSON_NOTE_MAX); if (note) next.note = note; else delete next.note; }
  if (patch.group !== undefined) { if (!groupIds.has(patch.group)) return null; next.group = patch.group; }
  if (patch.blocked !== undefined) { if (patch.blocked) next.blocked = true; else delete next.blocked; }
  write(storage, people.map((person, index) => (index === at ? next : person)));
  return next;
}
