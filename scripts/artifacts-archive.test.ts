import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ARCHIVE_ACTION_LABEL, ARCHIVE_ACTION_ORDER, archiveActions, archiveDeleteAsk, archiveLinks, cardMatches, findCardMessage, miniappHref } from "../lib/artifacts/archive-actions";
import { archiveBundle, archiveCapture, captureFromDataUrl, captureMime, isChatKey } from "../lib/artifacts/archive";
import { ARTIFACT_LIMITS } from "../lib/artifacts/config";
import { openaiImageEngine, imageEngineFrom } from "../lib/artifacts/image";
import { ARTIFACT_MEASURED } from "../lib/artifacts/measured";
import { artifactFileItems, artifactMediaItems } from "../lib/artifacts/sheet";
import { MemoryArtifactStore } from "../lib/artifacts/store";
import { ARTIFACT_TOOLS, MINIAPP_NO_TOPIC } from "../lib/artifacts/talk";
import type { ArtifactSummary } from "../lib/artifacts/types";
import { TALK_ASKS } from "../lib/talk/asks";
import { aiBubbles } from "../lib/talk/bubbles";
import type { TalkCard, TalkMessage } from "../lib/talk/protocol";
import { queueTalkSend, SEND_KEYS, SEND_TTL_MS, takeTalkSend, TALK_SEND_STORAGE } from "../lib/talk/send-once";

/*
 * 미니앱 화면 · 보관함 동작 — 참고 앱 실측 12-8(10 문서) · 앱 코드 사실(명세 05 §6) · 우리 규칙 R-FILE-1 · R-FILE-2(명세 05 437 · 438행). 크롬 없이 PR 마다.
 * 실제 화면 쪽은 scripts/ui-rules.d/archive-miniapp.mjs(scripts/ui-rules-archive.mjs).
 *   12-8   만들기 시트 '미니앱' = 대화로 가서 바로 보내기(주소로는 못 보낸다) · 주제 없으면 만들지 않고 말풍선 3개 · 미니앱 화면(탭 줄 없음 · 캐릭터 44 · ⋯ 44) · ⋯ 시트 4줄
 *          대화 안 미니앱 카드 · 보관함 미니앱 줄 → 그 화면
 *   R-FILE 대화의 서류 묶음 · 화면 캡처도 보관함에 · 줄마다 열기 · 공유 · 저장 · 복사(글이면) · 대화에서 보기 · 지우기(지울 수 있을 때만) · 지우기는 한 번 묻는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 6).join(" ") : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const OWNER = "owner-a", OTHER = "owner-b";
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const store = () => new MemoryArtifactStore(() => new Date("2026-12-04T03:00:00Z"), newId);
const summary = (over: Partial<ArtifactSummary>): ArtifactSummary => ({ id: "00000000-0000-4000-8000-0000000000aa", kind: "document", title: "메뉴판", icon: null, planId: null, format: "pdf", version: 1, createdAt: "2026-12-04T00:00:00Z", updatedAt: "2026-12-04T00:00:00Z", deletable: true, chatKey: null, inTab: true, ...over });
const memory = () => { const map = new Map<string, string>(); return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key), map }; };
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

(async () => {
  await rule("12-8 만들기 시트 '미니앱' = 대화로 가서 바로 보내기 — 주소에 싣지 않고 이 기기 세션에 열쇠 하나(한 번 · 60초 · 표에 있는 것만)", () => {
    assert.deepEqual([...SEND_KEYS], [...ARTIFACT_MEASURED.sendOnSheet.rows, ...ARTIFACT_MEASURED.sendOnSheet.substituted], "실측(미니앱) + 대입(문서 · 이미지)");
    const s = memory();
    assert.ok(queueTalkSend(s, "miniapp", 1000));
    assert.equal(takeTalkSend(s, 2000), TALK_ASKS.miniapp, "우리 말 고정 문구");
    assert.equal(takeTalkSend(s, 2000), null, "두 번 보내지 않는다");
    queueTalkSend(s, "miniapp", 1000);
    assert.equal(takeTalkSend(s, 1000 + SEND_TTL_MS + 1), null, "오래된 것은 지우기만");
    assert.equal(s.map.has(TALK_SEND_STORAGE), false);
    s.setItem(TALK_SEND_STORAGE, JSON.stringify({ key: "staff", at: 1000 }));
    assert.equal(takeTalkSend(s, 1000), null, "표에 없는 열쇠는 보내지 않는다");
    s.setItem(TALK_SEND_STORAGE, "{");
    assert.equal(takeTalkSend(s, 1000), null);
    assert.equal(takeTalkSend(null), null);
    const once = code("lib/talk/send-once.ts");
    assert.ok(!/location|URLSearchParams|searchParams/.test(once), "주소를 읽지 않는다(남이 만든 링크로 손님 말이 보내지지 않게)");
    const files = code("app/plan/files/Files.tsx");
    assert.match(files, /now = \(SEND_KEYS as readonly string\[\]\)\.includes\(row\.key\)/);
    assert.match(files, /onClick=\{now \? \(\) => queueTalkSend\(sessionStore\(\), row\.key\) : undefined\}/, "만들기 시트 세 줄 모두 바로 보내기");
    for (const tool of ["make_document", "make_image"]) assert.match(ARTIFACT_TOOLS.find((item) => item.name === tool)?.when ?? "", /do not call it yet[\s\S]*예를 들면/, `${tool} — 주제 없으면 말풍선 3개(대입)`);
    const talk = code("app/plan/talk/Talk.tsx");
    assert.match(talk, /useTalkSendOnce\(ready, send\);/, "대화가 준비된 뒤 한 번");
    assert.match(code("app/plan/talk/use-talk-extras.ts"), /takeTalkSend\(session\(\)\)/);
  });

  await rule("12-8 주제 없이 '미니앱 만들어 줘'만이면 만들지 않고 말풍선 3개(소개 · '예를 들면' + 번호 3 · 주제를 물음) · 카드 · 보기 없음", () => {
    const tool = ARTIFACT_TOOLS.find((item) => item.name === "make_miniapp");
    assert.ok(tool?.when.includes(MINIAPP_NO_TOPIC), "도구 지침에");
    for (const need of ["do not call it yet", "exactly three short paragraphs", "\"예를 들면\"", "numbered list of three", "ask what topic and features", "Offer no reply options"]) assert.ok(MINIAPP_NO_TOPIC.includes(need), need);
    const fake = read("scripts/synthetic-e2e/fake-anthropic.mjs");
    const hit = /packed === "미니앱만들어줘"\) return \{ text: `([^`]*)`, calls: \[\] \}/.exec(fake);
    assert.ok(hit, "미리보기 가짜 AI 도 같은 꼴");
    assert.equal(squashOf(TALK_ASKS.miniapp), "미니앱만들어줘", "시트가 보내는 말과 같은 문장");
    const bubbles = aiBubbles(hit[1].replace(/\\n/g, "\n").replace("${mark}", ""));
    assert.equal(bubbles.length, ARTIFACT_MEASURED.sendOnSheet.bubbles, JSON.stringify(bubbles));
    assert.match(bubbles[1], /^예를 들면/);
    assert.equal(bubbles[1].split("\n").filter((line) => /^\d\. /.test(line)).length, ARTIFACT_MEASURED.sendOnSheet.examples);
    assert.match(bubbles[2], /주제|기능/);
    const idx = fake.indexOf('packed === "미니앱만들어줘"'), make = fake.indexOf('offered("make_miniapp") && /미니앱|장부');
    assert.ok(idx > 0 && idx < make, "만들기보다 먼저 거른다");
  });

  await rule("12-8 미니앱 화면 — 아래 탭 줄 없음 · 머리줄 ☰ 원 44 · 가운데 캐릭터 44(이름 알약 없음) · ⋯ 원 44 · 본문은 가둔 틀 · 문은 보관함과 같다", async () => {
    const M = ARTIFACT_MEASURED.miniappScreen;
    assert.deepEqual([M.menu, M.mark, M.more, M.tabBar, M.namePill], [44, 44, 44, false, false]);
    const frame = code("app/plan/talk/TalkFrame.tsx"), css = read("app/plan/talk/frame.module.css");
    assert.match(frame, /const noTabs = mini \|\| room;/, "미니앱은 탭 줄 없는 변형");
    assert.match(frame, /\{!noTabs && <TalkTabBar current=\{current\} \/>\}/, "탭 줄 없음");
    // 이름 알약 — 미니앱 화면 · 쉬는 손님 화면에는 없다. 뺌 하나: 일하는 동안(working)의 눌리는 링크 알약(다시 잼 2026-12-06. scripts/talk-frame-measured.test.ts R-LAYOUT-2)
    // 바꾼 까닭: 2026-12-06 사장님 결정 — 진행 글은 대화 안 '생각하는 중' 덩어리로 옮겼다. 알약이 뜨는 조건이 status(글) → working(일하는 중)으로 바뀌었을 뿐 나머지 검사는 그대로
    assert.equal((frame.match(/styles\.pill/g) ?? []).length, 1, "이름 알약은 한 곳뿐");
    assert.match(frame, /: working \? <div [^>]*><Link href=[^>]*className=\{styles\.pill\}/, "그 한 곳은 미니앱이 아니고 일하는 동안만 · 눌리는 링크");
    assert.ok(frame.indexOf("styles.pill") > frame.indexOf(": working ?") && !/mini[^;]*styles\.pill/.test(frame.slice(0, frame.indexOf(": working ?"))), "미니앱 갈래에는 이름 알약 없음");
    assert.match(frame, /const center = mini \? <div className=\{styles\.who\}><span className=\{`\$\{styles\.logo\} \$\{styles\.logoMini\}`\} data-talk-logo="">/, "미니앱 가운데는 캐릭터 원만");
    assert.match(frame, /\{right && <div className=\{styles\.right\}>\{right\}<\/div>\}/);
    assert.match(css, new RegExp(`\\.logoMini \\{ width: ${M.mark}px; height: ${M.mark}px; \\}`));
    assert.match(css, new RegExp(`\\.round \\{[^}]*width: ${M.menu}px; height: ${M.menu}px`), "☰ · ⋯ 같은 원");
    const screen = code("app/plan/miniapp/[id]/MiniappScreen.tsx");
    assert.match(screen, /<TalkFrame title=\{title\} state="thread" variant="miniapp" right=\{more\}>/);
    assert.match(screen, /className=\{frame\.round\} aria-label="미니앱 메뉴"/, "⋯ 은 ☰ 과 같은 원");
    assert.match(screen, /<MiniappFrame html=\{html\} initialState=\{state\} artifactId=\{id\}/, "가둔 틀(두 겹 sandbox — scripts/artifacts.test.ts)");
    const page = code("app/plan/miniapp/[id]/page.tsx");
    assert.match(page, /talkPageGate\(\)/); assert.match(page, /!artifactsOpen\(gate\.sees\) \|\| !isArtifactId\(id\)\) notFound\(\)/);
    assert.match(page, /found\.summary\.kind !== "miniapp" \|\| version\?\.content\.kind !== "miniapp"\) notFound\(\)/, "미니앱이 아니면 없는 화면");
    assert.match(page, /gate\.identity\.ownerHash/, "이 계정 것만 읽는다");
    const { onTalkFrame, TALK_FRAME_PATHS } = await import("../lib/talk/entry");
    assert.ok(onTalkFrame("/plan/miniapp/00000000-0000-4000-8000-0000000000aa"), "기존 사이트 머리줄 · 상담 단추를 씌우지 않는다(대화 틀 화면)");
    assert.ok(!(TALK_FRAME_PATHS as readonly string[]).includes("/plan/miniapp"), "탭 줄 칸은 아니다");
  });

  await rule("12-8 ⋯ 시트 — 아이콘 타일 + 이름 19 굵게 + '미니앱' 회색 → 줄 4개(40 · 선 아이콘 + 글 17): 이름 바꾸기 · 오늘창업과 이 미니앱 고치기(대화로) · 탭에서 빼기 · 삭제(빨강)", async () => {
    const M = ARTIFACT_MEASURED.miniappMenu, screen = code("app/plan/miniapp/[id]/MiniappScreen.tsx"), css = read("app/plan/miniapp/[id]/miniapp-screen.module.css");
    const rows = [...screen.matchAll(/\{ key: "(\w+)", label: ([^,]+), icon/g)].map((hit) => hit[1]);
    assert.deepEqual(rows, [...M.rows], "실측 순서");
    assert.match(screen, /label: "이름 변경"/); assert.match(screen, /label: `\$\{TALK_PARTNER\}과 이 미니앱 수정`/); assert.match(screen, /label: "탭에서 제거"/); assert.match(screen, /label: "삭제"/);
    assert.match(css, new RegExp(`\\.row \\{[^}]*height: ${M.row}px[^}]*font-size: ${M.rowText}px`));
    assert.match(css, new RegExp(`\\.row svg \\{[^}]*width: ${M.rowIcon}px`));
    assert.match(css, new RegExp(`\\.name \\{[^}]*font-size: ${M.name}px; font-weight: ${M.nameWeight}`));
    assert.match(css, new RegExp(`\\.kind \\{[^}]*color: ${M.kindColor.toLowerCase()}`));
    assert.match(css, new RegExp(`\\.row\\[data-danger\\] \\{ color: ${M.danger.toLowerCase()}; \\}`));
    assert.match(css, new RegExp(`\\.tile \\{[^}]*width: ${M.tile}px; height: ${M.tile}px`));
    assert.match(screen, /<span className=\{styles\.kind\}>미니앱<\/span>/);
    assert.match(screen, /if \(key === "rename"\) \{ setMenu\(false\); setRenaming\(true\); \}/, "이름 바꾸기 = 가운데 창(대입: 3-8 확인창)");
    assert.match(screen, /patchArtifact\(id, \{ inTab: !inTab \}\)/, "탭에서 빼기 = 서랍 미니앱 줄에서 빼기 · 다시 누르면 넣기");
    assert.ok(!/aria-disabled/.test(screen), "아무것도 안 하는 줄이 없다");
    assert.match(screen, /if \(key === "edit"\) \{ setMenu\(false\); router\.push\(planId \? `\/plan\/talk\?planId=\$\{encodeURIComponent\(planId\)\}` : "\/plan\/talk"\); \}/, "고치기 = 대화로(실측)");
    assert.match(screen, /<ArchiveDeleteAsk id=\{id\} name=\{title\} onClose=\{\(\) => setAsking\(false\)\} onDone=\{\(\) => router\.replace\("\/plan\/files"\)\} \/>/, "삭제는 한 번 묻고 보관함으로");
    assert.match(code("components/talk-sheet.tsx"), /\{head \?\? <h2 className=\{styles\.title\}>\{title\}<\/h2>\}/);
  });

  await rule("대화 안 미니앱 카드 · 보관함 미니앱 줄을 누르면 그 미니앱 화면(실측 12-8)", () => {
    const card = code("app/plan/talk/ArtifactCard.tsx");
    assert.match(card, /<Link href=\{miniappHref\(card\.artifactId\)\} className=\{styles\.card\}/);
    assert.equal(miniappHref("00000000-0000-4000-8000-0000000000aa"), "/plan/miniapp/00000000-0000-4000-8000-0000000000aa");
    const [row] = artifactFileItems([summary({ kind: "miniapp", format: null, icon: "📒" })]);
    assert.equal(row.href, "/plan/miniapp/00000000-0000-4000-8000-0000000000aa");
    assert.match(code("app/plan/files/Files.tsx"), /item\.kind === "miniapp" \? <Link key=\{item\.key\} href=\{item\.href\} \{\.\.\.own\}>/);
    assert.ok(!/aria-disabled/.test(code("app/plan/files/Files.tsx")), "보관함에 누를 수 없는 줄이 없다");
  });

  await rule("R-FILE-1 줄마다 열기 · 공유 · 저장 · 복사(글이면) · 대화에서 보기 · 지우기 — 앱 코드 순서(open · share · save · copy · 대화로 · delete), 지울 수 없으면 지우기 없음", () => {
    assert.deepEqual([...ARCHIVE_ACTION_ORDER], ["open", "share", "save", "copy", "chat", "delete"]);
    assert.deepEqual(ARCHIVE_ACTION_ORDER.map((action) => ARCHIVE_ACTION_LABEL[action]), ["열기", "공유", "저장", "복사", "대화에서 보기", "삭제"]);
    assert.deepEqual(archiveActions(summary({ kind: "document" })), ["open", "share", "save", "copy", "chat", "delete"], "문서는 글 — 복사 있음");
    for (const kind of ["image", "capture", "bundle"] as const) assert.deepEqual(archiveActions(summary({ kind })), ["open", "share", "save", "chat", "delete"], `${kind}: 글이 아니라 복사 없음`);
    assert.deepEqual(archiveActions(summary({ kind: "miniapp" })), ["open", "chat", "delete"], "미니앱은 파일이 아니다(바깥으로 내보내지 않는다)");
    assert.deepEqual(archiveActions(summary({ kind: "document", deletable: false })), ["open", "share", "save", "copy", "chat"], "지울 수 없는 것은 지우기가 없다");
    const doc = archiveLinks(summary({ planId: "plan-1" }));
    assert.deepEqual(doc, { open: "/api/artifacts/00000000-0000-4000-8000-0000000000aa/file", save: "/api/artifacts/00000000-0000-4000-8000-0000000000aa/file?download=1", chat: "/plan/talk?planId=plan-1&find=00000000-0000-4000-8000-0000000000aa" });
    assert.equal(archiveLinks(summary({ kind: "bundle", chatKey: "dabc" })).chat, "/plan/talk?find=dabc", "묶음 · 캡처는 카드 번호로 찾는다");
    const menu = code("app/plan/files/FileMenu.tsx");
    assert.match(menu, /archiveActions\(summary\)\.filter\(\(action\) => action !== "share" \|\| sharing\)/, "공유 시트가 없는 기기에서는 공유 줄을 그리지 않는다");
    assert.match(menu, /className=\{talk\.menu\} role="menu"/, "상자는 말풍선 길게 누르기 실측 부품");
    assert.match(code("app/plan/files/Files.tsx"), /\.\.\.press\(\{ id: item\.key, text: item\.title, role: "assistant" \}\)/, "길게 누르기 · 오른쪽 클릭(usePress)");
    assert.match(code("app/plan/files/Files.tsx"), /onClick: notAfterPress/, "메뉴가 뜬 뒤 손을 뗀 누름은 열기가 아니다");
  });

  await rule("R-FILE-2 지우기는 한 번 묻는다 · 여러 개면 개수를 말한다 — 묻는 창은 실측 3-8 확인창 모양, 못 지우면 까닭 한 줄", () => {
    assert.equal(archiveDeleteAsk(), "이 파일을 지울까요?");
    assert.equal(archiveDeleteAsk(3), "파일 3개를 지울까요?");
    const menu = code("app/plan/files/FileMenu.tsx");
    assert.match(menu, /if \(action === "delete"\) \{ setAsking\(true\); return; \}/, "누르자마자 지우지 않는다");
    assert.match(menu, /className=\{talk\.rewind\} role="alertdialog" aria-modal="true"/);
    assert.match(menu, /<strong id="files-delete-title">\{archiveDeleteAsk\(1\)\}<\/strong>/);
    assert.match(menu, /method: "DELETE", credentials: "same-origin"/);
    assert.match(menu, /\{failed \? ARCHIVE_DELETE_FAILED : name\}/);
    assert.match(code("app/api/artifacts/[id]/route.ts"), /export async function DELETE[\s\S]*crossSiteBlocked\(request\)/, "다른 사이트에서 지우지 못한다");
  });

  await rule("대화의 서류 묶음 → 보관함(R-FILE-1) — bundle_documents 가 묶은 그 걸음에, 같은 서류 목록은 같은 줄의 새 판 · zip 은 늘 받기", async () => {
    const s = store(), zip = Uint8Array.from([0x50, 0x4b, 3, 4, 1, 2, 3]);
    const first = await archiveBundle({ store: s }, { ownerHash: OWNER, planId: "plan-1", board: "dabcdefgh23456789", title: "세무사 요청 서류", name: "서류묶음.zip", zip });
    assert.ok(first.ok && first.created && first.summary.kind === "bundle" && first.summary.chatKey === "dabcdefgh23456789" && first.summary.planId === "plan-1");
    const again = await archiveBundle({ store: s }, { ownerHash: OWNER, planId: "plan-1", board: "dabcdefgh23456789", title: "세무사 요청 서류", name: "서류묶음.zip", zip });
    assert.ok(again.ok && !again.created && again.summary.id === (first.ok ? first.summary.id : "") && again.summary.version === 2, "다시 묶으면 새 판");
    assert.equal((await s.list(OWNER)).length, 1);
    assert.equal((await s.list(OTHER)).length, 0, "남의 보관함에는 없다");
    const version = await s.version(OWNER, first.ok ? first.summary.id : "");
    assert.equal(version?.content.kind === "bundle" ? Buffer.from(version.content.base64, "base64").subarray(0, 2).toString() : "", "PK");
    assert.deepEqual(await archiveBundle({ store: s }, { ownerHash: OWNER, planId: null, board: "../x", title: "", name: "", zip }), { ok: false, code: "invalid" });
    assert.deepEqual(await archiveBundle({ store: s }, { ownerHash: OWNER, planId: null, board: "dzz", title: "", name: "", zip: new Uint8Array(ARTIFACT_LIMITS.chatFile + 1) }), { ok: false, code: "invalid" });
    const tools = code("lib/talk/tools.ts");
    assert.match(tools, /if \(context\.artifacts\) await archiveBundle\(context\.artifacts, \{ ownerHash: context\.ownerHash, planId: context\.planId, board, title: saved \? boardCard\(saved\)\.title : "", name: out\.bundle\.filename, zip: out\.bundle\.zip \}\);/, "결과물 스위치 + 운영자일 때만");
    const route = code("app/api/artifacts/[id]/file/route.ts");
    assert.match(route, /if \(content\.kind === "bundle"\) \{[\s\S]*?"Content-Type": "application\/zip", "Content-Disposition": disposition\("attachment"/);
  });

  await rule("화면 캡처 → 보관함(R-FILE-1 '신청서 캡처') — 바이트 머리로 png · jpeg · webp 만, SVG · HTML · 이름표와 다른 바이트 · 2MB 넘음은 받지 않는다 · 같은 카드는 한 줄", async () => {
    assert.equal(captureMime(PNG), "image/png"); assert.equal(captureMime(JPEG), "image/jpeg");
    assert.equal(captureMime(Uint8Array.from(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))), "image/webp");
    assert.equal(captureMime(Uint8Array.from(Buffer.from("<svg xmlns"))), null);
    assert.ok(captureFromDataUrl(`data:image/png;base64,${b64(PNG)}`));
    assert.equal(captureFromDataUrl(`data:image/svg+xml;base64,${Buffer.from("<svg onload=alert(1)>").toString("base64")}`), null, "SVG 는 받지 않는다");
    assert.equal(captureFromDataUrl(`data:image/png;base64,${Buffer.from("<html><script>").toString("base64")}`), null, "이름표만 그림인 HTML");
    assert.equal(captureFromDataUrl(`data:image/jpeg;base64,${b64(PNG)}`), null, "이름표와 바이트가 다르다");
    assert.equal(captureFromDataUrl(`data:image/png;base64,${b64(new Uint8Array([...PNG, ...new Uint8Array(ARTIFACT_LIMITS.chatFile)]))}`), null, "2MB 넘음");
    assert.equal(captureFromDataUrl("https://example.com/a.png"), null);
    const s = store(), image = `data:image/jpeg;base64,${b64(JPEG)}`;
    const made = await archiveCapture({ store: s }, { ownerHash: OWNER, planId: "plan-1", cardId: "6a1f0c2e-1b2c-4d5e-8f90-123456789abc", title: "정부24 전입신고", image });
    assert.ok(made.ok && made.created && made.summary.kind === "capture");
    const twice = await archiveCapture({ store: s }, { ownerHash: OWNER, planId: "plan-1", cardId: "6a1f0c2e-1b2c-4d5e-8f90-123456789abc", title: "정부24 전입신고", image });
    assert.ok(twice.ok && !twice.created && twice.summary.id === (made.ok ? made.summary.id : ""), "같은 카드는 한 줄");
    assert.deepEqual(await archiveCapture({ store: s }, { ownerHash: OWNER, planId: null, cardId: "a b", title: "x", image }), { ok: false, code: "invalid" });
    assert.ok(isChatKey("dabcdefgh23456789") && isChatKey("m1733300000000abcdef") && !isChatKey("x".repeat(81)) && !isChatKey("../a"));
    const talk = code("app/plan/talk/Talk.tsx");
    assert.match(talk, /const shots = useRef\(artifacts\);/);
    assert.match(talk, /if \(shots\.current && card\.thumb\) keepCapture\(\{ cardId, title: card\.title, image: card\.thumb, planId: plan\.current \}\);/, "답한 승인 카드");
    assert.match(talk, /if \(shots\.current && card\.kind === "browser" && card\.thumb\) keepCapture\(/, "끝난 브라우저 카드");
    assert.match(code("app/plan/talk/page.tsx"), /<Talk [^>]*artifacts=\{artifactsOpen\(gate\.sees\)\}[^>]*\/>/, "결과물 문(스위치)이 열렸을 때만 보낸다");
    const route = code("app/api/artifacts/captures/route.ts");
    for (const need of [/crossSiteBlocked\(request\)/, /enforceRateLimit\("artifact-capture"/, /artifactApiGate\(\)/, /readBoundedJson\(request, /, /archiveCapture\(/]) assert.match(route, need);
    const file = code("app/api/artifacts/[id]/file/route.ts");
    assert.match(file, /if \(content\.kind === "capture"\) \{/);
    const listed = artifactMediaItems([summary({ kind: "capture", format: null }), summary({ id: "00000000-0000-4000-8000-0000000000bb", kind: "document" })]);
    assert.deepEqual(listed.map((item) => item.src), ["/api/artifacts/00000000-0000-4000-8000-0000000000aa/file"], "캡처는 '미디어' 칸");
    assert.deepEqual(artifactFileItems([summary({ kind: "capture", format: null })]), [], "'파일' 칸에는 없다");
  });

  await rule("대화에서 보기(open_chat_file_message) — 결과물 카드 = 결과물 번호 · 서류 카드 = 서류 목록 번호 · 그 밖 = 카드 번호, 마지막 카드의 말풍선까지", () => {
    const artifact: TalkCard = { kind: "artifact", id: "c1", artifactId: "00000000-0000-4000-8000-0000000000aa", what: "miniapp", title: "장부", line: "", version: 1 };
    const docs = (id: string) => ({ kind: "documents", id, title: "서류", line: "", card: { boardId: "dabc" } }) as unknown as TalkCard;
    const browser: TalkCard = { kind: "browser", id: "card-9", title: "정부24", line: "" };
    assert.ok(cardMatches(artifact, "00000000-0000-4000-8000-0000000000aa") && !cardMatches(artifact, "c1"));
    assert.ok(cardMatches(docs("x"), "dabc") && cardMatches(browser, "card-9"));
    const at = (id: string, cards: TalkCard[]): TalkMessage => ({ id, role: "assistant", text: "", at: 0, cards });
    assert.equal(findCardMessage([at("m1", [docs("a")]), at("m2", [browser]), at("m3", [docs("b")])], "dabc"), "m3", "만들기 → 묶기면 묶은 것");
    assert.equal(findCardMessage([at("m1", [browser])], "none"), null);
    const talk = code("app/plan/talk/Talk.tsx"), hook = code("app/plan/talk/use-talk-extras.ts");
    assert.match(talk, /useTalkFind\(ready, messages, goTo\);/);
    assert.match(talk, /data-talk-message="assistant" data-talk-id=\{message\.id\}/);
    assert.match(hook, /const \[key\] = useState\(\(\) => \{/, "대화 화면이 주소를 바꾸기 전에 읽는다");
    assert.match(hook, /findCardMessage\(messages, key\)/);
    assert.match(hook, /params\.delete\(TALK_FIND_PARAM\)/, "주소에서 지운다(새로 고침에 다시 내리지 않게)");
  });

  await rule("이름 바꾸기 · 탭에서 빼기 저장 — 이 계정 것만 · 판은 늘지 않는다 · 새 줄은 탭에 둔다 · PATCH 길은 다른 사이트 쓰기를 막고 이름 규칙을 쓴다", async () => {
    const store = new MemoryArtifactStore();
    const made = await store.create("a", { kind: "miniapp", title: "매출 장부", planId: null, format: null, content: { kind: "miniapp", html: "<p>x</p>" }, note: "" });
    assert.ok(made !== "full");
    assert.equal(made.summary.inTab, true, "만들면 서랍(탭) 줄에 있다");
    assert.equal(await store.update("b", made.summary.id, { title: "남의 것" }), null, "남의 것은 못 바꾼다");
    const renamed = await store.update("a", made.summary.id, { title: "하루 장부" });
    assert.equal(renamed?.title, "하루 장부"); assert.equal(renamed?.version, 1, "판은 늘지 않는다");
    assert.equal((await store.update("a", made.summary.id, { inTab: false }))?.inTab, false);
    const route = code("app/api/artifacts/[id]/route.ts");
    assert.match(route, /export async function PATCH[\s\S]*crossSiteBlocked\(request\)[\s\S]*artifactApiGate\(\)[\s\S]*artifactTitle\(body\.title\)[\s\S]*\.update\(gate\.ownerHash, id/);
    assert.match(read("supabase/migrations/20261206160000_talk_artifacts_chat_files.sql"), /add column if not exists in_tab boolean not null default true/);
    assert.match(read("lib/artifacts/store.ts"), /in_tab,latest_version/);
  });

  await rule("☰ 서랍 미니앱 줄(실측 12-1-a) — 탭 줄 다음 · 이모지 + 이름 · 뺀 것은 없다 · '새 미니앱 만들기'는 다른 줄과 같은 글자색(흐리지 않다)이고 시트와 같은 바로 보내기 · 설명 줄 없음 · 스위치가 꺼지면 묶음이 없다", () => {
    const view = code("app/plan/talk/DrawerMiniapps.tsx"), nav = code("app/plan/talk/TalkNav.tsx");
    assert.ok(nav.indexOf("TALK_TABS.map") < nav.indexOf("<DrawerMiniapps />") && nav.indexOf("<DrawerMiniapps />") < nav.indexOf('tr("drawer.business")'), "탭 줄 다음, 내 사업 앞(글은 번역 표 drawer.business)");
    assert.match(view, /item\.kind === "miniapp" && item\.inTab !== false/);
    assert.match(view, /href=\{miniappHref\(app\.id\)\}/);
    assert.match(view, /onClick=\{\(event\) => goTalkAction\(\{ send: "miniapp", planId: null \}, event\)\}/, "시트와 같은 바로 보내기(대화 탭에서도 — scripts/rule-menu-send-on-talk.test.ts)");
    assert.match(view, /if \(!apps\) return null;/, "목록이 404(스위치 꺼짐 · 운영자 아님)면 없다");
    // 2026-12-29 화면 흠 — 누를 수 있는 줄은 다른 줄과 같은 글자색(흐리면 못 누르는 줄로 보인다), 메뉴 안에 설명 글을 두지 않는다
    assert.match(view, /<Link href="\/plan\/talk" className=\{styles\.drawerRow\} onClick=.*data-drawer-miniapp-new=""/, "새로 만들기 줄 = 서랍 줄 그대로");
    assert.doesNotMatch(view, /<p\b/, "설명 줄 없음");
    assert.doesNotMatch(read("app/plan/talk/frame.module.css"), /\.drawer(?:Dim|Note)\b/, "흐린 글 · 안내 글 모양 없음");
  });

  await rule("대화 안 문서 카드(실측 415 · 416: 할 일 카드 + 파일 카드 → 앱 안 보기 시트 — 자세히는 scripts/talk-doc-card.test.ts) · 그림 카드(대입: 12-11 캡처 그림 185×150) → 그림 보기 화면(12-11-b: 검정 · ← · AI 이름 / 날짜 · ↓ 저장 · 썸네일 줄)", () => {
    const view = code("app/plan/talk/ArtifactCard.tsx"), css = read("app/plan/talk/artifact-card.module.css"), viewer = code("components/image-viewer.tsx"), vcss = read("components/image-viewer.module.css");
    assert.match(view, /card\.what === "document"\) return <DocCard card=\{card\} \/>;/, "문서 = 실측 두 카드(대입이던 알약을 바꿈) · 누르면 보기 시트");
    assert.match(css, /\.image \{[^}]*width: 185px; height: 150px; [^}]*border: 1px solid #e5e5e5; border-radius: var\(--ui-r\)/);
    assert.match(view, /<ImageViewer items=\{viewer\.items\}/);
    assert.match(vcss, /\.viewer \{[^}]*background: #000000/); assert.match(vcss, /\.who b \{[^}]*font-size: 17px; font-weight: 700/); assert.match(vcss, /\.who span \{ font-size: 14px/);
    assert.match(vcss, /\.thumb \{[^}]*width: 42px; height: 49px/);
    assert.match(viewer, /<b data-image-viewer-name="">\{TALK_PARTNER\}<\/b>/); assert.match(viewer, /whenLine\(item\.at/);
    assert.match(viewer, /download aria-label="저장"/);
    assert.match(code("app/plan/files/Files.tsx"), /<ImageViewer items=\{loaded\.captures/, "보관함 캡처도 같은 보기 화면");
  });

  await rule("그림 엔진 — 열쇠가 들어오면 바로 돈다(openai 그림 API) · 미리보기 · 열쇠 없음은 가짜/없음 · 받은 바이트는 png · jpeg · webp 만 · 업체 실패는 한 줄", async () => {
    assert.equal(imageEngineFrom({}, false), null);
    assert.equal(imageEngineFrom({ ARTIFACT_IMAGE_ENGINE: "openai" }, false), null, "열쇠 없으면 없음");
    assert.equal(imageEngineFrom({ ARTIFACT_IMAGE_ENGINE: "openai", ARTIFACT_IMAGE_API_KEY: "k" }, true)?.name, "fake", "합성 미리보기는 실제 업체를 부르지 않는다");
    assert.equal(imageEngineFrom({ ARTIFACT_IMAGE_ENGINE: "openai", ARTIFACT_IMAGE_API_KEY: "k" }, false)?.name, "openai");
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    let sent: { url: string; body: Record<string, unknown>; auth: string } | null = null;
    const fake = (async (url: string, init: RequestInit) => { sent = { url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).Authorization) }; return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from(png).toString("base64") }] }), { status: 200 }); }) as unknown as typeof fetch;
    const out = await openaiImageEngine({ key: "k", fetch: fake }).generate({ prompt: "빵집 포스터", title: "개업", shape: "portrait" });
    assert.ok(out.ok && out.mime === "image/png" && out.bytes.length === png.length);
    assert.equal(sent!.url, "https://api.openai.com/v1/images/generations"); assert.equal(sent!.body.size, "1024x1536"); assert.equal(sent!.body.model, "gpt-image-1"); assert.equal(sent!.auth, "Bearer k");
    const svg = (async () => new Response(JSON.stringify({ data: [{ b64_json: Buffer.from("<svg/>").toString("base64") }] }))) as unknown as typeof fetch;
    assert.equal((await openaiImageEngine({ key: "k", fetch: svg }).generate({ prompt: "x", title: "", shape: "square" })).ok, false, "SVG 등 다른 바이트는 받지 않는다");
    const down = (async () => new Response("no", { status: 500 })) as unknown as typeof fetch;
    const failed = await openaiImageEngine({ key: "k", fetch: down }).generate({ prompt: "x", title: "", shape: "square" });
    assert.ok(!failed.ok && !failed.message.includes("k "), "실패는 한 줄(열쇠를 싣지 않는다)");
  });

  await rule("자리 — 마이그레이션 파일만(종류 bundle · capture · chat_key) · 준비 점검 · 새 길은 동의 표 예외 · 판 보기에 바이트를 싣지 않는다", () => {
    const sql = read("supabase/migrations/20261206160000_talk_artifacts_chat_files.sql");
    assert.match(sql, /add column if not exists chat_key text/);
    assert.match(sql, /check \(kind in \('document','image','miniapp','bundle','capture'\)\)/);
    assert.match(sql, /char_length\(chat_key\) between 1 and 80/);
    assert.match(read("lib/schema-readiness.ts"), /file: "20261206160000_talk_artifacts_chat_files\.sql"[^\n]*columns: \[\["talk_artifacts", "chat_key"\], \["talk_artifacts", "in_tab"\]\][^\n]*onlyWhen: \{ env: "TALK_ARTIFACTS_ENABLED"/);
    assert.match(read("lib/consent/ai-routes.ts"), /path: "\/api\/artifacts\/captures", why: "[^"]*AI 를 부르지 않는다/);
    assert.match(read("lib/artifacts/store.ts"), /const ARTIFACT_COLUMNS = "[^"]*chat_key[^"]*"/);
    const api = code("lib/artifacts/api.ts");
    assert.match(api, /content\.kind === "capture" \? \{ kind: content\.kind, mime: content\.mime \}/);
    assert.match(api, /content\.kind === "bundle" \? \{ kind: content\.kind, name: content\.name \}/);
    assert.match(read("lib/account-delete.ts"), /removeArtifactRows\(supabase, ownerHash\)/, "같은 표 — 탈퇴 때 함께 지운다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("artifacts-archive: 이름 · 탭 · 서랍 미니앱 · 문서 · 그림 카드 · 그림 보기 · 그림 엔진 · 12-8 바로 보내기 · 말풍선 3개 · 미니앱 화면 · ⋯ 시트 · 카드 · 줄 이동 · R-FILE-1 동작 · R-FILE-2 지우기 · 서류 묶음 · 화면 캡처 · 대화에서 보기 · 자리 통과");
})().catch((error) => { console.error(error); process.exit(1); });

function squashOf(value: string) { return value.replace(/[\s.,!?~·"'“”‘’()[\]<>:;\-–—*#•]/g, ""); }
