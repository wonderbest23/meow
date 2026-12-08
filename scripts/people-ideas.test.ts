import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as IDEAS from "../lib/people/ideas";
import { IDEAS_TEXT, IDEA_TAGS, PEOPLE_IDEAS, PEOPLE_IDEAS_ENV, ideaTagLine, ideasByTag, moveSplitItem, peopleIdeasEnabled, peopleIdeasFor, type PeopleIdea } from "../lib/people/ideas";
import { talkGate } from "../lib/talk/gate";

/*
 * 사람 탭 · 직원 연결 아이디어 시안(2026-12-06 사장님: "아이디어로 여러 개 일단 추가해 놔. 내가 뺄 건 빼면 되니까") — 크롬 없이 PR 마다. 실제 화면은 scripts/ui-rules.d/people-ideas.mjs
 *   가) 꺼져 있으면 변화 없음   스위치는 "1" 일 때만 · 화면은 문 뒤에서 값 하나(스위치 + 운영자)로만 덧붙는다
 *   가2) 운영자만               스위치가 켜져도 운영자가 아니면 안 보인다 — 손님에게 대화를 연(TALK_OPEN_TO_ALL) 문을 지난 손님도. 운영 설정에서 켜도 되는 까닭
 *   나) 목록은 한 곳            카드마다 갈래 · 이름 · 한 줄 · 어떤 때 · 꼬리표 · 첫 화면(조각 2개 이상 + 단추) · 번호 · 이름 · 한 줄이 겹치지 않는다 · 36~45개
 *                               연결 필요 · 법 확인 카드는 무엇이 필요한지(need)를 적는다 · 바로 카드는 적지 않는다
 *   다) 한 줄 지우면 사라진다    아이디어 번호를 아는 파일은 목록 파일뿐(화면 · 시험이 번호를 적지 않는다) · 지운 목록으로도 고르기가 돈다
 *   라) 시안이다                서버 · 운영 DB · 실제 AI · 문자 · 메일 · 전화 길이 없다 · 화면 파일에 한국어를 적지 않는다(글은 목록 파일)
 *   마) 375 에서 넘치지 않게    글 길이 상한 · 꼬리표 세 가지가 모두 쓰인다 · 맡기기 판은 누르면 반대쪽으로
 *   바) 생김새 = 잰 값 대입      lib/talk/measured.json people · createSheet 값 그대로(새 숫자를 짓지 않는다)
 *   사) 갈래(2026-12-08 사장님: "카테고리별로 다 만들어서 직접 추가해") — 갈래 표 한 곳 · 모든 카드가 아는 갈래 · 갈래마다 3장 이상 · 갈래마다 '바로' 1장 이상
 *       · 갈래 + 꼬리표로 고르면 둘 다 맞는 카드만 · 묶음 합 = 전체 · 접힌 묶음은 3장 · 한 덩어리를 지우면 그 카드만 빠진다
 *   아) 화면 — 갈래 칩(전체 + 표)이 먼저, 꼬리표 칩은 둘째 줄(옅은 칩) · 둘 다 같은 칩 부품 · 갈래 줄은 가로로 밀어 본다(375 에서 줄바꿈 없이)
 *       · 머리 숫자 = 고른 결과 수 · '전체' 면 갈래 이름 아래 묶음 + [더 보기] · 고른 결과가 없으면 안내 한 줄
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const M = JSON.parse(read("lib/talk/measured.json"));
function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
}
const px = (value: number) => `${value}px`;
const hex = (value: string) => value.toLowerCase();
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mjs|mts)$/.test(name)) out.push(relative(ROOT, join(ROOT, path)));
  }
  return out;
}
const LIST = "lib/people/ideas.ts", VIEW = "app/plan/people/PeopleIdeas.tsx", STYLE = "app/plan/people/people-ideas.module.css";

(async () => {
  await rule("가) 꺼져 있으면 변화 없음 — 스위치는 \"1\" 만 · 화면은 문 뒤에서 값 하나로만 덧붙는다", () => {
    assert.equal(peopleIdeasEnabled({}), false, "기본 꺼짐");
    for (const value of ["true", "0", "", "on", " 1"]) assert.equal(peopleIdeasEnabled({ [PEOPLE_IDEAS_ENV]: value }), false, `"${value}" 는 켜짐이 아니다`);
    assert.equal(peopleIdeasEnabled({ [PEOPLE_IDEAS_ENV]: "1" }), true);
    const page = code(read("app/plan/people/page.tsx")), people = code(read("app/plan/people/People.tsx")), view = code(read(VIEW));
    assert.match(page, /if \(!gate\.ok\) \{[\s\S]*?notFound\(\); \}\s*return <People ideas=\{peopleIdeasFor\(gate\.sees\)\} staff=\{await staffMapPageOn\(gate\.sees\)\} learn=\{staffLearnPageOn\(gate\.sees\)\} friends=\{await friendsPageOn\(\)\} \/>;/, "문을 지난 뒤 서버가 판정한 값(운영자 또는 모두에게 열기 — gate.sees)으로 정한다(일 지도 입구도 같은 값 · lib/staff-map)");
    assert.ok(!page.includes("peopleIdeasEnabled"), "화면이 스위치 값만 보고 정하지 않는다");
    assert.match(people, /function People\(\{ ideas = false, staff = false, learn = false, friends = false \}/, "넘겨받지 않으면 꺼짐(아이디어 · 일 지도 입구 · 업무 가르치기 입구 · 친구 칸 모두)");
    assert.equal(people.match(/PeopleIdeas/g)?.length, 3, "사람 화면이 아이디어를 아는 곳은 불러오기 한 줄 · 자리 한 줄뿐");
    assert.match(people, /<PeopleIdeasSlot on=\{ideas\} \/>/);
    assert.match(view, /export function PeopleIdeasSlot\(\{ on \}: \{ on: boolean \}\) \{\s*return on \? <PeopleIdeas \/> : null;\s*\}/, "꺼져 있으면 아무것도 그리지 않는다");
    assert.equal(view.match(/export /g)?.length, 1, "자리(PeopleIdeasSlot) 말고는 밖에서 그릴 길이 없다");
  });

  await rule("가2) 운영자만 — 스위치가 켜져도 운영자가 아니면 안 보인다(손님에게 대화를 연 문을 지난 손님도)", () => {
    const ON = { [PEOPLE_IDEAS_ENV]: "1" }, who = { userId: "u", email: "guest@example.com", ownerHash: "h" };
    const isOperator = (email: string | null) => email === "op@example.com";
    assert.equal(peopleIdeasFor(false, ON), false, "스위치 켜짐 · 운영자 아님");
    assert.equal(peopleIdeasFor(true, ON), true, "스위치 켜짐 · 운영자");
    assert.equal(peopleIdeasFor(true, {}), false, "스위치 꺼짐 · 운영자");
    assert.equal(peopleIdeasFor(undefined as unknown as boolean, ON), false, "운영자 값이 없으면 안 보인다");
    // 실제 문으로 — 손님에게 대화를 열면 손님이 사람 탭 문을 지난다. 그래도 아이디어는 없다
    const guest = talkGate(who, { env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1" }, isOperator });
    assert.ok(guest.ok && guest.operator === false, "손님이 문을 지난다");
    assert.equal(guest.ok && peopleIdeasFor(guest.operator, ON), false, "문을 지난 손님에게는 안 보인다");
    const owner = talkGate({ ...who, email: "op@example.com" }, { env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1" }, isOperator });
    assert.equal(owner.ok && peopleIdeasFor(owner.operator, ON), true, "운영자에게는 보인다");
    assert.match(read("wrangler.jsonc"), new RegExp(`"${PEOPLE_IDEAS_ENV}": "1"`), "운영 설정에서 켜 둔다(운영자만 보이는 것이 위에서 보장될 때만)");
  });

  await rule("나) 목록은 한 곳 — 카드마다 갈래 · 이름 · 한 줄 · 어떤 때 · 꼬리표 · 첫 화면(조각 2개 + 단추) · 겹치지 않는다 · 36~45개 · 연결 · 법 카드는 need", () => {
    assert.ok(PEOPLE_IDEAS.length >= 36 && PEOPLE_IDEAS.length <= 45, `아이디어 ${PEOPLE_IDEAS.length}개`);
    assert.equal(new Set(PEOPLE_IDEAS.map((idea) => idea.id)).size, PEOPLE_IDEAS.length, "번호가 겹친다");
    assert.equal(new Set(PEOPLE_IDEAS.map((idea) => idea.name)).size, PEOPLE_IDEAS.length, "이름이 겹친다");
    assert.equal(new Set(PEOPLE_IDEAS.map((idea) => idea.line)).size, PEOPLE_IDEAS.length, "한 줄 설명이 겹친다");
    for (const idea of PEOPLE_IDEAS) {
      if (idea.tag === "now") assert.equal(idea.need, undefined, `${idea.id}: 바로 카드에 필요한 것(need)이 붙었다`);
      else assert.ok(idea.need?.trim(), `${idea.id}: ${idea.tag} 카드는 무엇이 필요한지(need)를 적는다`);
      assert.ok(idea.first.blocks.length >= 2 && idea.first.blocks.length <= 3, `${idea.id}: 첫 화면 조각 ${idea.first.blocks.length}개(2~3)`);
    }
    const tags = new Set<string>(IDEA_TAGS.map((tag) => tag.id));
    for (const idea of PEOPLE_IDEAS) {
      assert.match(idea.id, /^[a-z][a-z0-9]*$/, idea.id);
      for (const text of [idea.name, idea.line, idea.when, idea.first.note, idea.first.action]) assert.ok(text.trim(), `${idea.id} 빈 글`);
      assert.ok(tags.has(idea.tag), `${idea.id} 꼬리표`);
      assert.ok(idea.first.blocks.length >= 1, `${idea.id} 첫 화면 조각`);
      for (const block of idea.first.blocks) {
        if (block.kind === "list") assert.ok(block.rows.length && new Set(block.rows.map((row) => row.label)).size === block.rows.length, `${idea.id} 줄`);
        if (block.kind === "steps") assert.ok(block.steps.length && new Set(block.steps).size === block.steps.length, `${idea.id} 순서`);
        if (block.kind === "picks") assert.ok(block.options.length >= 2 && block.on >= 0 && block.on < block.options.length && new Set(block.options).size === block.options.length, `${idea.id} 고르기`);
        if (block.kind === "toggles") assert.ok(block.rows.length && new Set(block.rows.map((row) => row.label)).size === block.rows.length, `${idea.id} 켜고 끄기`);
        if (block.kind === "split") assert.equal(new Set([...block.left.items, ...block.right.items]).size, block.left.items.length + block.right.items.length, `${idea.id} 양쪽에 같은 줄`);
        if (block.kind === "message") assert.ok(block.text.trim(), `${idea.id} 글`);
      }
    }
  });

  await rule("다) 한 줄 지우면 사라진다 — 아이디어 번호를 적은 파일은 목록 파일뿐 · 지운 목록으로도 고르기가 돈다", () => {
    const ids = PEOPLE_IDEAS.map((idea) => idea.id);
    const quoted = new RegExp(`["'\`=](${ids.join("|")})["'\`\\]]`);
    const others = ["app/plan/people", "components", "scripts/ui-rules.d"].flatMap((dir) => walk(dir)).filter((path) => path.includes("people") || path.includes("talk-sheet"));
    assert.ok(others.includes(VIEW) && others.includes("scripts/ui-rules.d/people-ideas.mjs"), "화면 · 화면 규칙 파일을 본다");
    for (const path of [VIEW, "app/plan/people/People.tsx", "app/plan/people/page.tsx", "scripts/ui-rules.d/people-ideas.mjs"]) assert.ok(!quoted.test(code(read(path))), `${path} 가 아이디어 번호를 직접 적었다`);
    const fewer = PEOPLE_IDEAS.slice(1);
    assert.equal(ideasByTag(null, fewer).length, PEOPLE_IDEAS.length - 1);
    assert.ok(!ideasByTag(PEOPLE_IDEAS[0].tag, fewer).some((idea) => idea.id === PEOPLE_IDEAS[0].id));
    assert.deepEqual(ideasByTag(null, []), []);
    assert.equal(IDEA_TAGS.reduce((sum, tag) => sum + ideasByTag(tag.id).length, 0), PEOPLE_IDEAS.length, "꼬리표별 합 = 전체");
    // 어느 한 덩어리를 지워도 그 카드만 빠진다 — 묶음 · 갈래 고르기 · 꼬리표 고르기 모두
    const { ideaGroups, ideasBy } = IDEAS;
    assert.equal(typeof ideaGroups, "function", "ideaGroups"); assert.equal(typeof ideasBy, "function", "ideasBy");
    for (const gone of PEOPLE_IDEAS) {
      const rest = PEOPLE_IDEAS.filter((idea) => idea !== gone);
      const before = ideaGroups({ category: null, tag: null }), after = ideaGroups({ category: null, tag: null }, rest);
      const ids = (groups: typeof before) => groups.flatMap((group) => group.ideas.map((idea) => idea.id));
      assert.deepEqual(ids(after), ids(before).filter((id) => id !== gone.id), `${gone.id} 를 지우면 그 카드만 빠진다`);
      assert.deepEqual(ideasBy({ category: gone.category, tag: null }, rest).map((idea) => idea.id), ideasBy({ category: gone.category, tag: null }).map((idea) => idea.id).filter((id) => id !== gone.id));
    }
  });

  await rule("라) 시안이다 — 서버 · 운영 DB · 실제 AI · 발송 길이 없다 · 화면 파일에 한국어를 적지 않는다", () => {
    for (const path of [LIST, VIEW]) {
      const source = code(read(path));
      assert.ok(!/fetch\(|supabase|localStorage|sessionStorage|XMLHttpRequest|sendBeacon|WebSocket|\/api\/|mailto:|tel:|sms:|href=|router\.|next\/navigation|next\/link/.test(source), `${path} 에 밖으로 나가는 길`);
      assert.ok(!/from "(?!react"|\.\.\/\.\.\/\.\.\/components\/talk-sheet"|\.\.\/\.\.\/\.\.\/lib\/people\/ideas"|\.\/people-ideas\.module\.css")/.test(source), `${path} 가 다른 것을 불러온다`);
    }
    assert.ok(!/[ᄀ-ᇿ㄰-㆏가-힯]/.test(code(read(VIEW))), "화면 글은 목록 파일에");
    assert.ok(IDEAS_TEXT.draft.trim() && code(read(VIEW)).includes("IDEAS_TEXT.draft"), "큰 단추를 누르면 시안 안내 한 줄");
  });

  await rule("마) 375 에서 넘치지 않게 — 글 길이 상한 · 꼬리표 세 가지가 모두 쓰인다 · 맡기기 판은 누르면 반대쪽으로", () => {
    for (const idea of PEOPLE_IDEAS) {
      assert.ok([...idea.name].length <= 12, `${idea.id} 이름이 길다`);
      assert.ok([...idea.line].length <= 36, `${idea.id} 한 줄 설명이 길다(${[...idea.line].length})`);
      assert.ok([...idea.when].length <= 28, `${idea.id} 어떤 때가 길다(${[...idea.when].length})`);
      assert.ok([...idea.first.action].length <= 10, `${idea.id} 단추 글이 길다`);
      assert.ok([...ideaTagLine(idea)].length <= 22, `${idea.id} 꼬리표 줄이 길다`);
      for (const block of idea.first.blocks) {
        if (block.kind === "picks") assert.ok(block.options.every((option) => [...option].length <= 10), `${idea.id} 고르기 글이 길다`);
        if (block.kind === "split") assert.ok([...block.left.items, ...block.right.items].every((item) => [...item].length <= 10), `${idea.id} 판의 줄이 길다`);
      }
    }
    for (const tag of IDEA_TAGS) assert.ok(ideasByTag(tag.id).length >= 2, `꼬리표 '${tag.label}' 이 두 장도 안 된다`);
    for (const category of IDEAS.IDEA_CATEGORIES ?? []) assert.ok([...category.label].length <= 10, `갈래 이름 '${category.label}' 이 길다`);
    for (const idea of PEOPLE_IDEAS) assert.ok([...idea.first.note].length <= 60, `${idea.id} 첫 화면 안내가 길다(${[...idea.first.note].length})`);
    assert.equal(ideaTagLine({ ...PEOPLE_IDEAS[0], tag: "now", need: undefined }), IDEA_TAGS[0].label);
    assert.equal(ideaTagLine({ ...PEOPLE_IDEAS[0], tag: "law", need: "x" }), `${IDEA_TAGS[2].label} · x`);
    const board = { left: ["a", "b"], right: ["c"] };
    assert.deepEqual(moveSplitItem(board, "a"), { left: ["b"], right: ["c", "a"] });
    assert.deepEqual(moveSplitItem(moveSplitItem(board, "a"), "a"), { left: ["b", "a"], right: ["c"] });
    assert.equal(moveSplitItem(board, "없는 줄"), board);
    assert.ok(PEOPLE_IDEAS.some((idea) => idea.first.blocks.some((block) => block.kind === "split" && block.move)), "눌러 옮기는 판이 하나는 있다");
  });

  await rule("바) 생김새 = 잰 값 대입 — 사람 탭(2-5) · 만들기 시트(2-6) 값 그대로", () => {
    const css = read(STYLE), P = M.people, S = M.createSheet;
    assert.equal(decl(css, ".wrap").gap, px(P.cardGap));
    const head = decl(css, ".head"); assert.equal(head["min-height"], px(P.groupRow)); assert.equal(head["font-size"], px(P.groupText)); assert.equal(head.padding, `0 0 0 ${px(P.groupTextLeft)}`);
    assert.equal(decl(css, ".chips").gap, px(P.chipGap));
    const chip = decl(css, ".chip"); assert.equal(chip.height, px(P.chip)); assert.equal(hex(chip.background), hex(P.chipOff));
    assert.equal(hex(decl(css, `.chip[aria-pressed="true"]`).background), hex(P.chipOn));
    const idea = decl(css, ".idea"); assert.equal(hex(idea.background), hex(P.card)); assert.equal(idea["border-radius"], px(P.cardRadius)); assert.equal(idea.padding, px(P.groupTextLeft));
    assert.equal(decl(css, ".name")["font-size"], px(P.groupText));
    for (const selector of [".line", ".when", ".tag", ".note", ".blockTitle", ".draft"]) assert.equal(decl(css, selector)["font-size"], px(P.emptyText), selector);
    const open = decl(css, ".open"); assert.equal(open["min-height"], px(P.emptyButton)); assert.equal(hex(open.background), hex(P.emptyButtonColor));
    const row = decl(css, ".row"); assert.equal(row["min-height"], px(P.row)); assert.equal(hex(row.background), hex(S.rowBackground)); assert.equal(row["font-size"], px(S.title));
    assert.equal(decl(css, ".rows").gap, px(S.rowGap)); assert.equal(decl(css, ".split").gap, px(S.rowGap));
    assert.equal(decl(css, ".rowValue")["font-size"], px(S.text));
    assert.equal(hex(decl(css, ".message").background), hex(S.rowBackground));
    const people = read("app/plan/people/people.module.css"), action = decl(css, ".action"), submit = decl(people, ".submit");
    for (const key of ["min-height", "border-radius", "background", "color", "font-size", "font-weight"]) assert.equal(action[key], submit[key], `큰 단추 ${key} = 사람 추가 시트 단추`);
    assert.match(code(read(VIEW)), /<TalkSheet name="people-idea"/, "첫 화면은 같은 시트 부품(막 · 손잡이 · 뒤로 표)");
  });

  await rule("사) 갈래 — 표 한 곳 · 모든 카드가 아는 갈래 · 갈래마다 3장 이상(바로 1장 이상) · 갈래 + 꼬리표 고르기 · 묶음 합 = 전체 · 접으면 3장", () => {
    const { IDEA_CATEGORIES, IDEAS_PER_GROUP, ideaGroups, ideasBy, groupShown } = IDEAS;
    assert.ok(Array.isArray(IDEA_CATEGORIES) && IDEA_CATEGORIES.length >= 8, "갈래 표(IDEA_CATEGORIES)가 있다");
    const cats = new Set<string>(IDEA_CATEGORIES.map((category) => category.id));
    assert.equal(cats.size, IDEA_CATEGORIES.length, "갈래 번호가 겹친다");
    assert.equal(new Set(IDEA_CATEGORIES.map((category) => category.label)).size, IDEA_CATEGORIES.length, "갈래 이름이 겹친다");
    for (const category of IDEA_CATEGORIES) assert.match(category.id, /^[a-z][a-z0-9]*$/, category.id);
    for (const idea of PEOPLE_IDEAS) {
      assert.ok(cats.has(idea.category), `${idea.id}: 모르는 갈래 '${idea.category}'`);
      assert.ok(!cats.has(idea.id), `${idea.id}: 아이디어 번호가 갈래 번호와 같다(헷갈린다)`);
    }
    for (const category of IDEA_CATEGORIES) {
      const mine = PEOPLE_IDEAS.filter((idea) => idea.category === category.id);
      assert.ok(mine.length >= 3, `갈래 '${category.label}' 이 ${mine.length}장(3장 이상)`);
      assert.ok(mine.some((idea) => idea.tag === "now"), `갈래 '${category.label}' 에 지금 바로 되는 카드가 없다`);
    }
    assert.ok(Number.isInteger(IDEAS_PER_GROUP) && IDEAS_PER_GROUP > 1 && IDEAS_PER_GROUP < PEOPLE_IDEAS.length, "접힌 묶음 장 수는 한 장보다 많고 전체보다 적다");
    for (const category of [null, ...IDEA_CATEGORIES.map((item) => item.id)]) for (const tag of [null, ...IDEA_TAGS.map((item) => item.id)]) {
      const picked = ideasBy({ category, tag });
      assert.ok(picked.every((idea) => (!category || idea.category === category) && (!tag || idea.tag === tag)), `${category}·${tag}: 다른 카드가 섞였다`);
      assert.equal(picked.length, PEOPLE_IDEAS.filter((idea) => (!category || idea.category === category) && (!tag || idea.tag === tag)).length, `${category}·${tag}: 빠진 카드`);
      const groups = ideaGroups({ category, tag });
      assert.equal(groups.reduce((sum, group) => sum + group.ideas.length, 0), picked.length, `${category}·${tag}: 묶음 합 = 고른 결과`);
      assert.ok(groups.every((group) => group.ideas.length > 0), "빈 묶음은 그리지 않는다");
      assert.deepEqual(groups.map((group) => group.category.id), IDEA_CATEGORIES.map((item) => item.id).filter((id) => groups.some((group) => group.category.id === id)), "묶음 순서 = 표 순서");
      for (const group of groups) {
        assert.equal(groupShown(group.ideas, false).length, Math.min(IDEAS_PER_GROUP, group.ideas.length));
        assert.equal(groupShown(group.ideas, true).length, group.ideas.length);
      }
    }
    const one: PeopleIdea[] = [{ ...PEOPLE_IDEAS[0] }];
    assert.equal(ideaGroups({ category: null, tag: null }, one).length, 1, "카드 한 장이면 묶음 하나");
    assert.deepEqual(ideaGroups({ category: null, tag: null }, []), []);
  });

  await rule("아) 화면 — 갈래 칩이 먼저(표에서) · 꼬리표 칩은 둘째 줄 · 같은 칩 부품 · 갈래 줄은 가로로 밀기 · 머리 숫자 = 고른 결과 · 묶음 + 더 보기 · 빈 결과 안내", () => {
    const view = code(read(VIEW)), css = read(STYLE);
    const catAt = view.indexOf("data-people-idea-cat="), tagAt = view.indexOf("data-people-idea-filter=");
    assert.ok(catAt > 0 && tagAt > catAt, "갈래 칩 줄이 꼬리표 칩 줄보다 먼저");
    assert.match(view, /IDEA_CATEGORIES\.map\(/, "갈래 칩은 표(IDEA_CATEGORIES)에서 만든다");
    assert.match(view, /IDEA_TAGS\.map\(/, "꼬리표 칩은 표(IDEA_TAGS)에서 만든다");
    assert.match(view, /className=\{`\$\{styles\.chip\} \$\{styles\.soft\}`\}/, "꼬리표 칩 = 같은 칩 부품(styles.chip)에 옅은 표시(styles.soft)만 덧붙인다");
    assert.ok((view.match(/styles\.chip\b/g)?.length ?? 0) >= 4, "갈래 칩 · 꼬리표 칩 · 고르기 칩 · 더 보기가 같은 칩 부품");
    assert.match(view, /data-people-ideas-count="">\{picked\.length\}/, "머리 숫자 = 고른 결과 수(보이는 장 수가 아니라)");
    assert.match(view, /ideaGroups\(/, "묶음은 ideaGroups 로");
    assert.match(view, /groupShown\(/, "접힌 묶음은 groupShown 으로");
    assert.match(view, /data-people-idea-more=/, "[더 보기] 단추");
    assert.match(view, /IDEAS_TEXT\.none/, "고른 결과가 없으면 안내 한 줄");
    const scroll = decl(css, ".scroll");
    assert.equal(scroll["flex-wrap"], "nowrap", "갈래 줄은 줄바꿈하지 않는다");
    assert.match(scroll["overflow-x"] ?? "", /^(auto|scroll)$/, "갈래 줄은 가로로 밀어 본다");
    const soft = decl(css, ".soft"), softOn = decl(css, `.soft[aria-pressed="true"]`);
    assert.equal(soft.background, "transparent", "꼬리표 줄은 옅게(바탕 없음)");
    assert.equal(hex(softOn.background), hex(M.people.chipOff), "옅은 칩을 고르면 칩 바탕(잰 값)");
    const group = decl(css, ".group"); assert.equal(group["font-size"], px(M.people.emptyText)); assert.equal(group.padding, `0 0 0 ${px(M.people.groupTextLeft)}`);
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
})();
