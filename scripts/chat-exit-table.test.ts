import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";

/*
 * 대화 밖 이동 표 — 2026-12-08 전수조사 '잡았어야 할 규칙 시험' 2(② 기기 화면 저절로 뜸 · ③ 다른 앱 저절로 열림이 표 없이 그냥 들어왔다).
 * 대화 화면(app/plan/talk · components/talk-* · components/agent-*)과 앱 껍데기 · 기기 브라우저 부품(mobile)에서 화면 밖으로 나가는 모든 자리
 * (createPortal 전체 화면 · window.open · _blank · location.* · router.push/replace · UIApplication.shared.open · startActivity)를 세어 이 표와 견준다.
 *   who "customer"  손님이 누른 단추 · 링크에서만 불린다
 *   who "app"       앱이 스스로 연다 — 이름 붙인 예외만(까닭 한 줄). 새 '앱 스스로' 줄은 표에 더하지 말고 손님이 고르게 고친다
 * 표에 없는 자리가 생기거나 수가 달라지면 빨강 — 새 자리는 누가 고르는지 정해 표에 적는다. 화면 아래 대화 안 카드는 이 표의 대상이 아니다(대화 안이라서).
 */
type Who = "customer" | "app";
type Row = { file: string; pattern: string; count: number; who: Who; why: string };

const PATTERNS: Record<string, RegExp> = {
  portal: /createPortal\(/g,
  "window.open": /window\.open\(/g,
  _blank: /"_blank"/g,
  location: /location\.(?:assign|replace)\(|location\.href\s*=/g,
  router: /router\.(?:push|replace)\(/g,
  "ios.open": /UIApplication\.shared\.open\(/g,
  "android.start": /startActivity\(/g,
};

export const CHAT_EXIT_TABLE: Row[] = [
  { file: "app/plan/talk/Talk.tsx", pattern: "location", count: 1, who: "app", why: "입장 제한(ENTRY_GATE) 초대 코드 화면 — 운영에 스위치 없음(안 탐) · 서버가 막은 답일 때만" },
  { file: "app/plan/talk/use-talk-extras.ts", pattern: "location", count: 1, who: "customer", why: "메뉴의 일 시작 — 손님이 고른 메뉴" },
  { file: "app/plan/talk/TalkLinkPreview.tsx", pattern: "_blank", count: 1, who: "customer", why: "링크 미리보기 카드를 누름(참고 앱도 바깥 브라우저)" },
  { file: "app/plan/talk/TalkCards.tsx", pattern: "router", count: 2, who: "customer", why: "계획서 카드 [결제] · [로그인]" },
  { file: "app/plan/talk/PushAskScreen.tsx", pattern: "portal", count: 1, who: "app", why: "일이 끝난 뒤 한 번 알림 묻기 전 화면(참고 앱 코드 틀 · 뜨는 때는 lib/push/ask-moment.ts 표 — 도는 중 · 키보드 중에는 안 뜸)" },
  { file: "app/plan/talk/TalkFrame.tsx", pattern: "router", count: 1, who: "customer", why: "아래 탭 · 서랍 누름" },
  { file: "app/plan/talk/search/TalkSearch.tsx", pattern: "router", count: 1, who: "customer", why: "검색 화면 닫기" },
  { file: "app/plan/talk/profile/schedule/[id]/ScheduleMore.tsx", pattern: "router", count: 2, who: "customer", why: "예약 메뉴 지우기 · 고치기" },
  { file: "app/plan/talk/profile/memory/[path]/MemoryEdit.tsx", pattern: "router", count: 1, who: "customer", why: "기억 고치기 저장 뒤" },
  { file: "components/talk-compare-all.tsx", pattern: "portal", count: 1, who: "customer", why: "비교 카드 [모두 보기]" },
  { file: "components/talk-compare-all.tsx", pattern: "_blank", count: 3, who: "customer", why: "비교 줄 누름(사진 있는 격자 · 사진 없는 글 목록 — 2026-12-09 점검 5차 G) · 업체 한 줄의 지점 링크 줄 누름(2026-12-11 점검 30차 10)" },
  { file: "components/talk-compare-card.tsx", pattern: "_blank", count: 2, who: "customer", why: "비교 줄 누름 · 업체 한 줄의 지점 링크 줄 누름(2026-12-11 점검 30차 10)" },
  { file: "components/agent-approval-card.tsx", pattern: "_blank", count: 1, who: "customer", why: "승인 카드의 원본 링크 누름" },
  { file: "app/plan/talk/TalkContact.tsx", pattern: "_blank", count: 1, who: "customer", why: "연락 방법 카드의 [인스타 열기] 누름(그 계정 대화 화면 — 전화 · 문자 · 메일 앱도 같은 여는 단추를 손님이 누를 때만)" },
  { file: "components/agent-device-screen.tsx", pattern: "portal", count: 1, who: "customer", why: "기기 화면 — 브라우저 카드 [열기] · [화면 보기] · 상태 한 줄 누름에서만(scripts/device-no-app-jump.test.ts 4)" },
  { file: "components/agent-handover-screen.tsx", pattern: "portal", count: 1, who: "customer", why: "넘겨받기 화면 — 브라우저 카드 [열기]" },
  { file: "mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift", pattern: "ios.open", count: 1, who: "customer", why: "손님 차례에 손님이 방금 누른 앱 주소만(customerChose)" },
  { file: "mobile/plugins/device-browser/android/src/main/java/com/oneulstart/devicebrowser/DeviceBrowserPlugin.java", pattern: "android.start", count: 1, who: "customer", why: "손님 차례에 손님이 방금 누른 앱 주소만(OtherAppRule.customerChose) · 스토어로 튀지 않음" },
  { file: "mobile/ios/App/App/OneulDevicePlugin.swift", pattern: "ios.open", count: 2, who: "customer", why: "알림 거절 뒤 [설정 열기] · 마이크 꺼짐 안내의 설정 열기" },
  { file: "mobile/android/app/src/main/java/com/oneulstart/app/device/OneulDevicePlugin.kt", pattern: "android.start", count: 3, who: "customer", why: "[설정 열기](알림 · 앱 설정) · 마이크 거절 뒤 설정" },
];
/** '앱 스스로' 예외 — 이름으로만. 늘리지 않는다 */
const APP_EXCEPTIONS = ["app/plan/talk/Talk.tsx:location", "app/plan/talk/PushAskScreen.tsx:portal"];

const ROOT = new URL("..", import.meta.url).pathname;
const DIRS = ["app/plan/talk", "mobile/plugins/device-browser/ios/Sources", "mobile/plugins/device-browser/android/src/main", "mobile/ios/App/App", "mobile/android/app/src/main/java"];
const COMPONENT_PREFIX = /^(talk-|agent-)/;
const SOURCE = /\.(tsx?|swift|java|kt)$/;
const strip = (text: string) => text.replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");

function walk(dir: string, out: string[]) {
  let names: string[] = [];
  try { names = readdirSync(ROOT + dir); } catch { return; }
  for (const name of names) {
    const path = `${dir}/${name}`;
    if (statSync(ROOT + path).isDirectory()) walk(path, out); else if (SOURCE.test(name)) out.push(path);
  }
}

const failures: string[] = [];
async function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const files: string[] = [];
  for (const dir of DIRS) walk(dir, files);
  for (const name of readdirSync(ROOT + "components")) if (COMPONENT_PREFIX.test(name) && SOURCE.test(name)) files.push(`components/${name}`);

  const found = new Map<string, number>();
  for (const file of files) {
    const text = strip(readFileSync(ROOT + file, "utf8"));
    for (const [id, pattern] of Object.entries(PATTERNS)) {
      const n = (text.match(pattern) ?? []).length;
      if (n) found.set(`${file}:${id}`, n);
    }
  }

  await rule("1) 대화 밖으로 나가는 자리는 모두 표에 있고 수가 같다(새 자리는 누가 고르는지 정해 표에)", () => {
    const table = new Map(CHAT_EXIT_TABLE.map((row) => [`${row.file}:${row.pattern}`, row.count]));
    for (const [key, n] of found) assert.equal(table.get(key), n, `표에 없거나 수가 다름: ${key} = ${n}`);
    for (const [key, n] of table) assert.equal(found.get(key) ?? 0, n, `표에는 있는데 코드에 없음: ${key}`);
  });

  await rule("2) '앱 스스로' 여는 자리는 이름 붙인 예외뿐 — 기기 화면 · 다른 앱 열기는 손님이 고른 것만", () => {
    const app = CHAT_EXIT_TABLE.filter((row) => row.who === "app").map((row) => `${row.file}:${row.pattern}`);
    assert.deepEqual(app, APP_EXCEPTIONS);
    for (const row of CHAT_EXIT_TABLE) assert.ok(row.why.length >= 6, `${row.file}: 까닭 한 줄`);
    for (const key of ["components/agent-device-screen.tsx:portal", "mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift:ios.open", "mobile/plugins/device-browser/android/src/main/java/com/oneulstart/devicebrowser/DeviceBrowserPlugin.java:android.start"]) {
      assert.equal(CHAT_EXIT_TABLE.find((row) => `${row.file}:${row.pattern}` === key)?.who, "customer", key);
    }
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
}

void main();
