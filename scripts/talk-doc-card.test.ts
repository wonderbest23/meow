import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 대화 안 문서 — 할 일 카드 · 파일 카드 · 앱 안 보기 시트(참고 앱 실측 2026-12-06, 저장소 밖 측정 폴더 415~418. 값은 lib/measured/registry.json doc-card/* · doc-viewer/*):
 *   참고 앱   보관함 파일 ⋯ [채팅에서 보기] → 그 파일이 만들어진 대화 자리. 대화 안에는 할 일 카드(이모지 + 제목 / '완료 · 때') 와
 *             파일 카드(미리보기 · 종류 아이콘 · 이름 · '쪽 · 크기 · 종류'). 글 파일을 누르면 아래 시트로 앱 안에서 읽는다(✕ · 이름 · 저장 · 공유)
 *   우리      보관함 → 대화에서 보기는 이미 있다(lib/artifacts/archive-actions.ts ?find=). 없던 것만: 문서 카드(미니앱 알약 대입)를 실측 두 카드로,
 *             누르면 파일 내려받기 대신 앱 안 보기 시트(우리 문서는 형식과 상관없이 같은 글 한 벌 DocSpec 이라 모두 글처럼 읽힌다)
 * 일반 규칙(실제 AI 0):
 *   1) 크기 · 쪽 · 종류 줄 — 받을 파일을 그대로 그린 바이트 수 · 쪽 수(PDF 는 파일 속 쪽 수, PPT 는 장 수, 워드 · 엑셀은 쪽을 모르니 쓰지 않는다 — 지어내지 않는다)
 *   2) 파일 정보 길 — 같은 문 · 저장 안 함 · 바이트는 싣지 않고 정보와 미리보기 글(앞 몇 덩어리)만 · 화면은 받은 것을 다시 거른다
 *   3) 할 일 카드 — 제목 / '완료 · n시간 전'(만든 때가 없으면 '완료'만) · 누를 것이 없다(우리는 일 자세히 화면이 없다)
 *   4) 파일 카드 모양 = 실측(폭 · 안쪽 · 미리보기 높이 · 띠 · 모서리 · 아이콘 · 글 자리 · 색)
 *   5) 보기 시트 — 아래 시트 한 부품(TalkSheet: 뒤로 표 · Esc · 막) · 머리 차례 = 실측 · 저장 = 그 판 파일 · 공유 = 파일 → 글 → 복사 · 몸 = 실측 값
 *   6) 보관함 → 대화에서 보기 — 문서 줄도 그 카드가 든 말로 간다 · 대화 카드는 여전히 data-artifact-card="document"
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const block = (css: string, selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `CSS 에 ${selector} 가 없어요`);
  return css.slice(at, css.indexOf("}", at));
};
const prop = (css: string, selector: string, name: string) => block(css, selector).match(new RegExp(`[;{\\s]${name}:\\s*([^;]+);`))?.[1].trim() ?? "";
const px = (id: string) => `${mv(id)}px`;
const hex = (id: string) => String(mv(id)).toLowerCase();

async function main() {
  const { DOC_CARD_TEXT, docSizeLabel, docMetaLine, docTaskLine, docPreviewSpec, cleanDocMeta, docFileHref, docMetaHref, docSpecHref, DOC_PREVIEW_LIMITS } = await import("../lib/artifacts/doc-card");
  const { docPages } = await import("../lib/artifacts/doc-meta");
  const { renderDocFile } = await import("../lib/artifacts/document-render");
  const { archiveLinks, findCardMessage } = await import("../lib/artifacts/archive-actions");
  const JSZip = (await import("jszip")).default;
  const spec = {
    title: "행사 안내",
    sections: [
      { title: "언제 · 어디서", blocks: [{ type: "paragraph" as const, text: "토요일 오후 두 시, 가게 앞마당에서 열어요." }, { type: "bullets" as const, items: ["시식", "할인 쿠폰", "사진 찍기"] }] },
      { title: "준비물", blocks: [{ type: "table" as const, columns: ["물건", "개수"], rows: [["천막", "1"], ["의자", "20"], ["물", "40"], ["쿠폰", "100"], ["현수막", "1"]] }] },
      { title: "연락", blocks: [{ type: "paragraph" as const, text: "궁금한 점은 가게로 전화 주세요." }] },
    ],
  };
  const font = () => Promise.resolve(new Uint8Array(readFileSync(new URL("../public/fonts/NanumGothic-Regular.ttf", import.meta.url))));
  const card = { kind: "artifact" as const, id: "c-doc", artifactId: "00000000-0000-4000-8000-0000000000d1", what: "document" as const, title: "행사 안내", line: "", version: 3, format: "pdf" as const };
  const dc = read("app/plan/talk/DocCard.tsx"), dcss = read("app/plan/talk/doc-card.module.css");
  const viewer = read("components/talk-doc-viewer.tsx"), vcss = read("components/talk-doc-viewer.module.css");
  const route = read("app/api/artifacts/[id]/file/route.ts");

  await rule("1) 크기 · 쪽 · 종류 줄 — 받을 파일 그대로의 바이트 · 쪽(PDF 쪽 · PPT 장), 워드 · 엑셀은 쪽을 쓰지 않는다", async () => {
    assert.equal(docSizeLabel(1), "1KB", "1KB 보다 작아도 1KB");
    assert.equal(docSizeLabel(66 * 1024 + 100), "66KB");
    assert.equal(docSizeLabel(Math.round(2.35 * 1024 * 1024)), "2.4MB");
    const order = mv("doc-card/file.metaWords") as string[];
    const line = docMetaLine({ name: "행사 안내.pdf", format: "pdf", size: 66 * 1024, pages: 4 });
    // 종류 칸은 쉬운 말(2026-12-10 점검 13차 23 '10KB · docx' — 표 data/talk/customer-words.json latin.plain). 차례는 실측 그대로
    assert.equal(line, "4페이지 · 66KB · 문서 파일", `실측 차례 ${order.join(" · ")}`);
    assert.equal(docMetaLine({ name: "행사 안내.docx", format: "docx", size: 7 * 1024, pages: null }), "7KB · 워드 파일", "쪽을 모르면 쪽 없이(실측 '7KB · md' 꼴)");
    const pdf = await renderDocFile(spec, "pdf", { today: "2026-12-06", font });
    const inFile = Number(Buffer.from(pdf.bytes).toString("latin1").match(/\/Type \/Pages [^>]*\/Count (\d+)/)?.[1]);
    assert.ok(inFile >= 1, "PDF 속 쪽 수를 읽을 수 있다");
    assert.equal(await docPages(pdf.bytes, "pdf"), inFile, "PDF = 파일 속 쪽 수");
    const pptx = await renderDocFile(spec, "pptx", { today: "2026-12-06" });
    const slides = Object.keys((await JSZip.loadAsync(pptx.bytes)).files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length;
    assert.equal(await docPages(pptx.bytes, "pptx"), slides, "PPT = 파일 속 장 수");
    assert.equal(await docPages((await renderDocFile(spec, "docx", { today: "2026-12-06" })).bytes, "docx"), null, "워드는 쪽을 지어내지 않는다");
    assert.equal(await docPages((await renderDocFile(spec, "xlsx", { today: "2026-12-06" })).bytes, "xlsx"), null, "엑셀은 쪽이 없다");
    assert.equal(await docPages(new Uint8Array([1, 2, 3]), "pdf"), null, "읽지 못하면 null");
  });

  await rule("2) 파일 정보 길 — 같은 문 · 저장 안 함 · 바이트 없이 정보 + 미리보기 글만 · 화면은 받은 것을 다시 거른다", () => {
    assert.match(route, /url\.searchParams\.get\("meta"\) === "1"/, "?meta=1");
    const branch = route.slice(route.indexOf('url.searchParams.get("meta") === "1"'));
    assert.match(branch.slice(0, 600), /NextResponse\.json\(\{ meta: \{ name: file\.name, format, size: file\.bytes\.length, pages: await docPages\(file\.bytes, format\) \}, preview: docPreviewSpec\(content\.spec\) \}, \{ headers: NO_STORE \}\)/, "정보 + 미리보기만 · 저장 안 함");
    assert.ok(route.indexOf("artifactApiGate()") < route.indexOf('get("meta")'), "파일과 같은 문을 먼저 지난다");
    const preview = docPreviewSpec(spec);
    const blocks = preview.sections.reduce((sum, section) => sum + section.blocks.length, 0);
    assert.ok(blocks <= DOC_PREVIEW_LIMITS.blocks && preview.sections.length <= DOC_PREVIEW_LIMITS.sections, "미리보기는 앞 몇 덩어리만");
    for (const section of preview.sections) for (const item of section.blocks) if (item.type === "table") assert.ok(item.rows.length <= DOC_PREVIEW_LIMITS.rows, "표는 앞 몇 줄만");
    assert.equal(preview.title, spec.title);
    assert.deepEqual(cleanDocMeta({ name: "a.pdf", format: "pdf", size: 10, pages: 2 }), { name: "a.pdf", format: "pdf", size: 10, pages: 2 });
    assert.equal(cleanDocMeta({ name: "a.pdf", format: "exe", size: 10, pages: 2 }), null, "모르는 형식");
    assert.equal(cleanDocMeta({ name: "a.pdf", format: "pdf", size: -1, pages: 2 }), null, "이상한 크기");
    assert.deepEqual(cleanDocMeta({ name: "a.pdf", format: "pdf", size: 10, pages: "x" }), { name: "a.pdf", format: "pdf", size: 10, pages: null }, "이상한 쪽은 쓰지 않는다");
    assert.equal(docFileHref(card), `/api/artifacts/${card.artifactId}/file?v=${card.version}`, "그 판의 파일");
    assert.equal(docMetaHref(card), `/api/artifacts/${card.artifactId}/file?v=${card.version}&meta=1`);
    assert.equal(docSpecHref(card), `/api/artifacts/${card.artifactId}?v=${card.version}`, "보기 시트는 그 판의 글");
    assert.match(dc, /cleanDocMeta\(body\?\.meta\)/, "화면은 받은 정보를 다시 거른다");
    assert.match(dc, /cleanDocSpec\(body\?\.preview\)/, "미리보기 글도 다시 거른다");
    assert.match(viewer, /cleanDocSpec\(content\.spec\)/, "보기 시트 글도 다시 거른다");
  });

  await rule("3) 할 일 카드 — 제목 / '완료 · n시간 전'(만든 때 없으면 '완료') · 누를 것이 없다", () => {
    const now = Date.parse("2026-12-06T12:00:00Z");
    assert.equal(docTaskLine(now - 12 * 3_600_000, now), "완료 · 12시간 전");
    assert.equal(docTaskLine(now - 5 * 60_000, now), "완료 · 5분 전");
    assert.equal(docTaskLine(undefined, now), "완료", "만든 때를 모르면 때를 지어내지 않는다");
    assert.match(DOC_CARD_TEXT.task("행사 안내"), /행사 안내/);
    const task = dc.slice(dc.indexOf("data-artifact-task="), dc.indexOf('<div role="button"'));
    assert.ok(task.length > 0 && dc.indexOf("data-artifact-task=") < dc.indexOf("data-artifact-card=\"document\""), "할 일 카드가 파일 카드 위");
    assert.doesNotMatch(task, /<button|<a |onClick|<Link/, "할 일 카드는 누를 것이 없다");
    assert.match(task, /docTaskLine\(card\.at, now\)/);
  });

  await rule("4) 파일 카드 · 할 일 카드 모양 = 실측(폭 · 높이 · 모서리 · 안쪽 · 미리보기 · 띠 · 아이콘 · 글 자리 · 색)", () => {
    assert.equal(prop(dcss, ".task", "width"), px("doc-card/task.width"));
    assert.equal(prop(dcss, ".task", "max-width"), "100%");
    assert.equal(prop(dcss, ".task", "height"), px("doc-card/task.height"));
    assert.equal(prop(dcss, ".task", "border-radius"), px("doc-card/task.radius"));
    assert.equal(prop(dcss, ".task", "background"), hex("doc-card/task.background"));
    assert.equal(prop(dcss, ".task", "padding-left"), px("doc-card/task.padLeft"));
    assert.equal(prop(dcss, ".task", "padding-top"), px("doc-card/task.padLeft"), "위도 같은 14");
    assert.equal(prop(dcss, ".taskWhen", "color"), hex("doc-card/task.subColor"));
    assert.equal(prop(dcss, ".taskTitle", "font-size"), px("doc-card/task.titleFont"));
    assert.equal(Number.parseFloat(prop(dcss, ".taskTitle", "line-height")) + Number.parseFloat(prop(dcss, ".taskWhen", "margin-top")), mv("doc-card/task.titleToSub"), "제목 줄 위 → 회색 줄 위");
    assert.equal(prop(dcss, ".file", "width"), px("doc-card/file.width"));
    assert.equal(prop(dcss, ".file", "max-width"), "100%");
    assert.equal(prop(dcss, ".file", "border-radius"), px("doc-card/file.radius"));
    assert.equal(prop(dcss, ".file", "background"), hex("doc-card/task.background"), "할 일 카드와 같은 회색");
    assert.equal(prop(dcss, ".file", "padding"), `${px("doc-card/file.inset")} ${px("doc-card/file.inset")} 0`, "미리보기 둘레 안쪽");
    assert.equal(prop(dcss, ".preview", "height"), px("doc-card/file.preview"));
    assert.equal(prop(dcss, ".preview", "border-radius"), px("doc-card/file.previewRadius"));
    assert.equal(prop(dcss, ".band", "height"), px("doc-card/file.band"));
    assert.equal(Number.parseFloat(prop(dcss, ".band", "margin-left")) + mv("doc-card/file.inset"), 0, "띠는 카드 끝까지(안쪽을 되돌린다)");
    assert.equal(prop(dcss, ".fileIcon", "width"), px("doc-card/file.iconWidth"));
    assert.equal(prop(dcss, ".fileIcon", "height"), px("doc-card/file.iconHeight"));
    assert.equal(prop(dcss, ".fileIcon", "left"), px("doc-card/file.iconLeft"));
    assert.equal(prop(dcss, ".fileIcon", "background"), hex("doc-card/file.otherColor"), "모르는 형식은 글 파일 회색");
    assert.equal(prop(dcss, ".fileIcon[data-format=\"pdf\"]", "background"), hex("doc-card/file.pdfColor"), "PDF 는 빨강");
    assert.equal(prop(dcss, ".fileText", "left"), px("doc-card/file.textLeft"));
    assert.equal(prop(dcss, ".fileName", "font-size"), px("doc-card/file.nameFont"));
    assert.equal(Number.parseFloat(prop(dcss, ".fileName", "line-height")) + Number.parseFloat(prop(dcss, ".fileMeta", "margin-top")), mv("doc-card/file.nameToMeta"), "이름 줄 위 → 정보 줄 위");
    assert.equal(prop(dcss, ".fileMeta", "color"), hex("doc-card/file.metaColor"));
    assert.match(dc, /<DocBody spec=\{preview\} \/>/, "미리보기 = 보기 시트와 같은 몸을 작게(글 파일 카드 실측 꼴)");
  });

  await rule("5) 보기 시트 — 아래 시트 한 부품(뒤로 표 · Esc · 막) · 머리 차례 = 실측 · 저장 = 그 판 파일 · 공유 = 파일 → 글 → 복사 · 몸 = 실측", () => {
    assert.match(viewer, /<TalkSheet name="doc-viewer" title=\{shown\} open onClose=\{onClose\} className=\{styles\.sheet\} head=\{/, "아래 시트 부품 하나(useDialogFocus → 뒤로 표) · 제목은 파일 종류 꼬리 없는 이름(16차 23)");
    assert.match(read("components/talk-sheet.tsx"), /useDialogFocus<HTMLDivElement>\(open, \{ onEscape: onClose \}\)/);
    assert.match(read("components/talk-sheet.tsx"), /className=\{className \? `\$\{styles\.sheet\} \$\{className\}` : styles\.sheet\}/, "덧붙는 class 는 시트 모양을 바꾸지 않고 더한다");
    const order = mv("doc-viewer/actions") as string[];
    const at = order.map((name) => viewer.indexOf(`data-doc-viewer-${name}=""`));
    assert.ok(at.every((n) => n > 0) && at.every((n, i) => i === 0 || n > at[i - 1]), `머리 차례 ${order.join(" · ")}`);
    assert.ok(viewer.indexOf("data-doc-viewer-title") > at[0] && viewer.indexOf("data-doc-viewer-title") < at[1], "이름은 닫기와 저장 사이");
    assert.match(viewer, /fileHref = docFileHref\(card\)/);
    assert.match(viewer, /<a href=\{`\$\{fileHref\}&download=1`\} download=\{name\}[^>]*data-doc-viewer-save=""/, "저장 = 그 판 파일 받기");
    assert.match(viewer, /navigator\.canShare\?\.\(\{ files: \[file\] \}\)[\s\S]*navigator\.share\(\{ files: \[file\], title: name \}\)[\s\S]*navigator\.share\(\{ title: name, text \}\)[\s\S]*navigator\.clipboard\.writeText\(text\)/, "파일 공유 → 글 공유 → 복사");
    assert.match(viewer, /error\.name === "AbortError"/, "공유를 그만둔 것은 실패가 아니다");
    assert.match(viewer, /const specHref = docSpecHref\(card\)[\s\S]*fetch\(specHref, /, "그 판의 글");
    assert.equal(prop(vcss, ".sheet[data-doc-viewer-sheet]", "top"), px("doc-viewer/sheet.top"), "시트 class 보다 강하게(CSS 순서와 상관없이)");
    assert.equal(prop(vcss, ".sheet[data-doc-viewer-sheet]", "max-height"), "none", "시트 높이 상한을 풀어 위끝을 실측 자리에");
    const sheetCss = read("components/talk-sheet.module.css");
    const handle = sheetCss.match(/\.handle \{[^}]*height: (\d+)px; margin: (\d+)px/), side = Number(sheetCss.match(/\.sheet \{[^}]*padding: 0 (\d+)px/)?.[1]);
    assert.ok(handle && side > 0, "아래 시트 손잡이 · 안쪽을 읽는다");
    assert.equal(prop(vcss, ".head", "padding-top"), `${mv("doc-viewer/button.top") - Number(handle[1]) - Number(handle[2])}px`, "원 위 = 시트 위에서 실측(손잡이 몫을 빼고)");
    assert.equal(Number.parseFloat(prop(vcss, ".head", "margin-left")) + side, mv("doc-viewer/button.side"), "닫기 원 왼끝 = 화면 끝에서 실측(시트 안쪽 + 머리 바깥)");
    assert.equal(Number.parseFloat(prop(vcss, ".head", "margin-right")) + side, mv("doc-viewer/button.side"), "공유 원 오른끝도");
    assert.equal(prop(vcss, ".round", "width"), px("doc-viewer/button.size"));
    assert.equal(prop(vcss, ".round", "border"), `1px solid ${hex("doc-viewer/button.border")}`);
    assert.equal(prop(vcss, ".round", "color"), hex("doc-viewer/head.color"));
    assert.equal(prop(vcss, ".tools", "gap"), px("doc-viewer/button.gap"));
    assert.equal(prop(vcss, ".name", "color"), hex("doc-viewer/head.color"));
    assert.equal(prop(vcss, ".rule", "margin-top"), px("doc-viewer/divider.gap"));
    assert.equal(prop(vcss, ".rule", "background"), hex("doc-viewer/divider.color"));
    assert.equal(Number.parseFloat(prop(vcss, ".body", "padding-left")) + side, mv("doc-viewer/body.side"), "글 왼끝 = 실측(시트 안쪽 + 몸 안쪽)");
    assert.equal(prop(vcss, ".body", "padding-right"), prop(vcss, ".body", "padding-left"));
    assert.equal(prop(vcss, ".body", "padding-top"), px("doc-viewer/body.top"));
    assert.equal(prop(vcss, ".doc", "gap"), px("doc-viewer/body.gap"));
    assert.equal(prop(vcss, ".doc p, .doc li", "line-height"), px("doc-viewer/p.line"));
    assert.equal(prop(vcss, ".doc p, .doc li", "font-size"), px("doc-viewer/p.font"));
    assert.equal(prop(vcss, ".doc h2, .doc h3", "line-height"), px("doc-viewer/h.line"));
    assert.equal(prop(vcss, ".doc h2, .doc h3", "font-size"), px("doc-viewer/h.font"));
    assert.equal(prop(vcss, ".scroller", "overflow-x"), "auto", "표는 옆으로 밀린다");
    assert.equal(prop(vcss, ".scroller", "border-radius"), px("doc-viewer/table.radius"));
    assert.equal(prop(vcss, ".scroller", "border"), `1px solid ${hex("doc-viewer/table.border")}`);
    assert.equal(prop(vcss, ".doc th, .doc td", "padding"), `${px("doc-viewer/table.cellY")} ${px("doc-viewer/table.cellX")}`);
    assert.equal(prop(vcss, ".doc th", "border-bottom"), `1px solid ${hex("doc-viewer/table.border")}`);
    assert.equal(prop(vcss, ".doc tbody tr + tr td", "border-top"), `1px solid ${hex("doc-viewer/table.rowLine")}`);
    // 글은 말풍선과 같은 묶음 그리기(boundText — 16차 23: 줄이 여는 괄호로 끝났다)
    assert.match(viewer, /<h2>\{boundText\(spec\.title\)\}<\/h2>[\s\S]*<h3>\{boundText\(section\.title\)\}<\/h3>/, "문서 제목 · 절 제목");
  });

  await rule("6) 보관함 → 대화에서 보기 — 문서 줄도 그 카드가 든 말로 · 대화 카드는 data-artifact-card=\"document\" 그대로", () => {
    const links = archiveLinks({ id: card.artifactId, kind: "document", planId: "p1", chatKey: null });
    assert.equal(links.chat, `/plan/talk?planId=p1&find=${card.artifactId}`);
    assert.equal(findCardMessage([{ id: "m1", role: "user", text: "문서 만들어 줘", at: 0 }, { id: "m2", role: "assistant", text: "", at: 1, cards: [card] }], card.artifactId), "m2");
    assert.match(read("app/plan/talk/ArtifactCard.tsx"), /if \(card\.what === "document"\) return <DocCard card=\{card\} \/>;/);
    assert.match(dc, /<div role="button" tabIndex=\{0\} className=\{styles\.file\}[^>]*data-artifact-card="document"[^>]*onClick=\{show\} onKeyDown=\{onKey\}>/, "카드를 누르면 보기 시트(내려받기는 시트의 저장) · 글 덩어리를 품으니 button 대신 role=button + Enter/Space");
  });

  await rule("7) 미리보기 칸은 비어 있지 않다 — 파일 그리기를 기다리지 않고(따로 가벼운 길) · 못 받으면 1 · 2 · 4초 다시 묻고 · 받기 전에는 제목 자리 표시", async () => {
    const { docPreviewHref, docLoad, DOC_LOAD_RETRY_MS } = await import("../lib/artifacts/doc-card");
    // 앱을 막 띄웠을 때 하얀 칸(2026-12-06): 미리보기 글이 무거운 파일 그리기(PDF 글꼴 받기 · 쪽 세기) 뒤에 같은 답으로 와서, 그동안 · 실패하면 영영 비었다
    assert.equal(docPreviewHref(card), `/api/artifacts/${card.artifactId}/file?v=${card.version}&preview=1`, "미리보기 글만 받는 길");
    const at = route.indexOf('url.searchParams.get("preview") === "1"');
    assert.ok(at > route.indexOf("artifactApiGate()") && at < route.indexOf("renderDocFile("), "미리보기 길은 같은 문을 지나고 파일을 그리기 전에 답한다");
    assert.match(route.slice(at, at + 300), /NextResponse\.json\(\{ preview: docPreviewSpec\(content\.spec\) \}, \{ headers: NO_STORE \}\)/, "미리보기 글만 · 저장 안 함");
    assert.match(dc, /previewKey = docPreviewHref\(card\)/); assert.match(dc, /docLoad\(\(\) => get\(previewKey\)/, "화면은 미리보기 글을 따로 받는다");
    assert.match(dc, /docLoad\(\(\) => get\(key\)/, "파일 정보도 따로(하나가 늦어도 다른 하나는 먼저)");
    assert.deepEqual([...DOC_LOAD_RETRY_MS], [1000, 2000, 4000], "다시 묻는 간격(참고 앱 재시도 목록 1 · 2 · 4 꼴)");
    const waited: number[] = [];
    let calls = 0;
    const got = await docLoad(async () => (++calls < 3 ? null : "ok"), async (ms) => { waited.push(ms); }, DOC_LOAD_RETRY_MS);
    assert.equal(got, "ok"); assert.deepEqual(waited, [1000, 2000], "받을 때까지 간격대로");
    calls = 0; waited.length = 0;
    assert.equal(await docLoad(async () => { calls++; throw new Error("x"); }, async (ms) => { waited.push(ms); }, DOC_LOAD_RETRY_MS), null, "끝내 못 받으면 null(던지지 않는다)");
    assert.equal(calls, DOC_LOAD_RETRY_MS.length + 1, "처음 한 번 + 다시 세 번까지");
    assert.match(dc, /preview \? <div className=\{styles\.mini\}><DocBody spec=\{preview\} \/><\/div> : <div className=\{styles\.mini\} data-artifact-file-placeholder=""><DocBody spec=\{\{ title: card\.title, sections: \[\] \}\} \/>/, "받기 전에는 제목 + 회색 줄 자리 표시(하얀 빈칸 없음)");
    assert.match(dcss, /\n\.placeholder \{/, "자리 표시 회색 줄");
  });

  // 8) 2026-12-10 점검 17차 23 — 파일 카드 아이콘 안 글은 한 줄에 드는 세 글자까지('DOCX'가 'DOC' / 'X'로 접힘) · 칸이 적은 표는 화면 폭에 맞춘다(서명 표 머리가 375 오른끝에 잘림)
  await rule("8) 아이콘 글은 세 글자까지(넘으면 글 없이 — 종류는 정보 줄 쉬운 말) · 칸 셋 이하 표는 폭에 맞춤 (17차 23)", async () => {
    const { docIconText, DOC_ICON_TEXT_MAX, DOC_TABLE_FIT_COLUMNS, docKindWord } = await import("../lib/artifacts/doc-card") as Record<string, unknown> & { docIconText: (f: string | null) => string; DOC_ICON_TEXT_MAX: number; DOC_TABLE_FIT_COLUMNS: number; docKindWord: (f: string) => string };
    const { DOC_FORMAT_INFO } = await import("../lib/artifacts/types");
    assert.equal(typeof docIconText, "function", "docIconText");
    for (const format of Object.keys(DOC_FORMAT_INFO)) {
      const text = docIconText(format);
      assert.ok(text.length <= DOC_ICON_TEXT_MAX, `${format}: 아이콘 글 '${text}'이 세 글자를 넘는다`);
      assert.ok(text === "" || text === DOC_FORMAT_INFO[format as keyof typeof DOC_FORMAT_INFO].ext.toUpperCase(), `${format}: 아이콘 글은 종류 꼬리 그대로 · 아니면 없음`);
      assert.ok(docKindWord(format as never).trim(), `${format}: 정보 줄 쉬운 말`);
    }
    assert.equal(docIconText("pdf"), "PDF", "실측 — PDF 아이콘 안의 흰 'PDF'");
    assert.equal(docIconText("docx"), "", "'DOCX'는 접혀 보인다 — 글 없이");
    const card = read("app/plan/talk/DocCard.tsx");
    assert.match(card, /data-artifact-file-icon="">\{docIconText\(format\)\}<\/span>/, "카드 아이콘은 docIconText 한 곳");
    assert.doesNotMatch(card, /ext\.toUpperCase\(\)/, "꼬리를 그대로 대문자로 쓰지 않는다");
    const viewer = read("components/talk-doc-viewer.tsx"), vcss = read("components/talk-doc-viewer.module.css");
    assert.ok(Number.isInteger(DOC_TABLE_FIT_COLUMNS) && DOC_TABLE_FIT_COLUMNS >= 1, "맞춤 칸 수");
    assert.match(viewer, /<table data-fit=\{block\.columns\.length <= DOC_TABLE_FIT_COLUMNS \? "" : undefined\}>/, "칸 수로 맞춤 표시");
    assert.equal(prop(vcss, ".doc table[data-fit]", "width"), "100%");
    assert.equal(prop(vcss, ".doc table[data-fit] th, .doc table[data-fit] td", "min-width"), "0");
    assert.equal(prop(vcss, ".doc table[data-fit] th", "white-space"), "normal");
    // 칸이 많은 표는 예전 그대로 옆으로 민다
    assert.notEqual(prop(vcss, ".doc th, .doc td", "min-width"), "0", "칸 최소 폭은 그대로");
  });

  if (failures.length) { console.log(`\n${failures.length}개 문서 카드 규칙이 지켜지지 않아요`); process.exit(1); }
  console.log("talk-doc-card: 크기 · 쪽 줄 · 파일 정보 길 · 할 일 카드 · 카드 모양 · 보기 시트 · 대화에서 보기 통과");
}
void main();
