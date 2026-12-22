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
 * 규칙 시험: scripts/rule-benefit-attach.test.ts 10
 */
export type Watch = { urls: string[]; previewUrls?: string[]; /** 미리보기 주소의 글이 시행되는 날 — 줄에 바로 달린 다시 읽기에만 적는다(판에 달린 것은 판의 from) */ from?: string; must: string[]; absent?: string[] };
export type Verdict = { state: "ok" | "changed" | "notice" | "unread"; missing: string[]; arrived: string[] };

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

/** 읽은 글들(못 읽은 주소는 null)과 견줘 판정 — 읽은 글이 하나도 없으면 unread(숨기지 않는다) */
export function verdict(pages: ReadonlyArray<string | null>, watch: Watch): Verdict {
  const read = pages.filter((page): page is string => typeof page === "string").map(flatText).filter((page) => page.length > 0);
  if (!read.length) return { state: "unread", missing: [], arrived: [] };
  const has = (phrase: string) => read.some((page) => pageSays(page, phrase));
  // 주소 가운데 하나라도 못 읽었으면, 없는 구절이 그 못 읽은 글에 있었을 수 있다 — 바뀜으로 단정하지 않는다
  const missing = watch.must.filter((phrase) => !has(phrase));
  const arrived = (watch.absent ?? []).filter(has);
  if (missing.length) return { state: read.length < pages.length ? "unread" : "changed", missing, arrived };
  return { state: arrived.length ? "notice" : "ok", missing, arrived };
}

/**
 * 날마다 확인의 줄 판정 한 곳 — 무엇이 빨강(사람이 표를 고쳐야 끝나는 일)이고 무엇이 알림인지를 여기서만 정한다.
 *   changed 구절이 없어짐(그 줄은 운영에서 숨겨진다) · unread 못 읽음 · arrived 기다리던 글이 나왔거나 그 글의 모양이 바뀜 · stale 바탕 글의 판이 바뀜(본문을 다시 읽어 견준다)
 *   notice 알림만 · same 같음.  기다리는 글(waiting) · 바탕 글의 판(recheck)은 줄을 숨기지 않는다 — 그래서 빨강으로라도 알려야 한다(노랑은 아무도 보지 않는다).
 *   early  앞으로 시행될 판에 먼저 나온 기다리던 구절(공포는 됐고 시행 전이라 지금 글에는 없다) — 기다리는 글이면 그날 '나옴'이다(시행일 전에 표를 고칠 수 있게 · 규칙 시험 20)
 */
export type DailyKind = "same" | "changed" | "unread" | "arrived" | "stale" | "notice";
export function dailyKind(item: { waiting?: boolean; recheck?: boolean }, result: Verdict, early: readonly string[] = []): DailyKind {
  if (result.state === "unread") return "unread";
  if (item.recheck) return result.state === "changed" ? "stale" : "same";
  if (item.waiting) return result.state === "changed" || result.arrived.length > 0 || early.length > 0 ? "arrived" : "same";
  if (result.state === "changed") return "changed";
  return result.state === "notice" ? "notice" : "same";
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
/** 법령정보센터 조문 주소에 '그날 시행되는 판'을 붙인다(efYd) — 앞으로 시행될 개정을 미리 읽는 데 쓴다. 다른 주소는 그대로 null */
export function aheadUrl(url: string, day: string): string | null {
  if (!LAW_ARTICLE.test(url) || /[?&]efYd=/.test(url)) return null;
  return `${url}&efYd=${day.replace(/-/g, "")}`;
}
