import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { SUPPORT_CHATBOT_ON, supportChatHidden } from "../components/support-chat-visibility";

/*
 * 챗봇(떠 있는 '고객센터' 단추 + AI 상담 창)은 화면에서 뺀다 — 2026-12-06 사장님: "챗봇 섹션 없애, 나중에 고객센터 쪽으로 다시 되살릴 거야".
 * 코드는 남기고 한 곳(components/support-chat-visibility.ts SUPPORT_CHATBOT_ON)에서만 끈다. 꺼져 있는 동안의 규칙:
 * 1) 어느 화면에서도 단추 · 창이 뜨지 않는다 — app/ 아래 모든 화면 주소를 폴더에서 읽어 하나도 빠짐없이 본다(화면이 늘면 시험도 늘어난다)
 * 2) 숨긴 화면에서는 안 읽은 답 숫자도 묻지 않고(서버 호출 없음), 상담 창 코드도 미리 받지 않는다
 * 3) 고객센터로 가는 길은 살아 있다 — 프로필 메뉴 '고객센터'는 양식 화면(/account/support)으로 간다
 * 4) 없는 단추를 가리키는 설정 줄(상담 단추 새 답변 숫자)은 보이지 않는다
 * 5) 되살릴 수 있다 — 단추 · 창 · 서버 길 파일이 그대로 있고, 켜면 예전 숨김 규칙으로 돌아간다
 */
const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

/* app/ 아래 page.tsx 가 있는 폴더 = 화면 주소. (묶음) 폴더는 주소에서 빠지고 [값] 자리는 보기 값으로 채운다 */
function pages(dir: string, route: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "api" || name.startsWith("_")) continue;
      const part = name.startsWith("(") ? "" : `/${name.replace(/^\[+\.{0,3}(.+?)\]+$/, "sample-$1")}`;
      pages(full, route + part, out);
    } else if (name === "page.tsx") out.push(route || "/");
  }
}
const routes: string[] = [];
pages(join(root, "app"), "", routes);
assert.ok(routes.length > 30, `화면 주소를 폴더에서 읽는다(${routes.length}개)`);
assert.ok(routes.includes("/") && routes.includes("/plan/talk") && routes.includes("/account/support"), "첫 화면 · 대화 · 고객센터 화면이 목록에 있다");

// 0) 지금은 꺼져 있다
assert.equal(SUPPORT_CHATBOT_ON, false, "챗봇은 꺼져 있다 — 되살릴 때 이 시험의 1~4를 '켜져 있을 때' 규칙으로 바꾼다");

// 1) 모든 화면에서 숨김 — 공개 홈페이지 여부와 상관없이
for (const route of routes) for (const onPublicSite of [false, true]) {
  assert.equal(supportChatHidden(route, onPublicSite), true, `${route} 에서 챗봇 단추가 뜨지 않는다`);
}

// 2) 단추와 창이 같은 숨김 규칙을 쓰고, 숨긴 동안에는 묻지도 받지도 그리지도 않는다
const launcher = read("components/support-chat-launcher.tsx");
const widget = read("components/support-chat-widget.tsx");
assert.match(launcher, /const hidden = supportChatHidden\(pathname, onPublicSite\);/, "단추는 숨김 규칙 한 곳을 읽는다");
assert.match(widget, /supportChatHidden\(pathname, onPublicSite\)/, "상담 창도 같은 숨김 규칙을 읽는다");
const guards = launcher.match(/if \(hidden \|\| mounted\) return;/g) ?? [];
assert.equal(guards.length, 2, "숨긴 화면에서는 안 읽은 답 숫자를 묻지 않고 상담 창 코드도 미리 받지 않는다");
assert.match(launcher, /if \(hidden\) return null;/, "숨긴 화면에서는 단추를 그리지 않는다");
const peekAt = launcher.indexOf('fetch("/api/support/chat?peek=1"');
assert.ok(peekAt > launcher.indexOf("if (hidden || mounted) return;"), "숫자를 묻는 호출은 숨김 확인 뒤에 있다");
assert.equal((launcher.match(/setMounted\(true\)/g) ?? []).length > 0, true, "상담 창은 단추를 눌러야 붙는다");

// 3) 고객센터로 가는 길 — 단추가 없으면 양식 화면으로
const menu = read("app/plan/ProfileMenu.tsx");
assert.match(menu, /if \(anchor === "sheet" && openSupportChat\(\)\) \{[^}]*\}\s*go\("\/account\/support"\)\(event\);/, "프로필 메뉴 '고객센터'는 챗봇 단추가 없으면 양식 화면으로 간다");
const opener = read("lib/client/open-support-chat.ts");
assert.match(opener, /if \(!launcher\) return false;|return false/, "단추가 없으면 못 열었다고 알린다(부른 쪽이 양식 화면으로)");
assert.ok(routes.includes("/account/support"), "양식 고객센터 화면이 있다");

// 4) 없는 단추를 가리키는 설정 줄은 보이지 않는다
const prefs = read("app/plan/settings/preferences/Preferences.tsx");
assert.match(prefs, /\{SUPPORT_CHATBOT_ON && <SettingsRow inline title="상담 단추 새 답변 숫자"/, "상담 단추 설정 줄은 챗봇이 켜져 있을 때만 보인다");
assert.doesNotMatch(prefs, /description="상담 단추와 손님 문의 알림이에요\."/, "알림 칸 설명이 없는 상담 단추를 말하지 않는다");

// 5) 되살릴 수 있다 — 파일은 그대로, 켜면 예전 규칙
for (const file of ["components/support-chat-launcher.tsx", "components/support-chat-widget.tsx", "app/api/consult/route.ts", "app/api/support/chat/route.ts"]) {
  assert.ok(statSync(join(root, file)).isFile(), `${file} 를 지우지 않는다(나중에 고객센터 쪽으로 되살린다)`);
}
assert.match(read("app/layout.tsx"), /<SupportChatLauncher \/>/, "단추를 붙이는 자리는 그대로 둔다(켜면 바로 돌아온다)");
const visibility = read("components/support-chat-visibility.ts");
assert.match(visibility, /if \(!SUPPORT_CHATBOT_ON\) return true;/, "끄는 곳은 숨김 규칙 맨 앞 한 줄이다");
assert.match(visibility, /pathname === "\/plan\/pay"/, "켰을 때 쓰던 화면별 숨김 규칙은 남아 있다");

console.log(`support-chatbot-off: 화면 ${routes.length}개 모두 숨김 · 고객센터는 양식 화면으로`);
