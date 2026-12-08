import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 카드 한 번 누름 = 한 동작 — 2026-12-08 전수조사 ⑩: 대화의 연결 카드 [연결하기]는 연결 상세 화면으로 갔고, 거기서 [연결하기]를 한 번 더 눌러야 로그인이 열렸다
 * (같은 이름의 단추를 두 번 · 화면 이동 한 번). 참고 앱 실측(행동 표 119줄): 카드의 [연결하기] 하나.
 *   1) 대화 안에서 바로   연결할 수 있는 서비스(우리 표에 있고 · 이 계정이 연결을 시작할 수 있고 · 아직 안 됨)면 카드의 [연결하기]가 그 자리에서 연결 일을 시작한다
 *                        (연결 상세 화면과 같은 useConnectRun 길 — 로그인 화면이 대화 위에 뜬다). 상세 화면으로 가지 않는다
 *   2) 한 장 · 목록 모두   한 장 카드와 목록 카드의 줄마다 같은 규칙(같은 함수)
 *   3) 그 밖은 예전 길     모르는 서비스 · 연결 못 하는 계정 · 이미 연결됨 · 목록을 아직 못 읽음 → 링크 그대로(돌아올 표시가 붙은 연결 화면 — scripts/rule-card-screen-returns-to-talk.test.ts)
 *   4) 누를 것은 하나      한 장 카드의 누를 것은 [연결하기] 하나 그대로(잰 값 — scripts/talk-connect-card.test.ts 2) · 시작하면 그 단추 대신 연결 일 카드
 * 실제 AI · 서버 0(코드 모양 시험).
 */
const failures: string[] = [];
async function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");

async function main() {
  const view = code("components/talk-rest-cards.tsx");
  const single = view.slice(view.indexOf("function ConnectOne"), view.indexOf("function Connections"));
  const list = view.slice(view.indexOf("function ConnectList"), view.indexOf("const ICONS"));

  await rule("1) 연결할 수 있는 서비스면 카드의 [연결하기]가 대화 안에서 바로 연결 일을 시작한다(상세 화면을 거치지 않음)", () => {
    assert.match(view, /import \{ useConnectRun, useConnections \} from "\.\/agent-connect";/);
    assert.match(view, /function useConnectHere\(\)/, "카드가 쓰는 한 길");
    const here = view.slice(view.indexOf("function useConnectHere()"), view.indexOf("function ConnectOne"));
    assert.match(here, /const \{ list, reload \} = useConnections\(\);/);
    // 2026-12-08 대화 안 연결은 팝업 없이 대화 안 카드(scripts/login-card-in-chat.test.ts 7)
    assert.match(here, /const run = useConnectRun\(\(\) => void reload\(\), \{ inline: true \}\);/);
    assert.match(here, /list\?\.canConnect === true && Boolean\(row\) && !row!\.connected/, "연결할 수 있는 칸: 우리 표에 있음 · 계정이 시작할 수 있음 · 아직 안 됨");
    assert.match(here, /event\.preventDefault\(\); void run\.start\(\{ connectionId: id, name \}\);/, "누르면 그 자리에서 시작");
    assert.match(here, /else markTalkLeave\(href\);/, "그 밖은 예전처럼 화면을 떠나는 표시");
  });

  await rule("2) 한 장 카드와 목록 카드의 줄이 같은 함수로", () => {
    assert.match(single, /const here = useConnectHere\(\);/);
    assert.match(single, /onClick=\{here\.tap\(id, name, href\)\}/);
    assert.match(list, /const here = useConnectHere\(\);/);
    assert.match(list, /onClick=\{here\.tap\(card\.ids\?\.\[at\] \|\| undefined, app, cardHref\(card, card\.ids\?\.\[at\] \|\| undefined, app\)\)\}/);
    assert.ok(!/onClick=\{leave\(/.test(view), "옛 '그냥 떠남' 누름이 남지 않는다");
  });

  await rule("3) 그 밖은 예전 길 — 링크(돌아올 표시가 붙은 주소)는 그대로", () => {
    assert.match(single, /<Link href=\{href\}/);
    assert.match(single, /const href = cardHref\(card, id, name\);/);
    assert.match(list, /<Link href=\{cardHref\(card, card\.ids\?\.\[at\] \|\| undefined, app\)\}/);
  });

  await rule("4) 누를 것은 하나 · 시작하면 그 단추 대신 연결 일 카드 · 실패는 까닭 한 줄", () => {
    assert.equal((single.match(/<(?:button|Link)\b/g) ?? []).length, 1);
    assert.match(single, /\{here\.run\.card \?\? <Link /, "시작하면 단추 대신 연결 일 카드");
    assert.match(single, /\{here\.run\.error && <p [^>]*role="alert"/);
    assert.match(list, /\{here\.run\.card\}/);
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
}

void main();
