import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 375px 폭 · 글자 200%(브라우저 · 기기 큰 글씨)에서 대화 · 로그인 화면은 잘리거나 넘치지 않고, 글자 크기는 한 방식(rem)으로 쓴다.
 * 2026-12-07 사이트 점검 A-61 · 62:
 *   ① 로그인 '회원가입'이 '회원가/입'으로 낱말 가운데서 끊겼다 · 카카오/구글 단추 글이 알약 밖으로 넘쳤다(높이 60 고정 · 글 한 줄 고정)
 *   ② 빈 입력창의 안내 글이 커지며 두 줄이 되어 여러 줄 칸으로 바뀌고 [+] 가 아래 줄로 밀렸다(한 줄 높이 48 을 숫자로 고정해 비교)
 *   ③ [+] 메뉴 · ☰ 서랍 글자는 그대로였다(px 고정) — 말풍선만 커졌다
 * 지키는 것: (1) 대화 화면 CSS 의 글자 크기 · 줄 높이는 rem — 높이가 고정된 칸 안의 글만 이름 붙인 예외(까닭 한 줄)
 *            (2) 로그인 링크 줄은 줄바꿈 · 낱말 안 끊기 · SNS 단추는 최소 높이 + 글 줄바꿈 (3) 입력창은 빈 칸이면 늘 한 줄, 한 줄 높이는 글자 크기를 따라 잰다
 * 화면으로 재는 쪽: scripts/ui-rules.d/talk-big-text.mjs(375 · 200%)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");
const PX_TEXT = /(?:font-size|line-height)\s*:[^;}]*\d(?:\.\d+)?px|(?:^|[;{\s])font\s*:[^;}]*\d(?:\.\d+)?px/;

// (1) 대화 화면 CSS — 예외는 규칙(선택자) 단위, 까닭과 함께
const FILES: Record<string, Record<string, string>> = {
  "app/plan/talk/talk.module.css": {
    ".react button": "공감 이모지 — 29×29 고정 원 안의 그림 글자(커지면 원 밖으로 넘친다)",
  },
  "app/plan/talk/frame.module.css": {
    ".pill b": "일하는 동안 알약 — 높이 고정 알약 안 한 줄(말줄임)",
    ".badge": "탭 아이콘 숫자 배지 — 18 높이 원 안",
    ".awayText > *": "자리 비움 알림 — 높이 고정 띠 안 한 줄(말줄임)",
    ".roomTitle": "통화 방 머리 — 높이 고정 머리줄 안 한 줄(말줄임)",
    ".roomSub": "통화 방 머리 아래 줄 — 높이 고정 머리줄 안 한 줄(말줄임)",
  },
  "app/plan/talk/talk-first.module.css": {},
};
const problems: string[] = [];
for (const [file, except] of Object.entries(FILES)) {
  const used = new Set<string>();
  for (const match of uncomment(read(file)).matchAll(/(^|\n)([^{}@\n][^{}]*)\{([^{}]*)\}/g)) {
    const selector = match[2].trim(), body = match[3];
    if (!PX_TEXT.test(body)) continue;
    if (except[selector]) { used.add(selector); continue; }
    problems.push(`${file} '${selector}': ${PX_TEXT.exec(body)?.[0]}`);
  }
  for (const [selector, why] of Object.entries(except)) {
    assert.ok(why.length >= 8, `${file} '${selector}': 예외 까닭이 너무 짧다`);
    assert.ok(used.has(selector), `${file} '${selector}': 쓰이지 않는 예외 — 지운다`);
  }
}
assert.deepEqual(problems, [], `대화 화면 글자 크기를 px 로 고정했다(rem 으로 — 큰 글씨를 따르지 않는다):\n${problems.join("\n")}`);
// 자기 점검
assert.ok(PX_TEXT.test("font-size: 15px;") && PX_TEXT.test("line-height: 20px") && PX_TEXT.test(" font: 500 14px/1 a"));
assert.ok(!PX_TEXT.test("font-size: .9375rem; line-height: 1.25rem;") && !PX_TEXT.test("height: 48px"));

// (2) 로그인
const auth = uncomment(read("components/account-auth-form.module.css"));
assert.match(auth, /\.root \.form \.links \{[^}]*flex-wrap: wrap;/, "링크 줄은 넘치면 다음 줄로");
assert.match(auth, /\.root \.form \.links > \* \{[^}]*word-break: keep-all;/, "링크 글은 낱말 가운데서 끊지 않는다");
const pill = /\.root \.form \.google,\n\.root \.form \.apple,\n\.root \.form \.kakao \{([^}]*)\}/.exec(auth)?.[1] ?? "";
assert.match(pill, /min-height: 60px;/, "SNS 단추는 최소 높이");
assert.doesNotMatch(pill, /(^|[ ;])height: /, "SNS 단추 높이 고정 금지");
assert.match(auth, /\.root \.form \.snsLabel \{[^}]*word-break: keep-all;/, "SNS 단추 글은 낱말 단위로 줄바꿈");
assert.doesNotMatch(/\.root \.form \.snsLabel \{([^}]*)\}/.exec(auth)?.[1] ?? "", /white-space: nowrap/, "SNS 단추 글 한 줄 고정 금지");
assert.doesNotMatch(/\.root \.form \.googlePlaceholder \{([^}]*)\}/.exec(auth)?.[1] ?? "", /position: absolute/, "구글 자리표시 글은 흐름 안(알약이 함께 늘어난다)");

// (3) 입력창
const talk = read("app/plan/talk/Talk.tsx");
assert.match(talk, /const next = draft !== "" && \(draft\.includes\("\\n"\) \|\| node\.scrollHeight > oneLine \+ 1\);/, "빈 입력창은 늘 한 줄 · 한 줄 높이는 잰 값");
assert.match(talk, /const oneLine = Math\.max\(ONE_LINE, lineHeight \+ /, "한 줄 높이는 글자 크기(줄 높이)를 따라 잰다");
assert.match(uncomment(read("app/plan/talk/talk.module.css")), /\.composer textarea::placeholder \{[^}]*text-overflow: ellipsis; white-space: nowrap;/, "안내 글은 한 줄 말줄임");

console.log("rule talk text scales: passed");
