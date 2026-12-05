import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ENTRIES, REGISTRY, TOLERANCE, canonical, checkLegacySync, compareMeasured, entry, formatRegistry, intended, mv, whereEntries } from "../lib/measured/index.mjs";

/*
 * 실측 표 한 곳(lib/measured/registry.json) 규칙 — 2026-12-05 사장님: "참고 앱 값은 한 번만 적고, 그다음부터는 그 기록으로 자동 확인 · 고친다.
 * 이미 잰 값은 다시 재러 가지 않는다. 안 잰 값만 다시 잰다."
 *   1) 줄마다 id · screen · element · property · kind · value · unit · source(문서 · 절) — 값이 없으면 unmeasured: true
 *   2) 예전 표 11개(lib/talk/measured.json 등)는 이 표의 사본 — 값 하나라도 다르면 떨어진다(고치는 법: registry.json 을 고치고 node scripts/measured/sync.mjs --write)
 *   3) 명세 09 · 10 · 11 의 값이 들어 있다(10 §12-25 · §12-9 승인 카드 포함 — 그 화면 확인은 PR #674 몫)
 *   4) 공개 저장소: 참고 앱 이름 · 주소(URL · 도메인 · IP) · 메일 없음, 문구는 짧게(값과 짧은 말만)
 *   5) registry.json 은 한 줄에 줄 하나 꼴(차이 보기 쉽게)
 *   6) 같은 화면 + 부품 + 속성(+ 상황 variant)에 값이 둘이면 떨어진다 — 하나를 정본으로 두고 나머지는 supersededBy(까닭은 source.note)
 *      캡처로 못 정하면 정본을 unmeasured 로(짐작 금지) · 2026-12-05 감사 ④-1
 *   9) 원자료(계산된 CSS · 픽셀)가 명세 눈대중('약 N')을 이긴다 — 눈대중만 있는 줄은 추정 + unmeasured
 *   8) 잰 줄(origin 실측 · 실측(역산) · 앱 코드 · 본 것)에 unmeasured: true 를 달면 떨어진다 — unmeasured 줄은 숫자 직접 적기 셈에서 빠지므로(scripts/measured/coverage.mjs),
 *      잰 값을 unmeasured 로 바꿔 직접 적은 숫자를 숨기는 길을 막는다. unmeasured 는 대입 · 다른 길 · 추정 · 못 봄 줄만
 *   7) intended(일부러 다르게 둔 까닭) · where(실제 크롬에서 잴 자리)의 꼴 — 오차는 TOLERANCE 한 곳
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 8).join("\n     ") : String(error)}`); }
}
function check(ok: unknown, message: string) { if (!ok) throw new Error(message); }
const text = readFileSync(new URL("../lib/measured/registry.json", import.meta.url), "utf8");

const KINDS = new Set(["color", "size", "gap", "font", "wording", "order", "timing", "other"]);
const NOT_MEASURED_ORIGINS = new Set(["대입", "다른 길", "추정", "못 봄"]);

rule("1) 줄마다 필요한 칸 · id 는 하나뿐 · 값이 없거나 실측이 아니면 unmeasured", () => {
  const seen = new Set<string>(), bad: string[] = [];
  for (const e of ENTRIES) {
    if (seen.has(e.id)) bad.push(`id 겹침 ${e.id}`);
    seen.add(e.id);
    for (const key of ["id", "screen", "element", "property", "unit"]) { const v = (e as unknown as Record<string, unknown>)[key]; if (typeof v !== "string" || !v) bad.push(`${e.id} ${key} 없음`); }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(e.screen)) bad.push(`${e.id} screen '${e.screen}' 은 소문자-줄표`);
    if (!KINDS.has(e.kind)) bad.push(`${e.id} kind '${e.kind}'`);
    if (!e.source || typeof e.source.doc !== "string" || !e.source.doc) bad.push(`${e.id} source.doc 없음`);
    if (!Object.prototype.hasOwnProperty.call(e, "value")) bad.push(`${e.id} value 없음`);
    if ((e.value === null || NOT_MEASURED_ORIGINS.has(e.origin ?? "")) && e.unmeasured !== true) bad.push(`${e.id} 값이 없거나 ${e.origin} → unmeasured: true`);
    if (![undefined, true].includes(e.unmeasured as true | undefined)) bad.push(`${e.id} unmeasured 는 true 만`);
    if (e.kind === "color" && typeof e.value === "string" && !/^(#[0-9A-Fa-f]{3,8}|rgba?\()/.test(e.value)) bad.push(`${e.id} 색 '${e.value}'`);
  }
  check(!bad.length, bad.slice(0, 12).join("\n"));
  check(ENTRIES.length >= 2000, `실측 표가 ${ENTRIES.length}줄 — 옮겨 담기가 빠졌다`);
});

rule("2) 예전 표(legacy) 11개 = 실측 표 사본(값 하나도 다르지 않다 · 예전 표에만 있는 값 없음)", () => {
  const problems = checkLegacySync();
  check(!problems.length, `${problems.length}곳 다름 — registry.json 을 고치고 node scripts/measured/sync.mjs --write\n${problems.slice(0, 8).join("\n")}`);
  const files = new Set(ENTRIES.filter((e) => e.legacy).map((e) => e.legacy!.file));
  for (const f of ["lib/talk/measured.json", "lib/talk/measured-values.json", "lib/talk/measured-values-2.json", "lib/talk/measured-values-4.json", "lib/talk/measured-values-5.json", "lib/talk/measured-voice.json", "lib/talk/cards-rest-values.json", "lib/connect/apps-measured.json", "lib/landing/intro-site-measured.json", "lib/talk/memory-measured.json", "lib/talk/app-code-tokens.json"]) check(files.has(f), `${f} 가 실측 표에 없다`);
});

rule("3) 명세 09 · 10 · 11 값이 들어 있다 — 10 §12-25 · §12-9 승인 카드 포함", () => {
  const docs = (doc: string) => ENTRIES.filter((e) => e.source.doc === doc || e.source.doc.startsWith(`${doc} `) || (e.source.alsoIn ?? []).some((s) => s.startsWith(`${doc} `))).length;
  check(docs("09") >= 30, `09 문서 값 ${docs("09")}`);
  check(docs("10") >= 1000, `10 문서 값 ${docs("10")}`);
  check(docs("11") >= 300, `11 문서 값 ${docs("11")}`);
  const sec = (s: string) => ENTRIES.filter((e) => e.source.section === s && e.screen === "approval-card").length;
  check(sec("12-25") >= 10 && sec("12-9") >= 5, `승인 카드 12-25 ${sec("12-25")} · 12-9 ${sec("12-9")}`);
  check(mv("talk/frame.button") === 44 && mv("doc09/5-1/card.radius") === 28, "대표 값 읽기");
});

rule("4) 공개 저장소 — 참고 앱 이름 · URL · 도메인 · IP · 메일 없음, 문구는 짧게", () => {
  // 이름 자체를 저장소에 적지 않으려고 해시로 본다(글자 수, sha256)
  const NAMES: [number, string][] = [[2, "6772b134ff2b116c50dc1cdfb94b255dfa160731a1aad557cf26159e25dbc41d"], [6, "6d08a4e630e4aa0d5cd873e65aea0a23df42de61073ecb49ef17158fe6a9dcea"]];
  const lower = text.toLowerCase();
  for (const [len, hash] of NAMES) for (let i = 0; i + len <= lower.length; i++) {
    if (createHash("sha256").update(lower.slice(i, i + len)).digest("hex") === hash) throw new Error(`참고 앱 이름이 ${i} 자리에 있다`);
  }
  const leak = text.match(/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|io|kr|co)\b|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|[\w.+-]+@[a-z][\w-]*\.[a-z]{2,}|\.png\b|\.jpe?g\b/i);
  check(!leak, `공개하면 안 되는 글: ${leak?.[0]}`);
  const long = ENTRIES.filter((e) => e.kind === "wording" && typeof e.value === "string" && e.value.length > 80);
  check(!long.length, `긴 문구: ${long.map((e) => e.id).join(", ")}`);
});

rule("5) registry.json 은 한 줄에 줄 하나 꼴", () => {
  check(formatRegistry(REGISTRY) === text, "모양이 다르다 — formatRegistry 로 다시 쓴다");
});

const KNOWN = (JSON.parse(readFileSync(new URL("./measured/known-mismatches.json", import.meta.url), "utf8")) as { rows: Record<string, { range?: unknown[] }> }).rows;
/** 선택자 꼴 맞추기 — [x=approve] · [x='approve'] · [x="approve"] 는 같다, 빈칸 하나로 */
function normSelector(s: string) {
  return s.replace(/\[\s*([\w-]+)\s*([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*\]/g, (_m, a, op, d, q, b) => `[${a}${op}"${d ?? q ?? b}"]`).replace(/\s+/g, " ").trim();
}
/** 같은 자리(where 의 주소 + 선택자 + CSS 속성 + 폭)를 재는 정본 줄이 둘이면 같은 것을 두 번 적은 것 — 이름이 달라도 잡는다 */
function sameWhere(entries: ReadonlyArray<{ id: string; supersededBy?: string; where?: { route: string; selector: string; css: string; width?: number[] } }>) {
  const seen = new Map<string, string[]>();
  for (const e of entries) if (e.where && !e.supersededBy) for (const w of e.where.width ?? [375, 412, 1440]) {
    const key = `${e.where.route}|${normSelector(e.where.selector)}|${e.where.css}|${w}`;
    seen.set(key, [...(seen.get(key) ?? []), e.id]);
  }
  return [...new Set([...seen.values()].filter((ids) => ids.length > 1).map((ids) => ids.join(" = ")))];
}
const dupKey = (e: { screen: string; element: string; property: string; variant?: string }) => `${e.screen}|${e.element}|${e.property}|${e.variant ?? ""}`;
rule("6) 같은 화면 · 부품 · 속성에 값이 둘이면 떨어진다 — 정본 하나 + supersededBy", () => {
  const groups = new Map<string, typeof ENTRIES>();
  for (const e of ENTRIES) if (!e.supersededBy) groups.set(dupKey(e), [...(groups.get(dupKey(e)) ?? []), e]);
  const bad: string[] = [];
  for (const [key, rows] of groups) {
    const values = new Set(rows.map((e) => JSON.stringify(e.value)));
    if (values.size > 1) bad.push(`${key}: ${rows.map((e) => `${e.id}=${JSON.stringify(e.value)}`).join(" · ")}`);
  }
  for (const e of ENTRIES.filter((x) => x.supersededBy)) {
    const target = ENTRIES.find((x) => x.id === e.supersededBy);
    if (!target) { bad.push(`${e.id} → 없는 정본 ${e.supersededBy}`); continue; }
    if (target.supersededBy) bad.push(`${e.id} → ${target.id} 도 정본이 아니다(한 번에 정본으로)`);
    if (target.screen !== e.screen) bad.push(`${e.id} → 다른 화면 ${target.screen}`);
    if (!e.source.note?.includes("정본")) bad.push(`${e.id} 까닭(source.note 의 '정본 …')이 없다`);
    let threw = false; try { mv(e.id); } catch { threw = true; }
    if (!threw) bad.push(`${e.id} mv() 가 정본 아닌 줄을 읽어 줬다`);
  }
  check(!bad.length, `${bad.length}곳\n${bad.slice(0, 12).join("\n")}`);
  // 감사에서 갈린 줄 — 정본 하나로 모였는지
  check(canonical("doc10/4-3/openButton.label").value === "브라우저 열기", "서버 브라우저 카드 단추 글 정본");
  check(JSON.stringify(canonical("doc10/12-3/switchRows.order").value) === JSON.stringify(["앱 잠금 활성화", "알림에서 내용 가리기"]), "앱 잠금 문구 정본");
  check(entry("doc10/4-1/unchosenButton.textColor").property === "background", "안 고른 단추 #7A7A7A 는 바탕(속성 이름 오류)");
  check(canonical("doc10/12-9/button.height").value === 44 && entry("doc09/5-1/card.radius").unmeasured === true, "단추 높이 44 · 카드 반지름 못 정함");
});

rule("6-b) 같은 자리 · 같은 CSS 속성을 재는 정본 줄은 하나 — 이름이 달라도(talk/link.title ↔ doc10/12-24/title.fontSize 같은 것)", () => {
  const bad = sameWhere(ENTRIES);
  check(!bad.length, `같은 것을 두 줄로 적었다 — 하나를 정본으로, 나머지는 supersededBy:\n${bad.slice(0, 12).join("\n")}`);
  // 스스로 시험: 이름이 다른 두 줄이 같은 자리를 재면 잡는다
  const w = { route: "/plan/talk", selector: "[data-talk-link-preview] strong", css: "font-size" };
  check(sameWhere([{ id: "talk/link.title", where: w }, { id: "doc10/12-24/title.fontSize", where: w }]).length === 1, "같은 자리 두 줄을 못 잡는다");
  const qa = { route: "/dev/talk-cards", selector: "[data-agent-answer=approve]", css: "color" }, qb = { ...qa, selector: '[data-agent-answer="approve"]' };
  check(sameWhere([{ id: "a", where: qa }, { id: "b", where: qb }]).length === 1, "따옴표만 다른 선택자([x=approve] = [x=\"approve\"])를 못 잡는다");
  check(sameWhere([{ id: "talk/link.title", where: w, supersededBy: "doc10/12-24/title.fontSize" }, { id: "doc10/12-24/title.fontSize", where: w }]).length === 0, "정본 아닌 줄은 빼고 센다");
  check(entry("talk/link.title").supersededBy === "doc10/12-24/title.fontSize" && entry("doc10/12-24/card.toBubble").supersededBy === "talk/link.gap", "링크 미리보기 겹친 줄 정본 하나로");
});

rule("7) intended · where 꼴 — 오차는 TOLERANCE 한 곳", () => {
  const bad: string[] = [];
  for (const e of ENTRIES) {
    if (e.intended !== undefined && (typeof e.intended !== "string" || e.intended.trim().length < 4)) bad.push(`${e.id} intended 는 까닭 한 줄`);
    if (e.variant !== undefined && (typeof e.variant !== "string" || !e.variant)) bad.push(`${e.id} variant`);
    const w = e.where;
    if (!w) continue;
    if (typeof w.route !== "string" || !w.route.startsWith("/")) bad.push(`${e.id} where.route`);
    if (typeof w.selector !== "string" || !w.selector) bad.push(`${e.id} where.selector`);
    if (typeof w.css !== "string" || !w.css) bad.push(`${e.id} where.css`);
    if (w.width && (!Array.isArray(w.width) || !w.width.every((n) => [375, 412, 1440].includes(n)))) bad.push(`${e.id} where.width 는 375 · 412 · 1440 중에서`);
    // 안 잰 줄은 알려진 불일치(범위 range 가 있는 것 — 지금 코드가 그 범위 밖)일 때만 where 를 단다
    if (e.supersededBy || e.intended || (e.unmeasured && !(Array.isArray(e.range) && KNOWN[e.id]))) bad.push(`${e.id} 정본이 아니거나 · 안 쟀거나 · 일부러 다른 줄에 where`);
  }
  check(!bad.length, bad.slice(0, 12).join("\n"));
  check(whereEntries().length >= 150, `where 가 적힌 줄 ${whereEntries().length} — 150 이상`);
  check(ENTRIES.filter((e) => e.intended).length >= 5 && intended("doc09/5-1/customerBubble.background")?.includes("파랑"), "일부러 다른 줄(우리 파랑 …) 표시");
  // 허용 오차 넷은 이 값으로 잠근다 — 바꾸면 떨어진다(오차를 넓혀 빠져나가는 길 막기)
  check(JSON.stringify(TOLERANCE) === JSON.stringify({ px: 1, font: 0, ratio: 0.02, exact: 0 }), `TOLERANCE 가 바뀌었다: ${JSON.stringify(TOLERANCE)}`);
  // 상수만이 아니라 compareMeasured 가 경계에서 실제로 어떻게 판정하는지 잠근다(함수 안에 tol + 0.9 같은 숨은 여유를 넣으면 떨어진다)
  const cm = (value: unknown, css: string, got: unknown, unit = "px") => compareMeasured({ id: "t", value, unit, where: { route: "/", selector: "x", css } } as never, got).ok;
  const edges: [boolean, string][] = [
    [cm(44, "width", 45), "px 44 vs 45 통과(±1)"], [!cm(44, "width", 45.01), "px 44 vs 45.01 실패"], [!cm(44, "width", 42.99), "px 44 vs 42.99 실패"],
    [cm(16, "font-size", "16px"), "글자 16 = 16"], [!cm(16, "font-size", "16.01px"), "글자 16 vs 16.01 실패(오차 0)"], [!cm(16, "font-size", "17px"), "글자 16 vs 17 실패"],
    [cm(0.3, "opacity", "0.32", "ratio"), "비율 .3 vs .32 통과(±.02)"], [!cm(0.3, "opacity", "0.3201", "ratio"), "비율 .3 vs .3201 실패"],
    [cm(2, "count", 2, "count"), "개수 2 = 2"], [!cm(2, "count", 3, "count"), "개수 2 vs 3 실패(오차 0)"],
    [cm("#F9F9F9", "color", "rgb(249, 249, 249)", "hex"), "색 같음"], [!cm("#F9F9F9", "color", "rgb(250, 249, 249)", "hex"), "색 하나만 달라도 실패"],
  ];
  for (const [ok, what] of edges) check(ok, `compareMeasured 경계: ${what}`);
  const row = entry("doc11/4/storeButton.bgColor");
  check(compareMeasured({ ...row, where: { route: "/", selector: "x", css: "background-color" } }, "rgb(247, 247, 247)").ok, "색 견주기(#F7F7F7 = rgb)");
  check(compareMeasured(entry("doc09/3/thumbnail.size"), 94.6).ok && !compareMeasured(entry("doc09/3/thumbnail.size"), 96).ok, "px ±1");
});

/** 잰 줄인데 unmeasured 를 단 줄 — 짐작 출처(대입 · 다른 길 · 추정 · 못 봄)만 unmeasured 일 수 있다 */
function measuredMarkedUnmeasured(entries: ReadonlyArray<{ id: string; origin?: string; unmeasured?: boolean }>) {
  return entries.filter((e) => e.unmeasured === true && !NOT_MEASURED_ORIGINS.has(e.origin ?? "")).map((e) => `${e.id}(origin ${e.origin ?? "없음"})`);
}
rule("8) 잰 줄(origin 실측 등)에 unmeasured: true 를 달 수 없다 — 숫자 직접 적기를 숨기는 길 막기", () => {
  const bad = measuredMarkedUnmeasured(ENTRIES);
  check(!bad.length, `잰 줄인데 unmeasured — 정말 못 쟀으면 origin 을 '대입' · '추정' · '못 봄' 으로 바꾸고 까닭을 적는다:\n${bad.slice(0, 12).join("\n")}`);
  // 스스로 시험: 잰 줄 하나에 unmeasured 를 달면 걸린다
  const sample = ENTRIES.find((e) => e.origin === "실측" && !e.unmeasured)!;
  check(measuredMarkedUnmeasured([{ ...sample, unmeasured: true }]).length === 1, "잰 줄에 unmeasured 를 단 꼴을 못 잡는다");
  check(measuredMarkedUnmeasured([{ ...sample, origin: "대입", unmeasured: true }]).length === 0, "대입 줄의 unmeasured 는 괜찮다");
});

/*
 * 9) 원자료가 이긴다 — 명세 글의 '약 N' · '≈N'(눈대중)은 실측이 아니다(2026-12-05 감사 3차: QR 카드 모서리 명세 '약 24' ↔ 원자료 계산된 CSS 35px).
 *   a) source.rawValue(원자료 — 계산된 CSS · 픽셀 값)가 있으면 값 = rawValue
 *   b) source.estimate(명세 눈대중)만 있고 원자료 · 캡처가 없으면 origin 추정 + unmeasured
 *   c) 출처 글이 제 값을 '약 N' · '≈N' 으로만 적었고 캡처 · 원자료 증거가 없으면 떨어진다 — source.estimate 로 짐작이라 적거나 source.raw 로 원자료를 단다
 */
type Src = { capture?: string; raw?: string; rawValue?: unknown; estimate?: string; note?: string; section?: string; doc?: string };
function estimateProblems(entries: ReadonlyArray<{ id: string; value: unknown; origin?: string; unmeasured?: boolean; supersededBy?: string; source: Src }>) {
  const out: string[] = [];
  for (const e of entries) {
    if (e.supersededBy) continue;
    const s = e.source, text = JSON.stringify(s);
    const evidence = Boolean(s.capture || s.raw || /캡처|픽셀|capture|실측(\(역산\))? ?\d+-\d+/.test(text));
    if (s.rawValue !== undefined && JSON.stringify(s.rawValue) !== JSON.stringify(e.value)) out.push(`${e.id} 값 ${JSON.stringify(e.value)} ≠ 원자료 ${JSON.stringify(s.rawValue)} — 원자료가 이긴다`);
    if (s.estimate && !s.raw && !s.capture && !(e.origin === "추정" && e.unmeasured)) out.push(`${e.id} 명세 눈대중(${s.estimate})뿐인데 실측으로 적힘 — origin 추정 + unmeasured`);
    if (typeof e.value === "number" && !s.estimate && !evidence && new RegExp(`(≈|(?<![가-힣])약 ?|about ?)${String(e.value).replace(".", "\\.")}(?![0-9.])`).test(text) && !e.unmeasured) out.push(`${e.id} 출처가 값 ${e.value} 을 '약/≈' 로만 적었다 — source.estimate 로 짐작이라 적거나 source.raw 로 원자료를 단다`);
  }
  return out;
}
rule("9) 원자료가 이긴다 · 명세 눈대중('약 N' · '≈N')은 실측이 아니다", () => {
  const bad = estimateProblems(ENTRIES as never);
  check(!bad.length, bad.slice(0, 12).join("\n"));
  // 스스로 시험 — QR 카드 사례
  const qr = { id: "doc11/9/qrCard.radiusWide", origin: "실측", source: { doc: "11", section: "9", estimate: "명세 11 §9 약 24", raw: "measure4.json 1440.qrOpen[2] radius", rawValue: 35 } };
  check(estimateProblems([{ ...qr, value: 24 }]).length === 1, "원자료 35 와 다른 값 24 를 못 잡는다");
  check(estimateProblems([{ ...qr, value: 35 }]).length === 0, "원자료와 같은 값은 통과");
  check(estimateProblems([{ id: "x", value: 24, origin: "실측", source: { doc: "11", section: "9 · 모서리 약 24" } }]).length === 1, "눈대중만 있는 실측 줄을 못 잡는다");
  check(estimateProblems([{ id: "x", value: 24, origin: "실측", source: { doc: "11", section: "9 · 모서리 약 24", estimate: "약 24" } }]).length === 1, "눈대중 표시만 하고 실측으로 둔 줄을 못 잡는다");
  check(estimateProblems([{ id: "x", value: 48, origin: "실측", source: { doc: "10", section: "검정 알약 48", capture: "12-20-a" } }]).length === 0, "'알약 48' 은 '약 48' 이 아니다 · 캡처 있음");
  check(entry("doc11/9/qrCard.radiusWide").value === 35, "QR 카드 모서리 정본 35(원자료)");
});

if (failures.length) { console.log(`\n${failures.length} 규칙 실패`); process.exitCode = 1; }
