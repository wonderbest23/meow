import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv, px } from "../lib/measured/index.mjs";

/*
 * 다른 화면에 있을 때 오는 결과 알림 규칙 — 참고 앱 실측(2026-12-06 화면 065: 둘러보기 탭에 있는데 예약한 일 결과가 오자 머리줄 자리에 알림 · 대화 탭에 숫자),
 * 값은 lib/measured/registry.json 'talk-notice/*'.
 *   a) 대화 화면에서는 안 뜸    대화 화면이면 결과를 본 것으로만 적고 띄우지 않는다 · 대화 화면에 들어오면 줄 선 알림 · 숫자를 비운다
 *   b) 약 4초 뒤 사라짐        한 알림이 AWAY_NOTICE.showMs 동안 떠 있다가 사라진다(가짜 시계)
 *   c) 누르면 그 대화          알림 주소 = 그 대화(맡긴 일) · 그 대화의 그 말(예약한 일) · 누르면 닫히고 간다
 *   d) 겹치면 차례로           앞 것이 사라지거나 눌린 뒤 다음 것 · 같은 결과는 한 번 · 줄 상한
 *   e) 대화 탭 숫자            알림이 사라져도 대화 화면에 들어올 때까지 남는다 · 대화 탭이 아닐 때만 · 글자 없는 그림(칸 이름은 그대로)
 *   f) 서버가 적은 결과        예약한 일 결과(sch-…)만 · 로그인한 계정 것만 · 기준 시각 전 말 빼고 · after 뒤 것만 · 오래된 것 먼저 · 대화와 같은 문
 *   g) 맡긴 일 지켜보기        이 기기의 끝나지 않은 일 카드(작업 번호 있음 · 결과 없음 · 하루 안)만 · 같은 작업은 하나
 *   h) 화면 값                 알림 · 얼굴 원 · 글 · 손잡이 · 숫자 CSS 가 실측 표 값과 같다
 * 실제 AI 0 · 운영 DB 0. 화면 확인: scripts/ui-rules.d/away-notice.mjs
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function decl(css: string, selector: string): Record<string, string> {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of body.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`CSS 에 ${selector} 가 없다`);
}
const hex = (id: string) => String(mv(id)).toLowerCase();

/** 가짜 시계 — after 로 건 일을 advance 로 돌린다 */
function fakeClock(start = Date.parse("2026-12-06T01:00:00Z")) {
  let now = start, seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    after(fn: () => void, ms: number) { const id = ++seq; timers.set(id, { at: now + ms, fn }); return () => { timers.delete(id); }; },
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]); now = next[1].at; next[1].fn();
      }
      now = until;
    },
  };
}
function memory() { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } }; }

async function main() {
  const { AwayNotices, AWAY_NOTICE, awayHref, awayWorkCards, noticeLine, onChatScreen, readPostedNotices } = await import("../lib/talk/away-notice");
  const { talkJumpHref } = await import("../lib/talk/search");
  const { t } = await import("../lib/i18n");
  const { MemoryTalkHistoryStore, TalkHistory } = await import("../lib/talk/history");
  const { SCHEDULE_RESULT_ID } = await import("../lib/schedule/runner");
  const notice = (key: string, planId: string | null = "p1") => ({ key, name: "오늘창업", line: `${key} 결과`, href: awayHref(planId) });

  await rule("a) 대화 화면에서는 안 뜸 — 본 것으로만 적고, 들어오면 줄 · 숫자를 비운다", () => {
    const clock = fakeClock(), store = new AwayNotices(clock, memory());
    assert.ok(onChatScreen("/plan/talk") && onChatScreen("/plan/talk/") && !onChatScreen("/plan/explore") && !onChatScreen("/plan/talk/profile"), "대화 화면 = 대화 탭 첫 칸");
    store.setPath("/plan/talk");
    assert.equal(store.push(notice("run:1")), false);
    assert.deepEqual(store.snapshot(), { current: null, unseen: 0 });
    assert.equal(store.push(notice("run:1")), false, "대화에서 본 결과는 나중에도 알림으로 오지 않는다");
    store.setPath("/plan/explore");
    assert.equal(store.push(notice("run:2")), true);
    assert.equal(store.snapshot().current?.key, "run:2");
    store.push(notice("run:3"));
    store.setPath("/plan/talk");
    assert.deepEqual(store.snapshot(), { current: null, unseen: 0 }, "대화 화면에 들어오면 떠 있는 것 · 기다리는 것 · 숫자 모두 비움");
    clock.advance(AWAY_NOTICE.showMs * 3);
    assert.equal(store.snapshot().current, null, "비운 줄에서 다시 뜨지 않는다");
    const view = read("app/plan/talk/TalkAwayNotice.tsx");
    assert.match(view, /if \(chat \|\| !current\) return null;/, "대화 화면에서는 그리지 않는다");
    assert.match(view, /useEffect\(\(\) => \{ awayNotices\(\)\?\.setPath\(path\); \}, \[path\]\);/, "화면이 바뀔 때마다 알린다");
    assert.match(read("app/plan/talk/TalkFrame.tsx"), /\{state !== "login" && <TalkAwayNotice \/>\}/, "대화 틀(다른 탭 · 화면)이 그린다 · 로그인 안내에서는 없음");
    assert.equal(mv("talk-notice/onChat"), "안 뜸");
  });

  await rule("b) 약 4초 뒤 사라짐 — showMs 동안 떠 있다가 사라진다", () => {
    const clock = fakeClock(), store = new AwayNotices(clock, memory());
    store.setPath("/plan/explore");
    store.push(notice("run:a"));
    clock.advance(AWAY_NOTICE.showMs - 1);
    assert.equal(store.snapshot().current?.key, "run:a", "아직 떠 있다");
    clock.advance(1);
    assert.equal(store.snapshot().current, null, "사라졌다");
    assert.equal(AWAY_NOTICE.showMs, mv("talk-notice/show"));
  });

  await rule("c) 누르면 그 대화 — 맡긴 일은 그 대화, 예약한 일은 그 대화의 그 말 · 누르면 닫힌다", () => {
    assert.equal(awayHref("p1"), talkJumpHref("p1", ""));
    assert.equal(awayHref(null, "sch-r1"), talkJumpHref(null, "sch-r1"));
    const href = new URL(awayHref("p1", "sch-r1"), "https://x.invalid");
    assert.deepEqual([href.pathname, href.searchParams.get("planId"), href.searchParams.get("msg")], ["/plan/talk", "p1", "sch-r1"]);
    const view = read("app/plan/talk/TalkAwayNotice.tsx");
    assert.match(view, /<Link key=\{current\.key\} href=\{current\.href\}/, "알림 전체가 그 대화로 가는 링크");
    assert.match(view, /onClick=\{\(event\) => \{ if \(swiped\.current\) \{ event\.preventDefault\(\);[^}]*\} awayNotices\(\)\?\.dismiss\(\); \}\}/, "누르면 닫고 간다(밀어 올렸으면 가지 않는다)");
    assert.match(view, /href: awayHref\(card\.planId\)/, "맡긴 일 → 그 대화");
    assert.match(view, /href: awayHref\(notice\.planId, notice\.id\)/, "예약한 일 → 그 대화 그 말");
    const clock = fakeClock(), store = new AwayNotices(clock, memory());
    store.setPath("/plan/my");
    store.push(notice("a")); store.push(notice("b"));
    store.dismiss();
    assert.equal(store.snapshot().current?.key, "b", "누르면 다음 것이 곧바로");
  });

  await rule("d) 겹치면 차례로 — 앞 것이 사라진 뒤 다음 것 · 같은 결과는 한 번 · 줄 상한", () => {
    const clock = fakeClock(), mem = memory(), store = new AwayNotices(clock, mem);
    store.setPath("/plan/explore");
    for (const key of ["k1", "k2", "k3"]) store.push(notice(key));
    const shown: Array<string | undefined> = [store.snapshot().current?.key];
    for (let i = 0; i < 3; i++) { clock.advance(AWAY_NOTICE.showMs); shown.push(store.snapshot().current?.key); }
    assert.deepEqual(shown, ["k1", "k2", "k3", undefined]);
    assert.equal(store.push(notice("k2")), false, "이미 띄운 결과는 다시 띄우지 않는다");
    assert.equal(new AwayNotices(clock, mem).seen("k3"), true, "본 열쇠는 이 탭(세션 저장소)에 남는다 — 화면을 새로 열어도 다시 안 뜸");
    const crowd = new AwayNotices(fakeClock(), memory());
    crowd.setPath("/plan/explore");
    const keys = Array.from({ length: AWAY_NOTICE.maxQueue + 3 }, (_, i) => `c${i}`);
    for (const key of keys) crowd.push(notice(key));
    assert.equal(crowd.snapshot().unseen, keys.length, "숫자는 다 센다");
    assert.equal(crowd.snapshot().current?.key, "c0");
    assert.equal(mv("talk-notice/queue"), "차례로");
  });

  await rule("e) 대화 탭 숫자 — 알림이 사라져도 남고, 대화 화면에 들어오면 비운다 · 글자 없는 그림", () => {
    const clock = fakeClock(), mem = memory(), store = new AwayNotices(clock, mem);
    store.setPath("/plan/files");
    store.push(notice("n1")); store.push(notice("n2"));
    clock.advance(AWAY_NOTICE.showMs * 4);
    assert.deepEqual(store.snapshot(), { current: null, unseen: ["n1", "n2"].length }, "알림은 사라져도 숫자는 남는다");
    assert.equal(new AwayNotices(clock, mem).snapshot().unseen, ["n1", "n2"].length, "화면을 옮겨도(새 줄) 숫자가 이어진다");
    store.setPath("/plan/talk");
    assert.equal(store.snapshot().unseen, 0);
    assert.equal(mv("talk-notice/badge.stays"), "알림이 사라져도 남음");
    const nav = read("app/plan/talk/TalkNav.tsx");
    assert.match(nav, /count = tab\.id === "talk" && !on \? unseen : 0/, "대화 탭에만 · 대화 화면에 있을 때는 없음");
    assert.match(nav, /<span className=\{styles\.badge\} aria-hidden="true" data-talk-badge=\{count > 9 \? "9\+" : String\(count\)\} \/>/, "숫자는 그림(탭 칸에 글자를 두지 않는다 — ui-rules)");
    assert.match(nav, /aria-label=\{tab\.label\} \{\.\.\.\(count \? \{ "aria-description": tr\("tabs\.newResults", \{ n: count \}\) \} : \{\}\)\}/, "읽어 주기는 칸 이름 + 새 결과 수");
    assert.equal(t("ko", "tabs.newResults", { n: 3 }), "새 결과 3개", "새 결과 수 글(번역 표)");
  });

  await rule("f) 서버가 적은 결과 — 예약한 일(sch-…)만 · 자기 계정 · 기준 시각 전 빼고 · after 뒤 · 오래된 것 먼저", async () => {
    let clock = Date.parse("2026-12-06T01:00:00Z");
    const now = () => clock, cut = new Date(clock - 60_000);
    const history = new TalkHistory(new MemoryTalkHistoryStore(now), { now, log: () => undefined, hideBefore: cut });
    const server = (owner: string, id: string, at: number, text = `${id} 끝났어요`) => history.record(owner, "p1", { clientMsgId: id, role: "assistant", kind: "server", status: "done", text, cards: null, choices: null, meta: null, at: new Date(at).toISOString() });
    assert.ok(SCHEDULE_RESULT_ID("r1").startsWith(AWAY_NOTICE.postedPrefix), "예약한 일 결과의 말 번호와 같은 앞부분");
    await server("A", SCHEDULE_RESULT_ID("old"), clock - 120_000);
    await server("A", SCHEDULE_RESULT_ID("r2"), clock + 2_000);
    await server("A", SCHEDULE_RESULT_ID("r1"), clock + 1_000);
    await server("A", "srv-other", clock + 1_500);
    await server("B", SCHEDULE_RESULT_ID("theirs"), clock + 1_000);
    await history.record("A", "p1", { clientMsgId: "u1", role: "user", kind: "said", status: "received", text: "sch 아님", cards: null, choices: null, meta: null, at: new Date(clock + 1_000).toISOString() });
    const rows = await history.posted("A", new Date(clock - 300_000), AWAY_NOTICE.postedPrefix, AWAY_NOTICE.maxQueue);
    assert.deepEqual(rows?.map((row) => row.clientMsgId), [SCHEDULE_RESULT_ID("r1"), SCHEDULE_RESULT_ID("r2")], "기준 시각 전 · 다른 계정 · 다른 말은 빼고 오래된 것 먼저");
    const later = await history.posted("A", new Date(clock + 1_000), AWAY_NOTICE.postedPrefix, AWAY_NOTICE.maxQueue);
    assert.deepEqual(later?.map((row) => row.clientMsgId), [SCHEDULE_RESULT_ID("r2")], "after 뒤 것만");
    const route = read("app/api/talk/notices/route.ts");
    assert.match(route, /talkGate\(await talkIdentity\(\), \{ isOperator: agentDeps\.isOperator \}\)/, "/api/talk 와 같은 문(손님에게 열면 로그인한 모든 계정)");
    assert.match(route, /history\.posted\(checked\.identity\.ownerHash, after, AWAY_NOTICE\.postedPrefix, AWAY_NOTICE\.maxQueue\)/, "로그인한 계정 것만");
    assert.match(route, /Math\.min\(Math\.max\(raw, now - OLDEST_MS\), now\)/, "너무 옛 시각 · 앞날은 당긴다");
    assert.doesNotMatch(route, /gate\.operator|operatorOnly/, "운영자만으로 묶지 않는다");
    const parsed = readPostedNotices({ enabled: true, cursor: "2026-12-06T01:00:02.000Z", notices: [{ id: "sch-r1", planId: "p1", line: "**물 마시기** 알림 보냈어요" }, { id: "bad id", planId: "p1", line: "x" }, { id: "sch-r3", planId: 5, line: "x" }, { id: "sch-r4", planId: null, line: " " }] });
    assert.deepEqual(parsed.notices.map((row) => [row.key, row.line]), [["msg:sch-r1", "물 마시기 알림 보냈어요"]], "모양이 틀린 줄은 버린다");
    assert.equal(readPostedNotices({ enabled: false }).enabled, false);
  });

  await rule("g) 맡긴 일 지켜보기 — 끝나지 않은 일 카드(작업 번호 · 결과 없음 · 하루 안)만, 같은 작업은 하나", () => {
    const at = Date.parse("2026-12-06T01:00:00Z");
    const work = (runId: string | undefined, outcome?: string) => ({ kind: "work", id: `c-${runId}`, title: `${runId} 일`, line: "", ...(runId ? { runId } : {}), ...(outcome ? { outcome } : {}) });
    const cards = awayWorkCards([
      { planId: null, messages: [{ id: "m1", role: "assistant", text: "", at, cards: [work("r1"), work("r2", "done"), work(undefined)] }] as never },
      { planId: "p1", messages: [{ id: "m2", role: "assistant", text: "", at, cards: [work("r1"), work("r3")] }, { id: "m3", role: "assistant", text: "", at: at - AWAY_NOTICE.recentMs - 1, cards: [work("r4")] }] as never },
    ], at);
    assert.deepEqual(cards.map((card) => [card.runId, card.planId]), [["r1", null], ["r3", "p1"]]);
    assert.equal(noticeLine("**좋아요**\n- 둘째 줄"), "좋아요");
    assert.equal(noticeLine("1. 첫째"), "첫째");
    assert.ok(noticeLine("가".repeat(AWAY_NOTICE.lineMax * 2)).endsWith("…"));
    const view = read("app/plan/talk/TalkAwayNotice.tsx");
    assert.match(view, /watchRun\(\{\s*read: \(\) => readRunOnce\(card\.runId\)/, "대화 화면의 지킴이와 같은 길(lib/agent/remote/run-watch.ts)");
    // 기기 사본은 지금 계정으로 연 손잡이(lib/talk/storage.ts openTalkDevice)의 읽기(read · lastPlan)만 쓴다 — 적기 · 지우기 · 마지막 사업 고쳐 적기는 대화 화면의 몫
    assert.doesNotMatch(view, /writeTalk|setMessages|\.write\(|\.forget\(|\.rememberPlan\(/, "기기 대화 기록은 읽기만 — 결과 차례는 대화 화면이 그대로");
    assert.match(view, /mine\.read\(null\)/, "사업 전 대화의 일 카드를 지금 계정의 사본에서 읽는다");
  });

  await rule("h) 화면 값 — 알림 · 얼굴 원 · 글 · 손잡이 · 숫자가 실측 표와 같다", () => {
    const css = read("app/plan/talk/frame.module.css");
    const wrap = decl(css, ".awayWrap"), box = decl(css, ".away"), face = decl(css, ".awayFace"), text = decl(css, ".awayText"), lines = decl(css, ".awayText > *"), name = decl(css, ".awayText > b"), handle = decl(css, ".awayHandle");
    assert.deepEqual([wrap.left, wrap.right], [px("talk-notice/banner.side"), px("talk-notice/banner.side")]);
    assert.match(wrap.top, new RegExp(`\\+ ${decl(css, ".head")["padding-top"].match(/\+ (\d+px)\)/)![1]}\\)$`), "머리줄 원 위끝과 같은 높이(banner.top 0)");
    assert.equal(mv("talk-notice/banner.top"), 0);
    assert.deepEqual([box.height, box["border-radius"], box.border, box.background], [px("talk-notice/banner.height"), px("talk-notice/banner.radius"), `1px solid ${hex("talk-notice/banner.border")}`, hex("talk-notice/banner.background")]);
    assert.equal(box["box-shadow"], mv("talk-notice/banner.shadow"));
    assert.deepEqual([face.width, face.height, face.left, face.top, face.border], [px("talk-notice/avatar.size"), px("talk-notice/avatar.size"), px("talk-notice/avatar.left"), px("talk-notice/avatar.top"), `1px solid ${hex("talk-notice/avatar.ring")}`]);
    assert.deepEqual([text.left, text.top, text.gap], [`${mv("talk-notice/avatar.left") + mv("talk-notice/avatar.size") + mv("talk-notice/name.gap")}px`, px("talk-notice/name.top"), px("talk-notice/line.gap")], "이름은 얼굴 원 오른쪽 12 · 위 12.6 · 결과 줄은 4 아래");
    assert.deepEqual([lines["font-size"], lines.color, name["font-weight"]], [px("talk-notice/line.size"), hex("talk-notice/line.color"), "700"]);
    assert.equal(px("talk-notice/name.size"), px("talk-notice/line.size"), "이름 · 결과 줄 같은 크기");
    assert.deepEqual([handle.width, handle.height, handle.bottom, handle.background], [px("talk-notice/handle.width"), px("talk-notice/handle.height"), px("talk-notice/handle.bottom"), hex("talk-notice/handle.color")]);
    const badge = decl(css, ".badge");
    assert.deepEqual([badge["min-width"], badge.height, badge.background, badge.color, badge["font-size"]], [px("talk-notice/badge.width"), px("talk-notice/badge.height"), hex("talk-notice/badge.background"), hex("talk-notice/badge.color"), px("talk-notice/badge.text")]);
    assert.deepEqual([badge.left, badge.top], [`calc(50% + ${px("talk-notice/badge.dx")})`, `calc(50% - ${-mv("talk-notice/badge.dy")}px)`], "아이콘 가운데에서 오른쪽 · 위");
    assert.equal(decl(css, ".badge::after").content, "attr(data-talk-badge)");
    assert.equal(mv("talk-notice/where"), "다른 탭 머리줄 안");
  });

  if (failures.length) { console.log(`\n${failures.length}개 결과 알림 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("\ntalk-away-notice: 대화 화면에서는 안 뜸 · 약 4초 · 누르면 그 대화 · 겹치면 차례로 · 숫자 · 서버 결과 · 맡긴 일 · 화면 값 통과");
}

void main();
