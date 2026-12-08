import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { studioRedirectHref } from "../lib/plan-builder/studio";
import { talkLinkAction } from "../lib/talk/talk-links";

/*
 * 규칙: 손님 화면(대화 틀 · 첫 화면 · 로그인)의 링크 · 이동은 옛 스튜디오로 가지 않는다(2026-12-07 사이트 점검 A-2 · A-48 · A-49).
 *   첫 화면 [시작하기]가 /plan/studio?new=1 로, ☰ 서랍 '사업계획서' · '홈페이지'가 옛 스튜디오 질문 화면으로 갔다 — 앱의 대화 탭과 다른 두 번째 대화 화면.
 *   옛 주소 넷(/plan/studio · /plan/chat · /plan/document · /plan/homepage)은 서버(middleware studioRedirectHref)가 스튜디오로 보낸다.
 * 이 파일이 지키는 것:
 *   1) 아래 손님 화면 소스에 옛 주소 넷으로 가는 문자열이 없다 — 이름 붙인 예외(까닭 한 줄)만 빼고
 *   2) 옛 주소 넷은 모두 서버가 스튜디오로 보낸다(그래서 금지) · 그 넷은 모두 대화 틀의 표(talkLinkAction)가 대화의 일로 바꾼다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

const OLD = ["/plan/studio", "/plan/chat", "/plan/document", "/plan/homepage"];
// 2) 옛 주소 넷 — 서버가 스튜디오로 보내고, 대화 틀은 대화의 일로 바꾼다
for (const path of OLD) {
  assert.ok(path === "/plan/studio" || studioRedirectHref(`${path}?planId=p1`), `${path}: 서버가 스튜디오로 보내지 않으면 이 목록에서 뺀다`);
  assert.ok(talkLinkAction(`${path}?planId=p1`), `${path}: 대화 틀의 표(lib/talk/talk-links.ts)에 없다`);
}

// 1) 손님 화면 소스
const SCREENS = [...walk("app/plan/talk"), ...walk("lib/talk"), ...walk("app/account"), "app/home-page.tsx", "components/home-prompt-hero.tsx", "components/home-prompt-sections.tsx", "components/account-auth-form.tsx", "components/login-dialog.tsx"];
/** 이름 붙인 예외 — 파일: [허용하는 줄 모양, 까닭] */
const EXCEPT: Record<string, Array<[RegExp, string]>> = {
  "lib/talk/talk-links.ts": [[/case "\/plan\/(document|homepage|chat)":/, "옛 주소를 대화의 일로 바꾸는 표 자체"]],
  "lib/talk/tools.ts": [[/^\s*(plan|direction|homepage): \(planId\) => `\/plan\/(document|studio|homepage)\?planId=/, "결과 카드 [열기] 시트(iframe) 안의 보기 — 링크가 아니라 단추로 여는 보기"]],
  "app/plan/talk/TalkCards.tsx": [[/<ResultCard what="plan" [^>]*href=\{`\/plan\/document\?planId=/, "결과 카드 [열기] 시트(iframe) 안의 보기 — 링크가 아니라 단추로 여는 보기"]],
  "components/home-prompt-sections.tsx": [
    [/^const SAMPLE_(PLAN|HOMEPAGE) = "\/plan\/(document|homepage)\?planId=sample_coffee";$/, "첫 화면 '결과물' 구간의 완성 예시 보기 — 새 대화가 아니라 로그인 없이 여는 예시 문서"],
    [/^const SAMPLE_OPERATIONS = studioHref\("sample_coffee", "operations"\);$/, "첫 화면 '결과물' 구간의 완성 예시 보기 — 새 대화가 아니라 로그인 없이 여는 예시 시작 준비"],
  ],
  "app/plan/talk/TalkNav.tsx": [[/<Link href=\{`\/plan\/(document|homepage)\$\{query\}`\}/, "다른 PR 이 고치는 중 — 누르면 틀의 onClickCapture(talkLinkAction)가 대화에서 그 일을 시작한다(scripts/rule-menu-send-on-talk.test.ts)"]],
};
const OLD_IN_STRING = /["'`](\/plan\/(?:studio|chat|document|homepage))(?=[?"'`$/]|\$\{)/;
/** 옛 주소를 만들어 주는 함수(lib/plan-builder/studio.ts)를 부르는 것도 같은 이동이다 — 글자만 보면 첫 화면 입력칸(newChatHref)이 빠져나갔다(2026-12-08 사이트 점검) */
const OLD_BY_CALL = /\b(?:newChatHref|newChatEntryHref|studioNewHref|studioHref|studioEntryHref)\(/;
const problems: string[] = [];
for (const file of SCREENS) {
  const lines = uncomment(read(file)).split("\n");
  lines.forEach((line, index) => {
    if (!OLD_IN_STRING.test(line) && !OLD_BY_CALL.test(line)) return;
    if ((EXCEPT[file] ?? []).some(([shape]) => shape.test(line))) return;
    problems.push(`${file}:${index + 1} ${line.trim().slice(0, 140)}`);
  });
}
assert.deepEqual(problems, [], `손님 화면이 옛 스튜디오 주소로 간다:\n${problems.join("\n")}`);
// 예외는 까닭이 있고, 쓰이지 않는 예외는 남기지 않는다
for (const [file, shapes] of Object.entries(EXCEPT)) {
  const source = uncomment(read(file));
  for (const [shape, why] of shapes) {
    assert.ok(why.length >= 8, `${file}: 예외 까닭이 너무 짧다`);
    assert.ok(source.split("\n").some((line) => shape.test(line)), `${file}: 쓰이지 않는 예외(${shape}) — 지운다`);
  }
}
// 자기 점검 — 이 검사가 정말 잡는지
assert.ok(OLD_IN_STRING.test(`router.push("/plan/chat?new=1")`));
assert.ok(OLD_IN_STRING.test("href={`/plan/studio?planId=${id}`}"));
assert.ok(OLD_IN_STRING.test(`href="/plan/homepage"`));
assert.ok(!OLD_IN_STRING.test(`fetch("/api/plan/chat")`), "API 주소는 화면 이동이 아니다");
assert.ok(!OLD_IN_STRING.test(`href="/plan/talk"`));
assert.ok(OLD_BY_CALL.test(`router.push(landing ? newChatHref(idea) : x)`));
assert.ok(OLD_BY_CALL.test(`href={newChatEntryHref(card.entry)}`));
assert.ok(!OLD_BY_CALL.test(`import { newChatHref } from "../lib/plan-builder/studio";`), "가져오기만 하는 줄은 이동이 아니다");

// 첫 화면 · 로그인의 [시작하기]는 대화 탭
assert.match(read("app/home-page.tsx"), /router\.push\(TALK_HOME\)/, "첫 화면 [시작하기] = 대화 탭");
assert.match(read("app/account/page.tsx"), /onStart=\{\(\) => router\.push\(TALK_HOME\)\}/, "로그인 화면 머리줄 [시작하기] = 대화 탭");

console.log("rule no studio links: passed");
