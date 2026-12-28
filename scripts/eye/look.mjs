/*
 * 화면 점검의 바탕 — 손님 화면에 닿는 파일과, 찍은 화면의 모습을 센다. 도는 차례는 HANDOFF.md 29장.
 * 무엇이 화면을 바꾸는지 골라 적지 않는다: 골라 적은 표에 빠진 것(값 · 조건 · 서버가 만드는 글 · 스위치 · 운영 설정 · 예시 자료)이 네 번이나 점검 없이 지나갔다(2026-12-29 독립 대조).
 * 저장소의 파일은 모두 세고, 빼는 것만 까닭과 함께 적는다(eye.json 의 apart). 처음 보는 파일이나 폴더가 생겨도 저절로 센다.
 *   ① 센 파일은 무엇을 고쳤든 다시 찍는다(주석만 빼고). 찍는 데 1분이다
 *   ② 정말 달라졌는지는 찍은 화면이 말한다 — 달라진 화면만 점검자가 보고, 하나도 없으면 점검자 없이 끝난다
 *   ③ 그림으로 모르는 것(창 · 오류 · 누른 상태 · 조건 · 셈)은 세는 글(counted)의 앞뒤 비교를 그대로 읽는다(texts.mjs)
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ROWS, settingLines, VARS } from "./switches.mjs";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const read = (path) => readFileSync(join(ROOT, path), "utf8");
export const table = () => JSON.parse(read("lib/look/eye.json"));
export const SEEN = "lib/look/eye-seen.json";
/** 기록 전체의 번호 — 두 PR 이 저마다 적은 기록이 줄마다 저절로 합쳐지면 어긋난다(함께 놓인 모습은 아무도 안 봤다) */
export const seal = ({ screens = {}, files = {}, read = {} }) => short(JSON.stringify([screens, files, read]));
export const seen = () => (existsSync(join(ROOT, SEEN)) ? JSON.parse(read(SEEN)) : { screens: {}, files: {} });
export const short = (text) => createHash("sha256").update(text).digest("hex").slice(0, 10);

/** 옛 주소를 다른 화면으로 보내기만 하고 아무것도 그리지 않는 page — 볼 화면이 없다 */
export const onlySends = (path) => {
  const code = read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/Promise<[^>]*>+/g, "");
  return /\bredirect\(/.test(code) && !/<[A-Za-z]/.test(code);
};
/** 손님 화면(page) — 개발용 · 운영자 화면과 보내기만 하는 옛 주소는 뺀다 */
export function pages(dir = "app") {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return ["app/dev", "app/api", "app/admin"].includes(path) ? [] : pages(path);
    return entry.name === "page.tsx" && !onlySends(path) ? [path] : [];
  }).sort();
}
export const routeOf = (page) => page.slice("app".length, -"/page.tsx".length) || "/";

const resolve = (path) => [path, `${path}.tsx`, `${path}.ts`, `${path}/index.tsx`, `${path}/index.ts`].find((one) => existsSync(join(ROOT, one)) && statSync(join(ROOT, one)).isFile()) ?? null;
const layouts = (dir = "app") => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
  const path = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return ["app/dev", "app/api", "app/admin"].includes(path) ? [] : layouts(path);
  return /^(?:layout|error|global-error|not-found|loading|template)\.tsx$/.test(entry.name) ? [path] : [];
});
/** 이 파일이 실제로 불러 쓰는 우리 파일(형만 가져오는 줄은 뺀다) */
const uses = (path) => path.endsWith(".css") ? [...read(path).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:@import\s+(?:url\()?|\bfrom\s+)["']([^"']+)["']/g)].flatMap(([, from]) => (from.startsWith(".") && resolve(normalize(join(dirname(path), from)))) || []) : !/\.tsx?$/.test(path) ? [] : [...read(path).matchAll(/^\s*(?:import|export)(\s+type\b)?[^"';]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm)].flatMap(([, type, a, b, c]) => {
  const from = a ?? b ?? c, next = type ? null : from.startsWith("@/") ? resolve(from.slice(2)) : from.startsWith(".") ? resolve(normalize(join(dirname(path), from))) : null;
  return next ? [next] : [];
});
const reach = (starts) => { const got = new Set(), queue = [...starts]; while (queue.length) { const path = queue.pop(); if (got.has(path)) continue; got.add(path); queue.push(...uses(path)); } return got; };
const CODE = /\.(?:[cm]?[jt]sx?|css)$/;
/** 화면이 (몇 걸음을 건너서라도) 불러 쓰는 파일. 저장소 맨 위의 코드(middleware · next.config …)는 Next 가 직접 부른다 */
const screenFiles = (all) => reach([...pages(), ...layouts(), ...all.filter((path) => (!path.includes("/") || GIVEN.some((name) => path.startsWith(name))) && /\.tsx?$/.test(path))]);
/** 손님이 받는 파일(PDF · 워드 · 발표자료)을 그리는 코드 — 이 코드가 불러 쓰는 것(글 고르기 · 셈)까지 센다. 그 밖에 그리는 서버 코드는 DRAWS */
const GIVEN = ["lib/delivery/", "lib/plan-builder/deck-render"];
/** 표(apart)의 이름 하나에 드는 파일인가 — '폴더/' 는 그 아래 전부, '*꼬리' 는 그 꼬리로 끝나는 것, 그 밖에는 그 이름으로 시작하는 것 */
export const fits = (path, name) => (name.startsWith("*") ? path.endsWith(name.slice(1)) : path.startsWith(name));
/** 저장소의 파일(폴더로 가는 링크는 뺀다) — 아직 커밋하지 않은 새 파일까지(PR 검사에서는 검사가 만든 파일이 섞이지 않게 커밋한 것만) */
export const tracked = () => [...new Set(execFileSync("git", ["-c", "core.quotePath=false", "ls-files", "-z", ...(process.env.CI ? [] : ["-co", "--exclude-standard"])], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 }).split("\0"))].filter((path) => path && statSync(join(ROOT, path), { throwIfNoEntry: false })?.isFile());
/** 세는 파일 전부 — { 경로: 화면이 불러 쓰는가 }. 화면이 불러 쓰면 apart 에 있어도 센다 */
export function lookFiles(all = tracked()) {
  const apart = Object.keys(table().apart), drawn = screenFiles(all.filter((path) => !apart.some((name) => fits(path, name))));
  return Object.fromEntries(all.filter((path) => drawn.has(path) || path in settings || !apart.some((name) => fits(path, name))).sort().map((path) => [path, drawn.has(path) || !CODE.test(path) || path.startsWith("public/")]));
}
/** 화면마다 그 화면을 그리는 파일 */
export const drawnBy = (route) => reach(pages().filter((page) => new RegExp(`^${routeOf(page).replace(/\[[^\]]+\]/g, "[^/]+")}$`).test(route)));

/** 사람이 줄로 읽을 수 없는 파일 — 번호만 센다 */
const RAW = /\.(?:png|jpe?g|webp|avif|gif|ico|woff2?|ttf|otf|mp4|webm|mov|mp3|wav|pdf|docx|pptx|xlsx|zip)$/i;
const parse = (path, text) => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const plain = ts.createPrinter({ removeComments: true });
export const flat = (text) => text.replace(/\s+/g, " ").trim();
/** css 를 선언 한 줄씩 — 어느 선택자의 것인지까지 적는다 */
function cssText(text) {
  const out = [], stack = []; let had = "";
  const flush = () => { const one = had.trim(); had = ""; if (one) out.push(stack.length ? `${stack.join(" ")} { ${one} }` : one); };
  for (const [part] of flat(text.replace(/\/\*[\s\S]*?\*\//g, " ")).matchAll(/"[^"]*"|'[^']*'|\([^()]*\)|[{};]|[^"'(){};]+|["'()]/g)) {
    if (part === "{") { stack.push(had.trim()); had = ""; } else if (part === "}") { flush(); stack.pop(); } else if (part === ";") flush(); else had += part;
  }
  flush();
  return out.join("\n");
}
/** 코드에 적힌 값 전부 — 글 · 주소 · 숫자(숫자는 이름과 함께). 한글만 세던 때는 결제 메일의 링크가 바뀌어도 몰랐다(2026-12-29 독립 대조). 돌지 않는 것(형 · 불러오기)만 뺀다 */
function said(path, text) {
  const source = parse(path, text), out = [], put = (node) => out.push(flat(node.getText(source)));
  const see = (node) => {
    if (ts.isTypeNode(node) || ts.isImportDeclaration(node)) return;
    if (ts.isNumericLiteral(node)) put(ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) || ts.isBinaryExpression(node.parent) || ts.isPrefixUnaryExpression(node.parent) ? node.parent : node);
    else if (ts.isIdentifier(node) && /[가-힣]/.test(node.text)) put(node);
    else if (ts.isLiteralExpression(node) || ts.isTemplateExpression(node)) put(node);
    ts.forEachChild(node, see);
  };
  see(source);
  return out.join("\n");
}
const json = (text) => { try { return JSON.stringify(JSON.parse(text), null, 1); } catch { return text; } };
/**
 * 무언가를 그리는 코드 — 태그 · 스타일 · 그림 · 문서. 서버에서만 돌아도 통째로 센다: 메일의 글자 크기와 공유 그림의 크기를 바꿔도 한글이 그대로라 아무도 못 봤다(2026-12-29 독립 대조).
 * 그리는 파일을 이름으로 적지 않는다. 잘못 걸려 더 세는 것은 괜찮고, 못 거는 것이 흠이다
 */
const DRAWS = /<\/[a-z][a-z0-9]*>|<(?:br|img|hr|svg|html|w:|a:|p:)|\b(?:font|padding|margin|background|border|color|text|line|max|min)[\w-]*\s*:\s*[#\d][^;{}"'`\n]*;|ImageResponse|deflateSync|\b(?:fontSize|drawText|fillText|addText|addImage|setFont)\b|from "(?:pdf-lib|pptxgenjs|docx|exceljs|jszip|fontkit)/;
/**
 * 세는 글 — 파일을 주석과 줄 모양만 빼고 줄로 편 것(그림 · 영상 같은 것은 null). 화면이 불러 쓰지 않고 아무것도 그리지 않는 서버 코드는 적힌 값(글 · 주소 · 숫자)만.
 * 파일의 값은 이 글의 번호이고, 점검자가 읽는 것은 이 글의 앞뒤 비교다. 둘이 같은 글이라 '바뀌었다고 셌는데 점검자에게 안 간 줄'이 있을 수 없다.
 * 넘길 줄을 따로 고르던 때는 지운 줄 · 바뀐 차례 · 다른 파일에 같은 낱말이 생긴 줄 · 셈이 번갈아 빠졌다(2026-12-29 독립 대조 다섯 번).
 */
export function counted(path, whole = true, text = read(path)) {
  if (RAW.test(path) || text.includes("\0")) return null;
  if (path.endsWith(".css")) return whole ? cssText(text) : "";
  if (CODE.test(path)) { const code = plain.printFile(parse(path, text)); return whole || path.endsWith("x") || DRAWS.test(code) ? code : said(path, text); }
  return path.endsWith(".json") ? json(text) : text;
}
/** 파일의 값 */
export const fileLook = (path, whole, text) => { const body = counted(path, whole, text); return short(body === null ? readFileSync(join(ROOT, path)) : flat(body)); };
/**
 * 파일 전체가 아니라 뜻만 세는 설정 — 여기 없는 설정 파일은 통째로 센다. get 은 파일을 읽는 법(지금 것 · 운영에 있는 것).
 *   기능 스위치 · 운영 값   손님이 그 화면을 처음 보는 때가 바로 스위치를 켜는 PR 이다
 *   .env.production       값은 적지 않고 이름과 값의 번호만
 *   점검할 화면과 날 · 기준 · 일부러 남긴 흠(eye.json) — 만든 쪽이 막음을 스스로 넘기고 끝내지 못한다
 */
export const EYE = "lib/look/eye.json", ENV = ".env.production";
const noNotes = (text) => text.replace(/^\s*#.*$|\s#.*$/gm, "").replace(/\n\s*\n+/g, "\n").trim();
export const settings = {
  [VARS]: (get = read) => settingLines(get(VARS), get(ROWS)).join("\n"),
  [ENV]: (get = read) => noNotes(get(ENV)).split("\n").map((line) => line.replace(/^\s*(?:export\s+)?([\w.-]+)\s*=([\s\S]*)$/, (_, name, value) => `${name} (값 번호 ${short(value.trim()).slice(0, 6)})`)).sort().join("\n"),
  ".browserslistrc": (get = read) => noNotes(get(".browserslistrc")),
  "package-lock.json": (get = read) => Object.entries(JSON.parse(get("package-lock.json")).packages).filter(([path, one]) => path && !one.dev).map(([path, one]) => `${path} ${one.version}`).join("\n"),
  [EYE]: (get = read) => { const { day, principles, screens, shut, skip, apart, accepted } = JSON.parse(get(EYE)); return [`찍는 날 ${day}`, ...Object.entries({ 기준: principles, 화면: screens, 남김: accepted }).flatMap(([name, rows]) => (rows ?? []).map((one) => `${name} ${JSON.stringify(one)}`)), ...Object.entries({ shut, skip, apart }).flatMap(([name, rows]) => Object.entries(rows).map(([row, why]) => `${name} ${row} — ${typeof why === "string" ? why : JSON.stringify(why)}`))].join("\n"); },
};
export const fileLooks = () => Object.fromEntries(Object.entries(lookFiles()).flatMap(([path, whole]) => {
  if (path in settings) return [[path, short(flat(settings[path]()))]];
  return whole || counted(path, false) ? [[path, fileLook(path, whole)]] : [];
}));

/**
 * 브라우저 안에서 도는 함수 — 지금 보이는 화면의 모습을 한 줄씩: 글 · 채운 값 · 그림 · 자리 · 크기와, 기본값이 아닌 스타일 전부(::before · ::after 까지).
 * 볼 스타일을 골라 적지 않는다 — 적은 것만 보면 안 적은 것이 바뀌어도 모른다. 뺀 것은 멈춘 그림에 안 보이는 것과 크기에서 따라 나오는 것뿐이다. capture 가 찍기 전에 proveLook 으로 스스로 확인한다.
 * 시계는 늘 같은 날에 맞춰 두므로(clock.mjs) 날짜는 가리지 않는다. 찍는 사이 흐르는 '지금' — from(점검이 시작한 때)부터 지금까지의 시각과 'N분 전' — 과 견본 계정 이름만
 * 재는 동안 같은 글로 바꿔 놓는다(글자 폭이 달라 옆 자리까지 움직인다).
 */
export function pageLook(from = Date.now()) {
  const minutes = Math.floor((Date.now() - from) / 60_000) + 1, clocks = new Set(Array.from({ length: minutes + 1 }, (_, at) => new Date(from + at * 60_000 + 9 * 3_600_000)).flatMap((at) => [at.getUTCHours(), at.getUTCHours() % 12 || 12].map((hour) => `${hour}:${String(at.getUTCMinutes()).padStart(2, "0")}`)));
  const WHEN = /(?:(?:오전|오후)\s*)?(\d{1,2}:\d{2})(?!\d)|(\d+)(초|분) 전|방금(?: 전)?/g, now = (whole, clock, count, unit) => (clock ? clocks.has(clock.replace(/^0/, "")) : count ? Number(count) <= (unit === "초" ? 60 : minutes) : true) ? "때" : whole;
  const same = (text) => text.replace(/syn-[\w-]+/g, "syn").replace(WHEN, now), flat = (text) => same(text.replace(/[⁠ ]/g, " ")).replace(/\s+/g, " ").trim();
  const UNSEEN = /^(?:-webkit-)?(?:transition|animation|cursor|will-change|pointer-events|user-select|touch-action|scroll|overscroll|tap-highlight|contain|content-visibility|view-transition|locale|app-region|width$|height$|inline-size$|block-size$|perspective-origin|transform-origin)/;
  const HERE = /^http/.test(location.href) ? location.href : "http://page/";
  // 움직이는 것은 끝 모습(끝이 없으면 첫 모습)에 세운다. 구르는 만큼 움직이는 것은 구른 자리마다 값이 달라 뗀다
  for (const one of document.getAnimations()) try { if (one.timeline !== document.timeline) one.cancel(); else if (one.effect?.getTiming().iterations === Infinity) { one.currentTime = 0; one.pause(); } else one.finish(); } catch { /* 이미 끝난 것 */ }
  const words = [], cut = [], shots = new Set(), all = [...document.body.querySelectorAll("*")].filter((el) => !/^(?:SCRIPT|STYLE|NOSCRIPT|NEXTJS-PORTAL|NEXT-ROUTE-ANNOUNCER)$/.test(el.tagName) && el.checkVisibility({ visibilityProperty: true }));
  const texts = (el) => [...el.childNodes].filter((one) => one.nodeType === 3), own = (el) => texts(el).map((one) => one.data).join(" ");
  for (const el of all) { const had = own(el).replace(/[⁠]/g, "").replace(/\s+/g, " ").trim(), hint = el.getAttribute("placeholder"); if (had) words.push(had); if (hint) words.push(`[칸] ${hint}`); if (had && el.clientWidth && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== "visible") cut.push(had.slice(0, 40)); }
  const kept = []; for (const el of all) for (const node of texts(el)) { const next = same(node.data); if (next !== node.data) { kept.push([node, node.data]); node.data = next; } }
  const blank = document.body.appendChild(document.createElement("i")); blank.style.all = "initial";
  const base = getComputedStyle(blank), names = [...base].filter((name) => !UNSEEN.test(name)), first = Object.fromEntries(names.map((name) => [name, base.getPropertyValue(name)]));
  const tidy = (value) => value.replace(/url\("([^"]*)"\)/g, (_, from) => { const path = from.startsWith("data:") ? from.slice(0, 80) : new URL(from, HERE).pathname; if (!from.startsWith("data:")) shots.add(path); return `url(${path})`; });
  const style = (el, part) => { const s = getComputedStyle(el, part); if (part && part !== "::placeholder" && part !== "::marker" && /^(?:none|normal)$/.test(s.content)) return ""; return `${part ?? ""}{${names.flatMap((name) => { const value = s.getPropertyValue(name); return value === first[name] ? [] : [`${name}:${tidy(value)}`]; }).join(";")}}`; };
  const out = [document.documentElement, document.body, ...all].map((el) => {
    const box = el.getBoundingClientRect(), field = /^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    const from = el.tagName === "IMG" ? el.currentSrc || el.src : el.getAttribute("src") ?? "", picture = !from ? "" : from.startsWith("data:") ? from.slice(0, 200) : (() => { const url = new URL(from, HERE), path = url.searchParams.get("url") ?? url.pathname; shots.add(path); return path; })();
    return [el.tagName, flat(own(el)), flat(el.getAttribute("placeholder") ?? ""), field ? flat(el.type === "password" ? "•".repeat(el.value.length) : el.value ?? "") : "", el.checked ? "켜짐" : "", el.disabled ? "막힘" : "", picture, /^(?:path|circle|rect|line|polyline|polygon|ellipse|use)$/.test(el.tagName) ? [...el.attributes].filter((one) => !/^(?:class|id|style|key)$/.test(one.name)).map((one) => `${one.name}=${one.value}`).join(",") : "", ...[box.left, box.width, box.height].map(Math.round), style(el), ...(field ? [style(el, "::placeholder")] : [style(el, "::before"), style(el, "::after"), ...(el.tagName === "LI" ? [style(el, "::marker")] : [])])].join("|");
  });
  blank.remove(); for (const [node, data] of kept) node.data = data;
  return { sum: out.join("\n"), words, cut: [...new Set(cut)], pictures: [...shots], wide: document.documentElement.scrollWidth };
}
/** 찍기 전의 자가 점검 — 사장님이 짚으실 만한 바뀜(여백 · 값 · 색 · 그림 · 막힌 단추 …)을 하나씩 넣어 보고, 못 알아채는 것이 있으면 이름을 돌려준다 */
export async function proveLook(page) {
  const from = Date.now() - 120_000, clock = (at) => new Date(from + at * 60_000 + 9 * 3_600_000).toISOString().slice(11, 16);
  await page.setContent(`<style>.row::after{content:"필수"}</style><main style="padding:16px"><h1 style="margin:0">제작</h1><p id="p" class="row" style="margin:8px 0">99,000원</p><button id="b" style="border:1px solid #ccc">결제하기</button><img id="i" src="/a.png" width="20" height="20"><svg id="g" width="10" height="10"><path d="M0 0h9v9z"/></svg><input id="n" value="1"><div style="display:flex;gap:4px"><small id="d">1월 12일 ${clock(0)} · 평일 9:00~18:00 · 7일 전까지</small><b>다음</b></div></main>`);
  const sum = async () => (await page.evaluate(pageLook, from)).sum, first = await sum(), blind = [];
  const change = { "여백": "p.style.marginTop='14px'", "값": "p.textContent='9,000원'", "글": "p.textContent='99,000 원부터'", "줄 간격": "p.style.lineHeight='2'", "정렬": "p.style.textAlign='right'", "테두리 색": "b.style.borderColor='red'", "글자색": "b.style.color='red'", "너비": "b.style.width='200px'", "높이": "b.style.height='60px'", "막힌 단추": "b.disabled=true", "그림": "i.setAttribute('src','/b.png')", "없어진 것": "b.remove()",
    "아이콘 색": "g.style.fill='red'", "아이콘 모양": "g.firstChild.setAttribute('d','M0 0h5v9z')", "덧붙인 표(::after)": "document.querySelector('style').textContent='.row::after{content:\"선택\"}'", "기울임": "p.style.fontStyle='italic'", "대문자": "b.style.textTransform='uppercase'", "띄운 자리": "p.style.position='relative';p.style.top='6px'", "테 바깥 줄": "b.style.outline='2px solid red'", "흐림": "i.style.filter='blur(2px)'", "겹친 차례": "p.style.position='relative';p.style.zIndex='3'", "줄 바꾸는 법": "p.style.wordBreak='break-all'", "바탕 전체": "document.body.style.background='#eee'", "채워진 값": "n.value='2'",
    "글 속 날짜": "d.textContent=d.textContent.replace('1월 12일','3월 30일')", "글 속 시각": "d.textContent=d.textContent.replace('9:00~18:00','8:00~12:00')", "글 속 기한": "d.textContent=d.textContent.replace('7일 전','1일 전')" };
  const base = await page.evaluate(() => document.body.innerHTML), css = await page.evaluate(() => document.querySelector("style").textContent);
  const put = (html, style, run) => { document.body.removeAttribute("style"); document.querySelector("style").textContent = style; document.body.innerHTML = html; const list = ["p", "b", "i", "g", "n", "d"]; new Function(...list, run)(...list.map((id) => document.getElementById(id))); };
  for (const [name, code] of Object.entries(change)) { await page.evaluate(put, base, css, code); if (await sum() === first) blind.push(name); }
  for (const [name, code] of [["찍는 사이 흐른 시각을 같은 것으로 보기", `d.textContent=d.textContent.replace('${clock(0)}','${clock(1)}')`], ["그대로인 화면을 같은 것으로 보기", ""]]) { await page.evaluate(put, base, css, code); if (await sum() !== first) blind.push(name); }
  return blind;
}

/** 우리 화면을 찍어 거는 그림(소개 화면 · 찾아보기)을 어느 글 · 모양의 화면에서 찍었나 — scripts/preview/shoot-sample-media.mts 가 적고 capture 가 지금 화면과 견준다. 화면만 고치고 그림을 안 찍으면 손님은 옛 화면을 본다(2026-12-29) */
export const SHOWN_SAMPLES = "lib/look/sample-shot.json", TALK_SCENE = "소개 대화";
export const shotOf = ({ words, pictures }) => short([...words, ...[...pictures].sort()].join("\n"));
/** 브라우저 안에서 도는 함수 — 소개 화면 휴대폰 속 '계획서' 장면(답까지 나온 것)의 글과 모양. 없는 화면이면 빈 글 */
export function talkScene() {
  const scene = [...document.querySelectorAll("[data-intro-screen=plan]")].find((one) => one.querySelector("[data-artifact-card]"));
  return !scene ? "" : [...scene.querySelectorAll("*")].map((el) => { const s = getComputedStyle(el); return [el.tagName, [...el.childNodes].filter((one) => one.nodeType === 3).map((one) => one.data).join(""), el.getAttribute("placeholder"), s.color, s.backgroundColor, s.fontSize, s.fontWeight, s.borderRadius, s.padding, s.width].join("|"); }).join("\n");
}
/** 같은 그림은 한 번만 본다. 다만 누르거나(press) 자리로 가서(#) 찍는 화면이 다른 화면과 같으면 창 · 칸이 안 열린 것이라 못 찍은 것으로 적는다 */
export function twins(list) {
  for (const [index, one] of list.entries()) {
    const twin = one.look && list.slice(0, index).find((other) => other.look === one.look && !other.error);
    if (!twin) continue;
    const stuck = [one, twin].find((had) => had.opens);
    if (stuck) Object.assign(stuck, { error: `열어도 ‘${(stuck === one ? twin : one).name}’ 화면과 똑같다 — 창이나 칸이 안 열렸다`, changed: false }); else Object.assign(one, { changed: false, same: twin.name });
  }
  return list;
}
/** 이 빌드가 어느 코드로 만들어졌나 — scripts/preview/build.sh 끝에서 적고, capture 가 지금 코드와 같은지 본다 */
export const STAMP = ".next/eye-build.json";
if (process.argv[1]?.endsWith("eye/look.mjs") && process.argv[2] === "--stamp") writeFileSync(join(ROOT, STAMP), JSON.stringify({ build: read(".next/BUILD_ID").trim(), files: fileLooks() }));
