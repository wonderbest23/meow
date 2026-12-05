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
    if (e.supersededBy || e.unmeasured || e.intended) bad.push(`${e.id} 정본이 아니거나 · 안 쟀거나 · 일부러 다른 줄에 where`);
  }
  check(!bad.length, bad.slice(0, 12).join("\n"));
  check(whereEntries().length >= 150, `where 가 적힌 줄 ${whereEntries().length} — 150 이상`);
  check(ENTRIES.filter((e) => e.intended).length >= 5 && intended("doc09/5-1/customerBubble.background")?.includes("파랑"), "일부러 다른 줄(우리 파랑 …) 표시");
  check(TOLERANCE.px === 1, "px 오차 ±1");
  const row = entry("doc11/4/storeButton.bgColor");
  check(compareMeasured({ ...row, where: { route: "/", selector: "x", css: "background-color" } }, "rgb(247, 247, 247)").ok, "색 견주기(#F7F7F7 = rgb)");
  check(compareMeasured(entry("doc09/3/thumbnail.size"), 94.6).ok && !compareMeasured(entry("doc09/3/thumbnail.size"), 96).ok, "px ±1");
});

if (failures.length) { console.log(`\n${failures.length} 규칙 실패`); process.exitCode = 1; }
