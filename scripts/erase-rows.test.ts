/**
 * 내 설정 '지우기' 줄 규칙 시험 — 지우기 전에 한 번 묻는다 · '되돌릴 수 없다'고 말한다 · 그 계정 안에서만 지운다 · 이 기기 기록도 함께 ·
 * 스위치가 꺼져 있으면 줄이 없다 · 확인 창 치수는 실측(3-8 되돌리기 창)과 같다. (실제 DB · AI 호출 없음)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ERASE_CANCEL, ERASE_ROWS, eraseOptions } from "../lib/prefs/erase-rows";
import { MENU_ACTIONS, MY_MENU_GROUPS, isAction } from "../lib/prefs/settings-menu";
import { MemoryTalkHistoryStore, TalkHistory } from "../lib/talk/history";
import { forgetAllTalk, TALK_KEEP_KEYS } from "../lib/talk/storage";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  // 1) 문구 — 줄마다 확인 창이 '되돌릴 수 없다'고 말하고, 지우는 단추와 취소가 다르다
  assert.equal(ERASE_ROWS.length, 2);
  for (const row of ERASE_ROWS) {
    assert.match(row.body, /되돌릴 수 없어요/, `${row.id}: 확인 창에 되돌릴 수 없다는 말이 없다`);
    assert.match(row.title, /\?$/, `${row.id}: 제목은 묻는 말`);
    assert.notEqual(row.yes, ERASE_CANCEL);
    assert.ok(row.label.endsWith("지우기"));
  }

  // 2) 자리 — 개인정보 · 보안 묶음, 회원 탈퇴 줄 바로 아래(참고 앱 앱 코드: 데이터 초기화 ≠ 탈퇴, 같은 묶음)
  const privacy = MY_MENU_GROUPS.find((group) => group.id === "privacy")!;
  const ids = privacy.rows.map((row) => row.id);
  assert.deepEqual(ids.slice(ids.indexOf("security") + 1, ids.indexOf("security") + 3), ["erase-talk", "erase-offers"]);
  for (const row of ERASE_ROWS) {
    const menu = privacy.rows.find((item) => item.id === row.id)!;
    assert.ok(isAction(menu) && (MENU_ACTIONS as readonly string[]).includes(menu.action) && menu.action === row.id && menu.label === row.label, `${row.id}: 메뉴 표와 지우기 표가 다르다`);
  }
  const my = read("app/plan/my/My.tsx");
  assert.match(my, /isAction\(row\) \? <EraseRow key=\{row\.id\} kind=\{row\.action === "erase-talk" \? "talk" : "offers"\} account=\{account\} \/>/, "내 설정 화면이 지우기 줄을 그린다(그 화면의 주인을 넘겨서 — scripts/rule-device-talk-owner.test.ts 규칙 6)");

  // 3) 지우기 전에 한 번 묻는다 — 줄을 누르면 창만 열고, DELETE 는 창의 [지우기]에서만
  const ui = read("app/plan/my/EraseRow.tsx");
  assert.match(ui, /data-my-erase=\{row\.kind\} onClick=\{\(\) => \{ setNote\(null\); setAsking\(true\); \}\}/, "줄을 누르면 확인 창만 연다");
  assert.equal((ui.match(/method: "DELETE"/g) ?? []).length, 1, "지우는 요청은 한 곳");
  assert.equal((ui.match(/void erase\(\)/g) ?? []).length, 1, "erase 는 창의 [지우기]에서만 부른다");
  assert.match(ui, /className=\{styles\.eraseYes\} onClick=\{\(\) => void erase\(\)\}/);
  assert.match(ui, /data-my-erase-cancel="" autoFocus/, "처음 초점은 취소(실수로 Enter 를 눌러도 지우지 않게)");
  assert.match(ui, /role="alertdialog" aria-modal="true"/);
  assert.match(ui, /if \(!shown\) return null;/, "스위치 · 기능이 꺼져 있으면 줄이 없다");
  assert.match(ui, /if \(ok && row\.local === "talk"\) forgetAllTalk\(\);/, "대화 기록은 이 기기 저장소도 함께(서버만 지우면 다음에 다시 올린다)");

  // 4) 스위치 — 운영자이거나 ERASE_ROWS_ENABLED, 그리고 기능이 켜져 있을 때만
  assert.deepEqual(eraseOptions({ operator: false, switchOn: false, history: true, suggest: true }), { talk: false, offers: false });
  assert.deepEqual(eraseOptions({ operator: false, switchOn: true, history: true, suggest: true }), { talk: true, offers: false }, "제안은 운영자만(제안 API 문과 같다)");
  assert.deepEqual(eraseOptions({ operator: true, switchOn: false, history: false, suggest: true }), { talk: false, offers: true });
  assert.deepEqual(eraseOptions({ operator: true, switchOn: false, history: true, suggest: false }), { talk: true, offers: false });
  assert.match(read("app/api/account/erase-options/route.ts"), /eraseOptions\(\{ operator: gate\.operator, switchOn: process\.env\[ERASE_ROWS_ENV\] === "1"/);

  // 5) 그 계정 안에서만 — 대화는 ?all=1 → clearAll(ownerHash) = removeOwner, 제안은 그 계정의 지난 날만
  const talkRow = ERASE_ROWS.find((row) => row.kind === "talk")!;
  assert.equal(talkRow.url, "/api/talk/history?all=1");
  assert.match(read("app/api/talk/history/route.ts"), /params\.get\("all"\) === "1" \? await history\.clearAll\(checked\.ownerHash\)/);
  // 기준 시각(HIDE_BEFORE) 전 숨긴 말만 남긴다(lib/visibility/hidden-before.ts · scripts/hidden-before.test.ts R3) — 그 계정 안에서만인 것은 같다
  assert.match(read("lib/talk/history.ts"), /clearAll\(ownerHash: string\) \{ return this\.safe\("clear-all", \(\) => this\.store\.removeOwner\(ownerHash, this\.hideBefore\)\); \}/);
  assert.match(read("app/api/talk/offers/route.ts"), /export async function DELETE[\s\S]*\.eq\("owner_hash", gate\.identity\.ownerHash\)\.lt\("day", koreaDay\(new Date\(\)\)\)/);
  {
    const store = new MemoryTalkHistoryStore(() => Date.parse("2027-01-01T00:00:00Z"));
    const history = new TalkHistory(store, { now: () => Date.parse("2027-01-01T00:00:00Z"), random: () => 1, log: () => undefined });
    const msg = (id: string) => [{ id, role: "user" as const, text: "안녕하세요", at: Date.parse("2027-01-01T00:00:00Z") }];
    await history.upload("me", null, msg("a1"));
    await history.upload("me", "plan-1", msg("a2"));
    await history.upload("other", "plan-9", msg("b1"));
    await history.clearAll("me");
    assert.equal((await history.read("me", null))?.messages.length ?? 0, 0);
    assert.equal((await history.read("me", "plan-1"))?.messages.length ?? 0, 0, "사업 대화도 지운다");
    assert.equal((await history.read("other", "plan-9"))?.messages.length, 1, "다른 계정의 대화는 남는다");
  }

  // 6) 이 기기 — 대화 자리만 지우고 '마지막 사업' 표시 · 다른 설정은 남긴다
  {
    const data = new Map<string, string>([["oneulstart.talk.new", "[]"], ["oneulstart.talk.plan-1", "[]"], ["oneulstart.talk.last", "plan-1"], ["oneulstart.theme", "dark"]]);
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } };
    const proxy = new Proxy(storage, { ownKeys: () => [...data.keys()], getOwnPropertyDescriptor: (_t, key) => (data.has(String(key)) ? { enumerable: true, configurable: true, value: data.get(String(key)) } : undefined) });
    (globalThis as unknown as { window: unknown }).window = { localStorage: proxy };
    assert.equal(forgetAllTalk(), 2);
    assert.deepEqual([...data.keys()].sort(), ["oneulstart.talk.last", "oneulstart.theme"]);
    assert.deepEqual(TALK_KEEP_KEYS, ["oneulstart.talk.last"]);
    delete (globalThis as unknown as { window?: unknown }).window;
  }

  // 7) 확인 창 치수 = 실측 3-8 되돌리기 창(talk.module.css .rewind) — 색은 토큰으로 바꿔 쓰고, 토큰 값이 실측 색과 같다
  {
    const mine = read("app/plan/my/my.module.css"), talk = read("app/plan/talk/talk.module.css"), theme = read("components/workspace-theme.module.css");
    const rule = (css: string, selector: string) => new RegExp(`(^|\\n)${selector.replace(/[.]/g, "\\.")} \\{([^}]*)\\}`).exec(css)?.[2]?.trim() ?? "";
    const token = (name: string) => new RegExp(`${name}: ([^;]+);`).exec(theme)?.[1]?.trim() ?? "";
    const resolve = (css: string) => css.replace(/var\((--ui-[a-z-]+)\)/g, (_all, name: string) => token(name)).replace("z-index: 61", "z-index: 31");
    assert.equal(token("--ui-card"), "#ffffff");
    assert.equal(token("--ui-ink"), "#000000");
    // 대화 화면은 글자 크기 · 줄 높이를 rem 으로 쓴다(큰 글씨 200% 따라감, 2026-12-07 A-61) — 같은 값인지 px 로 바꿔 견준다
    const toPx = (css: string) => css.replace(/(font-size|line-height): (\d*\.?\d+)rem/g, (_all, prop: string, value: string) => `${prop}: ${+(Number(value) * 16).toFixed(2)}px`);
    for (const [a, b] of [[".eraseAsk", ".rewind"], [".eraseAsk strong", ".rewind strong"], [".eraseAsk p", ".rewind p"], [".eraseButtons", ".rewindRow"], [".eraseButtons button", ".rewindRow button"], [".eraseButtons .eraseYes", ".rewindRow .rewindYes"]]) {
      assert.equal(resolve(rule(mine, a)), resolve(toPx(rule(talk, b))), `확인 창 ${a} 가 실측 창(${b})과 다르다`);
    }
    // 단추 모서리는 두 창 모두 2026-12-25 새 모양 토큰(lib/look/editorial.json)
    for (const body of [rule(mine, ".eraseButtons button"), rule(talk, ".rewindRow button")]) assert.ok(body.includes(`border-radius: ${JSON.parse(read("lib/look/editorial.json")).button.radius};`), body);
    assert.equal(resolve(rule(mine, ".eraseScrim")).replace("z-index: 60", "z-index: 30"), toPx(rule(talk, ".rewindScrim")));
  }

  // 8) 화면 규칙(375 · 1440) — 폴더 규칙 파일(scripts/ui-rules.d, #620)
  assert.match(read("scripts/ui-rules.d/erase-rows.mjs"), /export default async function eraseRows/);

  console.log(JSON.stringify({ eraseRows: "ok", rows: ERASE_ROWS.map((row) => row.id) }));
}

main().catch((error) => { console.error(error); process.exit(1); });
