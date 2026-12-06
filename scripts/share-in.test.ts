import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

/*
 * 다른 앱에서 공유 받기 — 규칙 시험(실제 AI · 기기 · 서버 0). 표: lib/talk/share-in.ts SHARE_IN_TABLE
 *   1) 표 모양 · 빈 칸 없음   종류 × 크기 × 개수 × 상태의 모든 칸에 답이 있고(위에서부터 처음 맞는 줄), 죽은 줄이 없고, 까닭 줄은 정해 둔 문장만.
 *                            손으로 적은 칸 목록이 없다 — 축의 값 · 줄을 더하면 이 시험이 그만큼 저절로 늘어난다
 *   2) 칸마다 실제 길          칸마다 받은 것을 만들어 실제 길(planSharedIn → 기존 첨부 길 readPicked)을 돌리고, 결과가 표의 답과 같은지 본다.
 *                            로그인 전 칸은 한 시간 안에 꺼내면 로그인한 칸과 같은 답(잃지 않음), 지난 칸은 아무것도 보이지 않고 버림
 *   3) 보내지 않는다          받은 것은 입력칸 · 첨부 줄까지만 — 공유 받는 길에는 보내기가 없다. 지금 입력칸 글은 지우지 않고 뒤에 잇는다
 *   4) 로그인 전에는 꺼내지 않는다  꺼내는 곳은 대화 화면 하나(로그인 뒤에만 그려짐). 기기는 꺼내기 전까지 두고, 꺼내면 지우고, 한 시간 지난 것은 지운다
 *   5) 안드로이드             공유 시트에 나온다(SEND · SEND_MULTIPLE · 모든 형식) · 받으면 기기에 두고 대화 화면으로 · 숫자는 표(SHARE_IN)와 같다 · 다른 곳으로 보내지 않는다
 *   6) 아이폰                공유 확장 뼈대(타깃 · 앱 묶음 폴더 · 받는 형식 20개 상한) · 숫자는 표와 같다 · 앱이 앞으로 오면 대화 화면이 꺼낸다
 *   7) 앱 부품 다리            웹이 부르는 takeShared · shareIn 신호가 두 기기에 다 있다(옛 앱은 부품이 없어 아무 일 없음)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => { assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), `${path} 이 없어요`); return readFileSync(new URL(`../${path}`, import.meta.url), "utf8"); };
/** 주석을 뺀 소스 — 설명 글이 아니라 코드를 본다(스위프트 · 코틀린 · 타입스크립트 같은 꼴) */
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
const DROID = "mobile/android/app/src/main";
const KT = `${DROID}/java/com/oneulstart/app`;
const IOS = "mobile/ios/App";

/* 테스트 자리의 FileReader — 기존 첨부 길(readPicked)이 브라우저 FileReader 로 읽는다. Node 에는 없어서 같은 일을 하는 작은 것을 둔다(제품 코드는 그대로) */
class TestFileReader {
  result: string | null = null; error: unknown = null;
  onload: (() => void) | null = null; onerror: (() => void) | null = null;
  readAsDataURL(blob: Blob) { void blob.arrayBuffer().then((buffer) => { this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString("base64")}`; this.onload?.(); }, (error) => { this.error = error; this.onerror?.(); }); }
}
(globalThis as unknown as { FileReader: unknown }).FileReader = TestFileReader;

const NOW = Date.UTC(2026, 11, 6, 3, 0, 0);
const MB = 1024 * 1024;
const b64 = (bytes: number) => Buffer.alloc(bytes, 7).toString("base64");

async function main() {
await rule("1) 표 모양 · 빈 칸 없음 — 모든 칸에 답 · 죽은 줄 없음 · 까닭 줄은 정해 둔 문장만(칸은 축에서 저절로)", async () => {
  const share = await import("../lib/talk/share-in");
  const { ATTACH_REFUSED } = await import("../lib/talk/attach");
  const lines = new Set<string>([...Object.values(share.SHARE_IN_LINES), ...Object.values(ATTACH_REFUSED)]);
  const cells = share.allShareCells();
  const expected = Object.values(share.SHARE_IN_AXES).reduce((product, values) => product * values.length, 1);
  assert.equal(cells.length, expected, "칸 수 = 축 값 수의 곱");
  const used = new Set<string>();
  for (const cell of cells) {
    const row = share.shareInRow(cell);
    assert.ok(row, `답 없는 칸: ${JSON.stringify(cell)}`);
    used.add(row.id);
  }
  for (const row of share.SHARE_IN_TABLE) {
    assert.ok(used.has(row.id), `죽은 줄(답이 되는 칸이 없음): ${row.id}`);
    for (const [key, values] of Object.entries(row.when)) {
      const axis = (share.SHARE_IN_AXES as Record<string, readonly string[]>)[key];
      assert.ok(axis, `${row.id}: 축에 없는 조건 ${key}`);
      for (const value of values as readonly string[]) assert.ok(axis.includes(value), `${row.id}: ${key} 에 없는 값 ${value}`);
    }
    if (row.line !== null) assert.ok(lines.has(row.line), `${row.id}: 정해 둔 문장이 아닌 까닭 줄`);
    assert.equal(row.line === null, ["draft", "tray", "hold", "drop"].includes(row.take), `${row.id}: 줄이는 · 받지 않는 답에만 까닭 줄`);
  }
  assert.equal(new Set(share.SHARE_IN_TABLE.map((row) => row.id)).size, share.SHARE_IN_TABLE.length, "줄 이름은 하나뿐");
});

type Cell = import("../lib/talk/share-in").ShareCell;
/** 칸 하나의 받은 것 + 입력칸 · 첨부 줄 — 크기 · 개수 축을 그대로 만든다 */
function build(cell: Cell): { got: import("../lib/talk/share-in").SharedIn; draft: string; trayBytes: number[] } {
  const n = cell.count === "one" ? 1 : cell.count === "many" ? 3 : 21;
  const sent = Math.min(n, 20), more = n - sent;
  if (cell.kind === "text" || cell.kind === "link") {
    const piece = (index: number) => (cell.kind === "link" ? (index ? `https://example.com/page/${index}` : "가게 소개 쪽") : `받은 글 ${index}`);
    const texts = Array.from({ length: n }, (_, index) => piece(index));
    if (cell.size === "over-one") texts[0] = "가".repeat(2100);
    return { got: { at: NOW, texts, files: [], more: 0 }, draft: cell.size === "over-total" ? "나".repeat(1997) : "", trayBytes: [] };
  }
  const file = (index: number) => {
    if (cell.kind === "image") return { name: `photo-${index}.jpg`, mediaType: "image/jpeg", size: 300 * 1024, data: b64(300 * 1024) };
    if (cell.kind === "file") return { name: `doc-${index}.pdf`, mediaType: "application/pdf", size: 200 * 1024, data: b64(200 * 1024) };
    return { name: `clip-${index}.mp4`, mediaType: "video/mp4", size: 400 * 1024, data: b64(400 * 1024) };
  };
  const files: import("../lib/talk/share-in").SharedFileIn[] = Array.from({ length: sent }, (_, index) => file(index));
  if (cell.size === "over-one") files[0] = cell.kind === "image" ? { name: "big.jpg", mediaType: "image/jpeg", size: 21 * MB } : cell.kind === "file" ? { name: "big.pdf", mediaType: "application/pdf", size: 6 * MB } : { name: "big.mp4", mediaType: "video/mp4", size: 60 * MB };
  // 모두 6MB 넘김: 하나만 받은 칸은 첨부 줄에 이미 5.9MB(그 하나가 넘친다), 여럿은 5.5MB(앞 몇 개만 들어가고 나머지가 넘친다)
  const trayBytes = cell.size === "over-total" ? [Math.round((cell.count === "one" ? 5.9 : 5.5) * MB)] : [];
  return { got: { at: NOW, texts: [], files, more }, draft: "", trayBytes };
}
const trayOf = (bytes: number[]) => bytes.map((size, index) => ({ id: `t${index}`, kind: "file" as const, name: `have-${index}.pdf`, mediaType: "application/pdf", data: "AAAA", size }));

/** 실제 길을 돈 결과를 표의 답 이름으로 */
async function actual(cell: Cell): Promise<{ take: string; lines: string[]; draft: string | null; attached: number }> {
  const { planSharedIn, SHARE_IN } = await import("../lib/talk/share-in");
  const { readPicked } = await import("../app/plan/talk/talk-attach");
  const { got, draft, trayBytes } = build(cell);
  const signedIn = cell.state === "attach-open" || cell.state === "attach-closed";
  const at = cell.state === "expired" ? NOW - SHARE_IN.holdMs - 1 : cell.state === "signed-out" ? NOW - SHARE_IN.holdMs + 1000 : NOW;
  const plan = planSharedIn({ ...got, at }, { now: NOW, attachOpen: cell.state === "attach-open", draft, tray: trayBytes.length });
  if (plan.dropped) return { take: "drop", lines: plan.lines, draft: plan.draft, attached: 0 };
  const picked = plan.files.length ? await readPicked(plan.files, trayOf(trayBytes)) : { items: [], refused: null };
  const lines = [...plan.lines, ...(picked.refused ? [picked.refused] : [])];
  const shared = got.files.length + got.more;
  let take: string;
  if (cell.kind === "text" || cell.kind === "link") take = plan.draft === null ? "none" : lines.length ? "draft-cut" : "draft";
  else take = picked.items.length === 0 ? "refuse" : picked.items.length === shared && !lines.length ? "tray" : "tray-some";
  if (!signedIn) take = `held:${take}`;
  return { take, lines, draft: plan.draft, attached: picked.items.length };
}

await rule("2) 칸마다 실제 길 — 받은 것을 만들어 planSharedIn → 기존 첨부 길(readPicked)을 돌린 결과가 표의 답과 같다", async () => {
  const share = await import("../lib/talk/share-in");
  let checked = 0;
  for (const cell of share.allShareCells()) {
    const row = share.shareInRow(cell)!;
    const got = await actual(cell);
    const where = `${JSON.stringify(cell)} → 표 ${row.id}(${row.take})`;
    if (row.take === "drop") { assert.equal(got.take, "drop", where); assert.deepEqual(got.lines, [], `${where}: 버릴 때는 아무 줄도 없다`); checked++; continue; }
    if (row.take === "hold") {
      // 로그인 전에 받은 것 — 59분 뒤 로그인해 대화 화면이 꺼내도 버리지 않고, 로그인한 칸(지금 운영 = 첨부 줄 닫힘)과 같은 답
      const asClosed = await actual({ ...cell, state: "attach-closed" });
      assert.equal(got.take, `held:${asClosed.take}`, `${where}: 로그인 뒤 같은 답`);
      assert.deepEqual(got.lines, asClosed.lines, `${where}: 로그인 뒤 같은 까닭 줄`);
      checked++; continue;
    }
    assert.equal(got.take, row.take, where);
    if (row.line) assert.ok(got.lines.includes(row.line), `${where}: 까닭 줄 '${row.line}' 이 없다(받은 줄: ${got.lines.join(" | ")})`);
    if (got.draft !== null) assert.ok(got.draft.length <= share.SHARE_IN.textChars, `${where}: 입력칸 글자 수 상한`);
    checked++;
  }
  assert.equal(checked, share.allShareCells().length, "모든 칸을 돌렸다");
  console.log(`     칸 ${checked}개 모두 실제 길로 돌림`);
});

await rule("3) 보내지 않는다 — 입력칸 · 첨부 줄까지만, 지금 입력칸 글은 그대로 두고 뒤에 잇는다 · 같은 글은 한 번만", async () => {
  const { planSharedIn, sharedText, parseSharedIn } = await import("../lib/talk/share-in");
  const base = { now: NOW, attachOpen: true, tray: 0 };
  assert.equal(planSharedIn({ at: NOW, texts: ["https://example.com/a"], files: [], more: 0 }, { ...base, draft: "이거 봐 줘" }).draft, "이거 봐 줘\nhttps://example.com/a", "지금 글 뒤에 줄을 바꿔 잇는다");
  assert.equal(planSharedIn({ at: NOW, texts: ["https://example.com/a"], files: [], more: 0 }, { ...base, draft: "https://example.com/a" }).draft, "https://example.com/a", "이미 든 글은 다시 붙이지 않는다");
  assert.equal(sharedText(["가게 소개 쪽", "가게 소개 쪽 https://example.com/a", "https://example.com/a"]), "가게 소개 쪽\n가게 소개 쪽 https://example.com/a", "앞 조각에 든 조각은 한 번만");
  assert.equal(planSharedIn({ at: NOW, texts: [], files: [{ name: "a.jpg", mediaType: "image/jpeg", size: 4, data: "AAAA" }], more: 0 }, { ...base, draft: "그대로" }).draft, null, "받은 글이 없으면 입력칸은 그대로(null)");
  const { ATTACH_REFUSED } = await import("../lib/talk/attach");
  assert.deepEqual(planSharedIn({ at: NOW, texts: [], files: [{ name: "a.pdf", mediaType: "application/pdf", size: 4 * 1024 * 1024, over: true }], more: 0 }, { ...base, draft: "" }).lines, [ATTACH_REFUSED.total], "기기가 모두 6MB 를 넘어 읽지 않은 것은 '모두 6MB까지' 한 줄");
  assert.deepEqual(planSharedIn({ at: NOW, texts: [], files: [{ name: "a.pdf", mediaType: "application/pdf", size: 4 }], more: 0 }, { ...base, draft: "" }).lines, [ATTACH_REFUSED.shape], "읽지 못한 것은 '다시 골라' 한 줄");
  assert.equal(parseSharedIn({}), null, "빈 답 · 모양이 틀린 답은 아무것도 넣지 않는다");
  assert.equal(parseSharedIn({ at: NOW, texts: ["  "], files: [], more: 0 }), null, "빈 글만 왔으면 없음");
  assert.equal(parseSharedIn({ at: NOW, texts: [], files: [{ name: "a.jpg", mediaType: "image/jpeg", size: 3, data: "!!!" }], more: 0 })?.files[0].data, undefined, "base64 가 아닌 값은 버린다");
  const hook = code("app/plan/talk/use-share-in.ts");
  assert.doesNotMatch(hook, /\b(send|submit|fetch|sendBeacon|XMLHttpRequest)\s*\(/, "공유 받는 길에는 보내기 · 네트워크가 없다");
  const talk = code("app/plan/talk/Talk.tsx");
  assert.match(talk, /useShareIn\(\{/, "대화 화면이 공유 받는 길을 쓴다");
  assert.match(talk, /onFiles: \(files, lead\) => pick\(files, lead\)/, "사진 · 파일은 기존 첨부 길(pick → readPicked)로");
  assert.match(talk, /attachOpen: ATTACH_READY && extras/, "첨부 줄 문은 [+] 상자와 같은 문(ATTACH_READY && extras)");
});

await rule("4) 로그인 전에는 꺼내지 않는다 — 꺼내는 곳은 대화 화면 하나(로그인 뒤) · 기기는 꺼낼 때 지우고 한 시간 지난 것은 지운다", async () => {
  const { SHARE_IN } = await import("../lib/talk/share-in");
  const native = code("lib/native-device.ts");
  assert.match(native, /export async function takeSharedIn\(\)/);
  const takers = ["app", "components", "lib"].flatMap((dir) => listFiles(dir)).filter((path) => /\.(ts|tsx)$/.test(path) && /takeSharedIn\(/.test(code(path)));
  assert.deepEqual(takers.sort(), ["app/plan/talk/use-share-in.ts", "lib/native-device.ts"], "꺼내는 곳은 대화 화면의 공유 받기 하나");
  const users = ["app", "components"].flatMap((dir) => listFiles(dir)).filter((path) => /\.tsx?$/.test(path) && path !== "app/plan/talk/use-share-in.ts" && /useShareIn\(/.test(code(path)));
  assert.deepEqual(users, ["app/plan/talk/Talk.tsx"], "공유 받기를 쓰는 화면은 대화 하나");
  assert.match(code("app/plan/talk/page.tsx"), /if \(!gate\.ok\) \{ if \(gate\.why === "login"\) return <TalkLogin \/>;/, "로그인 전에는 대화(Talk)를 그리지 않는다 → 아무도 꺼내지 않는다");
  const kt = code(`${KT}/device/OneulShareIn.kt`);
  assert.match(kt, new RegExp(`const val HOLD_MS = ${SHARE_IN.holdMs}L`), "안드로이드: 두는 시간 = 표");
  assert.match(kt, /fun take\(context: Context\): JSObject\? \{[\s\S]*?file\.delete\(\)/, "안드로이드: 꺼내면 지운다");
  assert.match(kt, /System\.currentTimeMillis\(\) - at > HOLD_MS/, "안드로이드: 한 시간 지난 것은 지운다");
  const swift = code(`${IOS}/App/OneulShareIn.swift`);
  assert.match(swift, new RegExp(`static let holdMs: Double = ${SHARE_IN.holdMs}`), "아이폰: 두는 시간 = 표");
  assert.match(swift, /static func take\(\) -> \[String: Any\]\? \{[\s\S]*?removeItem/, "아이폰: 꺼내면 지운다");
});

function listFiles(dir: string): string[] {
  const root = new URL("../", import.meta.url).pathname;
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(root + rel)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const path = `${rel}/${name}`;
      if (statSync(root + path).isDirectory()) walk(path); else out.push(path);
    }
  };
  walk(dir);
  return out;
}

await rule("5) 안드로이드 — 공유 시트에 나온다(SEND · SEND_MULTIPLE · 모든 형식) · 받으면 기기에 두고 대화 화면으로 · 숫자는 표와 같다 · 다른 곳으로 보내지 않는다", async () => {
  const { SHARE_IN } = await import("../lib/talk/share-in");
  const manifest = read(`${DROID}/AndroidManifest.xml`);
  const main = manifest.match(/<activity[\s\S]*?android:name="\.MainActivity"[\s\S]*?<\/activity>/)?.[0] ?? "";
  const share = [...main.matchAll(/<intent-filter>([\s\S]*?)<\/intent-filter>/g)].map((hit) => hit[1]).find((body) => /intent\.action\.SEND"/.test(body)) ?? "";
  assert.match(share, /<action android:name="android\.intent\.action\.SEND" \/>/, "SEND 받기");
  assert.match(share, /<action android:name="android\.intent\.action\.SEND_MULTIPLE" \/>/, "SEND_MULTIPLE 받기");
  assert.match(share, /<category android:name="android\.intent\.category\.DEFAULT" \/>/, "공유 시트는 DEFAULT 가 있어야 앱을 보인다");
  assert.match(share, /<data android:mimeType="\*\/\*" \/>/, "모든 형식(섞어 보낸 여러 개도) — 받지 않는 형식은 앱이 한 줄로 알린다");
  const activity = code(`${KT}/MainActivity.kt`);
  assert.match(activity, /if \(!restored\) OneulShareIn\.receive\(this, intent\) \{ showTalk\(\) \}/, "처음 열 때 · 떠 있을 때 모두 받는다(되살린 화면은 다시 받지 않음)");
  assert.match(activity, /override fun onNewIntent\(intent: Intent\) \{\s*super\.onNewIntent\(intent\)\s*open\(intent\)/, "떠 있을 때 받은 것도 같은 길(open)");
  assert.match(activity, /open\(intent, restored = savedInstanceState != null\)/);
  assert.match(activity, /OneulShareIn\.sweep\(this\)/, "앱을 열 때 한 시간 지난 것을 지운다");
  const kt = code(`${KT}/device/OneulShareIn.kt`);
  assert.match(kt, new RegExp(`const val IMAGE_RAW_BYTES = ${SHARE_IN.imageRawBytes}L`));
  assert.match(kt, new RegExp(`const val FILE_BYTES = ${SHARE_IN.fileBytes}L`));
  assert.match(kt, new RegExp(`const val COUNT = ${SHARE_IN.count}\\b`));
  assert.match(kt, new RegExp(`const val IMAGE_EDGE = ${SHARE_IN.imageEdge}\\b`));
  assert.match(kt, new RegExp(`const val JPEG_QUALITY = ${SHARE_IN.jpegQuality}\\b`));
  assert.match(kt, new RegExp(`const val TOTAL_BYTES = ${SHARE_IN.totalBytes}L`));
  assert.match(kt, /if \(uri\.scheme != ContentResolver\.SCHEME_CONTENT\) return false/, "content:// 주소만(file:// 은 버림)");
  assert.match(kt, /return !authority\.startsWith\(context\.packageName\)/, "우리 앱 자신의 주소는 버린다(앱 안 파일을 끌어내지 못하게)");
  assert.match(kt, /Intent\.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0\) return false/, "최근 앱 목록에서 다시 열 때 같은 공유를 다시 받지 않는다");
  assert.match(kt, /Intent\.ACTION_SEND, Intent\.ACTION_SEND_MULTIPLE/);
  assert.match(kt, /resolver\.openInputStream\(uri\)/, "받은 주소는 기기 안 열기(contentResolver)로만 읽는다");
  assert.doesNotMatch(kt, /HttpURLConnection|OkHttp|java\.net\.URL\(|Socket\(/, "받은 것을 어디로도 보내지 않는다(웹 화면이 손님 손으로만 보냄)");
  assert.match(kt, /context\.cacheDir/, "기기 캐시 폴더에만 둔다(백업 · 다른 앱 안 보임)");
  assert.match(kt, /temp\.writeText\(out\.toString\(\)\)\s*if \(!temp\.renameTo\(File\(context\.cacheDir, FILE_NAME\)\)\)/, "다 쓴 뒤 한 번에 놓는다(꺼내는 쪽이 반쪽을 읽지 않게)");
  assert.match(activity, /if \(OneulShareIn\.onTalk\(web\.url\)\) OneulShareIn\.onArrived\?\.invoke\(\) else OneulLinks\.target\(OneulLinks\.CHAT\)\?\.let \{ web\.loadUrl\(it\) \}/, "대화 화면이 떠 있으면 신호만(쓰던 글 그대로), 아니면 대화 화면을 연다");
});

await rule("6) 아이폰 — 공유 확장 뼈대(타깃 · 앱 묶음 폴더 · 20개 상한) · 숫자는 표와 같다 · 앱이 앞으로 오면 대화 화면이 꺼낸다", async () => {
  const { SHARE_IN } = await import("../lib/talk/share-in");
  const project = read(`${IOS}/App.xcodeproj/project.pbxproj`);
  assert.match(project, /productType = "com\.apple\.product-type\.app-extension";[\s\S]*?/, "확장 타깃");
  assert.match(project, /name = OneulShare;/, "공유 확장 타깃 OneulShare");
  assert.match(project, /OneulShare\.appex in Embed Foundation Extensions/, "앱 안에 넣는다");
  assert.match(project, /PRODUCT_BUNDLE_IDENTIFIER = com\.oneulstart\.app\.share;/, "묶음 이름 com.oneulstart.app.share");
  assert.match(project, /CODE_SIGN_ENTITLEMENTS = OneulShare\/OneulShare\.entitlements;/);
  assert.equal((project.match(/OneulShareIn\.swift in Sources/g) ?? []).length >= 2, true, "같은 규칙 파일을 앱과 확장이 함께 쓴다");
  const plist = read(`${IOS}/OneulShare/Info.plist`);
  assert.match(plist, /<string>com\.apple\.share-services<\/string>/);
  assert.match(plist, new RegExp(`NSExtensionActivationSupportsImageWithMaxCount<\\/key>\\s*<integer>${SHARE_IN.count}<\\/integer>`));
  assert.match(plist, new RegExp(`NSExtensionActivationSupportsFileWithMaxCount<\\/key>\\s*<integer>${SHARE_IN.count}<\\/integer>`));
  assert.match(plist, /NSExtensionActivationSupportsText<\/key>\s*<true\/>/);
  assert.match(plist, /NSExtensionActivationSupportsWebURLWithMaxCount<\/key>\s*<integer>1<\/integer>/);
  assert.match(read(`${IOS}/OneulShare/OneulShare.entitlements`), /<string>group\.com\.oneulstart\.app<\/string>/, "앱과 같은 묶음 폴더(App Group)");
  assert.match(read("mobile/scripts/ios-upload.sh"), /--entitlements OneulShare\/OneulShare\.entitlements --generate-entitlement-der \\\n\s*"\$ARCHIVE\/Products\/Applications\/App\.app\/PlugIns\/OneulShare\.appex"/, "올릴 때 공유 확장에도 묶음 폴더 권한을 넣는다(빠지면 받은 것을 둘 곳이 없다)");
  const swift = code(`${IOS}/App/OneulShareIn.swift`);
  assert.match(swift, /static let group = "group\.com\.oneulstart\.app"/);
  assert.match(swift, /json\.write\(to: manifest, options: \.atomic\)/, "한 번에 놓는다(앱이 반쪽을 읽지 않게)");
  assert.match(swift, new RegExp(`static let imageRawBytes = ${SHARE_IN.imageRawBytes}\\b`));
  assert.match(swift, new RegExp(`static let fileBytes = ${SHARE_IN.fileBytes}\\b`));
  assert.match(swift, new RegExp(`static let count = ${SHARE_IN.count}\\b`));
  assert.match(swift, new RegExp(`static let imageEdge: CGFloat = ${SHARE_IN.imageEdge}\\b`));
  assert.match(swift, new RegExp(`jpegData\\(compressionQuality: 0\\.${SHARE_IN.jpegQuality}\\)`));
  assert.doesNotMatch(swift, /UIApplication\.shared|URLSession/, "확장에서도 도는 파일 — 앱 전용 기능 · 네트워크 없음");
  const ext = code(`${IOS}/OneulShare/ShareViewController.swift`);
  assert.match(ext, /OneulShareIn\.save\(/, "확장은 받은 것을 묶음 폴더에 두기만");
  assert.doesNotMatch(ext, /URLSession|UIApplication\.shared/, "확장은 보내지 않는다");
  assert.match(ext, /completeRequest\(returningItems: \[\]/, "다 두면 공유 창을 닫는다");
  const scene = code(`${IOS}/App/SceneDelegate.swift`);
  assert.match(scene, /func sceneDidBecomeActive\(_ scene: UIScene\) \{[\s\S]{0,200}OneulShareIn\.arrivedIfPending\(\)/, "앱이 앞으로 오면 둔 것이 있는지 본다");
});

await rule("7) 앱 부품 다리 — 웹이 부르는 takeShared · shareIn 신호가 두 기기 모두에 · 옛 앱은 아무 일 없음", async () => {
  const native = code("lib/native-device.ts");
  assert.match(native, /takeShared\?\(\): Promise<unknown>;/, "웹 타입: 옛 앱에는 없을 수 있다(?)");
  assert.match(native, /addListener\?\(event: "callHangUp" \| "shareIn"/, "신호 이름 shareIn");
  assert.match(code(`${KT}/device/OneulDevicePlugin.kt`), /@PluginMethod\s+fun takeShared\(call: PluginCall\) \{\s*if \(!trusted\(call\)\) return/, "안드로이드: 우리 사이트에서만");
  assert.match(code(`${KT}/device/OneulDevicePlugin.kt`), /OneulShareIn\.onArrived = \{ notifyListeners\("shareIn", JSObject\(\)\) \}/);
  const swift = code(`${IOS}/App/OneulDevicePlugin.swift`);
  assert.match(swift, /CAPPluginMethod\(name: "takeShared", returnType: CAPPluginReturnPromise\)/);
  assert.match(swift, /@objc func takeShared\(_ call: CAPPluginCall\) \{\s*guard trusted\(call\) else \{ return \}/, "아이폰: 우리 사이트에서만");
  assert.match(swift, /notifyListeners\("shareIn", data: \[:\]\)/);
  // 부품이 없는 옛 앱 · 웹: 꺼내기는 null
  const { takeSharedIn } = await import("../lib/native-device");
  assert.equal(await takeSharedIn(), null, "웹(앱 아님)에서는 아무것도 없다");
});

}

main().then(() => {
  if (failures.length) { console.log(`${failures.length}개 규칙이 지켜지지 않아요`); process.exit(1); }
  console.log("share-in: 표 모든 칸 · 실제 길 · 보내지 않음 · 로그인 전 꺼내지 않음 · 안드로이드 · 아이폰 뼈대 · 부품 다리");
}, (error) => { console.error(error); process.exitCode = 1; });
