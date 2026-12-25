import assert from "node:assert/strict";
import { lightCss } from "./lib/light-css";
import { readFileSync } from "node:fs";
import { tl } from "../lib/look/toss.mjs";
import { TALK_ENTRY_LABEL, TALK_HOME } from "../lib/talk/entry";

/*
 * 자율 채팅 화면의 틀과 부품은 참고 앱 실측값 그대로(2026-12-04 사장님: "추측으로 구현하면 절대 안 돼", "레이아웃도 그대로 따라가고, 없는 건 냅두고").
 * 실측 표: lib/talk/measured.json(저장소 밖 10 문서의 [실측] 값만). 이 시험은 소스 · CSS 가 그 표와 같은지 본다(크롬 없이 PR 마다).
 * 실제 화면에서 계산된 값(getComputedStyle)으로 다시 재는 것은 scripts/ui-rules.mjs 규칙 ⑨(375px · 412px).
 *   R-LAYOUT-1  아래 탭 줄: 높이 54 · 흰 바탕 · 위 경계선 없음 · 아이콘만 · 고른 칸 #000 채움 / 나머지 #B2B2B2 선 · 칸 72 · 실측과 같은 다섯 칸(대화 · 둘러보기 · 사람 · 보관함 · 나 — scripts/five-tabs-measured.test.ts)
 *   R-LAYOUT-2  머리줄: 막대 바탕 없이 떠 있다 — 왼쪽 44 원(☰ → 서랍) · 가운데 로고 원 54 + 이름 알약 · 위 100 흰→투명 흐림. '새 대화' 단추 없음
 *   2-3         ☰ 서랍: 328 · 막 50% 검정 · 줄 48 · 고른 줄 #F2F2F2 r18 — 새 대화 · 대화 목록 없음. 우리에게만 있는 화면(내 사업 · 계획서 · 홈페이지)은 여기로
 *   R-BUBBLE-1~4  AI 말풍선 #F4F4F4 r20 안쪽 13/10 · 손님 말풍선 그림자 없음 r20(색은 우리 색) · 최대 너비 = 화면 − 12 − 42 · 같은 쪽 2 · 쪽 바뀜 12
 *   R-STATUS-1  진행은 머리줄 이름 아래 한 줄(13 #B2B2B2)뿐 — 대화 안 진행 카드 · '끝났어요' 줄 · [화면 보기] 없음
 *   R-STATUS-2  답 직전 타자 중 말풍선(점 3개)
 *   R-RECEIPT-1 읽음 · 전송 상태는 손님 마지막 말풍선 밖 오른쪽 아래 12 #B2B2B2
 *   R-FAIL-1    보내기 실패: 빨간 글 · [다시 보내기] 없음 — 말풍선 아래 '전송 안 됨' + 입력창 위 회색 띠, 연결되면 저절로 다시 보낸다
 *   R-INPUT-1·2 입력창 48 알약 #EAEAEA · 왼쪽 + · 오른쪽 검정 원 35 — 글이 있을 때만 보낸다 · 여러 줄이면 위로 커지고 단추는 아래 줄
 *   R-PRESS-1   길게 누르기는 아래 시트가 아니라 말풍선 곁 작은 상자 · 되돌리기는 손님 말에만(빨강) · 확인은 가운데 창(왼 취소 검정 · 오른 되돌리기 빨강)
 *   R-FIRST-1   첫 대화: 인사 → 할 수 있는 일 목록 → 자율 단계 선택지. 빈 화면 칩 없음
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => lightCss(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const M = JSON.parse(read("lib/talk/measured.json"));
const frameCss = read("app/plan/talk/frame.module.css"), talkCss = read("app/plan/talk/talk.module.css");
const frame = read("app/plan/talk/TalkFrame.tsx"), nav = read("app/plan/talk/TalkNav.tsx"), talk = read("app/plan/talk/Talk.tsx");
const press = read("app/plan/talk/TalkPress.tsx"), first = read("app/plan/talk/TalkFirst.tsx"), cards = read("app/plan/talk/TalkCards.tsx");
const side = read("components/talk-side-screen.tsx");

/** CSS 한 규칙(맨 바깥 · @media 밖)의 선언 — 선택자가 글자 그대로 같은 것 */
function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const body = bare.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of body.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
}
const px = (value: number) => `${value}px`;
/** 글자 크기 · 줄 높이는 rem(실측 px ÷ 16 — 큰 글씨 설정을 따른다, 2026-12-07 점검 A-66 · 67 · scripts/font-scale-s1.test.ts) */
const rem = (value: number) => `${String(+(value / 16).toFixed(4)).replace(/^0\./, ".")}rem`;
const hex = (value: string) => value.toLowerCase();
/** 함수 · 컴포넌트 하나의 몸통 */
const part = (source: string, name: string) => { const from = source.indexOf(`function ${name}(`); assert.ok(from >= 0, `${name} 가 없어요`); const next = source.indexOf("\nfunction ", from + 10), nextExport = source.indexOf("\nexport function ", from + 10); const end = [next, nextExport].filter((at) => at > 0).sort((a, b) => a - b)[0]; return source.slice(from, end); };

async function main() {
  await rule("R-LAYOUT-1 아래 탭 줄 — 54 · 흰 · 경계선 없음 · 칸 72 · 아이콘 22 · 고른 칸 #000 / 나머지 #B2B2B2", () => {
    const bar = decl(frameCss, ".tabs"), tab = decl(frameCss, ".tab"), on = decl(frameCss, '.tab[aria-current="page"]'), icon = decl(frameCss, ".tab svg");
    assert.equal(bar.height, `calc(${px(M.tabBar.height)} + env(safe-area-inset-bottom))`, "높이 54(+ 몸짓 막대 자리)");
    assert.equal(hex(bar.background), hex(M.tabBar.background));
    assert.ok(bar.border === "0" && !bar["border-top"] && !bar["box-shadow"], "위 경계선 · 그림자 없음");
    assert.equal(bar["justify-content"], "center", "칸은 가운데 모임");
    assert.equal(tab.width, px(M.tabBar.cell)); assert.equal(tab.height, px(M.tabBar.height));
    assert.equal(hex(tab.color), hex(M.tabBar.off)); assert.equal(hex(on.color), hex(M.tabBar.on));
    assert.equal(icon.width, px(M.tabBar.icon)); assert.equal(icon.height, px(M.tabBar.icon));
  });

  await rule("R-LAYOUT-1 탭은 실측 다섯 칸(대화 · 둘러보기 · 사람 · 보관함 · 나) · 글자 없음 · 고른 칸은 채운 아이콘", () => {
    const tabs = [...nav.matchAll(/\{ id: "(\w+)", label: (?:"[^"]+"|TALK_ENTRY_LABEL|MY_LABEL), href: (?:"([^"]+)"|TALK_HOME)/g)].map((hit) => [hit[1], hit[2] ?? TALK_HOME]);
    // '대화' 칸은 대화 입구(lib/talk/entry.ts — 기존 화면에서는 프로필 시트 첫 줄 '대화')와 같은 이름 · 주소를 한 곳에서 쓴다
    assert.match(nav, /\{ id: "talk", label: TALK_ENTRY_LABEL, href: TALK_HOME \}/, "'대화' 칸 = 대화 입구와 같은 이름 · 주소");
    assert.equal(TALK_ENTRY_LABEL, "대화");
    assert.deepEqual(tabs, [["talk", "/plan/talk"], ["explore", "/plan/explore"], ["people", "/plan/people"], ["files", "/plan/files"], ["my", "/plan/my"]], "탭 다섯 — 참고 앱 실측 순서(2026-12-04 21시 사장님 \"하단바도 그렇고 다 가져와\")");
    assert.deepEqual(M.tabBar.cells, tabs.map(([id]) => id));
    const bar = part(nav, "TalkTabBar");
    assert.match(bar, /aria-label=\{tab\.label\}/, "글자 대신 aria-label");
    assert.ok(!/>\{tab\.label\}</.test(bar), "탭에 글자를 그리지 않는다");
    assert.match(bar, /<TabIcon id=\{tab\.id\} on=\{on\} \/>/, "고른 칸은 채운 아이콘");
    assert.match(part(nav, "TabIcon"), /fill: on \? "currentColor" : "none"/, "채움 / 선");
    assert.match(frame, /<TalkTabBar current=\{current\} \/>/, "틀이 탭 줄을 그린다");
    assert.ok(!/<nav[^>]*aria-label="자율 채팅 화면"/.test(side) && !/SIDE_SCREENS\.map/.test(side), "둘러보기 · 내 설정 위의 글자 탭은 없앤다(아래 탭 줄로)");
  });

  await rule("R-LAYOUT-2 머리줄 — 떠 있다 · 왼쪽 44 원(테두리 #E1E1E1, 아이콘 #4C4C4C) · 로고 원 54(#E5E5E5 — 미니앱 44 의 바탕) · 가운데 이름 알약 없음 · 위 100 흐림 · 새 대화 없음", () => {
    const head = decl(frameCss, ".head"), round = decl(frameCss, ".round"), logo = decl(frameCss, ".logo"), fade = decl(frameCss, ".fade");
    assert.equal(head.position, "absolute", "내용 위에 떠 있다"); assert.ok(!head.background && !head["background-color"], "막대 바탕 없음");
    assert.equal(round.width, px(M.frame.button)); assert.equal(round.height, px(M.frame.button)); assert.equal(round["border-radius"], "50%");
    assert.equal(round.border, `1px solid ${hex(M.frame.buttonBorder)}`); assert.equal(hex(round.color), hex(M.frame.buttonIcon)); assert.equal(hex(round.background), "#ffffff");
    assert.equal(head["padding-left"], px(M.frame.side), "왼쪽 여백 16");
    assert.equal(logo.width, px(M.frame.logo)); assert.equal(logo.height, px(M.frame.logo)); assert.equal(logo.border, `1px solid ${hex(M.frame.logoBorder)}`);
    // 이름 알약 — 쉬는 동안은 없고(2026-12-05 사장님: 눌러도 아무 일 없는 단추 모양을 두지 않는다), 일하는 동안만 눌리는 링크로 뜬다(다시 잼 2026-12-06: 상태 한 줄은 알약 안 이름 밑 — 맨몸 글자는 말풍선과 겹친다)
    const pill = decl(frameCss, ".pill");
    assert.equal(pill.border, `1px solid ${hex(M.frame.pillBorder)}`); assert.equal(pill["border-radius"], E.chip.tag); assert.equal(hex(pill.background), hex(M.frame.background), "알약 바탕은 안 비치는 화면 바탕색");
    assert.equal((frame.match(/styles\.pill/g) ?? []).length, 1, "알약은 한 곳에서만 그린다");
    // 바꾼 까닭: 2026-12-06 사장님 결정 — 진행 글은 대화 안 '생각하는 중' 덩어리(app/plan/talk/TalkThinking.tsx). 알약에는 이름만 — 진행 글이 들어오면 떨어진다
    assert.match(frame, /: working \? <div [^>]*><Link href=\{profile \? TALK_PROFILE_HREF : TALK_SETTINGS_HREF\} className=\{styles\.pill\}[^>]*><b>\{TALK_PARTNER\}<\/b><\/Link><\/div> : null;/, "일하는 동안만 · 눌리는 링크(프로필 · 내 설정) · 이름만(진행 글 없음)");
    assert.equal(fade.height, `calc(${px(M.frame.fade)} + env(safe-area-inset-top))`, "위 100 흐림");
    assert.match(fade.background, /^linear-gradient\(var\(--talk-bg\), transparent\)$/, "바탕색 → 투명");
    assert.equal(fade["pointer-events"], "none");
    assert.ok(!/새 대화|SquarePen|new=1/.test(frame + nav), "머리줄 · 서랍에 새 대화가 없다");
    assert.match(frame, /aria-expanded=\{drawer\}/, "☰ 은 서랍을 연다(다른 화면으로 가지 않는다)");
    assert.match(frame, /<img src="\/today-startup-mark-2026-128\.webp"/, "캐릭터 자리는 우리 로고");
    assert.match(nav, /\{TALK_PARTNER\}<\/strong>/, "서랍 이름은 우리 이름");
    assert.ok(!/BusinessAppChrome/.test(frame), "기존 채팅 틀(왼쪽 줄 · 둥근 판 · 그라데이션)을 쓰지 않는다");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 M 값은 registry 에 그대로)
    assert.equal(hex(decl(frameCss, ".page")["--talk-bg"]), `var(--tl-screen, ${hex(M.frame.background)})`, `대화 바탕 = 토스식 표 --tl-screen ${tl("--tl-screen")}(표가 없으면 실측 바탕)`);
  });

  await rule("2-3 ☰ 서랍 — 328 · 막 50% · 이름 24 굵게 · 라벨 13 #999 · 줄 48 좌우 14 · 아이콘 24 · 글 17 · 고른 줄 #F2F2F2 r18 · 새 대화 · 목록 없음", () => {
    const box = decl(frameCss, ".drawer"), scrim = decl(frameCss, ".drawerScrim"), title = decl(frameCss, ".drawerTitle"), label = decl(frameCss, ".drawerLabel"), row = decl(frameCss, ".drawerRow"), on = decl(frameCss, '.drawerRow[aria-current="page"]'), icon = decl(frameCss, ".drawerRow svg");
    assert.equal(box.width, `min(${px(M.drawer.width)}, 100%)`); assert.equal(hex(box.background), "#ffffff");
    assert.equal(scrim.background, `rgb(0 0 0 / ${M.drawer.scrim})`);
    assert.equal(title["font-size"], rem(M.drawer.title)); assert.equal(title["font-weight"], "700");
    assert.equal(label["font-size"], rem(M.drawer.label)); assert.equal(hex(label.color), hex(M.drawer.labelColor));
    assert.equal(row["min-height"], px(M.drawer.row)); assert.equal(row.padding, `0 ${px(M.drawer.rowSide)}`); assert.equal(row["font-size"], rem(M.drawer.rowText)); assert.equal(hex(row.color), "#000000");
    assert.equal(icon.width, px(M.drawer.rowIcon));
    assert.equal(hex(on.background), hex(M.drawer.selected)); assert.equal(on["border-radius"], E.card.radius);
    const drawer = part(nav, "TalkDrawer");
    assert.match(drawer, /TALK_TABS\.map/, "서랍 첫 묶음 = 탭 목록");
    assert.match(drawer, /\/plan\?view=all/, "우리에게만 있는 화면(내 사업)은 서랍으로");
    assert.match(drawer, /role="dialog" aria-modal="true"/);
  });

  await rule("R-BUBBLE-1·2·3·4 말풍선 — AI #F4F4F4 r20 안쪽 10/13 · 16/19 #000 · 손님 그림자 없음 · 최대 = 화면 − 12 − 42 · 같은 쪽 2 · 바뀌면 12", () => {
    const ai = decl(talkCss, ".ai"), me = decl(talkCss, ".me"), lines = decl(talkCss, ".lines");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 M 값은 registry 에 그대로)
    assert.equal(hex(ai.background), `var(--tl-bubble, ${hex(M.bubble.ai)})`, `AI 말풍선 = 토스식 표 --tl-bubble ${tl("--tl-bubble")}`); assert.equal(ai["border-radius"], px(M.bubble.radius)); assert.equal(ai.padding, `${px(M.bubble.padY)} var(--tl-answer-pad, ${px(M.bubble.padX)})`, "AI 답은 상자가 없다 — 좌우 안쪽은 새 모양 표");
    assert.equal(ai["font-size"], rem(M.bubble.text)); assert.equal(ai["line-height"], rem(M.bubble.line)); assert.equal(hex(ai.color), `var(--tl-ink, ${hex(M.bubble.color)})`, `AI 글 = 토스식 표 --tl-ink ${tl("--tl-ink")}(같은 결정 — 어두운 화면에서 밝게)`);
    assert.ok(!ai.border && !ai["box-shadow"], "AI 말풍선: 테두리 · 그림자 없음");
    // 기대 바꿈 2026-12-22 — 손님 말풍선의 옆 안쪽 여백은 변수 하나(--talk-me-pad-x): 말풍선 위 꼬리표가 같은 변수를 읽어 글 끝을 말풍선 글 끝에 맞춘다(사장님 "이런것도 간격이 이게맞아..?" · scripts/rule-press-feel.test.ts 10).
    // 값은 그대로 실측 padX — 변수를 풀면 AI 말풍선과 같은 안쪽 여백이다
    const mePadX = decl(talkCss, ".me, .from")["--talk-me-pad-x"];
    assert.equal(mePadX, px(M.bubble.padX), "손님 말풍선 옆 안쪽 여백 변수 = 실측 padX");
    assert.equal(me["border-radius"], px(M.bubble.radius)); assert.equal(me.padding.replaceAll("var(--talk-me-pad-x)", mePadX), `${px(M.bubble.padY)} ${px(M.bubble.padX)}`); assert.equal(me["font-size"], ai["font-size"]); assert.equal(me["line-height"], ai["line-height"]);
    assert.equal(me["box-shadow"], "none", "손님 말풍선: 그림자 없음"); assert.ok(!me.border);
    assert.equal(me.background, "var(--talk-me)", "손님 말풍선 색은 우리 색(참고 앱 분홍을 쓰지 않는다)");
    // 최대 너비: 대화 줄 좌우 12 안에서 오른쪽(왼쪽)을 30 더 비운다 → 화면 − 12 − 42
    assert.equal(lines.padding, `0 var(--tl-side, ${px(M.bubble.side)}) ${px(M.bubble.toComposer)}`, "좌우 = 새 모양 표(--tl-side) · 마지막 말풍선 → 입력창 15");
    assert.equal(tl("--tl-side"), px(M.input.side), "답 글 · 카드 · 입력칸의 왼 끝이 한 줄"); assert.equal(parseFloat(tl("--tl-answer-pad")), 0, "AI 답은 상자가 없으니 안쪽 여백도 없다");
    const room = M.bubble.farSide - M.bubble.side;
    assert.equal(ai["max-width"], `calc(100% - ${px(room)})`); assert.equal(me["max-width"], ai["max-width"]);
    assert.equal(decl(talkCss, ".lines > [data-side] + [data-side]")["margin-top"], px(M.bubble.turnGap), "쪽이 바뀌면 12");
    assert.equal(decl(talkCss, '.lines > [data-side="ai"] + [data-side="ai"], .lines > [data-side="me"] + [data-side="me"]')["margin-top"], px(M.bubble.sameGap), "같은 쪽 연속 2");
    assert.equal(decl(talkCss, ".turn").gap, px(M.bubble.sameGap), "한 차례 안의 말풍선 사이 2");
    assert.ok(!/#ffd0e4/i.test(talkCss + frameCss), "참고 앱 고유 분홍을 쓰지 않는다");
  });

  await rule("3-4 · R-RECEIPT-1 시간 줄 12 #B2B2B2 가운데(아래 16) · 읽음은 말풍선 밖 오른쪽 아래 12 #B2B2B2(아래 8)", () => {
    const when = decl(talkCss, ".when"), receipt = decl(talkCss, ".receipt");
    assert.equal(when["font-size"], rem(M.when.size)); assert.equal(hex(when.color), hex(M.when.color)); assert.equal(when["text-align"], "center"); assert.equal(when["margin-bottom"], px(M.when.below));
    assert.ok(!when.background && !when["border-top"] && !when.border, "선 · 바탕 없음");
    assert.equal(receipt["font-size"], rem(M.receipt.size)); assert.equal(hex(receipt.color), hex(M.receipt.color)); assert.equal(receipt["text-align"], "right"); assert.equal(receipt["margin-top"], px(M.receipt.below));
    // 말풍선(<p className={styles.me}>) 안이 아니라 그 다음 형제
    const meAt = talk.indexOf("<p className={`${styles.me}"), bubble = talk.slice(meAt, talk.indexOf("</p>", meAt));
    assert.ok(bubble.length > 0 && !/data-talk-receipt|읽음|data-talk-seen/.test(bubble), "말풍선 안에 읽음이 없다");
    assert.match(talk, /<p className=\{styles\.receipt\} data-talk-receipt/, "읽음 · 전송 상태 줄");
    assert.match(talk, /"전송 안 됨"/); assert.match(talk, /"전송됨"/); assert.match(talk, /"읽음"/);
  });

  /*
   * 바꾼 까닭(2026-12-06 사장님 결정 "[참고 앱]은 상단에 진행중이 뜨잖아. 우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼"):
   * 진행은 참고 앱의 머리줄 한 줄(13 #B2B2B2) 대신 대화 안 '생각하는 중' 덩어리 하나. 글 크기 13 은 실측 상태 줄 값을 그대로 빌린다(우리 것 표 lib/look/ours.json).
   * 점 깜빡 · [화면 보기] · 대화 안 '끝났어요' 줄 없음은 그대로 지킨다.
   */
  await rule("R-STATUS-1 진행은 대화 안 '생각하는 중' 덩어리뿐(머리줄 한 줄 대신) — 머리줄 진행 글 · 점 깜빡 · [화면 보기] · 대화 안 '끝났어요' 줄 없음", () => {
    const ours = JSON.parse(read("lib/look/ours.json")).thinking.vars as Record<string, string>;
    assert.equal(ours["--think-line-size"], px(M.status.size), "단계 줄 글 크기 = 실측 상태 줄 13"); assert.equal(ours["--think-head-size"], px(M.status.size), "머리 글 크기 = 실측 상태 줄 13");
    assert.ok(!/data-talk-activity/.test(talk), "옛 상태 한 줄(머리줄 · 대화 안)이 없다");
    assert.ok(!/status=\{/.test(talk) && /working=\{working\}/.test(talk), "머리줄에는 이름 알약만(진행 글을 넘기지 않는다)");
    assert.ok(!/^\.status \{/m.test(frameCss), "머리줄 상태 줄 모양(.status)을 남기지 않는다");
    const block = read("app/plan/talk/TalkThinking.tsx");
    assert.ok(!/<i |화면 보기|workLine\.open|<a /.test(block), "덩어리에는 글과 펼침 단추만 — 점 깜빡 · [화면 보기] 없음");
    const work = part(cards, "WorkCard");
    assert.ok(!/<FoldedLine/.test(work), "일 카드는 끝나도 대화에 '끝났어요 · 멈췄어요' 줄을 남기지 않는다(결과는 AI 가 말로 — 4-4)");
    assert.ok(!/준비하는 중/.test(work), "진행 중 줄도 일 카드에 없다(덩어리에만)");
  });

  // 바꾼 까닭(2026-12-06 사장님 결정): 답 글 앞의 타자 중 점 셋(실측 3-2) 자리를 '생각하는 중' 덩어리가 대신한다 — 같은 자리(답 말풍선 바로 앞) · 같은 때(글 · 카드가 오면 멈춤)
  await rule("R-STATUS-2 답 글이 오기 전 — 점 셋 말풍선 대신 '생각하는 중' 덩어리(답 말풍선 바로 앞 · 글 · 카드가 오면 멈춤)", async () => {
    assert.ok(!/data-talk-typing|styles\.typing/.test(talk), "점 셋 말풍선을 그리지 않는다");
    assert.ok(!/^\.typing\b/m.test(talkCss), "점 셋 모양(.typing)을 남기지 않는다");
    assert.match(talk, /const typing = streaming === message\.id && !message\.text\.trim\(\) && !message\.cards\?\.length/, "흘러나오는 답에 글 · 카드가 아직 없을 때(묶음 모서리 규칙 data-typing)");
    assert.match(talk, /top \? <TalkThinkingBlock key=\{`\$\{message\.id\}-thinking`\} view=\{top\}/, "덩어리는 그 답 말풍선 바로 앞");
    const { thinkingStart, thinkingSee } = await import("../lib/talk/thinking");
    const begun = thinkingStart(1_000, "ask");
    assert.ok(!begun.endedAt, "보내자마자 도는 중");
    // 2026-12-09 점검 5차 H: 멈추는 때는 답이 '보인' 때 — 다 쓴 말풍선이 생긴 글 조각(shown) · 확정 답 · 카드. 입력 중 소식 · 아직 다 쓰지 않은 조각에는 멈추지 않는다
    assert.ok(thinkingSee(begun, { type: "text", text: "네" }, 2_000, { shown: true })?.endedAt, "답 글이 보이면 멈춘다");
    assert.ok(thinkingSee(begun, { type: "assistant", text: "네", parts: [] }, 2_000)?.endedAt, "확정 답이 오면 멈춘다");
    assert.ok(!thinkingSee(begun, { type: "activity", state: "thinking", label: "입력하는 중", typing: true }, 2_000)?.endedAt, "입력 중 소식에는 멈추지 않는다");
    assert.ok(thinkingSee(begun, { type: "card", card: { kind: "result", id: "r", planId: "p", what: "plan", title: "t", line: "l", href: "/x" } }, 2_000)?.endedAt, "카드가 오면 멈춘다");
  });

  await rule("R-FAIL-1 보내기 실패 — [다시 보내기] · 빨간 글 없음 · 입력창 위 회색 띠(37 #F4F4F4 · 14 #7A7A7A) · 연결되면 저절로", () => {
    const band = decl(talkCss, ".band");
    assert.equal(band["min-height"], px(M.fail.band), "띠 높이 37(긴 까닭은 줄을 바꾼다)"); assert.equal(hex(band.background), hex(M.fail.background)); assert.equal(band["font-size"], rem(M.fail.text)); assert.equal(hex(band.color), hex(M.fail.color));
    assert.ok(!/다시 보내기|data-talk-resend|resend\(message\.id\)/.test(talk), "다시 보내기 단추 없음");
    assert.ok(!/\.unsent\b/.test(talkCss) && !/danger/.test(decl(talkCss, ".receipt").color), "빨간 까닭 줄 없음");
    assert.match(talk, /window\.addEventListener\("online", retry\)/, "연결이 돌아오면 다시 보낸다");
    assert.match(talk, /window\.setInterval\(retry, RETRY_MS\)/, "기다리는 동안 몇 초마다 다시 해 본다");
    assert.match(talk, /<p className=\{styles\.band\} role="status" data-talk-band>/, "입력창 위 띠");
    const dock = talk.indexOf("className={styles.dock}"), bandAt = talk.indexOf("data-talk-band");
    assert.ok(bandAt > 0 && bandAt < dock, "띠는 입력창 바로 위(입력창 판 밖 — 화면 끝까지)");
  });

  await rule("R-INPUT-1·2 입력창 — 48 알약 #EAEAEA r24 · 좌우 16 · + 왼쪽 16 · 자리글 #BBBBBB · 검정 원 35(안쪽 6) · 글 있을 때만 보냄 · 여러 줄이면 단추 아래 줄", () => {
    const dock = decl(talkCss, ".dock"), box = decl(talkCss, ".composer"), holder = decl(talkCss, ".composer textarea::placeholder"), send = decl(talkCss, ".send"), text = decl(talkCss, ".composer textarea"), plus = decl(talkCss, ".plus");
    assert.equal(box["min-height"], px(M.input.height)); assert.equal(hex(box.background), `var(--tl-composer, ${hex(M.input.background)})`, `입력창 = 토스식 표 --tl-composer ${tl("--tl-composer")}(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게)`); assert.equal(box["border-radius"], `var(--tl-composer-radius, ${px(M.input.radius)})`, "모서리는 새 모양 표(--tl-composer-radius), 표 밖 기본값은 실측"); assert.equal(box.border, "var(--tl-composer-border, 0)");
    assert.equal(dock.padding, `0 ${px(M.input.side)} ${px(M.input.toTabBar)}`, "좌우 16 · 아래 탭 줄까지 5");
    assert.equal(box["padding-right"], px(M.input.circleInset), "원은 오른쪽 안쪽 6");
    assert.equal(hex(holder.color), hex(M.input.placeholder)); assert.equal(text["font-size"], rem(M.input.text));
    assert.equal(send.width, px(M.input.circle)); assert.equal(send.height, px(M.input.circle)); assert.equal(send["border-radius"], "var(--tl-send-radius, 50%)"); assert.equal(hex(send.background), hex(M.input.circleColor));
    assert.equal(plus["padding-left"], px(M.input.plusLeft), "+ 아이콘이 입력창 왼쪽에서 16"); assert.equal(box["padding-left"], "0");
    assert.match(talk, /const submit = \(\) => \{ if \(!draft\.trim\(\) && !tray\.length\) return;/, "글도 첨부도 없으면 보내지 않는다");
    assert.match(talk, /data-on=\{draft\.trim\(\) \|\| tray\.length \? "" : undefined\}/, "글(또는 고른 첨부)이 있을 때만 보내기 원이 켜진다");
    assert.match(talk, /data-multi=\{multi \? "" : undefined\}/, "여러 줄 상태");
    const multi = decl(talkCss, ".composer[data-multi]");
    assert.equal(multi["grid-template-areas"], '"text text text text" "plus . mic send"', "여러 줄이면 글은 위 칸 꽉, + · 🎤 · 보내기는 아래 줄");
    assert.equal(decl(talkCss, ".composer")["grid-template-areas"], '"plus text mic send"', "[+] 글 🎤 ●(명세 10 §3-10 — 🎤 칸은 음성이 꺼진 계정에선 비어 폭 0)");
  });

  await rule("R-PRESS-1 길게 누르기 — 화면 10% 어둡게 · 말풍선 1.04 · 곁 상자 170 r20 · 줄 36 · 16 #4C4C4C · 아이콘 20 · 되돌리기 #F96E6E 손님 말에만", () => {
    const dim = decl(talkCss, ".pressDim"), lifted = decl(talkCss, ".lifted"), menu = decl(talkCss, ".menu"), item = decl(talkCss, ".menu button"), icon = decl(talkCss, ".menu svg"), danger = decl(talkCss, ".menu .menuDanger");
    assert.equal(dim.background, `rgb(0 0 0 / ${M.press.dim})`); assert.equal(lifted.transform, `scale(${M.press.lift})`);
    assert.equal(menu.width, px(M.press.box)); assert.equal(menu["border-radius"], E.card.radius);
    assert.equal(item["min-height"], px(M.press.row)); assert.equal(item["font-size"], rem(M.press.text)); assert.equal(hex(item.color), hex(M.press.textColor)); assert.equal(icon.width, px(M.press.icon));
    assert.equal(hex(danger.color), hex(M.press.danger));
    assert.ok(!/bottom: 12px|left: 12px; right: 12px/.test(JSON.stringify(menu)), "아래 시트가 아니다");
    assert.match(press, /target\.rect/, "누른 말풍선 자리에서 상자를 띄운다");
    assert.match(press, /target\.role === "user" \? \{ right:/, "손님 말은 오른쪽 맞춤 · AI 말은 왼쪽");
    assert.match(press, /target\.rewind && <button/, "되돌리기는 고를 수 있을 때만");
    assert.match(talk, /rewind: message\.sendError \? undefined : rewindAsk\(message\.id\)/, "보내기 실패한 말에는 되돌리기 없음");
  });

  await rule("3-8 되돌리기 확인창 — 가운데 316 r33 · 막 24% · 제목 20 굵게 · 본문 16 #666 · 단추 45 네모 #F0F0F0 사이 8 · 왼 취소(검정) · 오른 되돌리기(#FF0000)", () => {
    const box = decl(talkCss, ".rewind"), scrim = decl(talkCss, ".rewindScrim"), title = decl(talkCss, ".rewind strong"), body = decl(talkCss, ".rewind p"), row = decl(talkCss, ".rewindRow"), button = decl(talkCss, ".rewindRow button"), yes = decl(talkCss, ".rewindRow .rewindYes");
    assert.equal(box.width, `min(${px(M.rewind.width)}, calc(100% - 32px))`); assert.equal(box["border-radius"], E.card.radius); assert.equal(hex(box.background), "#ffffff");
    assert.equal(scrim.background, `rgb(0 0 0 / ${M.rewind.scrim})`);
    assert.equal(title["font-size"], rem(M.rewind.title)); assert.equal(title["font-weight"], "700"); assert.equal(title["text-align"], "center");
    assert.equal(body["font-size"], rem(M.rewind.body)); assert.equal(hex(body.color), hex(M.rewind.bodyColor)); assert.equal(body["text-align"], "center");
    assert.equal(row.gap, px(M.rewind.gap)); assert.equal(button.height, px(M.rewind.button)); assert.equal(button["border-radius"], E.button.radius); assert.equal(hex(button.background), hex(M.rewind.buttonBackground)); assert.equal(hex(button.color), "#000000");
    assert.equal(hex(yes.color), hex(M.rewind.danger));
    const dialog = part(press, "RewindDialog");
    assert.ok(dialog.indexOf("data-talk-rewind-no") < dialog.indexOf("data-talk-rewind-yes"), "왼쪽 취소 · 오른쪽 되돌리기");
    assert.match(dialog, /role="alertdialog"/);
  });

  await rule("R-FIRST-1 첫 대화 — 인사 → 할 수 있는 일 목록 → 자율 단계 선택지(회색 묶음 321 r22 · 흰 줄 40 r14 · 번호 칸 24 #F2F2F2) · 빈 화면 칩 없음", async () => {
    assert.ok(!/STARTERS|data-talk-starters/.test(talk), "빈 화면 예시 칩이 없다");
    const { introMessages, INTRO_IDS } = await import("../lib/talk/intro");
    const intro = introMessages(1000);
    assert.deepEqual(intro.map((message) => [message.id, message.role]), [[INTRO_IDS[0], "assistant"], [INTRO_IDS[1], "assistant"]], "AI 말 둘: 인사 · 할 수 있는 일");
    assert.equal(intro[1].text.split("\n").filter((line) => line.startsWith("• ")).length, 3, "글머리 목록 3개");
    // 첫 대화의 고정 글은 기록이 아니다 — 대화 맨 위에 늘 그리고(3-12 '대화 맨 처음'), 이 기기 기록 · 서버 기록(#573) · AI 기록 어디에도 넣지 않는다.
    // 기록에 넣으면 다른 기기에서 받은 지난 대화 뒤에 붙거나(맨 처음이 아니게) 서버에 손님 대화처럼 올라간다
    assert.match(talk, /const view = ready \? \[\.\.\.introMessages\(introAt\), \.\.\.messages\] : messages;/, "첫 대화는 그릴 때만 맨 앞에 붙인다");
    assert.ok(!/(update|setMessages)\([^;]*introMessages/.test(talk) && !/all\.current = [^;]*introMessages/.test(talk), "첫 대화 고정 글을 대화 기록(all · messages)에 넣지 않는다");
    // 기기 사본은 지금 계정으로 연 손잡이(device — lib/talk/storage.ts openTalkDevice)로만 적는다(scripts/rule-device-talk-owner.test.ts)
    assert.match(talk, /device\.current\?\.write\(planId, messages\)/, "이 기기에는 기록(messages)만 적는다");
    assert.match(talk, /messages\.flatMap|view\.flatMap/);
    assert.match(talk, /view\.flatMap\(\(message, index\)/, "말풍선은 첫 대화 + 기록 순서로 그린다");
    assert.match(talk, /<AutonomyChoice /, "할 수 있는 일 다음에 자율 단계 선택지");
    // 4-2 생김새는 선택지 카드 한 벌(components/agent-choice-card — 서버 일의 선택지와 같은 부품, scripts/talk-cards.test.ts)이 그린다. 값은 이 표(M.choice)와 같아야 한다
    const choiceCss = read("components/agent-choice-card.module.css"), choiceTsx = read("components/agent-choice-card.tsx");
    const choice = decl(choiceCss, ".card"), row = decl(choiceCss, ".card .rows button"), no = decl(choiceCss, ".no");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 M 값은 registry 에 그대로)
    assert.equal(hex(choice.background), `var(--tl-card, ${hex(M.choice.background)})`); assert.equal(choice["border-radius"], `var(--tl-card-radius, ${px(M.choice.radius)})`); assert.equal(choice.padding, px(M.choice.pad));
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 M 값은 registry 에 그대로)
    assert.equal(choice["max-width"], `var(--tl-card-max, ${px(M.choice.width)})`, "최대 = 토스식 표(표가 없으면 321)");
    assert.equal(decl(choiceCss, ".question")["font-size"], px(M.choice.question));
    assert.equal(row["min-height"], px(M.choice.row)); assert.equal(row["border-radius"], E.card.radius); assert.equal(hex(row.background), "var(--tl-inset, #ffffff)", "흰 카드 위 옅은 줄(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게)");
    assert.equal(decl(choiceCss, ".rows").gap, px(M.choice.rowGap));
    assert.equal(no.width, px(M.choice.number)); assert.equal(hex(no.background), `var(--tl-card, ${hex(M.choice.numberBackground)})`, "번호 칸 = 토스식 표(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게)"); assert.equal(no["font-size"], px(M.choice.numberText)); assert.equal(hex(no.color), `var(--tl-sub, ${hex(M.choice.numberColor)})`, "번호 글 = 토스식 표(같은 결정)");
    const pick = part(first, "AutonomyChoice");
    // 첫 대화의 자율 단계는 밀어서 고르는 3칸 막대(2026-12-06 사장님 — 참고 앱의 번호 선택지와 일부러 다르다). 묶음 값은 선택지 카드와 같다
    const firstCss = read("app/plan/talk/talk-first.module.css");
    const firstCard = decl(firstCss, ".card");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 M 값은 registry 에 그대로)
    // 2026-12-25 새 모양 — 상자 안 상자를 두지 않는다: 묶음은 바탕 · 테 · 안쪽 여백이 없고 막대 칸만 옅은 바탕
    assert.equal(firstCard.background, "transparent"); assert.equal(parseFloat(firstCard.padding), 0); assert.equal(parseFloat(firstCard.border), 0); assert.equal(decl(firstCss, ".panel").background, row.background, "막대 칸 바탕 = 보기 줄과 같은 옅은 칸"); assert.equal(firstCard["max-width"], `var(--tl-card-max, ${px(M.choice.width)})`);
    assert.match(pick, /<input type="range" min=\{0\} max=\{LAST\} step=\{1\} value=\{index\} disabled=\{done \|\| busy\}/, "막대 하나 — 고른 뒤에는 더 못 민다");
    assert.match(first, /const LAST = AUTONOMY_LEVELS\.length - 1;/, "보기는 내 설정과 같은 세 단계");
    assert.match(first, /const START = autonomyIndex\("max_auto"\);/, "처음 자리는 오른쪽 끝(최대한 알아서)");
    assert.match(pick, /fetch\("\/api\/prefs\/autonomy", \{ method: "PUT"/, "고르면 내 설정과 같은 곳에 저장");
    assert.match(pick, /\{level\.label\}<\/b>\s*<p className=\{styles\.line\}>\{level\.line\}<\/p>/, "밀면 위의 이름 · 한 줄이 그 단계로 바뀐다");
    assert.match(choiceTsx, /disabled=\{Boolean\(picked\)\}/, "고른 뒤에는 더 못 누른다");
    // 4-2 고른 뒤: 고른 줄만 흰 + 오른쪽 ✓(다른 줄은 흐려짐) — 전역의 '못 누르는 단추 흐림'이 고른 줄까지 흐리게 했다(미리보기에서 opacity 0.46 으로 잼)
    assert.equal(decl(choiceCss, ".card .rows button:disabled").opacity, "1 !important", "고른 줄은 흐리지 않는다(전역 button:disabled 의 !important 를 이긴다)");
    assert.match(choiceTsx, /\{picked === option\.id && <Check className=\{styles\.check\}/, "고른 줄 오른쪽에 ✓");
  });

  await rule("3-11 첨부(+) — 입력창 위 작은 상자(왼쪽 16 · 270 · r24 · 줄 58 · 아이콘 타일 40 · 글 17) · 줄은 실측 순서 그대로 네 줄", () => {
    const box = decl(talkCss, ".attach"), row = decl(talkCss, ".attach a"), tile = decl(talkCss, ".attachTile"), button = decl(talkCss, ".attach button");
    assert.equal(button["min-height"], px(M.attach.row)); assert.equal(button["font-size"], rem(M.attach.text));
    assert.equal(box.left, px(M.attach.left)); assert.equal(box.width, `min(${px(M.attach.box)}, calc(100% - 32px))`); assert.equal(box["border-radius"], E.card.radius); assert.equal(hex(box.background), "#ffffff");
    assert.equal(row["min-height"], px(M.attach.row)); assert.equal(row["font-size"], rem(M.attach.text)); assert.equal(tile.width, px(M.attach.tile)); assert.equal(tile.height, px(M.attach.tile));
    assert.match(talk, /<button type="button" className=\{styles\.plus\} aria-label="첨부"/, "입력창 왼쪽 +");
    const menu = read("app/plan/talk/TalkAttachMenu.tsx");
    assert.match(menu, /href=\{APPS_HREF\}/, "연결된 앱 → 나 탭 › 앱 · 서비스 연결(scripts/connect-apps.test.ts)");
    assert.deepEqual([...menu.matchAll(/<\/span>([^<]+)<\/(?:button|Link)>/g)].map((hit) => hit[1]), M.attach.rows, "줄 글 · 순서(실측 3-11)");
    assert.match(menu, /export const ATTACH_READY = true;/, "앞 세 줄을 그린다(보내기 전 줄 · 말풍선 모양은 scripts/talk-extras-2.test.ts)");
  });

  await rule("3-12 위로 올렸을 때만 '최신으로' 원 48", () => {
    const latest = decl(talkCss, ".latest");
    assert.equal(latest.width, px(M.latest.size)); assert.equal(latest.height, px(M.latest.size)); assert.equal(latest["border-radius"], "50%");
    // 위로 올린 채 새 답이 오면 그 자리를 새 답 알약이 대신한다(실측 10 §12-2 · talk-bubble-delivery 2) — ∨ 원은 여전히 아래에 있지 않을 때만
    assert.match(talk, /\{away && \(fresh \? <TalkNewAnswer [^}]*\} onOpen=\{latest\} \/> : <button type="button" className=\{styles\.latest\}/, "아래에 있지 않을 때만");
  });

  if (failures.length) { console.log(`\n${failures.length}개 실측 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("\ntalk-frame-measured: 탭 줄 · 머리줄 · 서랍 · 말풍선 · 시간 · 읽음 · 상태 한 줄 · 타자 중 · 보내기 실패 · 입력창 · 길게 누르기 · 되돌리기 · 첫 대화 실측 통과");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
