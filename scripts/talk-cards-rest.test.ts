import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP_LOCK_TEXT } from "../lib/app-lock";
import { APP_LOCK_SWITCHES, APP_LOCK_TOAST } from "../lib/prefs/settings-menu";
import { talkFailChips } from "../lib/talk/fail-table";

/*
 * 대화 카드 나머지 — 2026-12-05 사장님: "안 되는 것이 있으면 안 돼 … 구현했어요, 대입했어요로 무조건 해결해라".
 * 금고 로그인(대기 · 접힘 · 답함 · 대체됨) · 인증 코드 · 결제 카드 등록 · 연결된 앱 · 제안 · 중단됨 · 앱 잠금 · 사람 프로필 나머지 줄과 메뉴 · 비교 카드 누름과 사진 없는 줄.
 *   1) 값은 한 곳(lib/talk/cards-rest-values.json) — 부품 CSS 는 var(--rc-*)만, 쓰인 변수는 모두 JSON 에 있다. 출처 상태는 구현(실측 · 앱 코드 · 대입 · 다른 길) 넷뿐 — '실측 대기 · 못 봄'은 없다
 *   2) 자료 거르기 · 기기 저장 왕복   3) 상태(답함 · 대체됨)는 대화 기록에서 계산 — 대체는 같은 종류일 때만
 *   4) 비밀은 어디에도 안 간다(칸의 글자는 부품 상태에만 · 손님 말은 정해진 말 · AI 기록 줄에 값 없음)
 *   5) 도구 · 스위치(운영자 + TALK_CARDS_REST_ENABLED, 기본 꺼짐)   6) 중단됨 표시   7) 사람 프로필 나머지   8) 앱 잠금   9) 비교 카드 누름 · 사진 없는 줄
 * 화면에서 계산된 값은 화면 규칙 ㉒(scripts/ui-rules-cards-rest.mjs)이 /dev/talk-cards 에서 본다.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
let failed = 0;
async function check(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n")[0]}`); }
}

async function main() {
  const values = JSON.parse(read("lib/talk/cards-rest-values.json")) as Record<string, { src: string; vars: Record<string, string> } | string>;
  const groups = Object.entries(values).filter(([key]) => key !== "_") as [string, { src: string; vars: Record<string, string> }][];
  const defined = new Set(groups.flatMap(([, group]) => Object.keys(group.vars)));

  await check("1) 값은 한 곳 — CSS 는 var(--rc-*)만 · 쓰인 변수는 JSON 에 · 출처는 구현 넷 중 하나 · 대기 · 못 봄 없음", () => {
    for (const [name, group] of groups) {
      assert.match(group.src, /^(누름: )?구현\((실측|앱 코드|대입|다른 길)\)|^줄 ③/, `${name}: 출처가 구현(…)으로 시작한다`);
      assert.ok(!/실측 대기|못 봄|관찰 불가|근거 없음|안 됨/.test(group.src), `${name}: 출처에 '실측 대기 · 못 봄'이 없다`);
      for (const [key, value] of Object.entries(group.vars)) assert.ok(/^--rc-[a-z-]+$/.test(key) && value.length > 0, `${name}.${key} 모양`);
    }
    for (const path of ["components/talk-rest-cards.module.css", "components/app-lock.module.css", "components/talk-compare-card.module.css", "app/plan/people/[id]/profile.module.css"]) {
      const used = [...read(path).matchAll(/var\((--rc-[a-z-]+)\)/g)].map((match) => match[1]);
      for (const name of used) assert.ok(defined.has(name), `${path}: ${name} 가 JSON 에 있다`);
    }
    const sheet = read("components/talk-rest-cards.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const literals = [...sheet.matchAll(/(#[0-9a-f]{3,8}\b|\b\d+(?:\.\d+)?px\b)/gi)].map((match) => match[1]).filter((value) => !["999px", "1px", "30px"].includes(value));
    assert.deepEqual(literals, [], "부품 CSS 에 색 · 크기 글자를 직접 쓰지 않는다(999px 알약 · 1px 선 · 말풍선 최대 폭 30px 만)");
    assert.match(read("components/agent-approval-card.module.css"), /^\.card \{[^}]*margin: 2px 0;/m, "승인 카드 바깥 위아래 여백 = 실측 2(10 아님)");
    const view = code(read("components/talk-rest-cards.tsx"));
    assert.match(view, /restVars\("login", "payment", "connections", "suggestions", "answered", "superseded"\)/, "부품이 JSON 의 값을 CSS 변수로 받는다");
    assert.ok(!/style=\{\{/.test(view), "부품이 값을 따로 적지 않는다");
  });

  await check("2) 자료 거르기 · 기기 저장 왕복", async () => {
    const { cleanRestCard, REST_TITLE } = await import("../lib/talk/cards-rest"); type RestCard = import("../lib/talk/cards-rest").RestCard;
    const { cleanTalkCard } = await import("../lib/talk/storage");
    const login = cleanRestCard({ kind: "login", id: "a", site: " the-internet\n" })!;
    assert.deepEqual(login, { kind: "login", id: "a", title: REST_TITLE.login("the-internet"), line: "로그인이 필요해요", site: "the-internet" });
    assert.equal(cleanRestCard({ kind: "login", id: "a", site: "" }), null, "사이트 이름이 없으면 카드 없음");
    assert.equal(cleanRestCard({ kind: "otp", id: "b", service: "홈택스" })!.title, "홈택스 인증 코드", "앱 코드 제목 규칙");
    assert.equal(cleanRestCard({ kind: "payment", id: "c", planId: "../x" }), null, "결제 카드는 사업 번호 모양이 맞아야");
    assert.equal(cleanRestCard({ kind: "payment", id: "c", planId: "p1" })!.title, "결제 카드 등록");
    assert.equal(cleanRestCard({ kind: "connections", id: "d" })!.title, "연결된 앱 및 서비스");
    const con = cleanRestCard({ kind: "connections", id: "d", apps: ["구글 캘린더", "구글 캘린더", " ", 3, "a", "b", "c", "d"] }) as Extract<RestCard, { kind: "connections" }>;
    assert.deepEqual(con.apps, ["구글 캘린더", "a", "b", "c"], "연결 카드 앱 줄 = 겹침 · 빈 값 빼고 4개까지(실측 12-19 줄 3개)");
    assert.deepEqual((cleanRestCard({ kind: "connections", id: "d" }) as Extract<RestCard, { kind: "connections" }>).apps, [], "앱이 없으면 머리 줄만");
    const sug = cleanRestCard({ kind: "suggestions", id: "e", title: "골라 보세요", items: [{ emoji: "🧾", label: "부가세" }, { emoji: "가", label: "부가세" }, { emoji: "글자", label: "재고" }, { label: "인스타" }, { label: "메일" }, { label: "여섯째" }] })!;
    assert.ok(sug.kind === "suggestions" && sug.items.length === 4, "제안은 4줄까지 · 같은 글은 한 번");
    assert.equal(sug.kind === "suggestions" && sug.items[1].emoji, "✨", "이모지 칸에 글자면 기본 ✨");
    assert.equal(cleanRestCard({ kind: "suggestions", id: "e", title: "x", items: [{ label: "하나" }] }), null, "제안은 2줄부터");
    assert.equal(cleanRestCard({ kind: "nope", id: "z" }), null);
    for (const card of [login, cleanRestCard({ kind: "otp", id: "b", service: "홈택스" })!, cleanRestCard({ kind: "payment", id: "c", planId: "p1" })!, cleanRestCard({ kind: "connections", id: "d", planId: "p1" })!, sug]) {
      assert.deepEqual(cleanTalkCard(JSON.parse(JSON.stringify(card))), card, `${card.kind}: 저장 → 읽기 그대로`);
    }
  });

  await check("3) 상태 — 답함은 카드 뒤 손님 말로 · 대체는 답하기 전 같은 종류 새 카드가 올 때만(제안이 와도 로그인 카드는 그대로)", async () => {
    const { cleanRestCard, restStates, REST_SAID, restDoneLine } = await import("../lib/talk/cards-rest");
    const login1 = cleanRestCard({ kind: "login", id: "l1", site: "a" })!, login2 = cleanRestCard({ kind: "login", id: "l2", site: "a" })!;
    const sug = cleanRestCard({ kind: "suggestions", id: "s1", title: "골라", items: [{ label: "하나" }, { label: "둘" }] })!;
    const pay = cleanRestCard({ kind: "payment", id: "p", planId: "p1" })!;
    const states = restStates([
      { role: "assistant", text: "", cards: [login1] }, { role: "assistant", text: "", cards: [sug] }, { role: "user", text: "둘" },
      { role: "assistant", text: "", cards: [login2] }, { role: "user", text: ` ${REST_SAID.login} ` }, { role: "assistant", text: "", cards: [pay] },
    ], new Set(["p"]));
    assert.deepEqual(states.get("l1"), { state: "superseded" }, "앞 로그인 카드는 대체됨");
    assert.deepEqual(states.get("s1"), { state: "answered", said: "둘" }, "제안은 고른 줄로 답함");
    assert.deepEqual(states.get("l2"), { state: "answered", said: REST_SAID.login }, "뒤 로그인 카드는 답함");
    assert.deepEqual(states.get("p"), { state: "answered", said: "" }, "결제 화면을 연 결제 카드는 답함");
    const only = restStates([{ role: "assistant", text: "", cards: [login1] }, { role: "assistant", text: "", cards: [sug] }]);
    assert.deepEqual(only.get("l1"), { state: "waiting" }, "제안 카드가 와도 로그인 카드는 기다림 그대로(실측 12-14)");
    assert.equal(restDoneLine(login2, REST_SAID.login), "직접 로그인하기로 했어요");
    const talk = code(read("app/plan/talk/Talk.tsx"));
    assert.match(talk, /const rest = restStates\(messages, payOpened\.ids\);/, "대화가 기록에서 상태를 계산한다");
    assert.match(talk, /rest=\{rest\.get\(card\.id\)\}/, "카드마다 상태를 넘긴다");
  });

  await check("4) 비밀은 어디에도 안 간다 — 칸의 글자는 부품 상태에만 · 보내는 손님 말은 정해진 말 · AI 기록 줄에 값 없음", async () => {
    const view = code(read("components/talk-rest-cards.tsx"));
    assert.ok(!/fetch\(|localStorage|sessionStorage|navigator\.clipboard|XMLHttpRequest|sendBeacon/.test(view), "부품이 칸의 글자를 보내거나 남기지 않는다");
    const sends = [...view.matchAll(/(?:onSay|send)\(([^)]*)\)/g)].map((match) => match[1].trim()).filter((arg) => arg && arg !== "text");
    for (const arg of sends) assert.match(arg, /^REST_SAID\.[a-zA-Z]+$|^item\.label$/, `손님 말로 가는 것은 정해진 말 · 제안 글뿐: ${arg}`);
    assert.match(view, /setId\(""\); setPassword\(""\)/, "보낼 때 칸을 비운다");
    assert.match(view, /autoComplete="off"/, "브라우저 자동 저장을 부르지 않는다");
    const { cleanRestCard, restHistoryLine } = await import("../lib/talk/cards-rest");
    const line = restHistoryLine(cleanRestCard({ kind: "login", id: "l", site: "shop" })!);
    assert.match(line, /비밀번호를 넣지 않는다/, "AI 에게: 비밀번호는 오지 않는다");
    const storage = read("lib/talk/storage.ts");
    assert.match(storage, /isRestCard\(card\)\n\s*\? restHistoryLine\(card\)/, "대화 기록 줄은 restHistoryLine 하나");
    assert.match(read("lib/agent/vault-api.ts"), /아이디 · 비밀번호\(login\)는 받지 않는다/, "비밀번호를 받지 않는 규칙은 그대로(다른 길의 까닭)");
  });

  await check("5) 도구 · 스위치 — 운영자 + TALK_CARDS_REST_ENABLED 일 때만, 기본 꺼짐", async () => {
    const { REST_CARD_TOOLS, restCardsOn } = await import("../lib/talk/cards-rest");
    assert.equal(restCardsOn(true, {}), false, "기본 꺼짐");
    assert.equal(restCardsOn(false, { TALK_CARDS_REST_ENABLED: "1" }), false, "운영자만");
    assert.equal(restCardsOn(true, { TALK_CARDS_REST_ENABLED: "1" }), true);
    const tool = REST_CARD_TOOLS[0];
    assert.equal(tool.name, "show_request_card");
    assert.equal(tool.available?.({} as never), false, "스위치가 꺼져 있으면 AI 에게 안 보인다");
    const emitted: unknown[] = [];
    const context = { restCards: true, planId: "p1", emit: (event: unknown) => emitted.push(event), turn: { say: [] as string[], question: "", cards: 0 } } as never;
    assert.deepEqual(await tool.run!(context, { kind: "login", site: "the-internet" }, "call1"), { shown: "login", note: "Wait for the founder. Your turn ends here." });
    assert.deepEqual(await tool.run!(context, { kind: "payment_card" }, "call2"), { shown: "payment", note: "Shown." });
    assert.equal(emitted.length, 2, "카드 둘");
    assert.ok("error" in (await tool.run!(context, { kind: "suggestions", head: "x", items: [{ label: "하나" }] }, "call3") as object), "제안이 모자라면 카드 없음");
    assert.ok("error" in (await tool.run!({ ...(context as object), restCards: false } as never, { kind: "login", site: "a" }, "call4") as object), "꺼진 계정은 도구가 거절");
    assert.match(read("lib/talk/tools.ts"), /\.\.\.REST_CARD_TOOLS,/, "도구 목록에 있다");
    assert.match(read("app/api/talk/route.ts"), /restCards: restCardsOn\(sees\)/, "/api/talk 가 스위치를 넣는다");
  });

  await check("6) 멈춘 일 — 실측 12-17: '중단됨' 줄 · 카드를 그리지 않는다(참고 앱도 없음) · 이어 하기는 이미 있는 [이어서 해 줘] 칩", () => {
    const talk = code(read("app/plan/talk/Talk.tsx"));
    assert.doesNotMatch(talk, /TalkInterrupted|중단됨/, "대화에 '중단됨' 표시가 없다");
    assert.doesNotMatch(read("components/talk-rest-cards.tsx"), /data-talk-interrupted/, "부품에도 없다");
    assert.deepEqual((values.interrupted as { vars: object }).vars, {}, "값 없음(실측 = 표시 없음)");
    // 칩은 실패 표의 다음 행동으로(lib/talk/fail-table.ts — AI 회사 거절만 칩 없음). 끊긴 · 실패한 답은 여전히 [이어서 해 줘]
    assert.match(talk, /talkFailChips\(last, CONTINUE\)/, "답 아래 칩은 실패 표가 고른다");
    assert.deepEqual(talkFailChips({ text: "조금 쓰다가", cut: true }, "이어서 해 줘"), ["이어서 해 줘"], "이어 하기 칩");
  });

  await check("7) 사람 프로필 나머지 — 줄 넷(관계 · 공개 범위 · 연락처 그룹 · 당부) · 메뉴 셋(이름 바꾸기 · 차단 · 연락처 삭제) · 차단하면 부탁 초안 없음", async () => {
    const { addPerson, updatePerson, findPerson, PERSON_NOTE_MAX } = await import("../lib/people/store");
    const box = new Map<string, string>();
    const storage = { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => void box.set(key, value) };
    const person = addPerson(storage, { name: "김민지", group: "staff" }, 1)!;
    assert.equal(updatePerson(storage, person.id, { name: "  " }), null, "빈 이름은 안 바뀐다");
    assert.equal(updatePerson(storage, person.id, { name: "김민지 실장" })!.name, "김민지 실장");
    assert.equal(updatePerson(storage, person.id, { relation: " 홀 매니저 " })!.relation, "홀 매니저");
    assert.equal(updatePerson(storage, person.id, { relation: "" })!.relation, undefined, "빈 관계는 지움 → '없음'");
    assert.equal(updatePerson(storage, person.id, { note: "가".repeat(400) })!.note!.length, PERSON_NOTE_MAX, "당부 길이 상한");
    assert.equal(updatePerson(storage, person.id, { group: "partner" })!.group, "partner");
    assert.equal(updatePerson(storage, person.id, { group: "x" as never }), null, "묶음은 둘 중 하나");
    assert.equal(updatePerson(storage, person.id, { blocked: true })!.blocked, true);
    assert.equal(findPerson(storage, person.id)!.blocked, true, "이 기기에 남는다");
    const start = read("lib/talk/explore-start.ts");
    assert.match(start, /person && !person\.blocked \? personAskSentence\(person\.name\) : null/, "차단한 사람은 부탁 초안이 없다");
    const view = code(read("app/plan/people/[id]/PersonProfile.tsx"));
    const rows = [...view.matchAll(/data-person-row="([a-z]+)"/g)].map((match) => match[1]);
    assert.deepEqual(rows, ["relation", "level", "group", "note"], "줄 순서(실측 12-4-b)");
    const menu = [...view.matchAll(/data-person-(rename|block|remove)=""/g)].map((match) => match[1]);
    assert.deepEqual(menu, ["rename", "block", "remove"], "메뉴 순서(실측 12-4-c)");
    assert.match(view, /person\.blocked\n?\s*\? <p className=\{styles\.line\} data-person-blocked="">/, "차단하면 설명이 바뀌고 [AI에게 부탁하기]가 없다");
    const edit = code(read("app/plan/people/[id]/PersonEdit.tsx"));
    assert.match(edit, /data-person-edit-cancel="">취소<\/button>/, "이름 바꾸기 시트 = 취소 글 + 저장 알약(실측 12-16-d)");
    assert.match(edit, /className=\{styles\.editDone\} data-person-edit-save="">완료<\/button>/, "연락처 그룹 시트 머리 줄 '완료'(실측 12-16-a)");
    const P = (values.person as { vars: Record<string, string> }).vars;
    assert.deepEqual([P["--rc-p-input-bg"], P["--rc-p-input-h"], P["--rc-p-input-radius"], P["--rc-p-save-w"], P["--rc-p-save-h"], P["--rc-p-note-h"]], ["#f7f7f7", "48px", "16px", "70px", "48px", "283px"], "실측 12-16 값");
    // 당부 상자 바탕 · '완료' 글 · [저장] · 칩 색은 이제 잰 값이 아니다 — 사람 탭 새 모양(사장님 2026-12-17 남은 화면 맞추기, scripts/rule-person-v2.test.ts 가 본다)
    assert.equal(P["--rc-p-note-bg"], P["--rc-p-input-bg"], "당부 상자 = 글 칸과 같은 바탕"); assert.equal(P["--rc-p-done-color"], P["--rc-p-save-bg"], "'완료' 글 = [저장] 채움과 같은 파랑");
    assert.match(edit, /restVars\("person"\)/, "고치는 칸 · 칩 값은 JSON 한 곳(앱 코드 23 C-11)");
    assert.match(edit, /what === "block" \? \{ blocked: true \}/, "차단은 확인 시트를 거친다(confirm_destructive)");
    assert.match(edit, /`\$\{styles\.editSave\} \$\{styles\.editDanger\}`/, "차단 확인 = 이름 바꾸기 시트 틀 + 위험 색(가장 비슷한 화면 — 실측 12-16)");
    assert.match(edit, /sheetStyles\.sheet/, "공용 아래 시트");
  });

  await check("8) 앱 잠금 — 기기 잠금을 빌려 씀(WebAuthn · 사용자 확인 필수) · 스위치 기본 꺼짐 · 잠금 화면은 켠 기기에서만", async () => {
    const { appLockOn, readLock, writeLock, clearLock, APP_LOCK_KEY } = await import("../lib/app-lock");
    assert.equal(appLockOn(true, {}), false, "기본 꺼짐"); assert.equal(appLockOn(false, { APP_LOCK_ENABLED: "1" }), false, "운영자만");
    const box = new Map<string, string>();
    const storage = { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => void box.set(key, value), removeItem: (key: string) => void box.delete(key) };
    assert.equal(readLock(storage), null);
    writeLock(storage, "short"); assert.equal(readLock(storage), null, "열쇠 번호 모양이 틀리면 안 적는다");
    writeLock(storage, "A".repeat(43)); assert.deepEqual(readLock(storage), { credential: "A".repeat(43) });
    box.set(APP_LOCK_KEY, "{bad"); assert.equal(readLock(storage), null, "망가진 저장본은 꺼짐");
    clearLock(storage); assert.equal(box.has(APP_LOCK_KEY), false);
    const lib = code(read("lib/app-lock.ts"));
    assert.match(lib, /userVerification: "required"/, "사용자 확인 필수");
    assert.match(lib, /authenticatorAttachment: "platform"/, "이 기기 인증기(기기 잠금)");
    assert.match(lib, /\(data\[32\] & 0x04\) === 0x04/, "응답의 사용자 확인 깃발을 본다");
    assert.ok(!/fetch\(/.test(lib), "서버에 아무것도 보내지 않는다");
    assert.match(read("app/plan/layout.tsx"), /<AppLockGate \/>/, "모든 /plan 화면에 잠금 문");
    const gate = code(read("components/app-lock-gate.tsx"));
    assert.match(gate, /useEffect\(\(\) => \{ if \(!locked\) return; setAsking\(true\); setWhy\(""\); void unlock\(\); \}, \[locked, unlock\]\);/, "잠기면 곧바로 시스템 확인 창(실측 12-18)");
    assert.match(gate, /if \(asking\) return <div className=\{styles\.screen\}[^>]*data-app-lock-asking="" \/>;/, "확인 창이 떠 있는 동안 = 빈 흰 화면(앱 내용 · 잠금 그림 없음)");
    // 줄 이름은 실측 12-18-b '앱 잠금 활성화'의 우리말 — 앱의 잠금 화면(/plan/my/app-lock)과 같은 말을 한 곳에서 쓴다(2026-12-29 화면 점검: '활성화' · '기기 잠금 수단'은 번역 투)
    assert.deepEqual([APP_LOCK_TEXT.rowLabel, APP_LOCK_TEXT.rowLine, APP_LOCK_TEXT.noDeviceLock], [APP_LOCK_SWITCHES[0]!.label, APP_LOCK_SWITCHES[0]!.line, APP_LOCK_TOAST], "두 잠금 화면의 말이 다르다");
    assert.doesNotMatch(Object.values(APP_LOCK_TEXT).join(" "), /활성화|기기 잠금 수단/, "번역 투 말");
    assert.match(read("app/plan/my/lock/page.tsx"), /if \(!appLockOn\(gate\.sees\)\) notFound\(\);/, "스위치가 꺼져 있으면 없는 화면");
    assert.match(read("app/plan/my/privacy/page.tsx"), /appLockOn\(gate\.sees\) && /, "들어가는 줄도 스위치 뒤");
    assert.match(read("app/plan/my/lock/AppLockSwitch.tsx"), /if \(!credential\) \{ setNote\(APP_LOCK_TEXT\.noDeviceLock\); return; \}/, "기기 잠금이 없으면 켜지지 않고 토스트(실측 12-3-c)");
  });

  await check("9) 비교 카드 — 누를 때 0.96배 · 사진 없는 상품 줄은 글이 가로 가득(앱 코드)", async () => {
    const { cleanCompare } = await import("../lib/talk/compare");
    const card = cleanCompare({ title: "t", rows: [], columns: ["a", "b"], items: [{ name: "n", sub: "s", url: "https://shop.example/1" }] })!;
    assert.equal(card.items.length, 1, "사진 없는 상품 줄도 남는다"); assert.equal(card.items[0].image, undefined);
    const view = code(read("components/talk-compare-card.tsx"));
    assert.match(view, /\{item\.image && <img /, "사진 없는 줄은 사진 자리 없이 글이 가로 가득(앱 코드 23 C-9)");
    assert.match(view, /style=\{restVars\("compare"\)\}/, "값은 JSON 한 곳");
    const css = read("components/talk-compare-card.module.css");
    // 2026-12-22 — 같은 변수 · 같은 0.96배를 scale 속성으로(transform: scale 은 전역 누름과 겹쳐 두 번 줄었다 · scripts/rule-press-feel.test.ts 2)
    assert.match(css, /\.item:active \{ scale: var\(--rc-cmp-press-scale\); transition-duration: var\(--rc-cmp-press-time\); \}/, "누를 때 0.96배 · 누르는 시간도 표의 값(앱 코드 press-card)");
    assert.match(css, /\.item \{ transition: scale var\(--rc-cmp-press-time\); \}/, "누르는 시간도 표의 변수(앱 코드 press-card 0.15초)");
  });

  if (failed) { console.log(`\n${failed}개 규칙이 깨졌어요`); process.exitCode = 1; }
}
void main();
