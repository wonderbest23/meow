import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 대화 화면의 작은 표(배지)와 목록 줄은 한국에서 표준처럼 쓰는 '토스식' 형태 원칙 하나로 — 2026-12-12 사장님: 지금 표는 "너무 AI 기본 디자인" →
 *   토스식 대비 그림을 보고 "좋아, 그리고 전수조사해서 채팅창에서 일어나는 모든 형태에서 토스 형태의 디자인으로 도입할 수 있는 거 다 찾아내서".
 *   형태 원칙만 들여온다(로고 · 이름 · 글꼴 · 고유 문구는 쓰지 않는다). 값은 표 한 곳(lib/look/ours.json badge · card), 상태 → 종류는 data/talk/card-text.json statusTone.
 * 칸(실제 AI · 네트워크 0):
 *   1) 배지 모양 표 — 알약이 아니다(모서리 × 2 < 줄 높이, 모서리 4~6) · 12px · 굵기 600 · 종류는 넷(todo 할 일 = 파랑 · neutral 끝남/중립 = 회색 · danger 급함/실패 = 빨강 · done 됨 = 초록)
 *   2) 글자 대 바탕 대비 4.5:1 이상(밝은 · 어두운 화면 모두) · 살구 · 주황 색이 없다 · 강조색은 하나(파랑 — todo 만 파랑, 회색은 채도 낮음)
 *   3) 상태 → 종류 표가 상태 글 표(status)의 모든 칸 · 서류 줄 색조 · 픽 · 서명 상태를 덮고, 값은 넷 중 하나
 *   4) 대화 카드의 모든 배지(제목 옆 표 · 픽 · 서명 상태 · 서류 줄 상태)는 한 부품(components/talk-badge.tsx)으로 그린다 — 카드마다 따로 만든 알약 CSS · 경고(주황) 토큰이 없다
 *   5) 누를 수 있는 목록 줄(서류 줄)은 끝에 옅은 꺾쇠(>)가 있다
 *   6) 우리 카드 판(서류 · 할 일 · 결과 카드)의 모서리 · 안쪽 여백 · 줄 높이는 표(lib/look/ours.json card)를 읽는다 — 두 카드가 같은 값
 *   7) 화면 쪽 규칙 파일(scripts/ui-rules.d/toss-badge.mjs)이 /dev/talk-cards 의 모든 장면에서 같은 규칙을 잰다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const exists = (path: string) => existsSync(new URL(`../${path}`, import.meta.url));
const json = (path: string) => JSON.parse(read(path));
/** CSS 주석을 뺀 글 */
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/* 색 계산 — #RRGGBB 만(표에는 이 꼴만 적는다) */
const rgb = (hex: string) => { const m = /^#([0-9a-f]{6})$/i.exec(hex); assert.ok(m, `색은 #RRGGBB 꼴: ${hex}`); return [0, 2, 4].map((i) => parseInt(m![1]!.slice(i, i + 2), 16)) as [number, number, number]; };
const lum = (hex: string) => { const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; const [r, g, b] = rgb(hex); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function hsl(hex: string) {
  const [r, g, b] = rgb(hex).map((c) => c / 255) as [number, number, number];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h: (h + 360) % 360, s, l };
}
/** 살구 · 주황(2026-12-12 까지 서류 줄 '올려 주세요' 표의 바탕 · 글) — 빨강 · 노랑과 가르는 색상 범위 */
const orange = (hex: string) => { const { h, s } = hsl(hex); return s > 0.25 && h >= 15 && h <= 50; };

const TONES = ["todo", "neutral", "danger", "done"] as const;

async function main() {
  const ours = json("lib/look/ours.json");
  const text = json("data/talk/card-text.json");

  await rule("1) 배지 모양 표 — 알약 아님 · 12px · 600 · 네 종류", () => {
    const badge = ours.badge;
    assert.ok(badge?.vars, "lib/look/ours.json 에 badge 묶음(vars)이 있다");
    const px = (name: string) => { const value = badge.vars[name]; assert.match(String(value), /^\d+(\.\d+)?px$/, `${name} 는 px 값`); return parseFloat(value); };
    const radius = px("--badge-radius"), line = px("--badge-line");
    assert.ok(radius >= 4 && radius <= 6, `모서리 4~6px(지금 ${radius})`);
    assert.ok(radius * 2 < line, `알약이 아니다 — 모서리 ${radius} × 2 < 줄 높이 ${line}`);
    assert.equal(px("--badge-size"), 12, "글자 12px");
    assert.equal(String(badge.vars["--badge-weight"]), "600", "굵기 600(세미볼드)");
    assert.deepEqual(Object.keys(badge.tones ?? {}).sort(), [...TONES].sort(), "종류는 todo · neutral · danger · done 넷");
  });

  await rule("2) 대비 4.5:1 · 살구 · 주황 없음 · 강조색은 파랑 하나", () => {
    const tones = ours.badge?.tones ?? {};
    assert.ok(Object.keys(tones).length === 4, "종류 넷이 있어야 잴 수 있다");
    for (const tone of TONES) {
      const row = tones[tone];
      for (const [bg, fg, where] of [[row.bg, row.fg, "밝은"], [row.darkBg, row.darkFg, "어두운"]] as const) {
        assert.ok(contrast(bg, fg) >= 4.5, `${tone}(${where} 화면) 글자 ${fg} / 바탕 ${bg} 대비 ${contrast(bg, fg).toFixed(2)} < 4.5`);
        for (const color of [bg, fg]) assert.ok(!orange(color), `${tone}(${where}) ${color} 는 살구 · 주황 색`);
      }
    }
    const blue = (hex: string) => { const { h, s } = hsl(hex); return s > 0.25 && h >= 200 && h <= 230; };
    assert.ok(blue(tones.todo.fg) && blue(tones.todo.bg), "할 일(todo)은 파랑");
    for (const tone of ["neutral", "danger", "done"] as const) assert.ok(!blue(tones[tone].fg), `${tone} 은 파랑이 아니다(강조색은 할 일 하나)`);
    assert.ok(hsl(tones.neutral.fg).s < 0.2 && hsl(tones.neutral.bg).s < 0.2, "중립은 회색(채도 낮음)");
    const red = hsl(tones.danger.fg); assert.ok(red.s > 0.4 && (red.h < 12 || red.h > 340), "급함 · 실패는 빨강");
    const green = hsl(tones.done.fg); assert.ok(green.s > 0.3 && green.h > 90 && green.h < 170, "됨은 초록");
  });

  await rule("3) 상태 → 종류 표(data/talk/card-text.json statusTone)가 모든 상태를 덮는다", () => {
    const table = text.statusTone;
    assert.ok(table, "card-text.json 에 statusTone 이 있다");
    const ok = (value: unknown, where: string) => assert.ok((TONES as readonly string[]).includes(String(value)), `${where} → '${String(value)}' 는 네 종류가 아니다`);
    for (const [kind, states] of Object.entries(text.status as Record<string, Record<string, string>>)) {
      for (const state of Object.keys(states)) ok(table[kind]?.[state], `상태 표 ${kind}.${state}`);
    }
    for (const tone of ["success", "info", "warning", "danger", "neutral"]) ok(table.row?.[tone], `서류 줄 색조 ${tone}`);
    ok(table.pick, "믿을 수 있는 픽");
    for (const state of ["waiting", "opened", "signed", "declined", "canceled"]) ok(table.sign?.[state], `서명 상태 ${state}`);
    ok(table.explore?.tools, "찾아보기 종류 표"); ok(table.explore?.soon, "찾아보기 준비 중 표");
    assert.equal(table.row.warning, "todo", "손님이 할 일(올려 주세요 · 알려 주세요)은 파랑 — 예전 살구 · 주황이 아니다");
  });

  await rule("4) 대화 카드의 배지는 한 부품(components/talk-badge.tsx) — 따로 만든 알약 · 주황 없음", async () => {
    assert.ok(exists("components/talk-badge.tsx") && exists("components/talk-badge.module.css"), "부품 파일");
    const users: Record<string, RegExp> = {
      "components/card-tag.tsx": /<TalkBadge\b/,
      "components/talk-pick-name.tsx": /<TalkBadge\b/,
      "app/plan/talk/TalkOwnSign.tsx": /<TalkBadge\b/,
      "components/work-checklist-card.tsx": /<TalkBadge\b/,
    };
    for (const [path, re] of Object.entries(users)) assert.match(read(path), re, `${path} 는 TalkBadge 로 그린다`);
    assert.doesNotMatch(read("components/work-checklist-card.tsx"), /<StatusBadge\b/, "서류 줄 상태는 앱 공통 배지(살구 경고색)가 아니라 대화 배지");
    // 화면 표식이 붙은 표는 어디서 그리든 TalkBadge 다(접힌 줄의 작은 글처럼 따로 그린 표가 남지 않게) — app · components 의 .tsx 를 모두 훑는다
    const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".tsx") ? [`${dir}/${entry.name}`] : []);
    let marked = 0;
    for (const path of [...walk("app"), ...walk("components")]) {
      for (const match of read(path).matchAll(/<(\w+)\b[^<>]*?\bdata-(?:card-tag|sign-tag|talk-compare-pick|work-badge)=/g)) {
        marked++;
        assert.equal(match[1], "TalkBadge", `${path}: 표 표식(${match[0].slice(0, 60)}…)이 TalkBadge 가 아닌 <${match[1]}> 에 있다`);
      }
    }
    assert.ok(marked >= 5, `표 표식 자리를 ${marked}개만 찾음`);
    // 카드마다 손으로 만든 알약(모서리 ≥ 줄 높이 / 2 인 12px 표)이 남아 있지 않다
    const cssFiles = ["components/card-tag.module.css", "components/talk-compare-card.module.css", "components/talk-compare-all.module.css", "app/plan/talk/outbound-card.module.css", "components/work-checklist-card.module.css", "components/talk-badge.module.css"];
    for (const path of cssFiles) {
      if (!exists(path)) continue;
      for (const [, selector, inner] of bare(read(path)).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        const size = /font-size:\s*12px/.test(inner!), r = /border-radius:\s*(\d+)px/.exec(inner!), lh = /line-height:\s*(\d+)px/.exec(inner!);
        if (size && r && lh) assert.ok(Number(r[1]) * 2 < Number(lh[1]), `${path} ${selector!.trim()}: 알약 표(모서리 ${r[1]} · 줄 ${lh[1]})`);
        assert.doesNotMatch(inner!, /--app-warning|#fff8e8|#a53803/i, `${path} ${selector!.trim()}: 살구 · 주황 경고색`);
      }
    }
    assert.doesNotMatch(bare(read("components/talk-badge.module.css")), /#[0-9a-f]{3,6}\b/i, "부품 CSS 에 색을 직접 적지 않는다(표 lib/look/ours.json 만)");
    // 그린 결과 — 제목 옆 표 · 픽이 data-talk-badge + 표의 종류
    (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
    const req = Module.createRequire(import.meta.url);
    const { CardTitle } = req("../components/card-tag") as typeof import("../components/card-tag");
    const html = renderToStaticMarkup(createElement("strong", null, CardTitle({ title: "통신판매업 신고", tag: "완료", kind: "task", state: "done" })));
    assert.match(html, /data-talk-badge="neutral"/, `끝난 일 '완료' = 회색(끝남/중립): ${html.slice(0, 200)}`);
    const waiting = renderToStaticMarkup(createElement("strong", null, CardTitle({ title: "예약 문의 보내기", tag: "보내기 전", kind: "approval", state: "waiting" })));
    assert.match(waiting, /data-talk-badge="todo"/, "답하기 전 승인 = 파랑(할 일)");
    const { PickName } = req("../components/talk-pick-name") as typeof import("../components/talk-pick-name");
    const pick = renderToStaticMarkup(createElement("span", null, createElement(PickName, { lead: "1", name: "가나 세무", pick: true })));
    assert.match(pick, /data-talk-badge="todo"[^>]*data-talk-compare-pick=""|data-talk-compare-pick=""[^>]*data-talk-badge="todo"/, `믿을 수 있는 픽 = 파랑 배지: ${pick.slice(0, 200)}`);
  });

  await rule("5) 누를 수 있는 목록 줄(서류 줄) 끝에 옅은 꺾쇠", () => {
    const source = read("components/work-checklist-card.tsx");
    assert.match(source, /<summary>[\s\S]*data-row-chevron[\s\S]*<\/summary>/, "서류 줄(summary) 안에 꺾쇠(data-row-chevron)");
    assert.match(bare(read("components/work-checklist-card.module.css")), /\.chevron\s*\{[^}]*color:\s*var\(--card-chevron\)/, "꺾쇠 색은 표(--card-chevron)");
    const chevron = ours.card?.vars?.["--card-chevron"];
    assert.ok(chevron && hsl(chevron).s < 0.2 && lum(chevron) > 0.3, `꺾쇠는 옅은 회색(${chevron})`);
  });

  await rule("6) 우리 카드 판은 표(lib/look/ours.json card)를 읽는다", () => {
    const card = ours.card?.vars ?? {};
    const radius = parseFloat(card["--card-radius"]);
    assert.ok(radius >= 14 && radius <= 18, `카드 모서리 16 안팎(지금 ${card["--card-radius"]})`);
    assert.ok(parseFloat(card["--card-row"]) >= 52, `목록 줄 높이 52 이상(넉넉한 여백 — 지금 ${card["--card-row"]})`);
    for (const path of ["app/plan/talk/talk.module.css", "components/work-checklist-card.module.css"]) {
      const rule = new RegExp(String.raw`(^|\n)\.card\s*\{([^}]*)\}`).exec(bare(read(path)));
      assert.ok(rule, `${path} .card`);
      assert.match(rule![2]!, /border-radius:\s*var\(--card-radius\)/, `${path} .card 모서리는 표 값`);
      assert.match(rule![2]!, /padding:\s*var\(--card-pad\)/, `${path} .card 안쪽 여백은 표 값`);
    }
    assert.match(bare(read("components/work-checklist-card.module.css")), /min-height:\s*var\(--card-row\)/, "서류 줄 높이는 표 값");
  });

  await rule("7) 화면 규칙 파일 — /dev/talk-cards 의 모든 장면에서 잰다", () => {
    const path = "scripts/ui-rules.d/toss-badge.mjs";
    assert.ok(exists(path), path);
    const source = read(path);
    for (const want of ["data-talk-badge", "data/talk/card-text.json", "lib/look/ours.json", "kinds", "알약", "꺾쇠", "대비"]) assert.ok(source.includes(want), `${path} 가 '${want}' 를 본다`);
  });

  await rule("8) 승인 카드 [취소] 글은 빨강이 아니라 회색 — 표 한 곳(ours.json approvalCancel) · 대비 4.5 (2026-12-12 사장님 결정 D2: 빨강은 실패 · 급함에만)", () => {
    const group = json("lib/look/ours.json").approvalCancel as { root?: boolean; vars?: Record<string, string>; darkVars?: Record<string, string>; on?: Record<string, string> } | undefined;
    assert.ok(group?.root && group.vars && group.darkVars && group.on, "ours.json approvalCancel 묶음(root · vars · darkVars · on — on 은 놓이는 바탕)");
    const names = ["--approval-cancel", "--approval-cancel-idle", "--approval-cancel-chosen"];
    type Table = Record<string, string>;
    const sides: [string, Table][] = [["밝은", group!.vars!], ["어두운", group!.darkVars!]];
    const on: Table = group!.on!;
    for (const name of names) for (const [where, table] of sides) {
      const value = table[name]; assert.ok(value, `${where} 화면 ${name}`);
      const { h, s } = hsl(value!); assert.ok(!(s > 0.3 && (h < 20 || h > 340)), `${where} ${name} ${value} 는 빨강 계열이 아니다`);
    }
    // 기본(#F4F4F4 위) · 못 누름(안 고름, 흰 위)은 대비 4.5 — 고른 뒤는 한 단계 옅게(기본보다 대비가 낮다)
    for (const [where, table] of sides) {
      const bgs = on;
      const prefix = where === "밝은" ? "" : "dark-";
      for (const [name, bgKey] of [["--approval-cancel", "base"], ["--approval-cancel-idle", "idle"]] as const) {
        const bg = bgs[`${prefix}${bgKey}`]; assert.ok(bg, `바탕 ${prefix}${bgKey}`);
        assert.ok(contrast(table[name]!, bg!) >= 4.5, `${where} ${name} ${table[name]} 대 ${bg} = ${contrast(table[name]!, bg!).toFixed(2)} < 4.5`);
      }
      const chosenBg = bgs[`${prefix}chosen`]!;
      assert.ok(contrast(table["--approval-cancel-chosen"]!, chosenBg) < contrast(table["--approval-cancel"]!, bgs[`${prefix}base`]!), `${where} 고른 뒤는 한 단계 옅게`);
    }
    // CSS 는 변수만 — .no 세 상태와 어두운 덮개에 색 값을 직접 적지 않는다
    const css = bare(read("components/agent-approval-card.module.css"));
    const noRules = [...css.matchAll(/([^{}]*\.card \.buttons \.no[^{}]*)\{([^}]*)\}/g)];
    assert.ok(noRules.length >= 6, `.no 규칙 ${noRules.length}개(밝은 3 · 어두운 3)`);
    for (const [, selector, body] of noRules) {
      const color = /(?:^|;)\s*color:\s*([^;]+)/.exec(body!)?.[1]?.trim();
      assert.ok(color, `${selector!.trim()} 에 글자색`);
      assert.match(color!, /^var\(--approval-cancel(?:-idle|-chosen)?\)$/, `${selector!.trim()} 글자색은 표 변수 — 지금 ${color}`);
    }
    // 실패 까닭 줄(.why)은 빨강 그대로(빨강 = 실패)
    assert.match(css, /\.why \{[^}]*color:\s*#db1a1d/i, "실패 까닭 줄은 빨강 유지");
  });

  if (failed) { console.log(`\nrule-toss-badge: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-toss-badge: 토스식 배지 · 줄 규칙 8개 통과");
}
void main();
