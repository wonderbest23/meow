import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEVICE_ACCOUNT_KEY, DEVICE_DATA, claimDeviceAccount, clearCustomerDeviceData, deviceDataEntry } from "../lib/plan-builder/device-data";
import { PEOPLE_KEY, addPerson, readPeople } from "../lib/people/store";

/*
 * 규칙: 기기에 저장하는 손님 자료는 모두 (가) 계정이 바뀌면 지워지는 열쇠이거나 (나) 로그아웃 때 지우는 목록에 있다.
 *   테마 같은 기기 설정은 이름 붙인 허용 표(device — 까닭 한 줄씩). 표는 lib/plan-builder/device-data.ts 한 곳.
 * 까닭(2026-12-07 사이트 점검 B-43): 같은 휴대폰에서 다른 계정으로 바꾸자 앞 계정의 직원 · 당부 · 공개 범위와 사업 구경 응원 · 모의 참여가 그대로 보였다.
 *   사람 목록 열쇠가 계정 구분 없이 하나였고 로그아웃 때 지우는 목록에도 없었다.
 *   1) 저장소 전체(app · components · lib)에서 저장 열쇠를 모아 — 모든 열쇠가 표에 있다(account · logout · device). 표에 없는 새 열쇠면 실패
 *   2) 저장 칸에 글자 그대로 쓰는 열쇠도 우리 이름 앞머리를 쓴다(1 이 놓치지 않게)
 *   3) 표의 열쇠는 모두 코드에 있다(죽은 줄 없음) · 겹치지 않는다 · 까닭이 비지 않는다
 *   4) 로그아웃(clearCustomerDeviceData): account · logout 열쇠는 local · session 모두에서 지우고 device 는 남긴다 · IndexedDB 칸도 지운다
 *      plan-store.ts clearLocalState 가 이것을 부른다
 *   5) 계정이 바뀌면(claimDeviceAccount): 표의 계정과 다르거나 표가 없으면 account 열쇠를 지운다 — 같은 계정이면 그대로
 *   6) 사람 목록 그대로: A 계정이 더한 직원이 B 계정으로 들어오면 보이지 않는다
 *   7) account 자료를 읽는 화면은 모두 그 서버 화면이 DeviceAccountClaim 을 먼저 그린다(새로 읽는 화면이 생기면 실패)
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/* 살펴보지 않는 곳 — 이름 붙여 하나씩 */
const SKIP: Record<string, string> = {
  "app/dev/": "개발용 확인 화면(합성 미리보기 전용, 운영에서는 문이 닫힌다) — 손님 자료를 두지 않는다",
  "lib/artifacts/author.ts": "미니앱을 만드는 AI 에게 주는 글 — 미니앱 안 저장 칸은 두 겹 sandbox 안의 가짜 저장 칸(lib/artifacts/miniapp.ts)",
  "lib/artifacts/miniapp.ts": "미니앱 sandbox 안에 넣는 가짜 저장 칸 — 우리 화면의 저장 칸이 아니다",
};
/* 저장 칸을 만지는 파일 속, 우리 이름 앞머리를 썼지만 저장 열쇠가 아닌 글 — 까닭 한 줄씩 */
const NOT_KEYS: Record<string, string> = {
  "oneul-phone": "휴대폰 틀 창 이름(window.name)",
  "oneul-push": "알림 서비스 워커의 Cache Storage 이름 — local · session 저장 칸이 아니다(기기 알림 등록)",
  "oneul-theme-change": "테마가 바뀌었다는 화면 안 알림 이름",
  "oneulArtifact": "미니앱 틀과 주고받는 메시지 이름표",
  "oneulstart.com": "우리 사이트 주소",
  "oneulstart:homepage-status-changed": "홈페이지 상태가 바뀌었다는 화면 안 알림 이름",
};
const KEYISH = /["'`]((?:oneul|oneulstart|venture|plan-builder|coach-input|answer-suggestions|business-intake)[A-Za-z0-9_.:/-]*)(?=["'`$])/g;
const OURS = /^(?:oneul|oneulstart|venture|plan-builder|coach-input|answer-suggestions|business-intake)[A-Za-z0-9_.:/-]*$/;
const TOUCH = /\b(getItem|setItem|removeItem)\s*\(|\bindexedDB\b|\b(localStorage|sessionStorage)\b/;

function sources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(root, dir))) {
      const path = `${dir}/${name}`;
      if (statSync(join(root, path)).isDirectory()) { if (name !== "node_modules") walk(path); }
      else if (/\.(ts|tsx|mjs|js)$/.test(name) && !/\.test\./.test(name)) out.push(path);
    }
  };
  for (const dir of ["app", "components", "lib"]) walk(dir);
  return out.filter((path) => !Object.keys(SKIP).some((skip) => path === skip || (skip.endsWith("/") && path.startsWith(skip))));
}

const files = sources();
/** 저장 칸을 만지는 파일 속 열쇠 같은 글 + 어디서든 '…KEY = "…"' 꼴로 둔 열쇠 */
const found = new Map<string, Set<string>>();
for (const path of files) {
  const source = strip(read(path));
  const add = (key: string) => { if (!found.has(key)) found.set(key, new Set()); found.get(key)!.add(path); };
  if (TOUCH.test(source)) for (const match of source.matchAll(KEYISH)) add(match[1]);
  for (const match of source.matchAll(/\b[A-Z][A-Z0-9_]*(?:KEY|_HOME|_STORE)\s*=\s*["'`]([^"'`$]+)/g)) { if (OURS.test(match[1])) add(match[1]); }
}

rule("1) 저장소 전체의 저장 열쇠가 모두 표에 있다(account · logout · device) — 표에 없는 새 열쇠는 실패", () => {
  assert.ok(found.size > 60, `모은 열쇠가 너무 적어요(${found.size}) — 찾는 길이 망가졌어요`);
  const missing = [...found].filter(([key]) => !deviceDataEntry(key) && !(key in NOT_KEYS)).map(([key, where]) => `${key} (${[...where].join(", ")})`);
  assert.deepEqual(missing, [], `표(lib/plan-builder/device-data.ts)에 없는 열쇠: ${missing.join(" · ")}`);
});

rule("2) 저장 칸에 글자 그대로 쓰는 열쇠도 우리 이름 앞머리 — 1 이 놓치지 않는다", () => {
  const bad: string[] = [];
  for (const path of files) {
    const source = strip(read(path));
    for (const match of source.matchAll(/\b(?:localStorage|sessionStorage|storage|store|session|local)\??\.(?:getItem|setItem|removeItem)\(\s*["'`]([^"'`$]*)/g)) if (match[1] && !OURS.test(match[1])) bad.push(`${path}: ${match[1]}`); // '${열쇠}:꼬리' 는 앞 열쇠(표에 있는 것)에 붙인 사본
    for (const match of source.matchAll(/indexedDB\.open\(\s*["'`]([^"'`]*)/g)) if (!deviceDataEntry(match[1])) bad.push(`${path}: IndexedDB ${match[1]}`);
  }
  assert.deepEqual(bad, [], bad.join(" · "));
});

rule("3) 표의 열쇠는 모두 코드에 있다 · 겹치지 않는다 · 종류와 까닭이 있다", () => {
  const all = files.map((path) => strip(read(path))).join("\n");
  const keys = DEVICE_DATA.map((entry) => entry.key);
  assert.equal(new Set(keys).size, keys.length, "같은 열쇠가 두 번");
  for (const entry of DEVICE_DATA) {
    assert.ok(["account", "logout", "device"].includes(entry.kind), entry.key);
    assert.ok(entry.what.trim().length >= 4, `${entry.key}: 무엇인지 · 까닭이 비었어요`);
    if (entry.key === DEVICE_ACCOUNT_KEY) continue;
    assert.ok(all.includes(entry.key) || (entry.key.endsWith(":") && all.includes(entry.key.slice(0, -1))), `${entry.key}: 코드에 없는 줄(지운 열쇠면 표에서도 지운다)`);
  }
  assert.equal(deviceDataEntry(PEOPLE_KEY)?.kind, "account", "사람 목록은 계정이 바뀌면 지운다");
  assert.equal(deviceDataEntry("oneul_showcase_v1")?.kind, "account", "사업 구경 응원 · 모의 참여도");
  assert.equal(deviceDataEntry("oneulstart.talk.p_123")?.kind, "logout", "대화 저장본은 로그아웃 때");
  assert.equal(deviceDataEntry("oneul-theme")?.kind, "device", "테마는 기기 설정");
});

/** 이 기기 저장 칸 흉내(key · length 까지) */
function memory() {
  const map = new Map<string, string>();
  return {
    map,
    get length() { return map.size; },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, String(value)); },
    removeItem: (key: string) => { map.delete(key); },
  };
}
const sample = (key: string) => (/[:.\-]$/.test(key) ? `${key}p_1` : key);

rule("4) 로그아웃: account · logout 열쇠는 local · session 모두 지우고 device 는 남긴다 · IndexedDB 칸도 · clearLocalState 가 부른다", () => {
  const local = memory(), session = memory(), deleted: string[] = [];
  for (const entry of DEVICE_DATA) if (!entry.idb) { local.setItem(sample(entry.key), "x"); session.setItem(sample(entry.key), "x"); }
  local.setItem("someone-else", "x");
  clearCustomerDeviceData({ local, session }, { deleteDatabase: (name: string) => { deleted.push(name); return {} as IDBOpenDBRequest; } });
  for (const entry of DEVICE_DATA) if (!entry.idb) for (const [name, store] of [["local", local], ["session", session]] as const) {
    assert.equal(store.map.has(sample(entry.key)), entry.kind === "device", `${name} ${sample(entry.key)} (${entry.kind})`);
  }
  assert.ok(local.map.has("someone-else"), "남의 열쇠(표에 없는 것)는 건드리지 않는다");
  assert.deepEqual(deleted, DEVICE_DATA.filter((entry) => entry.idb && entry.kind !== "device").map((entry) => entry.key));
  const store = strip(read("lib/plan-builder/plan-store.ts"));
  const body = store.slice(store.indexOf("export function clearLocalState"), store.indexOf("function clearConversationDrafts"));
  assert.match(body, /clearCustomerDeviceData\(\);/, "로그아웃 때 지우는 곳(clearLocalState)이 표 전체를 지운다");
});

rule("5) 계정이 바뀌면 account 열쇠를 지운다 — 같은 계정이면 그대로 · 표가 없으면(누구 것인지 모름) 지운다", () => {
  const local = memory(), session = memory();
  local.setItem(PEOPLE_KEY, "[]"); local.setItem("oneul_showcase_v1", "{}"); local.setItem("oneulstart.talk.p_1", "[]"); local.setItem("oneul-theme", "dark");
  assert.equal(claimDeviceAccount("A", { local, session }), true, "표가 없으면 지운다");
  assert.ok(!local.map.has(PEOPLE_KEY) && !local.map.has("oneul_showcase_v1"));
  assert.ok(local.map.has("oneulstart.talk.p_1") && local.map.has("oneul-theme"), "account 가 아닌 것은 남는다(로그아웃 · 저장본 확인이 지운다)");
  local.setItem(PEOPLE_KEY, "[1]");
  assert.equal(claimDeviceAccount("A", { local, session }), false, "같은 계정");
  assert.equal(local.getItem(PEOPLE_KEY), "[1]");
  assert.equal(claimDeviceAccount("B", { local, session }), true, "다른 계정");
  assert.equal(local.getItem(PEOPLE_KEY), null);
  assert.equal(local.getItem(DEVICE_ACCOUNT_KEY), "B");
  assert.equal(claimDeviceAccount("", { local, session }), false, "계정 값이 비면 아무것도 하지 않는다");
});

rule("6) 사람 목록: A 계정이 더한 직원 · 당부가 B 계정으로 들어오면 보이지 않는다", () => {
  const local = memory(), session = memory();
  claimDeviceAccount("A", { local, session });
  assert.ok(addPerson(local, { name: "이수진", group: "staff" }));
  assert.equal(readPeople(local).length, 1);
  claimDeviceAccount("B", { local, session });
  assert.deepEqual(readPeople(local), [], "B 에게 A 의 직원이 보인다");
});

rule("7) account 자료를 읽는 화면은 모두 그 서버 화면이 DeviceAccountClaim 을 먼저 그린다", () => {
  const PAGES: Record<string, string> = {
    "app/plan/people/People.tsx": "app/plan/people/page.tsx",
    "app/plan/people/[id]/PersonProfile.tsx": "app/plan/people/[id]/page.tsx",
    "app/plan/people/[id]/level/PersonLevel.tsx": "app/plan/people/[id]/level/page.tsx",
    "app/plan/people/work-map/WorkMap.tsx": "app/plan/people/work-map/page.tsx",
    "app/plan/explore/ShowcaseSection.tsx": "app/plan/explore/page.tsx",
    "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx": "app/plan/explore/showcase/[id]/page.tsx",
  };
  /* 이름 붙인 예외 — 까닭 */
  const OTHER: Record<string, string> = {
    "lib/talk/explore-start.ts": "대화 화면이 주소의 사람 번호로 이름만 찾는다(프로필 [AI에게 부탁하기] 가 만든 주소) — 계정이 바뀌면 대화 화면의 저장본 확인(hydrateFromServer → clearLocalState)이 사람 목록까지 지운다",
  };
  const readers = files.filter((path) => !["lib/people/store.ts", "lib/explore/showcase-store.ts", "lib/staff-map/device-store.ts"].includes(path) && /\b(readPeople|findPerson|browserShowcaseStorage|readWorkMap|saveWorkMap)\b/.test(strip(read(path))));
  const unknown = readers.filter((path) => !(path in PAGES) && !(path in OTHER));
  assert.deepEqual(unknown, [], "새로 이 기기 계정 자료를 읽는 화면 — 서버 화면에 DeviceAccountClaim 을 두고 이 표에 더한다");
  for (const [screen, page] of Object.entries(PAGES)) {
    const source = strip(read(page)), name = screen.split("/").at(-1)!.replace(/\.tsx$/, "");
    const claim = source.indexOf("<DeviceAccountClaim account={planOwnerKey(gate.identity.ownerHash)} />");
    assert.ok(claim > 0, `${page}: DeviceAccountClaim 이 없어요`);
    const component = name === "ShowcaseSection" ? "<Explore " : name === "WorkMap" ? "<WorkMapScreen " : `<${name} `;
    assert.ok(source.indexOf(component) > claim, `${page}: ${component} 보다 DeviceAccountClaim 이 먼저`);
  }
  const claimSource = strip(read("components/device-account-claim.tsx"));
  assert.match(claimSource, /useLayoutEffect\(\(\) => \{ claimDeviceAccount\(account\); \}, \[account\]\)/, "화면들의 useEffect 보다 먼저 도는 useLayoutEffect 로");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\ndevice-data-owner: all rules passed");
