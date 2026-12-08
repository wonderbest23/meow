import { appHref } from "../connect/apps";
import { LEARN_HREF } from "../staff-learn/config";
import { IDEA_GO, IDEA_NEEDS, IDEAS_TEXT, PEOPLE_IDEAS, ideaClosedNeeds, type IdeaBlock, type IdeaGoId, type PeopleIdea } from "./ideas";

/*
 * 직원 연결 아이디어 → 대화(2026-12-08 사장님: "눌러서 보이는 화면들도 제대로 만들어. 운영에 바로 도입할 수 있게").
 * 첫 화면의 큰 단추 = /plan/talk?idea=<아이디어 번호>&pick=<고른 값의 순번> — 찾아보기 [이 일 맡기기](lib/explore/tasks.ts exploreStartHref)와 같은 원칙:
 *   주소에는 번호와 순번만 싣는다. 보낼 문장은 표(lib/people/ideas.ts)의 say + 고른 값 줄로 여기서 만든다 —
 *   주소에 아무 글이나 실을 수 있으면 남이 만든 링크로 손님 계정이 말을 보내게 된다.
 * pick 모양: 고르는 조각(picks · toggles · 옮기는 판)마다 한 마디, 점(.)으로 잇는다 — picks 는 고른 순번(0부터), toggles 는 줄마다 0/1,
 *   옮기는 판은 처음 줄 순서(왼쪽 줄들 다음 오른쪽 줄들)마다 0(왼쪽)/1(오른쪽). 모양이 틀리거나 범위를 벗어난 마디는 그 조각의 처음 값으로 둔다(무시).
 * 표에 없는 번호는 아무것도 보내지 않는다. 꺼내는 곳: lib/talk/explore-start.ts takeTalkOpen(한 번만 · 주소에서 지운다).
 * 규칙 시험: scripts/people-ideas.test.ts
 */
export const IDEA_PARAM = "idea";
export const IDEA_PICK_PARAM = "pick";
/** pick 마디 전체 길이 상한 — 넘으면 모두 처음 값 */
export const IDEA_PICK_MAX = 64;
/** 보내는 문장 길이 상한(시험이 모든 아이디어 · 모든 값에서 본다) */
export const IDEA_SAY_MAX = 600;

/** 고르는 조각의 값 — picks: 고른 순번 · toggles: 줄마다 켬 · 옮기는 판: 처음 줄 순서마다 오른쪽인가 */
export type IdeaChoice = number | boolean[];
/** 첫 화면의 고른 값 — 조각 순서 그대로, 고르는 조각이 아니면 null */
export type IdeaChoices = (IdeaChoice | null)[];

type Movable = Extract<IdeaBlock, { kind: "split" }> & { move: true };
const movable = (block: IdeaBlock): block is Movable => block.kind === "split" && block.move === true;
/** 대화로 가는 조각인가 */
export const choosable = (block: IdeaBlock) => block.kind === "picks" || block.kind === "toggles" || movable(block);
const splitItems = (block: Extract<IdeaBlock, { kind: "split" }>) => [...block.left.items, ...block.right.items];

/** 처음 값 — 표에 적힌 그대로 */
export function ideaDefaults(idea: PeopleIdea): IdeaChoices {
  return idea.first.blocks.map((block) => {
    if (block.kind === "picks") return block.on;
    if (block.kind === "toggles") return block.rows.map((row) => row.on);
    if (movable(block)) return splitItems(block).map((_, index) => index >= block.left.items.length);
    return null;
  });
}

/** 옮기는 판의 지금 모습 → 처음 줄 순서마다 오른쪽인가 */
export function splitChoice(block: Extract<IdeaBlock, { kind: "split" }>, sides: { left: string[]; right: string[] }): boolean[] {
  return splitItems(block).map((item) => sides.right.includes(item));
}

export function encodeIdeaPick(idea: PeopleIdea, choices: IdeaChoices): string {
  return idea.first.blocks.flatMap((block, index) => {
    if (!choosable(block)) return [];
    const value = choices[index];
    return [typeof value === "number" ? String(value) : Array.isArray(value) ? value.map((on) => (on ? "1" : "0")).join("") : ""];
  }).join(".");
}

export function decodeIdeaPick(idea: PeopleIdea, raw: string | null | undefined): IdeaChoices {
  const base = ideaDefaults(idea);
  if (typeof raw !== "string" || raw.length > IDEA_PICK_MAX || !/^[0-9.]*$/.test(raw)) return base;
  const parts = raw.split(".");
  let at = 0;
  return idea.first.blocks.map((block, index) => {
    if (!choosable(block)) return null;
    const part = parts[at++] ?? "";
    if (block.kind === "picks") return /^\d{1,2}$/.test(part) && Number(part) < block.options.length ? Number(part) : base[index];
    const size = block.kind === "toggles" ? block.rows.length : splitItems(block as Movable).length;
    return part.length === size && /^[01]+$/.test(part) ? [...part].map((bit) => bit === "1") : base[index];
  });
}

/** 보내는 문장 — say + 고른 값 줄(+ 닫힌 길이면 '지금 되는 데까지', 법 확인이면 확인할 것 · 끝맺음). 표의 글로만 만든다 */
export function ideaSentence(idea: PeopleIdea, choices: IdeaChoices = ideaDefaults(idea)): string {
  const lines = [idea.say];
  const list = (items: string[]) => (items.length ? items.join(", ") : IDEAS_TEXT.sayNone);
  idea.first.blocks.forEach((block, index) => {
    const value = choices[index];
    if (block.kind === "picks") lines.push(`· ${block.say ?? block.title}: ${block.options[typeof value === "number" ? value : block.on]}`);
    else if (block.kind === "toggles") {
      const on = Array.isArray(value) && value.length === block.rows.length ? value : block.rows.map((row) => row.on);
      lines.push(`· ${block.say ?? block.title ?? ""}: ${list(block.rows.filter((_, at) => on[at]).map((row) => row.label))}`);
    } else if (movable(block)) {
      const items = splitItems(block), right = Array.isArray(value) && value.length === items.length ? value : items.map((_, at) => at >= block.left.items.length);
      const names = block.say ?? { left: block.left.title, right: block.right.title };
      lines.push(`· ${names.left}: ${list(items.filter((_, at) => !right[at]))}`, `· ${names.right}: ${list(items.filter((_, at) => right[at]))}`);
    }
  });
  const closed = ideaClosedNeeds(idea);
  if (closed.length) lines.push(`· ${IDEAS_TEXT.sayClosed}: ${closed.map((id) => IDEA_NEEDS[id].what).join(", ")} — ${IDEAS_TEXT.sayClosedTail}`);
  if (idea.tag === "law") { if (idea.checks?.length) lines.push(`· ${IDEAS_TEXT.sayChecks}: ${idea.checks.join(", ")}`); lines.push(IDEAS_TEXT.sayLawEnd); }
  return lines.join("\n");
}

/** 큰 단추의 주소 — 번호와 순번만 */
export function ideaStartHref(idea: Pick<PeopleIdea, "id"> & Partial<PeopleIdea>, choices?: IdeaChoices): string {
  const full = PEOPLE_IDEAS.find((item) => item.id === idea.id);
  const pick = full ? encodeIdeaPick(full, choices ?? ideaDefaults(full)) : "";
  return `/plan/talk?${IDEA_PARAM}=${encodeURIComponent(idea.id)}${pick ? `&${IDEA_PICK_PARAM}=${pick}` : ""}`;
}

/** 주소의 번호 · 순번 → 보낼 문장과 그 일의 이름(말풍선 위 둘째 줄). 표에 없는 번호는 null */
export function ideaStart(id: string | null | undefined, pick: string | null | undefined, ideas: PeopleIdea[] = PEOPLE_IDEAS): { say: string; title: string } | null {
  const idea = typeof id === "string" ? ideas.find((item) => item.id === id) : undefined;
  return idea ? { say: ideaSentence(idea, decodeIdeaPick(idea, pick)), title: idea.name } : null;
}

/** 둘째 단추 — 이 앱의 화면 주소. learn 은 업무 가르치기가 켜져 있을 때만(아니면 null — 단추를 그리지 않는다) */
export function ideaGoHref(go: IdeaGoId | undefined, on: { learn: boolean }): { label: string; href: string } | null {
  if (!go) return null;
  const item = IDEA_GO[go];
  if ("app" in item) return { label: item.label, href: appHref(item.app) };
  return on.learn ? { label: item.label, href: LEARN_HREF } : null;
}
