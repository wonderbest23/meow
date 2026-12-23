/*
 * 공식 글 다시 읽기 판정 — 확인된 표(data/facts/benefits.json · place-zones.json)의 줄마다 '다시 읽을 주소'와 '그 글에 꼭 있어야 하는 구절'을 적어 두고,
 * 날마다(scripts/facts-watch.mts · .github/workflows/facts-watch.yml) 그리고 손님에게 보이기 직전(lib/facts/fresh.ts)에 공식 글을 다시 읽어 견준다.
 * 2026-12-22 사장님: "정부정책 같은 것도 실시간으로 받아와서 … 최신화된 정보를 매번 업데이트해서" — 같은 날 창업 감면 조문이 개정 공포됐다(2027-01-01 시행).
 *   값을 새로 지어내지 않는다 — 코드는 '적어 둔 값이 지금도 공식 글과 같은가'만 본다. 다르면 그 줄을 숨기고(held) 사람이 다시 읽어 고친다.
 *   must    그 글에 있어야 하는 구절(공식 글에서 그대로 베낀 것). 하나라도 없으면 '바뀜'(changed)
 *   absent  아직 없어야 하는 구절(나오길 기다리는 것 — 예: 새 시행령의 '지방우대권역'). 나오면 줄은 그대로 보이고, 날마다 확인이 빨강이 된다(dailyKind 'arrived')
 *   urls    지금 시행 중인 글의 주소 · previewUrls 시행 전인 판의 미리보기 주소(법령정보센터 efYd) — 판이 시행되는 날(from)부터는 urls 를 읽는다
 *   구절은 여러 주소 가운데 어느 한 글에만 있어도 된다. 띄어쓰기 · 줄바꿈 · 태그는 무시한다.
 *   그래서 날짜로 고정한 주소(efYd)를 urls 에 섞지 않는다 — 고정한 글에 구절이 남아 있으면 지금 글이 바뀌어도 '바뀜'이 뜨지 않는다(규칙 시험 19).
 *   amended 조문 주소(법령정보센터 lsLinkProc)의 개정 지문 — 사람이 읽고 표에 반영한 그 조문의 가장 늦은 개정 표시 날짜(YYYY-MM-DD · 공포돼 아직 시행 전인 판의 것까지).
 *           개정 표시가 아직 하나도 없는 조문은 "none" — 어떤 표시든 새 표시로 센다.
 *           구절은 '적어 둔 말이 그대로 있느냐'만 본다 — 조문에 새 항(제외 조건 등)이 더해지거나 적어 두지 않은 말이 고쳐지면 구절은 그대로다(2026-12-22 3차 대조).
 *           법령정보센터는 조문에 손댄 날을 그 조문에 표시한다(<개정 …> · <신설 …> · 삭제 <…> · [전문개정 …]). 이보다 늦은 표시가 보이면 줄은 그대로 보이고,
 *           날마다 확인이 빨강이 된다(dailyKind 'stale' — 조문을 다시 읽어 표와 견주고 이 날짜를 고친다). 앞으로 시행될 판(efYd)에 먼저 보여도 그날 빨강이다
 * 규칙 시험: scripts/rule-benefit-attach.test.ts 10 · 17 · 24
 */
export type Watch = { urls: string[]; previewUrls?: string[]; /** 미리보기 주소의 글이 시행되는 날 — 줄에 바로 달린 다시 읽기에만 적는다(판에 달린 것은 판의 from) */ from?: string; must: string[]; absent?: string[]; /** 조문 주소의 개정 지문 — 표에 반영한 가장 늦은 개정 표시 날짜 */ amended?: string };
export type Verdict = { state: "ok" | "changed" | "notice" | "unread"; missing: string[]; arrived: string[]; /** 표가 아는 날(watch.amended)보다 늦은 개정 표시의 날짜 — 이른 것부터. 개정 지문을 적지 않은 줄은 늘 빈 목록 */ amended: string[] };

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", middot: "·", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sim: "∼", tilde: "~", ndash: "–", mdash: "—" };
/** 페이지 글 → 견줄 글: 스크립트 · 스타일 · 태그를 빼고, 글자 참조를 풀고, 빈칸을 모두 지운다 */
export function flatText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/[\s ​﻿]+/g, "");
}
export const pageSays = (flat: string, phrase: string) => flat.includes(flatText(phrase));

// 조문에 달린 개정 표시 — '<개정 2013.1.1, 2024.12.31>' · '<신설 2018.5.29>' · '삭제 <2026.12.22>' · '[전문개정 2010.1.1]' · '[본조신설 …]' · '[제목개정 …]'(견줄 글은 빈칸이 지워져 있다).
//   판 머리('[시행 …] [법률 제…호, …]')는 세지 않는다 — 그 법의 다른 조문만 바뀌어도 바뀐다
const AMEND_MARK = /<(?:개정|신설)?((?:\d{4}\.\d{1,2}\.\d{1,2}\.?,?)+)>|\[(?:전문개정|본조신설|제목개정)((?:\d{4}\.\d{1,2}\.\d{1,2}\.?,?)+)\]/g;
/** 개정 표시가 아직 하나도 없는 조문의 개정 지문 */
export const NO_AMEND = "none";
/** 견줄 글(flatText)에서 조문의 개정 표시 날짜들 — YYYY-MM-DD, 이른 것부터 · 겹치지 않게 */
export function amendDates(flat: string): string[] {
  const days = new Set<string>();
  for (const mark of flat.matchAll(AMEND_MARK)) for (const [, year, month, date] of (mark[1] ?? mark[2] ?? "").matchAll(/(\d{4})\.(\d{1,2})\.(\d{1,2})/g)) days.add(`${year}-${month!.padStart(2, "0")}-${date!.padStart(2, "0")}`);
  return [...days].sort();
}

/** 읽은 글들(못 읽은 주소는 null)과 견줘 판정 — 읽은 글이 하나도 없으면 unread(숨기지 않는다) */
export function verdict(pages: ReadonlyArray<string | null>, watch: Watch): Verdict {
  const read = pages.filter((page): page is string => typeof page === "string").map(flatText).filter((page) => page.length > 0);
  if (!read.length) return { state: "unread", missing: [], arrived: [], amended: [] };
  const has = (phrase: string) => read.some((page) => pageSays(page, phrase));
  // 주소 가운데 하나라도 못 읽었으면, 없는 구절이 그 못 읽은 글에 있었을 수 있다 — 바뀜으로 단정하지 않는다
  const missing = watch.must.filter((phrase) => !has(phrase));
  const arrived = (watch.absent ?? []).filter(has);
  // 표가 아는 날보다 늦은 개정 표시 — 읽은 글 가운데 하나에만 있어도 센다
  const known = watch.amended === NO_AMEND ? "" : watch.amended;
  const amended = known === undefined ? [] : [...new Set(read.flatMap(amendDates))].filter((day) => day > known).sort();
  if (missing.length) return { state: read.length < pages.length ? "unread" : "changed", missing, arrived, amended };
  return { state: arrived.length ? "notice" : "ok", missing, arrived, amended };
}

/**
 * 날마다 확인의 줄 판정 한 곳 — 무엇이 빨강(사람이 표를 고쳐야 끝나는 일)이고 무엇이 알림인지를 여기서만 정한다.
 *   changed 구절이 없어짐(그 줄은 운영에서 숨겨진다) · unread 못 읽음 · arrived 기다리던 글이 나왔거나 그 글의 모양이 바뀜
 *   stale   다시 읽기 — 바탕 글의 판이 바뀜(본문을 다시 읽어 견준다) · 조문이 개정됨(표가 아는 것보다 늦은 개정 표시 — 구절은 그대로다. 조문을 다시 읽어 표와 견주고 개정 지문을 고친다)
 *   notice 알림만 · same 같음.  기다리는 글(waiting) · 바탕 글의 판(recheck)은 줄을 숨기지 않는다 — 그래서 빨강으로라도 알려야 한다(노랑은 아무도 보지 않는다).
 *   early  앞으로 시행될 판에 먼저 나온 기다리던 구절(공포는 됐고 시행 전이라 지금 글에는 없다) — 기다리는 글이면 그날 '나옴'이다(시행일 전에 표를 고칠 수 있게 · 규칙 시험 20)
 *   amendedAhead 앞으로 시행될 판에 먼저 보인 새 개정 표시(공포는 됐고 시행 전) — 그날 '다시 읽기'다(규칙 시험 24)
 *   aheadUnread  앞으로 시행될 판을 읽으려 했는데 못 읽었다(지금 글은 읽혔다) — 공포됐지만 시행 전인 개정 · 먼저 나온 글을 그날 확인하지 못한 것이라 '못 읽음'이다(규칙 시험 17 · 24)
 */
export type DailyKind = "same" | "changed" | "unread" | "arrived" | "stale" | "notice";
export function dailyKind(item: { waiting?: boolean; recheck?: boolean }, result: Verdict, early: readonly string[] = [], amendedAhead: readonly string[] = [], aheadUnread = false): DailyKind {
  if (result.state === "unread") return "unread";
  const amended = result.amended.length > 0 || amendedAhead.length > 0;
  const kind: DailyKind = item.recheck ? (result.state === "changed" || amended ? "stale" : "same")
    : item.waiting ? (result.state === "changed" || result.arrived.length > 0 || early.length > 0 ? "arrived" : amended ? "stale" : "same")
    : result.state === "changed" ? "changed" : amended ? "stale" : result.state === "notice" ? "notice" : "same";
  // 앞으로 시행될 판을 읽으려 했는데 못 읽었다 — 확인이 안 된 줄을 초록(같음 · 알림)으로 두지 않는다. 더 급한 판정(바뀜 · 나옴 · 다시 읽기)은 그대로 먼저다
  return aheadUnread && !dailyFails(kind) ? "unread" : kind;
}
/** 날마다 확인을 빨강(끝값 1)으로 끝내는 판정 — 같음 · 알림만 초록 */
export const dailyFails = (kind: DailyKind) => kind !== "same" && kind !== "notice";
/** 운영에서 그 줄을 숨기는 판정 — 구절이 없어진 것만(기다리는 글 · 바탕 글의 판 · 못 읽은 것은 숨기지 않는다) */
export const dailyHides = (kind: DailyKind) => kind === "changed";

/** 오늘 읽을 주소 — 그 판이 시행되기 전(today < from)이고 미리보기 주소가 있으면 그것, 아니면 현행 주소 */
export function urlsFor(watch: Watch, today: string, from?: string): string[] {
  return from && today < from && watch.previewUrls?.length ? watch.previewUrls : watch.urls;
}

const LAW_ARTICLE = /^https:\/\/www\.law\.go\.kr\/LSW\/lsLinkProc\.do\?/;
/**
 * 공포된 가장 뒤 판을 읽는 날짜 — 법령정보센터는 먼 앞날로 물으면 공포된 마지막 판을 준다(2026-12-22 확인: 2년 뒤 · 10년 뒤 · 2099년 · 9999년 모두 같은 판).
 * 가까운 앞날(예: 2년 뒤)로 물으면 시행이 그보다 뒤로 미뤄진 개정은 공포된 날 보이지 않는다 — 나중에 보일 때는 개정 표시의 날짜가 표가 아는 날보다 이르러 놓친다.
 */
export const LAST_PROMULGATED = "20991231";
/** 법령정보센터 조문 주소에 '그날 시행되는 판'을 붙인다(efYd) — 앞으로 시행될 개정을 미리 읽는 데 쓴다. 다른 주소는 그대로 null */
export function aheadUrl(url: string, day: string): string | null {
  if (!LAW_ARTICLE.test(url) || /[?&]efYd=/.test(url)) return null;
  return `${url}&efYd=${day.replace(/-/g, "")}`;
}
