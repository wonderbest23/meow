/*
 * 대화 안 문서 — 할 일 카드 · 파일 카드 · 보기 시트 · 보관함 '대화에서 보기'를 실제로 눌러 본다(2026-12-06 참고 앱 실측 415~417 · 값 lib/measured/registry.json doc-card/* · doc-viewer/* · 단위 규칙 scripts/talk-doc-card.test.ts).
 *   장면: 합성 미리보기(가짜 AI) 운영자 syn-1 · 결과물 스위치 켬. 대화에서 'PDF 문서 만들어 줘' → 가짜 AI 가 문서 도구를 부른다(실제 AI 0).
 *   카드   할 일 카드(70 · 21 · #F4F4F4 · '… 만들기' / '완료 · 때' 회색) 아래 파일 카드(288 · 둘레 4 · 미리보기 158(글이 그려짐) · 띠 66 · PDF 빨강 아이콘 · 글 왼끝 56)
 *          정보 줄 '쪽 · 크기 · 문서 파일'(종류는 쉬운 말 — 13차 23) — 크기는 받는 파일 바이트 수와 같다
 *   시트   카드를 누르면 아래 시트: 위끝 61 · ✕ · 이름(파일 종류 꼬리 없이 — 16차 23) · 저장 · 공유 차례 · 원 바깥 23 · 저장↔공유 9 · 원 위 35 · 글 왼끝 20 · 초점이 시트 안 · 저장 = 그 판 파일
 *          Esc(뒤로 표) 로 닫힘 · 다시 열어 ✕ 로 닫힘
 *          칸 셋 이하 표(서명 표 — 구분 · 성명 · 서명 또는 인)는 옆으로 밀리지 않고 머리 칸이 표 안(17차 23: '서명 또는 인'이 375 오른끝에 잘림)
 *          파일 카드 아이콘 글은 한 줄(17차 23: 'DOCX'가 'DOC' / 'X'로 접힘)
 *   보관함 문서 줄 ⋯ '대화에서 보기' → 그 문서 카드가 든 말이 화면 안(data-talk-found)
 * 휴대폰 폭에서만(1440 은 휴대폰 틀이라 위끝 자리가 틀 기준이다).
 */
import { mv } from "../../lib/measured/index.mjs";
import { seenText } from "../ui-rules-seen-text.mjs";

/** 서명 표 머리 끝 칸 — 가짜 AI 문서(lib/artifacts/author.ts)의 칸 셋 표(구분 · 성명 · 서명 또는 인) */
export const SIGN_HEAD = "서명 또는 인";
/**
 * 보기 시트에서 읽은 표(브라우저 값) → 견줄 값. 머리 글은 보이는 글로(seenText) — 보기 몸은 칸마다 묶음 그리기(boundText)라
 * '서명 또는 인'이 '서명 또는\u00a0인'으로 그려진다(2026-12-13 #891~#896 '서명 표가 없어 맞춤을 못 봤어요' — 표는 있었다). 규칙 시험 scripts/rule-doc-sign-table-seen.test.ts
 */
export const viewerTables = (raw) => raw.map((table) => ({ ...table, heads: table.heads.map(seenText), cut: table.cut.map(seenText) }));
/** 서명 표가 맞춤 표(칸 셋 이하 — data-fit)로 보였나 */
export const signTableShown = (tables) => tables.some((table) => table.fit && table.heads.includes(SIGN_HEAD));

const hex = (rgb) => `#${(rgb.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const near = (a, b, d = 1.5) => Math.abs(a - b) <= d;

export default async function docCard({ page, BASE, width, check, violations, sleep }) {
  if (width >= 700) return;
  const bad = (text) => violations.push(`${width}px · 대화 문서 카드 · ${text}`);
  const waitFor = async (fn, arg, ms = 20000) => { for (let spent = 0; spent < ms; spent += 300) { const got = await page.evaluate(fn, arg).catch(() => null); if (got) return got; await sleep(300); } return null; };
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.evaluate(() => fetch("/api/consent/ai").then((r) => r.json()).then((s) => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))).catch(() => {});
  await page.goto(`${BASE}/plan/talk`, { waitUntil: "networkidle2" }).catch(() => {});
  const box = await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => null);
  if (!box) { bad("검사 못 함: 대화 입력칸이 없어요"); return; }
  const before = await page.evaluate(() => document.querySelectorAll('[data-artifact-card="document"]').length);
  await box.click(); await box.type("가게 행사 안내 PDF 문서 만들어 줘", { delay: 2 });
  await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
  await sleep(400); await page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click()).catch(() => {});
  const made = await waitFor((before) => document.querySelectorAll('[data-artifact-card="document"]').length > before, before, 30000);
  if (!made) { bad("'PDF 문서 만들어 줘'에 문서 카드가 생기지 않았어요(결과물 스위치?)"); return; }
  // 정보 줄(쪽 · 크기 · 종류)이 들어올 때까지
  const meta = await waitFor(() => { const card = [...document.querySelectorAll('[data-artifact-card="document"]')].at(-1); const text = card?.querySelector("[data-artifact-file-meta]")?.textContent ?? ""; return /KB|MB/.test(text) ? text : null; }, null, 20000);
  if (!meta) bad("파일 카드에 크기 줄이 들어오지 않았어요(파일 정보 길 ?meta=1)");
  await page.evaluate(() => [...document.querySelectorAll('[data-artifact-card="document"]')].at(-1)?.scrollIntoView({ block: "center" }));
  await sleep(500);
  const got = await page.evaluate(() => {
    const file = [...document.querySelectorAll('[data-artifact-card="document"]')].at(-1), doc = file.closest("[data-artifact-doc]"), task = doc?.querySelector("[data-artifact-task]");
    const box = (el) => el?.getBoundingClientRect(), cs = (el) => getComputedStyle(el);
    const f = box(file), t = box(task), p = box(file.querySelector("[data-artifact-file-preview]")), i = box(file.querySelector("[data-artifact-file-icon]")), n = box(file.querySelector("[data-artifact-file-name]")), m = file.querySelector("[data-artifact-file-meta]");
    const title = task?.querySelector("[data-artifact-task-title]"), when = task?.querySelector("[data-artifact-task-when]");
    return {
      task: t ? { w: t.width, h: t.height, bg: cs(task).backgroundColor, radius: parseFloat(cs(task).borderTopLeftRadius), padTop: box(title).top - t.top, padLeft: box(title).left - t.left, toSub: box(when).top - box(title).top, title: title.textContent, when: when.textContent, whenColor: cs(when).color, above: t.bottom <= f.top } : null,
      file: { w: f.width, h: f.height, radius: parseFloat(cs(file).borderTopLeftRadius), bg: cs(file).backgroundColor, inset: p.left - f.left, insetTop: p.top - f.top, preview: p.height, previewRadius: parseFloat(cs(file.querySelector("[data-artifact-file-preview]")).borderTopLeftRadius), band: f.bottom - p.bottom,
        icon: { w: i.width, h: i.height, left: i.left - f.left, bg: cs(file.querySelector("[data-artifact-file-icon]")).backgroundColor, mid: i.top + i.height / 2 - (p.bottom + (f.bottom - p.bottom) / 2) }, textLeft: n.left - f.left, toMeta: box(m).top - n.top, metaColor: cs(m).color,
        previewText: (file.querySelector("[data-artifact-file-preview] h2")?.textContent ?? "").trim(), right: f.right, role: file.getAttribute("role") },
    };
  });
  const t = got.task, f = got.file;
  if (!t) bad("파일 카드 위에 할 일 카드가 없어요");
  else {
    if (!near(t.w, Math.min(mv("doc-card/task.width"), t.w)) || !near(t.h, mv("doc-card/task.height")) || !near(t.radius, mv("doc-card/task.radius"), 0.5) || hex(t.bg) !== mv("doc-card/task.background")) bad(`할 일 카드 ${JSON.stringify(t)} ≠ 실측 크기 · 모서리 · 바탕`);
    if (!near(t.padLeft, mv("doc-card/task.padLeft")) || !near(t.toSub, mv("doc-card/task.titleToSub"))) bad(`할 일 카드 글 자리 왼 ${t.padLeft} · 제목 → 회색 줄 ${t.toSub}`);
    if (!/만들기$/.test(t.title.trim()) || !/^완료( · .+)?$/.test(t.when) || hex(t.whenColor) !== mv("doc-card/task.subColor") || !t.above) bad(`할 일 카드 글 '${t.title}' / '${t.when}' (${t.whenColor})`);
  }
  if (f.role !== "button" || f.right > width) bad(`파일 카드가 누르는 단추가 아니거나 화면을 넘어요(${f.role} · ${f.right})`);
  if (!near(f.w, Math.min(mv("doc-card/file.width"), f.w)) || !near(f.radius, mv("doc-card/file.radius"), 0.5) || hex(f.bg) !== mv("doc-card/task.background")) bad(`파일 카드 ${f.w} · r${f.radius} · ${f.bg}`);
  if (!near(f.inset, mv("doc-card/file.inset"), 0.5) || !near(f.insetTop, mv("doc-card/file.inset"), 0.5) || !near(f.preview, mv("doc-card/file.preview")) || !near(f.previewRadius, mv("doc-card/file.previewRadius"), 0.5) || !near(f.band, mv("doc-card/file.band"))) bad(`미리보기 둘레 ${f.inset}/${f.insetTop} · 높이 ${f.preview} · r${f.previewRadius} · 띠 ${f.band}`);
  if (!near(f.icon.w, mv("doc-card/file.iconWidth")) || !near(f.icon.h, mv("doc-card/file.iconHeight")) || !near(f.icon.left, mv("doc-card/file.iconLeft")) || !near(f.icon.mid, 0) || hex(f.icon.bg) !== mv("doc-card/file.pdfColor")) bad(`종류 아이콘 ${JSON.stringify(f.icon)} ≠ 실측(PDF 빨강 · 띠 가운데)`);
  if (!near(f.textLeft, mv("doc-card/file.textLeft")) || !near(f.toMeta, mv("doc-card/file.nameToMeta")) || hex(f.metaColor) !== mv("doc-card/file.metaColor")) bad(`이름 · 정보 줄 자리 ${f.textLeft} · ${f.toMeta} · ${f.metaColor}`);
  if (!f.previewText) bad("미리보기에 문서 글이 그려지지 않았어요");
  // 아이콘 글은 한 줄 — 접히면 'DOC' / 'X' 처럼 보인다(17차 23)
  const iconLines = await page.evaluate(() => { const icon = [...document.querySelectorAll('[data-artifact-card="document"]')].at(-1)?.querySelector("[data-artifact-file-icon]"); if (!icon || !icon.textContent.trim()) return 0; const range = document.createRange(); range.selectNodeContents(icon); return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size; });
  if (iconLines > 1) bad(`종류 아이콘 글이 ${iconLines}줄로 접혀요(한 줄에 드는 세 글자까지 — 17차 23)`);
  if (meta && !/^\d+페이지 · \d+(KB|\.\dMB) · 문서 파일$/.test(meta)) bad(`정보 줄 '${meta}' ≠ '쪽 · 크기 · 문서 파일'(실측 차례 ${mv("doc-card/file.metaWords").join(" · ")} · 종류는 쉬운 말 — 13차 23)`);
  await check(page, "대화 문서 카드", width);

  // 보기 시트
  const open = async () => {
    await page.evaluate(() => [...document.querySelectorAll('[data-artifact-card="document"]')].at(-1)?.click());
    const shown = await page.waitForSelector("[data-doc-viewer-sheet] [data-doc-viewer-body] h2", { timeout: 15000 }).catch(() => null);
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))).catch(() => {});
    await sleep(200);
    return shown;
  };
  if (!(await open())) { bad("파일 카드를 눌러도 보기 시트(글)가 열리지 않아요"); return; }
  const sheet = await page.evaluate(() => {
    // DOMRect 는 페이지 밖으로 넘기면 빈 {} 가 된다 — 숫자만 옮겨 담는다
    const root = document.querySelector("[data-doc-viewer-sheet]"), r = root.getBoundingClientRect(), box = (sel) => { const b = root.querySelector(sel)?.getBoundingClientRect(); return b ? { left: b.left, right: b.right, top: b.top, width: b.width } : undefined; };
    const close = box("[data-doc-viewer-close]"), title = box("[data-doc-viewer-title]"), save = box("[data-doc-viewer-save]"), share = box("[data-doc-viewer-share]"), body = box("[data-doc-viewer-body] h2");
    const link = root.querySelector("[data-doc-viewer-save]");
    return { top: r.top, close, title, save, share, body: body?.left ?? -1, name: root.querySelector("[data-doc-viewer-title]")?.textContent ?? "", focusIn: root.contains(document.activeElement),
      href: link?.getAttribute("href") ?? "", download: link?.hasAttribute("download"), size: close?.width ?? 0, overflow: root.scrollWidth - root.clientWidth };
  });
  const order = mv("doc-viewer/actions");
  if (!near(sheet.top, mv("doc-viewer/sheet.top"))) bad(`시트 위끝 ${sheet.top} ≠ ${mv("doc-viewer/sheet.top")}`);
  const xs = { close: sheet.close?.left, save: sheet.save?.left, share: sheet.share?.left };
  if (!order.every((name, at) => xs[name] !== undefined && (at === 0 || xs[name] > xs[order[at - 1]])) || !(sheet.title && sheet.title.left > sheet.close.right && sheet.title.right < sheet.save.left)) bad(`머리 차례 ${JSON.stringify(xs)} ≠ ${order.join(" · ")}(이름은 닫기와 저장 사이)`);
  if (sheet.close && (!near(sheet.close.left, mv("doc-viewer/button.side")) || !near(width - sheet.share.right, mv("doc-viewer/button.side")) || !near(sheet.share.left - sheet.save.right, mv("doc-viewer/button.gap")) || !near(sheet.close.top - sheet.top, mv("doc-viewer/button.top")) || !near(sheet.size, mv("doc-viewer/button.size")))) bad(`머리 원 자리 ${JSON.stringify({ close: sheet.close, share: sheet.share, top: sheet.top })}`);
  if (!near(sheet.body, mv("doc-viewer/body.side"))) bad(`글 왼끝 ${sheet.body} ≠ ${mv("doc-viewer/body.side")}`);
  // 머리 이름은 파일 종류 꼬리(.pdf · .docx …) 없는 문서 이름(16차 23: '근로계약서 (김… .docx') — 종류는 정보 줄의 쉬운 말
  if (!sheet.name.trim() || /\.(?:pdf|docx|pptx|xlsx)$/i.test(sheet.name.trim())) bad(`시트 이름 '${sheet.name}' 에 파일 종류 꼬리가 보여요(문서 이름만 — 16차 23)`);
  if (!sheet.focusIn) bad("시트가 열렸는데 초점이 시트 밖이에요");
  if (!/^\/api\/artifacts\/[0-9a-f-]{36}\/file\?v=\d+&download=1$/.test(sheet.href) || !sheet.download) bad(`저장 '${sheet.href}' ≠ 그 판 파일 받기`);
  if (sheet.overflow > 0) bad(`시트가 옆으로 넘쳐요(${sheet.overflow})`);
  // 칸 셋 이하 표는 화면 폭에 맞는다 — 옆으로 밀리지 않고 머리 칸이 모두 표 안(17차 23: 서명 표 '서명 또는 인'이 오른끝에 잘림). 가짜 AI 문서에 서명 표(칸 셋)가 있다
  const tables = viewerTables(await page.evaluate(() => [...document.querySelectorAll("[data-doc-viewer-sheet] [data-doc-viewer-body] table")].map((table) => {
    const scroller = table.parentElement, r = scroller.getBoundingClientRect();
    const heads = [...table.querySelectorAll("th")].map((th) => ({ text: th.textContent ?? "", right: th.getBoundingClientRect().right }));
    return { fit: table.hasAttribute("data-fit"), columns: heads.length, heads: heads.map((h) => h.text), push: scroller.scrollWidth - scroller.clientWidth, cut: heads.filter((h) => h.right > r.right + 0.5).map((h) => h.text) };
  })));
  if (!signTableShown(tables)) bad(`보기 시트에 칸 셋 표(서명 표)가 없어 맞춤을 못 봤어요(${tables.map((t) => t.heads.join(" · ")).join(" / ")})`);
  for (const table of tables.filter((one) => one.fit)) if (table.push > 0 || table.cut.length) bad(`칸 ${table.columns} 표(${table.heads.join(" · ")})가 옆으로 ${table.push}px 밀리거나 머리가 잘려요(${table.cut.join(", ")})`);
  // 크기 줄 = 받는 파일 바이트(같은 판을 받아 본다 — AI 0)
  if (meta && sheet.href) {
    const bytes = await page.evaluate(async (href) => { const response = await fetch(href); return response.ok ? (await response.arrayBuffer()).byteLength : -1; }, sheet.href).catch(() => -1);
    const shown = meta.match(/(\d+(?:\.\d)?)(KB|MB)/);
    const want = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
    if (bytes <= 0 || !shown || `${shown[1]}${shown[2]}` !== want) bad(`정보 줄 크기 '${shown?.[0]}' ≠ 받은 파일 ${bytes} 바이트(${want})`);
  }
  await check(page, "문서 보기 시트", width);
  await page.keyboard.press("Escape");
  if (!(await page.waitForFunction(() => !document.querySelector("[data-doc-viewer-sheet]"), { timeout: 5000 }).then(() => true).catch(() => false))) bad("Esc(뒤로)로 시트가 닫히지 않아요");
  if (!(await open())) { bad("다시 눌러도 시트가 열리지 않아요"); return; }
  await page.evaluate(() => document.querySelector("[data-doc-viewer-close]")?.click());
  if (!(await page.waitForFunction(() => !document.querySelector("[data-doc-viewer-sheet]"), { timeout: 5000 }).then(() => true).catch(() => false))) bad("✕ 로 시트가 닫히지 않아요");

  // 보관함 문서 줄 → 대화에서 보기
  await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  const row = await page.waitForSelector('[data-files-item="document"]', { timeout: 20000 }).catch(() => null);
  if (!row) { bad("보관함에 문서 줄이 없어요"); return; }
  await row.click({ button: "right" }); await sleep(400);
  if (!(await page.evaluate(() => { const item = document.querySelector('[data-files-menu-item="chat"]'); item?.click(); return !!item; }))) { bad("보관함 문서 메뉴에 '대화에서 보기'가 없어요"); return; }
  const found = await waitFor(() => { const node = document.querySelector("[data-talk-found]"); if (!node) return null; const card = node.querySelector('[data-artifact-card="document"]'); const r = (card ?? node).getBoundingClientRect(); return { card: !!card, inView: r.top < innerHeight && r.bottom > 0 }; }, null, 15000);
  if (!found || !found.card || !found.inView) bad(`보관함 문서 '대화에서 보기'가 그 문서 카드로 가지 않아요(${JSON.stringify(found)})`);
  else await check(page, "보관함 → 대화에서 보기(문서)", width);
}
