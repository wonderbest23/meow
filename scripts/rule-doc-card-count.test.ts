import assert from "node:assert/strict";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 한 카드 안에서 같은 묶음을 세는 숫자는 모두 같은 수다 — 제목의 'N개' · 제목 옆 표 '준비 n/N'의 분모 · 부제 '있어요(준비됨) n개 · 아직 m개'의 합 ·
 *   접힌 한 줄의 표 분모. 목록의 줄은 빼지 않는다 — 그린 줄 수 = N + 부제가 따로 센 '공무원 확인 k개'(손님이 따로 내지 않는 줄) + '해당할 때만 j개'(손님에게 해당하는지 모르는 줄, 2026-12-15).
 *   표의 분자 = 부제의 '있어요(준비됨) n개', 접힌 줄의 '다 됨' 그림은 n = N 일 때만.
 * 2026-12-13 운영(손님 "카페를 열려면 어떤 신고부터 해야 해요?"): 제목 '음식점 · 카페 영업신고 서류 6개' 옆 표 '준비 0/5' · 부제 '있어요 0개 · 아직 5개' —
 *   제목은 '공무원 확인' 줄까지 세고 표 · 부제는 뺐다. 손님이 읽기에 숫자가 서로 다르면 틀린 내용으로 보인다.
 * 서류 카드를 만드는 곳은 둘 — 서류 표 체크리스트(lib/documents/card.ts requirementsCard)와 세무사 글 서류(lib/work/checklist.ts boardCard).
 *   둘 다 같은 부품(components/work-checklist-card.tsx)이 그리고, 대화에서 지난 카드는 접힌 한 줄(app/plan/talk/TalkCards.tsx)이 그린다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 운영 카드 그대로 — 음식점 · 카페 영업신고 처음 카드
 *   2) 서류 표의 모든 일 × 상태(처음 · 하나 있어요 · 모두 있어요 · 하나 올림 · 모두 올림 · 공무원 확인 줄에 있어요 · 공무원 확인 줄 올림) — 자료 글과 그린 카드 · 접힌 줄
 *   3) 세무사 글 서류 카드 — 줄 0~3개 × 줄마다 상태 다섯 가지의 모든 조합 — 자료 글과 그린 카드 · 접힌 줄
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 보이는 글로 — 줄바꿈 묶음 글자(U+2060 · U+00A0)는 뺀다 */
const seen = (text: string) => text.replace(/⁠/g, "").replace(/ /g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, "\"").trim();

type Counts = { title: number | null; tag: [number, number] | null; line: [number, number] | null; official: number; optional: number };
/** 글 세 자리에서 수를 읽는다 — 제목 끝 'N개' · 표 '준비 n/N' · 부제 '있어요(준비됨) n개 · 아직 m개' · '공무원 확인 k개' */
function countsOf(title: string, tag: string, line: string): Counts {
  const t = seen(title).match(/(\d+)\s*개$/), g = seen(tag).match(/^준비\s*(\d+)\s*\/\s*(\d+)$/), l = seen(line).match(/(?:있어요|준비됨)\s*(\d+)\s*개\s*·\s*아직\s*(\d+)\s*개/), o = seen(line).match(/공무원 확인\s*(\d+)\s*개/), p = seen(line).match(/해당할 때만\s*(\d+)\s*개/);
  return { title: t ? Number(t[1]) : null, tag: g ? [Number(g[1]), Number(g[2])] : null, line: l ? [Number(l[1]), Number(l[2])] : null, official: o ? Number(o[1]) : 0, optional: p ? Number(p[1]) : 0 };
}
/** 같은 묶음 수가 모두 같은가 — 있는 자리끼리 견주고, 그 수를 돌려준다(그린 줄 수 견줄 때 쓴다) */
function agree(where: string, counts: Counts, rows: number | null): number | null {
  const named: [string, number][] = [];
  if (counts.title !== null) named.push(["제목 N개", counts.title]);
  if (counts.tag) named.push(["표 분모", counts.tag[1]]);
  if (counts.line) named.push(["부제 합", counts.line[0] + counts.line[1]]);
  const values = new Set(named.map(([, value]) => value));
  assert.ok(values.size <= 1, `${where}: 같은 묶음 수가 다르다 — ${named.map(([name, value]) => `${name} ${value}`).join(" · ")}`);
  if (counts.tag && counts.line) assert.equal(counts.tag[0], counts.line[0], `${where}: 표 분자 ${counts.tag[0]} ≠ 부제 있어요 ${counts.line[0]}`);
  if (counts.tag) assert.ok(counts.tag[0] <= counts.tag[1], `${where}: 표 '준비 ${counts.tag[0]}/${counts.tag[1]}'`);
  const total = named[0]?.[1] ?? null;
  // '해당할 때만' 줄(2026-12-15 — scripts/rule-doc-optional.test.ts)도 공무원 확인처럼 목록에 남고 부제가 따로 센다
  if (rows !== null && total !== null) assert.equal(rows, total + counts.official + counts.optional, `${where}: 그린 줄 ${rows}개 ≠ 센 수 ${total} + 공무원 확인 ${counts.official} + 해당할 때만 ${counts.optional} — 줄을 빼거나 수를 지어내지 않는다`);
  return total;
}

async function main() {
  // CSS 모듈은 이름 그대로(그림 글만 본다)
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const req = Module.createRequire(import.meta.url);
  const { WorkChecklistCard } = req("../components/work-checklist-card") as typeof import("../components/work-checklist-card");
  const { TalkCardView } = req("../app/plan/talk/TalkCards") as typeof import("../app/plan/talk/TalkCards");
  const { documentsTag } = await import("../lib/talk/card-text");
  const { documentsCard } = await import("../lib/talk/documents");
  const { requirementsCard } = await import("../lib/documents/card");
  const { requirements, requirementBoard } = await import("../lib/documents/requirements");
  const { boardCard } = await import("../lib/work/checklist");
  type WorkCard = import("../lib/work/checklist").WorkCard;
  type WorkBoard = import("../lib/work/types").WorkBoard;
  type WorkStatus = import("../lib/work/types").WorkStatus;
  const NOW = new Date("2026-12-13T03:00:00Z");
  const noop = () => undefined;

  /** 카드 하나를 세 곳에서 본다 — 자료 글(제목 · 표 · 한 줄) · 그린 카드(살아 있는 카드) · 접힌 한 줄(지난 카드) */
  const check = (where: string, card: WorkCard) => {
    agree(`${where} 자료`, countsOf(card.title, documentsTag(card), card.line), card.rows.length);
    const html = renderToStaticMarkup(createElement(WorkChecklistCard, { card }));
    const head = html.match(/data-card-title="">([^<]*)<\/strong>(?:<b[^>]*data-card-tag="count"[^>]*>([^<]*)<\/b>)?<\/span>(?:<small>([^<]*)<\/small>)?<\/div>/);
    assert.ok(head, `${where}: 카드 머리를 찾지 못함 ${html.slice(0, 300)}`);
    const rows = (html.match(/data-work-row=/g) ?? []).length;
    agree(`${where} 그린 카드`, countsOf(head[1] ?? "", head[2] ?? "", head[3] ?? ""), rows);
    const talk = documentsCard("call-1", card);
    const folded = renderToStaticMarkup(createElement(TalkCardView, { card: talk, live: false, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, onCall: noop } as never));
    const line = folded.match(/<span>([^<]*)<\/span><small data-card-tag="documents">([^<]*)<\/small>/);
    assert.ok(line, `${where}: 접힌 줄을 찾지 못함 ${folded.slice(0, 300)}`);
    const foldedCounts = countsOf(line[1] ?? "", line[2] ?? "", "");
    agree(`${where} 접힌 줄`, foldedCounts, null);
    const allDone = foldedCounts.tag !== null && foldedCounts.tag[1] > 0 && foldedCounts.tag[0] === foldedCounts.tag[1];
    assert.equal(/lucide-circle-check/.test(folded), allDone, `${where}: 접힌 줄 '다 됨' 그림은 표 '${seen(line[2] ?? "")}'가 다 찼을 때만`);
  };

  await rule("1) 2026-12-13 운영 카드 그대로 — 음식점 · 카페 영업신고 처음 카드의 제목 · 표 · 부제 수가 같고, 공무원 확인 줄도 목록에 남아 따로 센다", () => {
    const row = requirements().find((entry) => entry.id === "food.report");
    assert.ok(row, "서류 표에 음식점 · 카페 영업신고가 있다");
    assert.ok(row.documents.some((doc) => doc.who === "official"), "공무원 확인 줄이 있는 일");
    const card = requirementsCard(requirementBoard(row, "b-food", NOW), row);
    assert.equal(card.rows.length, row.documents.length, "표의 서류가 모두 줄로 나온다");
    check("음식점 · 카페 영업신고", card);
  });

  await rule("2) 서류 표의 모든 일 × 상태 일곱 가지 — 자료 글 · 그린 카드 · 접힌 줄의 수가 같다", () => {
    let cells = 0;
    for (const row of requirements()) {
      const fresh = requirementBoard(row, `b-${row.id}`, NOW);
      const own = fresh.rows.filter((entry) => entry.item.who !== "official"), official = fresh.rows.filter((entry) => entry.item.who === "official");
      const uploaded = (entry: WorkBoard["rows"][number]): WorkBoard["rows"][number] => ({ ...entry, status: "ready", files: [{ id: `f-${entry.item.id}`, name: `${entry.item.id}.pdf`, from: "customer" }] });
      const states: [string, WorkBoard][] = [
        ["처음", fresh],
        ["하나 있어요", { ...fresh, rows: fresh.rows.map((entry) => (entry === own[0] ? { ...entry, has: true as const } : entry)) }],
        ["모두 있어요", { ...fresh, rows: fresh.rows.map((entry) => (own.includes(entry) ? { ...entry, has: true as const } : entry)) }],
        ["하나 올림", { ...fresh, rows: fresh.rows.map((entry) => (entry === own[0] ? uploaded(entry) : entry)) }],
        ["모두 올림", { ...fresh, rows: fresh.rows.map((entry) => (own.includes(entry) ? uploaded(entry) : entry)) }],
        // 화면은 공무원 확인 줄에 손을 주지 않지만 길(/api/talk/documents)은 받는다 — 그래도 수는 어긋나지 않는다
        ["공무원 확인 줄에 있어요", { ...fresh, rows: fresh.rows.map((entry) => (official.includes(entry) ? { ...entry, has: true as const } : entry)) }],
        ["공무원 확인 줄 올림", { ...fresh, rows: fresh.rows.map((entry) => (official.includes(entry) ? uploaded(entry) : entry)) }],
      ];
      for (const [state, board] of states) { check(`${row.name}(${state})`, requirementsCard(board, row)); cells++; }
    }
    assert.ok(cells >= 8 * 7, `칸 ${cells}`);
  });

  await rule("3) 세무사 글 서류 카드 — 줄 0~3개 × 줄마다 상태 다섯 가지의 모든 조합", () => {
    const STATUSES: WorkStatus[] = ["waiting", "working", "ready", "customer", "failed"];
    let cells = 0;
    for (let size = 0; size <= 3; size++) {
      for (let code = 0; code < STATUSES.length ** size; code++) {
        const statuses = Array.from({ length: size }, (_, k) => STATUSES[Math.floor(code / STATUSES.length ** k) % STATUSES.length]!);
        const board: WorkBoard = {
          id: `w-${size}-${code}`, revision: 1, updatedAt: NOW.toISOString(), unread: [], transcribed: false,
          rows: statuses.map((status, k) => ({ item: { id: `i${k}`, name: `서류 ${k}`, reason: "요청 글", due: null, where: null, source: k % 2 ? "own" : "make", condition: null }, status, files: status === "ready" ? [{ id: `f${k}`, name: `f${k}.pdf`, from: "made" as const }] : [], blanks: [] })),
        };
        check(`세무사 글 서류(${statuses.join(",") || "없음"})`, boardCard(board));
        cells++;
      }
    }
    assert.equal(cells, 1 + 5 + 25 + 125);
  });

  if (failed) { console.log(`\nrule-doc-card-count: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-doc-card-count: 서류 카드 수 규칙 3개 통과");
}
void main();
