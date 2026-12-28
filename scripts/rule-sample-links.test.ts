import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as sampleId from "../lib/plan-builder/sample-id";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { OLD_PLAN_DOCS } from "./old-plan-docs";
import { studioHref } from "../lib/plan-builder/studio";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { EXPLORE_TASKS } from "../lib/explore/tasks";
import { EXPLORE_SHEET_TEXT, EXPLORE_TASK_DETAILS } from "../lib/explore/task-details";
import { supportFaqCategories, supportPlatformFacts } from "../lib/support-chat/faq";
import { talkHomeRedirect } from "../lib/talk/entry";
import { talkLinkAction } from "../lib/talk/talk-links";
// @ts-expect-error 형 없는 스크립트
import { fileLook } from "./eye/look.mjs";

/*
 * 규칙: 손님에게 내거는 예시는 하나이고, 어디서 눌러도 지금의 그 예시가 열린다(2026-12-27 사장님 "우리 제안서 샘플같은건 사용자들이 어떻게봐?" → "연결해").
 * 왜: 예시를 새로 만들어도 주소가 화면마다 따로 적혀 있어 소개 화면은 두 번 전 예시(새벽커피)를, 도움말은 없어진 화면을 가리켰고, 일을 맡기는 자리에는 예시가 아예 없었다.
 *   1) 내거는 예시(PUBLIC_SAMPLE)는 목록에 있는 예시 · 이름이 본문 제목과 같고 · 주소마다 화면이나 파일이 있다
 *   2) 손님 화면은 예시 주소를 직접 적지 않는다 — PUBLIC_SAMPLE 에서만 읽는다
 *   3) 결과가 예시와 같은 종류인 일감(사업계획서 · 홈페이지)은 시트를 열면 글 대신 그 예시의 그림이 보이고, 누르면 예시가 열린다 · 준비 중인 일에는 없다
 *   3-1) 시트의 설명 글은 접어 둔다 — 처음 보이는 것은 제목 · 한 줄 · 결과물(그림, 없으면 받는 것) · 맡기기 단추뿐이다
 *      (2026-12-27 사장님 "텍스트로 덕지덕지 다 설명써놓는거보다 이런식으로만들어져요하고 샘플로보여지게하고 아래 버튼누르게 유도하는게맞지않냐?").
 *      손님이 직접 해야 하는 일(제출 · 계약 · 결제)은 접힌 글을 펴지 않아도 보이는 한 줄에 적는다
 *   4) 도움말 · 상담 도우미의 링크는 대화로 튕기는 주소가 아니고, 예시를 말하는 글은 지금 예시의 이름만 부른다
 *   5) 예시 링크는 어느 화면에서 눌러도 예시가 열린다 — 대화 틀(아래 탭 다섯 화면 · 서랍)이 예시 주소를 "계획서 만들어 줘" 부탁으로 바꾸지 않는다
 *      (2026-12-27 눌러 보기: 찾아보기의 [예시 보기]가 대화로 넘어갔다. 로그인한 손님이면 남의 예시로 계획서 만들기가 시작될 뻔했다)
 *   7) 소개 화면의 휴대폰 속 대화는 바로 아래 걸린 예시와 같은 가게다 — 거기 적힌 숫자는 모두 예시 계획서에 있다(반찬 한 팩 5,000원짜리 대화 아래 15,000원짜리 계획서가 걸려 있었다, 2026-12-29)
 *   6) 소개 화면의 예시 그림은 링크가 여는 그 예시를 찍은 것이고, 그림 밑 글도 그 이름이다. 그림이 지금 예시의 글로 찍은 것인지는 화면을 열어 봐야 알아서 화면 점검(scripts/eye/capture.mjs — lib/look/sample-shot.json)이 본다
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
/** 본문 제목('예시 · 퇴근길 반찬가게' · '샘플 · 새벽커피 (창업 초기)')에서 가게 이름만 */
const shopName = (title: string) => title.replace(/^(?:예시|샘플)\s*·\s*/, "").replace(/\s*\(.*$/, "").trim();
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, (text) => text.replace(/[^\n]/g, "")).replace(/^\s*\/\/.*$/gm, "");
const walk = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.slice(0, 900) : String(error)}`); }
}
const sample = (sampleId as { PUBLIC_SAMPLE?: { id: string; name: string; href: Record<"plan" | "homepage" | "operations" | "pdf", string>; image: Record<string, { src: string; width: number; height: number }>; pages: Record<"plan" | "homepage", readonly { src: string; width: number; height: number }[]> } }).PUBLIC_SAMPLE;
const must = () => { assert.ok(sample, "lib/plan-builder/sample-id.ts 에 내거는 예시(PUBLIC_SAMPLE)가 없다"); return sample; };

/** 그림 파일이 있고, 지금 예시를 찍은 것이고, 적힌 크기와 같다 */
function picture(what: string, image: { src: string; width: number; height: number }) {
  assert.ok(existsSync(join(ROOT, `public${image.src}`)), `${what}: 그림이 없다(${image.src})`);
  assert.ok(image.src.startsWith("/home-media/showcase/banchan-") && must().id.includes("banchan"), `${what}: 다른 예시의 그림(${image.src})`);
  const bytes = readFileSync(join(ROOT, `public${image.src}`));
  assert.equal(bytes.subarray(8, 12).toString(), "WEBP");
  const [width, height] = bytes.subarray(12, 16).toString() === "VP8X" ? [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1] : [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  assert.deepEqual([width, height], [image.width, image.height], `${what}: 적힌 크기와 그림이 다르다(글이 밀린다)`);
}

rule("1) 손님에게 보이는 예시는 하나이고 이름 · 주소 · 파일이 맞다", () => {
  const pub = must();
  // 예시를 여럿 두면 옛것이 틀린 채로 남는다 — 뺀 예시 넷의 셈이 틀렸고 만든 쪽 말이 보였다(2026-12-29)
  assert.deepEqual(SAMPLE_DOCS.map((item) => item.id), [pub.id]);
  const doc = SAMPLE_DOCS[0]!;
  for (const old of OLD_PLAN_DOCS) assert.equal(sampleId.retiredSampleHref(`/plan/studio?planId=${old.id}&tab=plan`), `/plan/studio?planId=${pub.id}&tab=plan`, `${old.id}: 옛 주소가 남은 예시로 가지 않는다`);
  assert.deepEqual(readdirSync(join(ROOT, "public/samples")).filter((file) => /^sample_.*\.(?:pdf|docx)$/.test(file) && !file.startsWith(`${pub.id}.`)), ["sample_coffee.pdf"], "뺀 예시의 받는 파일이 남아 있다(새벽커피 PDF 는 부르는 곳이 없는 옛 첫 화면의 시험만 쓴다)");
  const uses = [...walk("app"), ...walk("components"), ...walk("lib")].filter((file) => /samples\/(?:coffee|flower-\w+|pilates)"/.test(read(file)));
  assert.deepEqual(uses, [], "옛 방식으로 쓴 글을 화면이 다시 부른다");
  assert.equal(shopName(doc.title), pub.name, `이름 '${pub.name}' 이 본문 제목 '${doc.title}' 과 다르다`);
  assert.equal(pub.href.operations, studioHref(pub.id, "operations"));
  for (const [what, href] of Object.entries(pub.href)) {
    assert.ok(href.includes(pub.id), `${what}: 다른 예시로 간다(${href})`);
    const path = href.split("?")[0];
    assert.ok(existsSync(join(ROOT, `app${path}/page.tsx`)) || existsSync(join(ROOT, `public${path}`)), `${what}: 없는 곳(${href})`);
  }
});

rule("2) 손님 화면은 예시 주소를 직접 적지 않는다", () => {
  /** 어디에서도 부르지 않는 옛 첫 화면 — 부르는 곳이 생기면 이 예외가 깨진다 */
  const UNUSED = "components/home-service-overview.tsx", UNUSED_PART = "components/home-result-showcase.tsx";
  const files = [...walk("app").filter((file) => !file.startsWith("app/dev/")), ...walk("components"), ...walk("lib").filter((file) => file !== "lib/plan-builder/sample-id.ts" && !file.startsWith("lib/plan-builder/samples/"))];
  assert.ok(files.length > 300, "소스를 읽지 못했다");
  const callers = (name: string) => files.filter((file) => new RegExp(`from "[^"]*/${name}"`).test(read(file)));
  assert.deepEqual(callers("home-service-overview"), [], "옛 첫 화면을 다시 부른다 — 예외를 지운다");
  assert.deepEqual(callers("home-result-showcase"), [UNUSED], "옛 결과물 구간을 다시 부른다 — 예외를 지운다");
  const FIXED = /planId=sample_\w+|\/samples\/sample_\w+|(?:studio|document|homepage|launch|planOpen)Href\(\s*["'`]sample_/;
  const bad = files.filter((file) => file !== UNUSED_PART).flatMap((file) => uncomment(read(file)).split("\n").flatMap((line, at) => FIXED.test(line) ? [`${file}:${at + 1} ${line.trim().slice(0, 120)}`] : []));
  assert.deepEqual(bad, [], `예시 주소를 직접 적은 곳(PUBLIC_SAMPLE.href 를 쓴다):\n${bad.join("\n")}`);
  for (const line of ['href="/plan/document?planId=sample_coffee"', 'studioHref("sample_coffee", "operations")', '"/samples/sample_x.pdf"']) assert.match(line, FIXED, "자기 점검 — 이 모양을 잡는다");
});

rule("3) 예시와 같은 결과를 받는 일감은 시트에 [예시 보기]", () => {
  const pub = must();
  const KIND: Array<[RegExp, "plan" | "homepage"]> = [[/^사업계획서 한 편/, "plan"], [/^홈페이지 초안/, "homepage"]];
  const found = new Set<string>();
  for (const task of EXPLORE_TASKS) {
    const detail = EXPLORE_TASK_DETAILS[task.id] as (typeof EXPLORE_TASK_DETAILS)[string] & { sample?: string };
    const kind = KIND.find(([shape]) => detail.get.some((line) => shape.test(line)))?.[1];
    if (task.status !== "ready") { assert.equal(detail.sample, undefined, `${task.id}: 준비 중인 일에 예시를 걸었다`); continue; }
    assert.equal(detail.sample, kind, `${task.id}: 받는 것과 예시의 종류가 다르다`);
    if (kind) { found.add(kind); assert.ok(pub.href[kind], kind); }
  }
  assert.deepEqual([...found].sort(), ["homepage", "plan"], "사업계획서 · 홈페이지 일감을 찾지 못했다");
  const sheet = read("app/plan/explore/ExploreSheet.tsx");
  assert.match(sheet, /const sample = href \? detail\?\.sample \?\? null : null;/, "준비 중이면 예시 없음");
  assert.match(sheet, /<a href=\{PUBLIC_SAMPLE\.href\[sample\]\}[^\n]*data-explore-sheet-sample=""/, "주소는 PUBLIC_SAMPLE 에서");
  assert.match(sheet, /PUBLIC_SAMPLE\.pages\[sample\]\.map\(/, "그림도 PUBLIC_SAMPLE 에서");
  // 2026-12-27 사장님 "하단문구도없애 그냥 상단에 (예시) 이렇게 제목옆에있으면되잖아"
  assert.match(sheet, /<b>\{EXPLORE_SHEET_TEXT\.sample\} <i>\{EXPLORE_SHEET_TEXT\.sampleTag\}<\/i><\/b>/, "예시라는 말은 제목 옆에");
  assert.match(sheet, /PUBLIC_SAMPLE\.pages\[sample\]\.map\([^\n]*<\/span>\s*<\/a>/, "그림 아래에는 글이 없다");
  const link = sheet.slice(sheet.indexOf("<a href={PUBLIC_SAMPLE.href[sample]}")), strip = link.slice(link.indexOf("PUBLIC_SAMPLE.pages[sample].map("));
  assert.match(strip, /^PUBLIC_SAMPLE\.pages\[sample\]\.map\(\(\w+\) => <img [^\n]*? \/>\)\}<\/span>\s*<\/a> : /, "그림 줄 뒤에 바로 닫힌다 — 같은 줄 · 링크 뒤에도 글이 없다");
  assert.equal(EXPLORE_SHEET_TEXT.sampleTag, "(예시)"); assert.ok(EXPLORE_SHEET_TEXT.sample.length >= 4, "제목이 비었다");
  for (const [kind, pages] of Object.entries(pub.pages)) { assert.ok(pages.length >= 3, `${kind}: 그림이 셋은 있다`); for (const page of pages) picture(kind, page); }
});

rule("3-1) 시트의 설명 글은 접어 둔다 — 먼저 보이는 것은 결과물과 단추", () => {
  const sheet = uncomment(read("app/plan/explore/ExploreSheet.tsx"));
  const fold = sheet.indexOf("<details "), end = sheet.indexOf("</details>");
  assert.ok(fold > 0 && end > fold && sheet.indexOf("<details", fold + 1) < 0, "접는 칸은 하나");
  assert.doesNotMatch(sheet.slice(fold, sheet.indexOf(">", fold)), /\bopen\b/, "처음엔 접혀 있다");
  for (const part of ["does", "bring", "self", "tools"]) { const at = sheet.indexOf(`data-explore-sheet-part="${part}"`); assert.ok(at > fold && at < end, `'${part}' 글이 접는 칸 밖에 있다`); }
  for (const seen of ["data-explore-sheet-sample", 'data-explore-sheet-part="get"']) { const at = sheet.indexOf(seen); assert.ok(at > 0 && at < fold, `${seen}: 결과물은 접지 않고 먼저 보인다`); }
  for (const task of EXPLORE_TASKS) if (task.status === "ready" && (task.selfSubmit || (AGENT_RECIPES.find((item) => item.id === task.recipeId)?.customerActions ?? []).length)) assert.match(task.line, /직접/, `${task.id}: 직접 하실 일이 접힌 글에만 있다 — 한 줄 설명에도 적는다`);
});

rule("4) 도움말 · 상담 도우미 — 튕기는 주소 없음 · 지금 예시의 이름만", () => {
  const pub = must();
  const items = supportFaqCategories.flatMap((category) => category.items);
  const route = uncomment(read("app/api/support/assistant/route.ts"));
  const helper = [...route.matchAll(/^\s*"?([\w-]+)"?: \{ href: (?:"([^"]+)"|PUBLIC_SAMPLE\.href\.(\w+)), label: "([^"]+)" \}/gm)].map(([, id, href, kind, label]) => ({ id, href: href ?? pub.href[kind as "plan"], label }));
  assert.ok(helper.length >= 5, "상담 도우미의 링크 표를 읽지 못했다");
  const links = [...items.flatMap((item) => item.link ? [{ id: item.id, ...item.link }] : []), ...helper];
  for (const link of links) {
    const [pathname, search = ""] = link.href.split("?");
    assert.equal(talkHomeRedirect({ entry: { open: true, home: true }, pathname, search }), null, `${link.id}: '${link.label}'(${link.href}) 을 누르면 대화로 튕긴다`);
  }
  for (const id of ["sample-docs", "plan-samples"]) assert.equal(links.find((link) => link.id === id)?.href, pub.href.plan, `${id}: 지금 예시로 가지 않는다`);
  const others = OLD_PLAN_DOCS.map((doc) => shopName(doc.title));
  assert.ok(others.includes("퇴근필라") && others.every((name) => name.length >= 3), "다른 예시의 이름을 읽지 못했다");
  const texts = [...items.flatMap((item) => [item.answer, item.appAnswer ?? ""]), ...supportPlatformFacts];
  for (const text of texts) for (const name of [...others, "‘내 사업’ 화면 아래"]) assert.ok(!text.includes(name), `도움말이 옛 예시 · 없는 자리를 말한다('${name}'): ${text.slice(0, 70)}…`);
  assert.ok(items.find((item) => item.id === "sample-docs")?.answer.includes(pub.name) && supportPlatformFacts.some((fact) => fact.includes("예시") && fact.includes(pub.name)), "예시의 이름을 말하지 않는다");
  // 가린 예시를 '손질 없이'라고 하지 않는다 — 가게 이름과 주소를 가렸다(SAMPLE_MASK_NOTE)
  const quality = items.find((item) => item.id === "sample-quality")?.answer ?? "";
  assert.ok(!/손질 없이|그대로예요/.test(quality) && /가렸어요/.test(quality), "가린 것을 밝힌다");
});

rule("5) 대화 틀 안에서 눌러도 예시가 열린다 — 내 사업 주소만 대화의 일이 된다", () => {
  const pub = must();
  const pages = [pub.href.plan, pub.href.homepage, pub.href.operations, `/plan/studio?planId=${pub.id}&tab=plan`];
  for (const href of pages) assert.equal(talkLinkAction(href), null, `${href}: 누르면 예시 대신 대화로 간다`);
  assert.deepEqual(talkLinkAction("/plan/document?planId=p1"), { send: "plan", planId: "p1" }, "내 사업의 계획서는 그대로 대화의 일");
  assert.deepEqual(talkLinkAction("/plan/homepage"), { send: "homepage", planId: null });
});

rule("6) 소개 화면의 예시 그림 = 링크가 여는 그 예시", () => {
  const pub = must();
  for (const [what, image] of Object.entries(pub.image)) picture(what, image);
  const shot = JSON.parse(read("lib/look/sample-shot.json")) as Record<string, string>, screens = (JSON.parse(read("lib/look/eye.json")) as { screens: Array<{ name: string }> }).screens.map(one => one.name);
  assert.deepEqual(Object.keys(shot), ["예시 계획서", "예시 홈페이지", "소개 대화", "받는 PDF"], "그림을 찍은 때의 글이 적혀 있다(shoot-sample-media.mts 가 적는다)");
  assert.equal(shot["받는 PDF"], fileLook(`public${pub.href.pdf}`, true), "찾아보기의 쪽 그림은 지금 받는 PDF 를 찍은 것이다 — PDF 를 다시 구웠으면 그림도 다시 찍는다(shoot-sample-media.mts)");
  for (const [name, words] of Object.entries(shot)) assert.ok((screens.includes(name) || name === "소개 대화" || name === "받는 PDF") && /^[0-9a-f]{10}$/.test(words), `${name}: 화면 점검이 견줄 수 있다`);
  for (const file of ["components/intro-site/intro-site.tsx", "components/home-prompt-sections.tsx"]) {
    const source = uncomment(read(file));
    assert.doesNotMatch(source, /\/home-media\/showcase\//, `${file}: 예시 그림은 PUBLIC_SAMPLE.image 에서 읽는다`);
    assert.match(source, /PUBLIC_SAMPLE\.image\.plan/, file);
    assert.match(source, /\{PUBLIC_SAMPLE\.name\} <span>\(예시\)<\/span>/, `${file}: 그림 밑 글의 이름 옆에 (예시)`);
    for (const old of ["퇴근필라", "새벽커피"]) assert.ok(!source.includes(old), `${file}: 옛 예시 이름 '${old}'`);
  }
});

rule("7) 휴대폰 속 대화 = 예시와 같은 가게", () => {
  const doc = SAMPLE_DOCS.find((item) => item.id === must().id)!, plan = Object.values(doc.sections ?? {}).map((one) => one.markdown).join("\n").replace(/\s/g, "");
  const talk = read("components/intro-site/phone-screen.tsx").match(/\n  plan: \{\n([\s\S]*?)\n  \},\n/)?.[1] ?? "", said = [...talk.matchAll(/"([^"]*)"/g)].map(([, text]) => text).join(" ");
  const numbers = [...said.matchAll(/[\d,]+\s*(?:만\s*)?(?:원|세트)/g)].map(([text]) => text.replace(/\s/g, ""));
  assert.ok(numbers.length >= 6, `숫자를 읽었다(${numbers.join(" · ")})`);
  for (const number of numbers) assert.ok(plan.includes(number), `대화의 ‘${number}’이 예시 계획서에 없다`);
  assert.ok(said.includes(must().name), `대화의 가게가 예시(${must().name})와 다르다`);
});

if (failed) { console.error(`rule-sample-links: ${failed}개 실패`); process.exit(1); }
console.log("rule-sample-links ok");
