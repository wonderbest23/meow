import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as IDEAS from "../lib/people/ideas";
import { IDEAS_TEXT, IDEA_GO, IDEA_NEEDS, IDEA_TAGS, PEOPLE_IDEAS, PEOPLE_IDEAS_ENV, ideaActionLabel, ideaClosedNeeds, ideaTagLine, ideasByTag, moveSplitItem, peopleIdeasEnabled, peopleIdeasFor, type IdeaBlock, type PeopleIdea } from "../lib/people/ideas";
import { IDEA_PICK_MAX, IDEA_SAY_MAX, choosable, decodeIdeaPick, ideaDefaults, ideaGoHref, ideaSentence, ideaStart, ideaStartHref, type IdeaChoices } from "../lib/people/idea-start";
import { AGENT_CONNECTIONS } from "../lib/agent/connections";
import { takeTalkOpen, type ExploreStartWindow } from "../lib/talk/explore-start";
import { TALK_FROM_LINE, cleanTalkFrom } from "../lib/talk/from";
import { talkGate } from "../lib/talk/gate";

/*
 * 사람 탭 · 직원 연결 아이디어(2026-12-06 시안 → 2026-12-08 사장님: "눌러서 보이는 화면들도 제대로 만들어. 운영에 바로 도입할 수 있게") — 크롬 없이 PR 마다.
 * 실제 화면은 scripts/ui-rules.d/people-ideas.mjs
 *   가) 꺼져 있으면 변화 없음   스위치는 "1" 일 때만 · 화면은 문 뒤에서 값 하나(스위치 + 문을 지남)로만 덧붙는다
 *   가2) 로그인한 모든 계정      스위치가 켜지면 문을 지난 계정 모두(운영자 조건 없음 — 2026-12-08 출시 전 방침) · 로그인 전은 문이 막는다
 *   나) 목록은 한 곳            카드마다 갈래 · 이름 · 한 줄 · 어떤 때 · 꼬리표 · 대화 첫 말 · 첫 화면(조각 2~3개 + 단추) · 겹치지 않는다 · 36~45개
 *                               연결 필요 = 기다리는 길(needs) · 법 확인 = 무엇(need) + 먼저 확인할 것(checks) · 바로 = 셋 다 없음
 *   다) 한 줄 지우면 사라진다    아이디어 번호를 아는 파일은 목록 파일뿐(화면 · 대화 길 · 시험이 번호를 적지 않는다) · 지운 목록으로도 고르기가 돈다
 *   라) 화면은 일을 대화로만 넘긴다(2026-12-08 바꿈 — 전: '시안이다: 서버 · 운영 DB · 실제 AI · 문자 · 메일 · 전화 길이 없다, 큰 단추는 시안 안내 한 줄')
 *       화면 · 목록 · 대화 길 파일은 서버 · 저장 · AI · 발송을 직접 부르지 않는다 · 화면의 링크는 대화 주소(ideaStartHref)와 이 앱 화면(ideaGoHref)뿐 · 화면 파일에 한국어 없음
 *   마) 375 에서 넘치지 않게    글 길이 상한 · 꼬리표 세 가지가 모두 쓰인다 · 맡기기 판은 누르면 반대쪽으로
 *   바) 생김새 = 잰 값 대입      lib/talk/measured.json people · createSheet 값 그대로(새 숫자를 짓지 않는다)
 *   사) 갈래 — 갈래 표 한 곳 · 모든 카드가 아는 갈래 · 갈래마다 3장 이상 · 갈래마다 '바로' 1장 이상 · 갈래 + 꼬리표 고르기 · 묶음 합 = 전체
 *       · 접힌 묶음은 3장, 숨는 장이 1 · 2장이면 처음부터 모두(2026-12-08 '더 보기 1' 은 어색하다)
 *   아) 화면 — 갈래 칩이 먼저, 꼬리표 칩은 둘째 줄(옅은 칩) · 머리 숫자 = 고른 결과 수 · 묶음 + [더 보기] · 빈 결과 안내 한 줄
 *   자) 모든 아이디어에 대화 문장 틀(2026-12-08) — 첫 말 + 고른 값 줄 · 아이디어마다 다른 첫 말 · 어떤 값을 골라도 길이 상한 안 · 고르는 조각마다 이름
 *   차) 주소에는 번호만 — 자유 글 없음 · 표에 없는 번호는 보내지 않는다 · 모양이 틀리거나 범위를 벗어난 순번은 무시(처음 값) · 대화가 한 번만 보낸다(출처 줄 '직원 연결 아이디어')
 *   카) 닫힌 길이 필요한 아이디어는 '지금 되는 데까지' 문장만 — 전화 · 문자 · 메일 발송 · 예약 · 직원 초대를 약속하지 않는다 · 법 확인은 확인할 것 정리로 끝난다
 *   타) 단추마다 누르면 무엇인가 바뀐다 — 고르는 조각의 값을 바꾸면 큰 단추의 주소와 보낼 문장이 바뀐다 · 화면의 모든 button 에 onClick
 *   파) 보기 값은 보기라고 — 내 가게 자료가 아닌 조각은 sample(화면이 '예시' 꼬리) · 대화로 가는 조각에 보기 사람 · 가게 이름이 없다 · 손님 글에 '시안' 없음
 *   하) 둘째 단추는 이 앱에 있는 화면 — 연결 표에서 지금 연결할 수 있는 서비스 · 업무 가르치기는 켜져 있을 때만
 *   거) 앱 안의 이름은 지금 이름 — 우리 모양 표(lib/look/own-look.json items[].was)가 바꾼 옛 이름(예: 보관함)을 아이디어 글에 쓰지 않는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const M = JSON.parse(read("lib/talk/measured.json"));
/** 색 · 단추 모양의 우리 값(사장님 2026-12-17 남은 화면 맞추기) — 잰 값이 아니다 */
const LOOK = JSON.parse(read("lib/look/rest-v2.json"));
/** 새 모양의 뜻(2026-12-25 — 글자 탭 · 가는 줄 · 네모 단추) */
const ED = JSON.parse(read("lib/look/editorial.json"));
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
const LIST = "lib/people/ideas.ts", START = "lib/people/idea-start.ts", VIEW = "app/plan/people/PeopleIdeas.tsx", STYLE = "app/plan/people/people-ideas.module.css";
/** 첫 화면의 보기 사람 · 가게 이름 — 내 가게 자료가 아니다. 이 이름이 든 조각은 sample 이어야 하고, 대화로 가는 조각 · 문장에 들어가면 안 된다 */
const SAMPLE_NAMES = ["김하늘", "박서준", "하늘 님", "한빛카페", "동네식당", "동네빵집", "가 상사", "나 로스터리", "지원자 A", "지원자 B"];
const blockText = (block: IdeaBlock) => JSON.stringify(block);
/** 한 조각만 처음 값과 다르게 바꾼 고른 값들 — picks 는 다른 순번 모두, toggles · 판은 첫 줄 뒤집기 · 모두 켬 · 모두 끔 */
function variations(idea: PeopleIdea): { index: number; choices: IdeaChoices }[] {
  const base = ideaDefaults(idea), out: { index: number; choices: IdeaChoices }[] = [];
  idea.first.blocks.forEach((block, index) => {
    const value = base[index];
    const put = (next: IdeaChoices[number]) => out.push({ index, choices: base.map((item, at) => (at === index ? next : item)) });
    if (block.kind === "picks") block.options.forEach((_, option) => { if (option !== value) put(option); });
    else if (Array.isArray(value)) {
      put(value.map((on, at) => (at === 0 ? !on : on)));
      if (value.some((on) => !on)) put(value.map(() => true));
      if (value.some((on) => on)) put(value.map(() => false));
    }
  });
  return out;
}
/** 브라우저 기록을 흉내 낸 창 — replaceState 는 지금 항목을 바꾼다 */
function browser(start: string) {
  let url = start;
  const win: ExploreStartWindow & { url(): string } = {
    location: { pathname: "", search: "", hash: "" },
    history: { replaceState(_data, _unused, next) { url = next; sync(); } },
    url: () => url,
  };
  function sync() { const parsed = new URL(url, "https://oneulstart.com"); win.location = { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash }; }
  sync();
  return win;
}

(async () => {
  await rule("가) 꺼져 있으면 변화 없음 — 스위치는 \"1\" 만 · 화면은 문 뒤에서 값 하나로만 덧붙는다", () => {
    assert.equal(peopleIdeasEnabled({}), false, "기본 꺼짐");
    for (const value of ["true", "0", "", "on", " 1"]) assert.equal(peopleIdeasEnabled({ [PEOPLE_IDEAS_ENV]: value }), false, `"${value}" 는 켜짐이 아니다`);
    assert.equal(peopleIdeasEnabled({ [PEOPLE_IDEAS_ENV]: "1" }), true);
    const page = code(read("app/plan/people/page.tsx")), people = code(read("app/plan/people/People.tsx")), view = code(read(VIEW));
    assert.match(page, /if \(!gate\.ok\) \{[\s\S]*?notFound\(\); \}\s*return <People ideas=\{peopleIdeasFor\(gate\.ok\)\} staff=\{await staffMapPageOn\(gate\.sees\)\} learn=\{staffLearnPageOn\(gate\.sees\)\} friends=\{await friendsPageOn\(\)\} \/>;/, "문을 지난 뒤(로그인 · 대화 문) 스위치로 정한다 — 일 지도 · 업무 가르치기 입구는 그대로 gate.sees");
    assert.ok(!page.includes("peopleIdeasEnabled"), "화면이 스위치 값만 보고 정하지 않는다(문을 지난 값과 함께)");
    assert.match(people, /function People\(\{ ideas = false, staff = false, learn = false, friends = false \}/, "넘겨받지 않으면 꺼짐(아이디어 · 일 지도 입구 · 업무 가르치기 입구 · 친구 칸 모두)");
    assert.equal(people.match(/PeopleIdeas/g)?.length, 3, "사람 화면이 아이디어를 아는 곳은 불러오기 한 줄 · 자리 한 줄뿐");
    assert.match(people, /<PeopleIdeasSlot on=\{ideas\} learn=\{learn\} \/>/);
    assert.match(view, /export function PeopleIdeasSlot\(\{ on, learn = false \}: \{ on: boolean; learn\?: boolean \}\) \{\s*return on \? <PeopleIdeas learn=\{learn\} \/> : null;\s*\}/, "꺼져 있으면 아무것도 그리지 않는다");
    assert.equal(view.match(/export /g)?.length, 1, "자리(PeopleIdeasSlot) 말고는 밖에서 그릴 길이 없다");
  });

  await rule("가2) 로그인한 모든 계정 — 스위치가 켜지면 문을 지난 손님에게도 보인다(운영자 조건 없음) · 로그인 전은 문이 막는다", () => {
    const ON = { [PEOPLE_IDEAS_ENV]: "1" }, who = { userId: "u", email: "guest@example.com", ownerHash: "h" };
    const isOperator = (email: string | null) => email === "op@example.com";
    assert.equal(peopleIdeasFor(true, ON), true, "스위치 켜짐 · 문을 지남");
    assert.equal(peopleIdeasFor(true, {}), false, "스위치 꺼짐");
    assert.equal(peopleIdeasFor(false, ON), false, "문을 지나지 못했으면 안 보인다");
    assert.equal(peopleIdeasFor(undefined as unknown as boolean, ON), false, "값이 없으면 안 보인다");
    // 실제 문으로 — 손님에게 대화만 열고(모두에게 열기는 닫힘 → sees false) 운영자가 아닌 손님이 문을 지난다. 그래도 아이디어는 보인다
    const guest = talkGate(who, { env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1", OPEN_ALL_TO_SIGNED_IN: "0" }, isOperator });
    assert.ok(guest.ok && guest.operator === false && guest.sees === false, "운영자 기능을 못 보는 손님이 문을 지난다");
    assert.equal(guest.ok && peopleIdeasFor(guest.ok, ON), true, "그 손님에게도 보인다");
    assert.equal(talkGate(null, { env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1" }, isOperator }).ok, false, "로그인 전은 문이 막는다(화면은 로그인 안내)");
    assert.ok(!/peopleIdeasFor\(gate\.(operator|sees)\)/.test(code(read("app/plan/people/page.tsx"))), "운영자 · 운영자 기능 판정을 넘기지 않는다");
    assert.match(read("wrangler.jsonc"), new RegExp(`"${PEOPLE_IDEAS_ENV}": "1"`), "운영 설정에서 켜 둔다");
  });

  await rule("나) 목록은 한 곳 — 카드마다 갈래 · 이름 · 한 줄 · 어떤 때 · 꼬리표 · 첫 말 · 첫 화면 · 겹치지 않는다 · 36~45개 · 꼬리표마다 필요한 칸", () => {
    assert.ok(PEOPLE_IDEAS.length >= 36 && PEOPLE_IDEAS.length <= 45, `아이디어 ${PEOPLE_IDEAS.length}개`);
    assert.equal(new Set(PEOPLE_IDEAS.map((idea) => idea.id)).size, PEOPLE_IDEAS.length, "번호가 겹친다");
    assert.equal(new Set(PEOPLE_IDEAS.map((idea) => idea.name)).size, PEOPLE_IDEAS.length, "이름이 겹친다");
    assert.equal(new Set(PEOPLE_IDEAS.map((idea) => idea.line)).size, PEOPLE_IDEAS.length, "한 줄 설명이 겹친다");
    const needIds = new Set(Object.keys(IDEA_NEEDS));
    for (const idea of PEOPLE_IDEAS) {
      if (idea.tag === "now") assert.ok(idea.need === undefined && !idea.needs && !idea.checks, `${idea.id}: 바로 카드에 필요한 것 · 확인할 것이 붙었다`);
      if (idea.tag === "connect") {
        assert.ok(idea.needs?.length && idea.needs.every((id) => needIds.has(id)) && new Set(idea.needs).size === idea.needs.length, `${idea.id}: 연결 필요 카드는 기다리는 길(needs)을 표에서 적는다`);
        assert.ok(idea.need === undefined && !idea.checks, `${idea.id}: 연결 필요 카드는 길 이름을 표에서만 가져온다`);
      }
      if (idea.tag === "law") {
        assert.ok(idea.need?.trim() && !idea.needs, `${idea.id}: 법 확인 카드는 무엇을 확인할지(need)를 적는다`);
        assert.ok(idea.checks && idea.checks.length >= 2 && idea.checks.length <= 5 && idea.checks.every((item) => item.trim()) && new Set(idea.checks).size === idea.checks.length, `${idea.id}: 먼저 확인할 것 2~5개`);
      }
      assert.ok(idea.first.blocks.length >= 2 && idea.first.blocks.length <= 3, `${idea.id}: 첫 화면 조각 ${idea.first.blocks.length}개(2~3)`);
    }
    const tags = new Set<string>(IDEA_TAGS.map((tag) => tag.id));
    for (const idea of PEOPLE_IDEAS) {
      assert.match(idea.id, /^[a-z][a-z0-9]*$/, idea.id);
      for (const text of [idea.name, idea.line, idea.say, idea.first.note, idea.first.action]) assert.ok(text.trim(), `${idea.id} 빈 글`);
      assert.ok(tags.has(idea.tag), `${idea.id} 꼬리표`);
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
    for (const path of [VIEW, START, "lib/talk/explore-start.ts", "app/plan/people/People.tsx", "app/plan/people/page.tsx", "scripts/ui-rules.d/people-ideas.mjs"]) assert.ok(!quoted.test(code(read(path))), `${path} 가 아이디어 번호를 직접 적었다`);
    const fewer = PEOPLE_IDEAS.slice(1);
    assert.equal(ideasByTag(null, fewer).length, PEOPLE_IDEAS.length - 1);
    assert.ok(!ideasByTag(PEOPLE_IDEAS[0].tag, fewer).some((idea) => idea.id === PEOPLE_IDEAS[0].id));
    assert.deepEqual(ideasByTag(null, []), []);
    assert.equal(IDEA_TAGS.reduce((sum, tag) => sum + ideasByTag(tag.id).length, 0), PEOPLE_IDEAS.length, "꼬리표별 합 = 전체");
    const { ideaGroups, ideasBy } = IDEAS;
    for (const gone of PEOPLE_IDEAS) {
      const rest = PEOPLE_IDEAS.filter((idea) => idea !== gone);
      const before = ideaGroups({ category: null, tag: null }), after = ideaGroups({ category: null, tag: null }, rest);
      const flat = (groups: typeof before) => groups.flatMap((group) => group.ideas.map((idea) => idea.id));
      assert.deepEqual(flat(after), flat(before).filter((id) => id !== gone.id), `${gone.id} 를 지우면 그 카드만 빠진다`);
      assert.deepEqual(ideasBy({ category: gone.category, tag: null }, rest).map((idea) => idea.id), ideasBy({ category: gone.category, tag: null }).map((idea) => idea.id).filter((id) => id !== gone.id));
      assert.equal(ideaStart(gone.id, null, rest), null, `${gone.id} 를 지우면 그 주소로 대화가 시작되지 않는다`);
    }
  });

  await rule("라) 화면은 일을 대화로만 넘긴다 — 서버 · 저장 · AI · 발송을 직접 부르지 않는다 · 링크는 대화 주소와 이 앱 화면뿐 · 화면 파일에 한국어 없음", () => {
    const outward = /fetch\(|supabase|localStorage|sessionStorage|XMLHttpRequest|sendBeacon|WebSocket|\/api\/|(mailto|tel|sms):(?!\s)|router\.|useRouter|next\/navigation|window\.location|anthropic/i;
    for (const path of [LIST, START, VIEW]) assert.ok(!outward.test(code(read(path))), `${path} 에 밖으로 나가는 길`);
    const view = code(read(VIEW)), list = code(read(LIST)), start = code(read(START));
    const imports = (source: string) => [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(imports(list), [], "목록 파일은 아무것도 불러오지 않는다(순수 데이터)");
    assert.deepEqual(imports(start).sort(), ["../connect/apps", "../staff-learn/config", "./ideas"].sort(), "대화 길은 목록 · 연결 화면 주소 · 업무 가르치기 주소만");
    assert.deepEqual(imports(view).sort(), ["../../../components/talk-sheet", "../../../lib/people/idea-start", "../../../lib/people/ideas", "./people-ideas.module.css", "lucide-react", "next/link", "react"].sort(), "화면이 불러오는 것");
    const hrefs = [...view.matchAll(/href=\{([^}]+)\}/g)].map((match) => match[1]);
    assert.deepEqual(hrefs.sort(), ["go.href", "href"].sort(), "화면의 링크는 둘뿐(큰 단추 · 둘째 단추)");
    assert.match(view, /const href = ideaStartHref\(idea, choices\);/, "큰 단추 = 대화 주소(번호 · 순번만)");
    assert.match(view, /const go = ideaGoHref\(idea\.go, \{ learn \}\);/, "둘째 단추 = 이 앱 화면");
    assert.ok(!/href="/.test(view), "글로 적은 주소가 없다");
    assert.ok(!/[ᄀ-ᇿ㄰-㆏가-힯]/.test(view), "화면 글은 목록 파일에");
    assert.ok(!view.includes("IDEAS_TEXT.draft") && !("draft" in IDEAS_TEXT), "'시안이에요' 안내 한 줄은 없앴다 — 큰 단추가 실제로 일을 시작한다");
  });

  await rule("마) 375 에서 넘치지 않게 — 글 길이 상한 · 꼬리표 세 가지가 모두 쓰인다 · 맡기기 판은 누르면 반대쪽으로", () => {
    for (const idea of PEOPLE_IDEAS) {
      assert.ok([...idea.name].length <= 12, `${idea.id} 이름이 길다`);
      assert.ok([...idea.line].length <= 36, `${idea.id} 한 줄 설명이 길다(${[...idea.line].length})`);
      assert.ok([...ideaActionLabel(idea)].length <= 10, `${idea.id} 단추 글이 길다`);
      assert.ok([...ideaTagLine(idea)].length <= 22, `${idea.id} 꼬리표 줄이 길다(${ideaTagLine(idea)})`);
      for (const item of idea.checks ?? []) assert.ok([...item].length <= 32, `${idea.id} 확인할 것이 길다(${item})`);
      for (const block of idea.first.blocks) {
        if (block.kind === "picks") assert.ok(block.options.every((option) => [...option].length <= 10), `${idea.id} 고르기 글이 길다`);
        if (block.kind === "split") assert.ok([...block.left.items, ...block.right.items].every((item) => [...item].length <= 10), `${idea.id} 판의 줄이 길다`);
      }
    }
    for (const tag of IDEA_TAGS) assert.ok(ideasByTag(tag.id).length >= 2, `꼬리표 '${tag.label}' 이 두 장도 안 된다`);
    for (const category of IDEAS.IDEA_CATEGORIES) assert.ok([...category.label].length <= 10, `갈래 이름 '${category.label}' 이 길다`);
    for (const go of Object.values(IDEA_GO)) assert.ok([...go.label].length <= 10, `둘째 단추 '${go.label}' 이 길다`);
    for (const idea of PEOPLE_IDEAS) assert.ok([...idea.first.note].length <= 60, `${idea.id} 첫 화면 안내가 길다(${[...idea.first.note].length})`);
    assert.equal(ideaTagLine({ tag: "now" }), IDEA_TAGS[0].label);
    assert.equal(ideaTagLine({ tag: "law", need: "x" }), `${IDEA_TAGS[2].label} · x`);
    assert.equal(ideaTagLine({ tag: "connect", needs: ["sms", "mail"] }), `${IDEAS_TEXT.closed} · ${IDEA_NEEDS.sms.label} · ${IDEA_NEEDS.mail.label}`, "아직 닫힌 길은 연결하면 되는 것처럼 적지 않는다");
    assert.equal(ideaTagLine({ tag: "connect", needs: ["cert"] }), `${IDEA_TAGS[1].label} · ${IDEA_NEEDS.cert.label}`);
    const board = { left: ["a", "b"], right: ["c"] };
    assert.deepEqual(moveSplitItem(board, "a"), { left: ["b"], right: ["c", "a"] });
    assert.deepEqual(moveSplitItem(moveSplitItem(board, "a"), "a"), { left: ["b", "a"], right: ["c"] });
    assert.equal(moveSplitItem(board, "없는 줄"), board);
    assert.ok(PEOPLE_IDEAS.some((idea) => idea.first.blocks.some((block) => block.kind === "split" && block.move)), "눌러 옮기는 판이 하나는 있다");
  });

  await rule("바) 생김새 = 잰 값 대입 — 사람 탭(2-5) · 만들기 시트(2-6) 값 그대로", () => {
    const css = read(STYLE), P = M.people, S = M.createSheet;
    assert.equal(decl(css, ".wrap").gap, px(P.cardGap));
    const head = decl(css, ".head"); assert.equal(head["min-height"], px(P.groupRow)); assert.equal(head["font-size"], ED.head.section); assert.equal(head.padding, "0", "묶음 제목은 화면 왼끝에서 — 상자가 없으니 들여 쓰지 않는다");
    assert.equal(decl(css, ".chips").gap, px(P.chipGap));
    // 색 · 단추 · 줄은 우리 값(lib/look/editorial.json — 2026-12-25 나노바나나 3 시안: 글자 탭 · 가는 줄 · 네모 단추). 글 크기 · 높이는 잰 값 그대로
    const chip = decl(css, ".chip"); assert.equal(chip.height, px(P.chip)); assert.equal(chip.background, LOOK.people.chip);
    const chipOn = decl(css, `.chip[aria-pressed="true"]`); assert.equal(chipOn.background, "var(--ui-ink)"); assert.equal(chipOn.color, "var(--ui-on-ink)"); assert.equal(chip["border-radius"], ED.chip.radius);
    // 목록 위 갈래 · 꼬리표 줄 = 글자 탭(고른 것은 굵게 + 초록 밑줄 · 누르는 자리 44)
    const tab = decl(css, ".wrap > .chips > .chip"); assert.equal(tab.height, ED.tab.tap); assert.equal(tab.background, "transparent"); assert.equal(tab.color, "var(--ui-sub)");
    const tabOn = decl(css, `.wrap > .chips > .chip[aria-pressed="true"]`); assert.equal(tabOn.background, "transparent"); assert.equal(tabOn["font-weight"], "700"); assert.equal(tabOn["text-decoration-color"], ED.tab.decoration); assert.equal(tabOn["text-decoration-thickness"], ED.tab.decorationSize);
    const idea = decl(css, ".idea"); assert.equal(idea.background, "transparent"); assert.equal(idea["border-bottom"], ED.row.line); assert.ok(!idea.border && !idea["border-radius"], "아이디어는 상자가 아니라 줄"); assert.equal(idea.padding, `${px(P.groupTextLeft)} 0`);
    assert.equal(decl(css, ".name")["font-size"], px(P.groupText));
    for (const selector of [".line", ".tag", ".note", ".blockTitle", ".hint"]) assert.equal(decl(css, selector)["font-size"], px(P.emptyText), selector);
    // [해 보기]는 가는 테 네모(줄마다 채운 단추를 두지 않는다) · 높이 44
    const open = decl(css, ".open"); assert.equal(open["min-height"], ED.tab.tap); assert.equal(open.background, "transparent"); assert.equal(open.border, ED.button.outline); assert.equal(open.color, "var(--ui-ink)"); assert.equal(open["border-radius"], ED.button.radius);
    const row = decl(css, ".row"); assert.equal(row["min-height"], px(P.row)); assert.equal(row.background, "transparent"); assert.equal(row["border-bottom"], ED.row.line); assert.equal(row["font-size"], px(S.title));
    assert.equal(decl(css, ".rows").gap, "0", "줄은 가는 줄로 나눈다"); assert.equal(decl(css, ".split").gap, px(S.rowGap));
    assert.equal(decl(css, ".rowValue")["font-size"], px(S.text));
    const message = decl(css, ".message"); assert.ok(!message.background && !message["border-radius"], "보낼 글 보기도 판이 아니라 위아래 가는 줄"); assert.equal(message["border-block"], ED.row.line);
    const people = read("app/plan/people/people.module.css"), action = decl(css, ".action"), submit = decl(people, ".submit");
    for (const key of ["min-height", "border-radius", "background", "color", "font-size", "font-weight"]) assert.equal(action[key], submit[key], `큰 단추 ${key} = 사람 추가 시트 단추`);
    const second = decl(css, ".second");
    for (const key of ["min-height", "border-radius", "font-size", "font-weight"]) assert.equal(second[key], action[key], `둘째 단추 ${key} = 큰 단추`);
    assert.equal(second.background, "transparent"); assert.equal(second.border, ED.button.outline, "둘째 단추 = 가는 테 네모");
    assert.equal(action.background, LOOK.fill); assert.equal(LOOK.fillValue, ED.button.fill, "큰 단추 = 채운 검정 네모"); assert.equal(action["border-radius"], ED.button.radius);
    const sheetTitle = decl(read("components/talk-sheet.module.css"), ".title"), mine = decl(css, ".sheetTitle"), sheetHead = decl(css, ".sheetHead");
    for (const key of ["font-size", "font-weight", "line-height"]) assert.equal(mine[key], sheetTitle[key], `시트 제목 ${key} = 시트 부품 제목`);
    assert.equal(sheetHead.margin, sheetTitle.margin, "시트 머리 위아래 = 시트 부품 제목 위아래");
    assert.equal(decl(css, ".dock").position, "sticky", "맨 아래 단추 줄은 시트 바닥에 붙는다");
    assert.match(code(read(VIEW)), /<TalkSheet name="people-idea"/, "첫 화면은 같은 시트 부품(막 · 손잡이 · 뒤로 표)");
  });

  await rule("사) 갈래 — 표 한 곳 · 모든 카드가 아는 갈래 · 갈래마다 3장 이상(바로 1장 이상) · 갈래 + 꼬리표 고르기 · 묶음 합 = 전체 · 접으면 3장, 숨는 장이 1 · 2장이면 모두", () => {
    const { IDEA_CATEGORIES, IDEAS_PER_GROUP, IDEAS_MIN_HIDDEN, ideaGroups, ideasBy, groupShown, groupFolds } = IDEAS;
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
    assert.ok(Number.isInteger(IDEAS_MIN_HIDDEN) && IDEAS_MIN_HIDDEN >= 3, "숨길 가장 적은 장 수는 3 이상('더 보기 1 · 2' 없음)");
    for (const size of [1, 2, 3, 4, 5, 6, 7, 9]) {
      const group = PEOPLE_IDEAS.slice(0, size), hidden = size - IDEAS_PER_GROUP;
      assert.equal(groupFolds(group), hidden >= IDEAS_MIN_HIDDEN, `${size}장 묶음의 [더 보기]`);
      assert.equal(groupShown(group, false).length, hidden >= IDEAS_MIN_HIDDEN ? IDEAS_PER_GROUP : size, `${size}장 묶음이 접혔을 때`);
      assert.equal(groupShown(group, true).length, size);
      if (groupFolds(group)) assert.ok(size - groupShown(group, false).length >= 3, `${size}장 묶음이 1 · 2장만 숨긴다`);
    }
    for (const category of [null, ...IDEA_CATEGORIES.map((item) => item.id)]) for (const tag of [null, ...IDEA_TAGS.map((item) => item.id)]) {
      const picked = ideasBy({ category, tag });
      assert.ok(picked.every((idea) => (!category || idea.category === category) && (!tag || idea.tag === tag)), `${category}·${tag}: 다른 카드가 섞였다`);
      assert.equal(picked.length, PEOPLE_IDEAS.filter((idea) => (!category || idea.category === category) && (!tag || idea.tag === tag)).length, `${category}·${tag}: 빠진 카드`);
      const groups = ideaGroups({ category, tag });
      assert.equal(groups.reduce((sum, group) => sum + group.ideas.length, 0), picked.length, `${category}·${tag}: 묶음 합 = 고른 결과`);
      assert.ok(groups.every((group) => group.ideas.length > 0), "빈 묶음은 그리지 않는다");
      assert.deepEqual(groups.map((group) => group.category.id), IDEA_CATEGORIES.map((item) => item.id).filter((id) => groups.some((group) => group.category.id === id)), "묶음 순서 = 표 순서");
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
    assert.match(view, /const folds = category === null && groupFolds\(group\.ideas\);[\s\S]*\{folds && <button/, "[더 보기] 는 접을 만큼 많은 묶음에만(groupFolds)");
    assert.match(view, /IDEAS_TEXT\.none/, "고른 결과가 없으면 안내 한 줄");
    const scroll = decl(css, ".scroll");
    assert.equal(scroll["flex-wrap"], "nowrap", "갈래 줄은 줄바꿈하지 않는다");
    assert.match(scroll["overflow-x"] ?? "", /^(auto|scroll)$/, "갈래 줄은 가로로 밀어 본다");
    const soft = decl(css, ".soft");
    assert.equal(soft.background, "transparent", "꼬리표 줄은 옅게(바탕 없음)");
    assert.ok(!/\.soft\[aria-pressed/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "옅은 칩을 고르면 다른 칩과 같은 모양(따로 덮지 않는다)");
    const group = decl(css, ".group"); assert.equal(group["font-size"], px(M.people.groupText), "묶음 이름은 읽히는 제목(작은 회색 글이 아니다)"); assert.equal(group.color, "var(--ui-ink)"); assert.equal(group["font-weight"], "700");
  });

  await rule("자) 모든 아이디어에 대화 문장 틀 — 첫 말 + 고른 값 줄 · 아이디어마다 다른 첫 말 · 어떤 값을 골라도 길이 상한 안 · 고르는 조각마다 이름", () => {
    assert.equal(new Set(PEOPLE_IDEAS.map((idea) => idea.say)).size, PEOPLE_IDEAS.length, "첫 말이 겹친다(일반론 복붙 금지)");
    for (const idea of PEOPLE_IDEAS) {
      assert.ok([...idea.say].length >= 20, `${idea.id}: 첫 말이 너무 짧다`);
      assert.ok(!/시안|예시|\{|\}/.test(idea.say), `${idea.id}: 첫 말에 내부 낱말 · 빈칸`);
      for (const block of idea.first.blocks) {
        if (!choosable(block)) continue;
        const names = block.kind === "split" ? [block.say?.left ?? block.left.title, block.say?.right ?? block.right.title] : [block.say ?? block.title ?? ""];
        assert.ok(names.every((name) => name.trim()), `${idea.id}: 대화로 가는 조각에 이름이 없다`);
      }
      const plain = ideaSentence(idea);
      assert.ok(plain.startsWith(idea.say), `${idea.id}: 문장은 첫 말로 시작한다`);
      assert.deepEqual(ideaStart(idea.id, null), { say: plain, title: idea.name }, `${idea.id}: 번호만으로 처음 값 문장`);
      const lines = plain.split("\n").slice(1);
      const want = idea.first.blocks.reduce((sum, block) => sum + (block.kind === "split" && block.move ? 2 : choosable(block) ? 1 : 0), 0) + (ideaClosedNeeds(idea).length ? 1 : 0) + (idea.tag === "law" ? 2 : 0);
      assert.equal(lines.length, want, `${idea.id}: 고른 값 줄 수(${lines.length} ≠ ${want})`);
      for (const { choices } of [{ choices: ideaDefaults(idea) }, ...variations(idea)]) {
        const said = ideaSentence(idea, choices);
        assert.ok([...said].length <= IDEA_SAY_MAX, `${idea.id}: 문장이 길다(${[...said].length})`);
        assert.ok(!said.includes("undefined") && !said.includes("null"), `${idea.id}: 빈 값이 문장에`);
      }
      idea.first.blocks.forEach((block, index) => {
        if (block.kind !== "toggles") return;
        const off = ideaDefaults(idea).map((item, at) => (at === index ? block.rows.map(() => false) : item));
        assert.ok(ideaSentence(idea, off).includes(`: ${IDEAS_TEXT.sayNone}`), `${idea.id}: 모두 끄면 '아직 안 정함'`);
      });
    }
  });

  await rule("차) 주소에는 번호만 — 자유 글 없음 · 표에 없는 번호는 보내지 않는다 · 틀린 순번은 무시 · 대화가 한 번만 보낸다", () => {
    for (const idea of PEOPLE_IDEAS) {
      for (const { choices } of [{ choices: ideaDefaults(idea) }, ...variations(idea)]) {
        const href = ideaStartHref(idea, choices);
        assert.match(href, /^\/plan\/talk\?idea=[a-z][a-z0-9]*(&pick=[0-9.]+)?$/, `${idea.id}: 주소 모양(${href})`);
        const pick = new URL(href, "https://x").searchParams.get("pick");
        assert.deepEqual(decodeIdeaPick(idea, pick), choices, `${idea.id}: 순번 → 같은 값(${pick})`);
        assert.ok((pick ?? "").length <= IDEA_PICK_MAX, `${idea.id}: 순번이 길다`);
      }
      const base = ideaDefaults(idea), bad = ["", "9", "99", "x", "-1", "1e1", "0.0.0.0.0.0.0.0.0.0", "1111111111111", "<script>", "%3Cb%3E", "0".repeat(IDEA_PICK_MAX + 1)];
      for (const raw of bad) {
        const got = decodeIdeaPick(idea, raw);
        got.forEach((value, index) => {
          const block = idea.first.blocks[index];
          if (value === base[index]) return;
          if (block.kind === "picks") assert.ok(typeof value === "number" && value >= 0 && value < block.options.length, `${idea.id} "${raw}": 범위 밖 순번`);
          else assert.ok(Array.isArray(value) && value.length === (base[index] as boolean[]).length, `${idea.id} "${raw}": 줄 수가 다른 값`);
        });
        if (/[^0-9.]/.test(raw)) assert.deepEqual(got, base, `${idea.id}: 숫자 · 점이 아닌 글은 통째로 무시("${raw}")`);
      }
    }
    for (const raw of ["no-such-idea", "", "toString", "__proto__", "../review", "REVIEW", "review ", "<b>"]) assert.equal(ideaStart(raw, "0"), null, `"${raw}" 는 보내지 않는다`);
    // 대화 화면이 여는 길 — 바로 보낼 말(초안 아님) · 출처 줄 '직원 연결 아이디어' · 주소에서 idea · pick 를 지운다 · 다른 글 칸은 문장에 섞이지 않는다
    const idea = PEOPLE_IDEAS.find((item) => item.first.blocks.some((block) => block.kind === "picks"))!;
    const variant = variations(idea)[0]!.choices;
    const win = browser(`${ideaStartHref(idea, variant)}&say=${encodeURIComponent("아무 말이나 보내")}&planId=p1#end`);
    const opened = takeTalkOpen(win);
    assert.equal(opened.draft, null, "입력창 초안이 아니다");
    assert.deepEqual(opened.start, { text: ideaSentence(idea, variant), from: { kind: "idea", title: idea.name } }, "고른 값대로 만든 문장 · 출처");
    assert.ok(!opened.start!.text.includes("아무 말이나"), "주소의 다른 글은 문장에 없다");
    const left = new URL(win.url(), "https://x").searchParams;
    assert.ok(!left.has("idea") && !left.has("pick") && left.get("planId") === "p1", `idea · pick 만 지운다(${win.url()})`);
    assert.equal(takeTalkOpen(win).start, undefined, "새로 고침 · 다시 그려도 두 번 보내지 않는다");
    const unknown = browser("/plan/talk?idea=no-such-idea&pick=0");
    assert.equal(takeTalkOpen(unknown).start, undefined, "표에 없는 번호는 보내지 않는다");
    assert.equal(unknown.url(), "/plan/talk", "그래도 주소에서는 지운다");
    assert.ok(TALK_FROM_LINE.idea && TALK_FROM_LINE.idea !== TALK_FROM_LINE.suggestion, "출처 말은 아이디어용");
    // 기대 더함 2026-12-22 — 꼬리표가 한 줄('출처 말 · 일의 이름')이 되면서 출처 말은 문장이 아니라 그곳의 이름: 사람 탭에서 이 묶음을 부르는 이름 그대로
    assert.equal(TALK_FROM_LINE.idea, IDEAS_TEXT.title, "출처 말은 사람 탭의 그 묶음 이름 그대로");
    assert.deepEqual(cleanTalkFrom({ kind: "idea", title: idea.name }), { kind: "idea", title: idea.name }, "이 기기 저장본이 출처를 지킨다");
    assert.equal(cleanTalkFrom({ kind: "ideas", title: "x" }), null, "모르는 출처는 버린다");
  });

  await rule("카) 닫힌 길이 필요한 아이디어는 '지금 되는 데까지' 문장만 · 법 확인은 확인할 것 정리로 끝난다", () => {
    for (const id of ["sms", "mail", "phone", "booking", "invite"] as const) assert.equal(IDEA_NEEDS[id].open, false, `${id}: 대화 엔진에 아직 없는 길(열리면 표와 이 줄을 같이 고친다)`);
    const promise = /(보내|발송해|전화해|전화 걸어|문자해|예약해|예약 잡아|초대해)\s?(줘|주세요|드려)/;
    for (const idea of PEOPLE_IDEAS) {
      const said = ideaSentence(idea), closed = ideaClosedNeeds(idea);
      if (closed.length) {
        assert.ok(said.includes(`${IDEAS_TEXT.sayClosed}: ${closed.map((id) => IDEA_NEEDS[id].what).join(", ")} — ${IDEAS_TEXT.sayClosedTail}`), `${idea.id}: '아직 안 되는 것 — 지금 되는 데까지만' 줄이 없다`);
        assert.ok(!promise.test(idea.say), `${idea.id}: 닫힌 길을 약속하는 첫 말(${idea.say})`);
      } else assert.ok(!said.includes(IDEAS_TEXT.sayClosed), `${idea.id}: 닫힌 길이 없는데 '아직 안 되는 것' 줄`);
      if (idea.tag === "law") {
        assert.ok(said.endsWith(IDEAS_TEXT.sayLawEnd), `${idea.id}: 법 확인은 '확인할 것을 정리해 줘'로 끝난다`);
        assert.ok(idea.checks!.every((item) => said.includes(item)), `${idea.id}: 확인할 것이 문장에`);
        assert.equal(ideaActionLabel(idea), IDEAS_TEXT.lawAction, `${idea.id}: 단추는 '확인할 것 정리하기'`);
        assert.ok(!/제\s?\d+\s?조|법 제|조항에 따라/.test(JSON.stringify(idea)), `${idea.id}: 조문을 지어내지 않는다`);
      } else assert.ok(!said.includes(IDEAS_TEXT.sayLawEnd), `${idea.id}: 법 확인이 아닌데 끝맺음`);
    }
    assert.ok(PEOPLE_IDEAS.some((idea) => ideaClosedNeeds(idea).length), "닫힌 길 카드가 있다");
  });

  await rule("타) 단추마다 누르면 무엇인가 바뀐다 — 고르는 조각의 값을 바꾸면 큰 단추 주소와 문장이 바뀐다 · 화면의 모든 button 에 onClick", () => {
    for (const idea of PEOPLE_IDEAS) {
      const href = ideaStartHref(idea), said = ideaSentence(idea);
      for (const { index, choices } of variations(idea)) {
        assert.notEqual(ideaStartHref(idea, choices), href, `${idea.id}: 조각 ${index} 를 바꿔도 주소가 같다`);
        assert.notEqual(ideaSentence(idea, choices), said, `${idea.id}: 조각 ${index} 를 바꿔도 문장이 같다`);
      }
    }
    const view = code(read(VIEW));
    const buttons = [...view.matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);
    assert.ok(buttons.length >= 8, "화면의 단추들");
    for (const button of buttons) assert.match(button, /onClick=\{/, `누를 일이 없는 단추: ${button.slice(0, 80)}`);
    assert.match(view, /<Link href=\{href\} className=\{styles\.action\} data-people-idea-action="">\{ideaActionLabel\(idea\)\}<\/Link>/, "큰 단추 = 대화로 가는 링크");
  });

  await rule("파) 보기 값은 보기라고 — 보기 조각은 sample('예시' 꼬리) · 대화로 가는 조각 · 문장에 보기 이름이 없다 · 손님 글에 '시안' 없음", () => {
    const strings = (value: unknown): string[] => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
    for (const text of [...strings(IDEAS_TEXT), ...strings(IDEA_NEEDS), ...strings(IDEA_GO), ...PEOPLE_IDEAS.flatMap(strings)]) assert.ok(!/시안/.test(text), `손님 글에 '시안': ${text}`);
    for (const idea of PEOPLE_IDEAS) {
      for (const block of idea.first.blocks) {
        const text = blockText(block), named = SAMPLE_NAMES.some((name) => text.includes(name));
        if ("title" in block && block.title) assert.ok(!/예시/.test(block.title), `${idea.id}: 제목에 '(예시)' 를 적지 않는다(sample 칸 → 화면 꼬리)`);
        if (block.kind === "message") assert.equal(block.sample, true, `${idea.id}: 보낼 글 · 초안은 보기다`);
        if (choosable(block)) assert.ok(!named, `${idea.id}: 대화로 가는 조각에 보기 이름(${text.slice(0, 60)})`);
        else if (named) assert.ok("sample" in block && block.sample, `${idea.id}: 보기 이름이 든 조각은 sample`);
        if ("sample" in block && block.sample) assert.ok(block.title?.trim(), `${idea.id}: 보기 조각은 제목이 있어야 '예시' 꼬리가 붙는다`);
      }
      for (const { choices } of [{ choices: ideaDefaults(idea) }, ...variations(idea)]) {
        const said = ideaSentence(idea, choices);
        for (const name of SAMPLE_NAMES) assert.ok(!said.includes(name), `${idea.id}: 문장에 보기 이름 '${name}'`);
      }
    }
    assert.ok(PEOPLE_IDEAS.some((idea) => idea.first.blocks.some((block) => "sample" in block && block.sample)), "보기 조각이 있다");
    assert.match(code(read(VIEW)), /\{sample && <span className=\{styles\.sample\} data-idea-sample="">\{IDEAS_TEXT\.sample\}<\/span>\}/, "화면이 보기 조각 제목 옆에 '예시' 꼬리를 단다");
  });

  await rule("하) 둘째 단추는 이 앱에 있는 화면 — 지금 연결할 수 있는 서비스 · 업무 가르치기는 켜져 있을 때만", () => {
    for (const [id, go] of Object.entries(IDEA_GO)) {
      if (!("app" in go)) continue;
      const row = AGENT_CONNECTIONS.find((item) => item.id === go.app);
      assert.ok(row && row.status === "ready", `${id}: 연결 표에서 지금 연결할 수 있는 서비스(${go.app})`);
      assert.equal(ideaGoHref(id as keyof typeof IDEA_GO, { learn: false })?.href, `/plan/my/apps/${go.app}`);
    }
    assert.equal(ideaGoHref("learn", { learn: false }), null, "업무 가르치기가 꺼져 있으면 단추 없음");
    assert.equal(ideaGoHref("learn", { learn: true })?.href, "/plan/people/learn");
    assert.equal(ideaGoHref(undefined, { learn: true }), null);
    for (const idea of PEOPLE_IDEAS) if (idea.go) assert.ok(idea.go in IDEA_GO, `${idea.id}: 모르는 둘째 단추`);
  });

  await rule("거) 앱 안의 이름은 지금 이름 — 우리 모양 표(lib/look/own-look.json)가 바꾼 옛 탭 이름을 아이디어 글에 쓰지 않는다", () => {
    const look = JSON.parse(readFileSync(new URL("../lib/look/own-look.json", import.meta.url), "utf8")) as { items?: { was?: { value?: unknown } }[] };
    const entries = look.items ?? [];
    const old = entries.flatMap((entry) => (Array.isArray(entry.was?.value) ? entry.was.value : []).filter((word): word is string => typeof word === "string" && word.length >= 2));
    assert.ok(old.includes("보관함"), "옛 이름 목록을 표에서 읽었다");
    const all = JSON.stringify({ PEOPLE_IDEAS, IDEAS_TEXT, IDEA_NEEDS, IDEA_TAGS });
    for (const word of old) assert.ok(!all.includes(word), `아이디어 글에 옛 이름 '${word}'`);
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
})();
