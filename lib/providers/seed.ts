import hubsRaw from "../../data/providers/sources/findsemusa-hubs.json";
import { checkUrl } from "../agent/run/net-guard";
import { placeLabel, placeOf, placeWithin, type Place } from "./place";
import type { PriceSource, PricedService, RowCount } from "./services";

/*
 * 가격을 공개한 페이지를 코드가 직접 읽는다 — 서비스 표(data/providers/services.json)의 sources 줄마다 읽는 법(reader)이 하나.
 * 2026-12-09 손님 대화 점검 2차: 웹 검색 한 번에 업체 하나 · 모음 페이지 · 다른 구 업체만 나왔다. 가격을 공개한 곳을 AI 가 고르지 않고 코드가 줄로 만든다.
 *   읽기     https · 표에 적힌 주소만(손님 말로 주소를 만들지 않는다) · robots.txt 가 막으면 열지 않는다 · 6초 · 1.5MB · 한 번 찾을 때 페이지 SEED_PAGES_MAX 장까지 · 6시간 기억
 *   줄       이름 · 가격 글(페이지 그대로) · 단위 · 지역 글 · 그 업체의 상세 페이지 주소. 읽은 페이지(모음 · 목록) 주소는 줄이 되지 못한다
 *   지역     줄의 지역 글을 코드가 행정구역으로 맞춘다(lib/providers/place.ts) — 목표 시군구 안의 줄만, 없으면 시도 전체로 넓히고 제목에 '대구 전체'라고 쓴다
 *   못 읽음   표에 읽는 곳이 없는 서비스 · 읽은 곳이 모두 막힘 · 줄 없음은 rows [] — 부르는 쪽(find_priced_providers)이 웹 검색 길로 간다
 * 규칙 시험: scripts/rule-price-seed-sources.test.ts
 */
export const SEED_PAGES_MAX = 3;
export const SEED_LIMITS = { timeoutMs: 6000, maxBytes: 1_500_000, cacheMs: 6 * 60 * 60 * 1000, rows: 5 } as const;
export const SEED_AGENT = "OneulstartPriceReader/1.0 (+https://oneulstart.com)";
export type SeedRow = { name: string; price: string; unit: string; region: string; url: string; place: Place | null; /** 읽은 페이지의 종류(표 sources.label — 카드 제목이 덮는다) */ kind?: string; /** 곳으로 세는 법(표 sources.rows — 기본 plans) */ count?: RowCount; /** 그 페이지가 그 줄에 올린 후기 수(읽는 법이 페이지에서 읽은 것만 — 짓지 않는다 · lib/providers/rank.ts) */ reviews?: number };
export type SeedResult = { rows: SeedRow[]; /** national: 손님 지역에 줄이 없고 전국 어디서나 받는 곳의 줄만 */ scope: "unit" | "sido" | "national" | "none"; label: string; hosts: string[]; read: string[]; skipped: Array<{ url: string; why: string }> };
export type SeedFetch = (url: string, init: RequestInit) => Promise<Response>;

type Hub = { path: string; sido: string; name: string; sigungu?: string; area?: string };
const HUBS = (hubsRaw as { pages: Hub[] }).pages;

/* ───────── 읽는 법 — HTML → 줄(순수 함수) ───────── */
const decode = (text: string) => text.replace(/<!-- -->/g, "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const absolute = (href: string, base: string) => { try { const url = new URL(decode(href), base); return url.protocol === "https:" ? url.href : ""; } catch { return ""; } };
const won = (text: string) => /^\d{1,3}(,\d{3})+원$|^\d+원$/.test(text);

/** 찾아줘세무사 지역 허브 — 세무사 카드(이름 · 사무소 · 동 · 기장료(월) · 후기 수 · 상세 주소). 후기 수는 카드의 '후기 N건' 칸 그대로(없으면 비움 · 2026-12-10 믿을 수 있는 픽) */
export function readFindsemusaHub(html: string, pageUrl: string, hint: Place | null): SeedRow[] {
  const out: SeedRow[] = [];
  for (const match of html.matchAll(/<li class="pc-card">([\s\S]*?)<\/li>/g)) {
    const card = match[1];
    const href = card.match(/class="pc-card__who"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*class="pc-card__who"/);
    const who = decode(card.match(/<strong>([^<]+)<\/strong>/)?.[1] ?? ""), office = decode(card.match(/<em>([^<]*)<\/em>/)?.[1] ?? "");
    const dong = decode(card.match(/class="pc-card__dong">([^<]*)</)?.[1] ?? ""), fee = decode(card.match(/class="fee">([^<]*)</)?.[1] ?? "");
    const url = absolute(href?.[1] ?? href?.[2] ?? "", pageUrl);
    const reviews = card.match(/<dt>\s*후기\s*<\/dt>\s*<dd>\s*([\d,]+)\s*<small>\s*건\s*<\/small>/)?.[1];
    if (!who || !won(fee) || !url) continue;
    out.push({ name: office && office !== who ? `${office}(${who})` : who, price: `월 ${fee}`, unit: "월 기장료", region: dong, url, place: placeOf(dong, hint), ...(reviews ? { reviews: Number(reviews.replace(/,/g, "")) } : {}) });
  }
  return out;
}

/** 코워크시티 비상주 지점 목록 — 카드(이름 · 주소 · 1년 값) + 지점 상세 주소는 페이지의 ItemList(JSON-LD).
 * 월 값은 페이지가 직접 적은 것만 덧붙인다(2026-12-09 점검 4차 11: '월 얼마'를 물었는데 1년 값만) — 제목의 '월 ○원부터'(연 결제를 달로 나눈 값, 페이지 글 그대로)가
 * 그 카드의 1년 값 ÷ 12 와 같을 때 '월 ○원꼴', 페이지 요금 표(officePrices)의 개인 1년 값이 그 카드 값과 같을 때 개인 월 결제 값. 다른 값의 지점에는 붙이지 않는다 */
export function readCoworkcityOffices(html: string, pageUrl: string): SeedRow[] {
  const urls = new Map<string, string>();
  for (const block of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(block[1]) as { "@graph"?: unknown[] } & Record<string, unknown>;
      for (const node of [data, ...(Array.isArray(data["@graph"]) ? data["@graph"] : [])] as Array<Record<string, unknown>>) {
        if (node?.["@type"] !== "ItemList" || !Array.isArray(node.itemListElement)) continue;
        for (const item of node.itemListElement as Array<{ name?: unknown; url?: unknown }>) if (typeof item.name === "string" && typeof item.url === "string") urls.set(decode(item.name), absolute(item.url, pageUrl));
      }
    } catch { /* 읽지 못한 자료 블록은 건너뛴다 */ }
  }
  const plain = html.replace(/\\"/g, "\"");
  const fromTitle = Number(decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").match(/월\s*([\d,]+)원부터/)?.[1].replace(/,/g, "") ?? NaN);
  const plan = (name: string) => Number(plain.match(new RegExp(`"name":"${name}"[^}]*?"price":(\\d+)`))?.[1] ?? NaN);
  const yearly = plan("개인/년"), monthly = plan("개인/월");
  const out: SeedRow[] = [];
  const clean = html.replace(/<!-- -->/g, "");
  for (const match of clean.matchAll(/<h3[^>]*>([^<]+)<\/h3>\s*<p[^>]*>([^<]+)<\/p>([\s\S]{0,1200}?)<span[^>]*>([\d,]+)원<\/span>/g)) {
    const name = decode(match[1]), address = decode(match[2]), price = `${match[4]}원`, url = urls.get(name) ?? "";
    if (!name || !url || !won(price)) continue;
    const value = Number(match[4].replace(/,/g, ""));
    const perMonth = Number.isFinite(fromTitle) && fromTitle * 12 === value ? `(월 ${fromTitle.toLocaleString("en-US")}원꼴)` : "";
    const monthPlan = Number.isFinite(yearly) && Number.isFinite(monthly) && yearly === value ? ` · 월 결제 ${monthly.toLocaleString("en-US")}원` : "";
    out.push({ name: `코워크시티 ${name}`, price: `1년 ${price}${perMonth}${monthPlan}`, unit: "1년 이용료", region: address, url, place: placeOf(address) });
  }
  return out;
}

/** 작심스페이스 전국 지점 — 줄마다 이름 · 주소 · '12개월 ○원' · 페이지가 적은 '월 ○원/월'(있을 때만) · 지점 상세 주소 */
export function readZaksimspaceLocations(html: string, pageUrl: string): SeedRow[] {
  const out: SeedRow[] = [];
  const clean = html.replace(/<!-- -->/g, "");
  for (const match of clean.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const item = match[1];
    const name = decode(item.match(/<p class="text-\[15px\][^"]*">([^<]+)/)?.[1] ?? "");
    const address = decode(item.match(/<p class="text-\[12px\][^"]*line-clamp-1">([^<]+)<\/p>/)?.[1] ?? "");
    const total = item.match(/(\d+)개월\s*([\d,]+원)/);
    const month = item.match(/>월\s*([\d,]+원)<span[^>]*>\/월</)?.[1];
    const href = item.match(/href="(\/locations\/[^"]+)"/)?.[1] ?? "";
    const url = href ? absolute(href, pageUrl) : "";
    if (!name || !address || !total || !url || total[1] !== "12") continue;
    out.push({ name: `작심스페이스 ${name}`, price: `1년 ${total[2]}${month ? `(월 ${month}꼴)` : ""}`, unit: "1년 이용료", region: address, url, place: placeOf(address) });
  }
  return out;
}

/* 아래 읽는 법은 한 페이지가 곧 가격 페이지(줄 주소 = 읽은 페이지 — 표 줄 self) · 전국 어디서나 받는 곳(area 전국)이다 */
const commaWon = (value: number) => `${value.toLocaleString("en-US")}원`;
const strip = (text: string) => decode(text.replace(/<[^>]+>/g, " "));

/** JSON-LD Offer(Product.offers · OfferCatalog) — 표 줄의 pick(상품 이름)만. 가격 · 단위 · 부가세 포함 여부는 자료 그대로 */
export function readJsonLdOffers(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const picked = new Map<string, SeedRow>();
  const unitWord: Record<string, string> = { "1회": "건당", 연: "1년", 월: "월" };
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const item = node as Record<string, unknown>;
    if (item["@type"] === "Offer" && typeof item.name === "string" && (source.pick ?? []).includes(item.name) && typeof item.price === "number" && item.priceCurrency === "KRW") {
      const spec = (item.priceSpecification ?? {}) as { unitText?: unknown; valueAddedTaxIncluded?: unknown };
      const unit = typeof spec.unitText === "string" ? unitWord[spec.unitText] ?? "" : "";
      const vat = spec.valueAddedTaxIncluded === false ? "(부가세 별도)" : spec.valueAddedTaxIncluded === true ? "(부가세 포함)" : "";
      if (!picked.has(item.name)) picked.set(item.name, { name: `${source.name} ${item.name}`, price: `${unit ? `${unit} ` : ""}${commaWon(item.price)}${vat}`, unit: source.unit, region: "", url: pageUrl, place: null });
    }
    for (const value of Object.values(item)) if (value && typeof value === "object") visit(value);
  };
  for (const block of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) { try { visit(JSON.parse(block[1])); } catch { /* 읽지 못한 자료 블록은 건너뛴다 */ } }
  return [...picked.values()];
}

/** 헬프미 법인등기 비용 페이지 — 제목의 회사 종류 · '수수료' 묶음 값(부가세 포함) · '공과금' 묶음 값 */
export function readHelpmeCorp(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").split(" - ")[0].replace(/\s*등기 비용/, "").trim();
  const group = (label: string) => html.match(new RegExp(`>${label}</span><span class="_groupPrice[^"]*"><strong>([\\d,]+)</strong>원`))?.[1];
  const fee = group("수수료"), dues = group("공과금");
  if (!title || !fee) return [];
  return [{ name: `${source.name} ${title}`, price: `수수료 ${fee}원${dues ? `(공과금 ${dues}원 별도)` : ""}`, unit: source.unit, region: "", url: pageUrl, place: null }];
}

/** 상표맨 비용 안내 — 요금 카드(이름 · 합계 · 신청 주소). 합계는 페이지 말대로 관납료 · 부가세를 더한 값 */
export function readMarkupPlans(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const out: SeedRow[] = [];
  for (const match of html.matchAll(/<div class="mk-card mk-plan[^"]*">([\s\S]*?)<\/a>/g)) {
    const card = match[1];
    const name = strip(card.match(/<p class="mk-plan-k">([\s\S]*?)<\/p>/)?.[1] ?? "");
    const sum = card.match(/mk-plan-sum"><dt>합계<\/dt><dd>([\d,]+원)<\/dd>/)?.[1] ?? "";
    const href = absolute(card.match(/href="([^"]+)"/)?.[1] ?? "", pageUrl);
    if (!name || !won(sum)) continue;
    out.push({ name: `${source.name} ${name}`, price: `합계 ${sum}(관납료 포함)`, unit: source.unit, region: "", url: href || pageUrl, place: null });
  }
  return out;
}

/** 헬프미 상표 이용요금 — 상표출원 표의 총 비용(관납료+수수료) */
export function readHelpmeTrademark(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const section = html.match(/<section id="application">([\s\S]*?)<\/section>/)?.[1] ?? "";
  const total = section.match(/총 비용[\s\S]{0,120}?<span>([\d,]+)<\/span>원/)?.[1];
  const head = strip(section.match(/<h2>([\s\S]*?)<\/h2>/)?.[1] ?? "");
  if (!total || !head) return [];
  return [{ name: `${source.name} ${head}`, price: `합계 ${total}원(관납료 포함)`, unit: source.unit, region: "", url: pageUrl, place: null }];
}

/** 시세 안내 표(포스커넥트 기기 페이지) — 첫 표의 열 이름(종류) × 값 줄(기기값 · 구매가 · 초기 비용 — 원이 든 칸만). 업체 가격이 아니라 안내 시세라 이름에 그렇게 적는다 */
export function readPriceGuideTable(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const table = html.match(/<table[\s\S]*?<\/table>/)?.[0] ?? "";
  const heads = [...(table.match(/<thead>([\s\S]*?)<\/thead>/)?.[1] ?? "").matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((cell) => strip(cell[1])).slice(1);
  const out: SeedRow[] = [];
  for (const row of table.matchAll(/<tr>\s*<th[^>]*>([\s\S]*?)<\/th>([\s\S]*?)<\/tr>/g)) {
    const label = strip(row[1]);
    if (!(source.rowsOf ?? []).includes(label)) continue;
    [...row[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => strip(cell[1])).forEach((value, index) => {
      if (heads[index] && /\d/.test(value) && /원/.test(value)) out.push({ name: `${source.name} · ${source.label ?? ""} ${heads[index]}`.replace(/\s+/g, " ").trim(), price: `${label} ${value}`, unit: source.unit, region: "", url: pageUrl, place: null });
    });
  }
  return out;
}

/** 마크인포 비용안내 — 출원 서비스 표의 줄마다 서비스 이름 · 문자상표 총액(복합상표가 다르면 그 값도). 줄 그어진 옛 값은 읽지 않는다 · 표 머리 글대로 1상표 1분류 · 관납료 · 부가세 포함(2026-12-10 점검 7차 BB) */
export function readMarkinfoCost(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const at = html.indexOf('id="cost-application-service"');
  if (at < 0) return [];
  const out: SeedRow[] = [];
  for (const row of html.slice(at).split('class="m-cost-row').slice(1)) {
    const name = strip((row.match(/<p class="font-weight-bold text-body-1[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "").replace(/<span class="d-md-none[^"]*"[^>]*>[^<]*<\/span>/g, ""));
    const totals = row.split('class="m-cost-application__fee"').slice(1).map((fee) => ({
      kind: strip(fee.match(/<p class="d-md-none[^"]*"[^>]*>([^<]*)<\/p>/)?.[1] ?? ""),
      total: fee.match(/<p class="text-body-1 font-weight-bold[^"]*"[^>]*>\s*총 ([\d,]+원)<\/p>/)?.[1] ?? "",
    })).filter((fee) => fee.kind && won(fee.total));
    if (!name || !totals.length) continue;
    const [first, second] = totals;
    const more = second && second.total !== first.total ? ` · ${second.kind} 총 ${second.total}` : "";
    out.push({ name: `${source.name} ${name}`, price: `${first.kind} 총 ${first.total}${more}(관납료 · 부가세 포함)`, unit: source.unit, region: "", url: pageUrl, place: null });
  }
  return out;
}

/** 크몽 비용 안내 글(kmong.com/prices/…) — '지난 거래데이터에 따르면' 문단의 최저 · 평균 · 최고 값을 무엇인지 붙여 한 줄로. 업체 값이 아니라 거래 기준 시세(표 rows guide) · 둘 넘게 못 읽으면 줄 없음 */
export function readKmongPriceGuide(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const text = strip(html.match(/<p>[^<]*지난 거래데이터[^<]*<\/p>/)?.[0] ?? "");
  const parts = ["최저", "평균", "최고"].flatMap((word) => {
    const found = text.match(new RegExp(`${word}[^.]*?(\\d+(?:\\.\\d+)?만 원)\\s*(수준|정도|이상)?`));
    return found ? [`${word} ${found[1]}${found[2] ? ` ${found[2]}` : ""}`] : [];
  });
  if (parts.length < 2) return [];
  return [{ name: source.name, price: parts.join(" · "), unit: source.unit, region: "", url: pageUrl, place: null }];
}

/*
 * 2026-12-10 점검 16차 15 · 18 · 19 — '가격을 올려 둔 곳은 없었어요'만 받은 서비스에 가격을 직접 올린 공개 페이지를 더했다(모두 robots.txt 가 우리 읽기를 막지 않는 곳 · 2026-12-10 GET 확인).
 * 읽는 법마다 그 페이지가 적은 값 · 부가세 표시만 줄에 싣는다(짓지 않는다).
 */
/** 네버디자이닝 가격 안내 — 로고 디자인 칸(전문 로고 · 고급 로고)의 카드마다 이름 · '(vat포함)' 표시 · 값 · 구성 첫 두 줄(시안 · 수정 횟수) · 상세 주소. 브랜딩 · 캐릭터('~' 값)는 읽지 않는다 */
export function readNeverdesigningPricing(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const at = html.indexOf('id="logo"');
  if (at < 0) return [];
  const out: SeedRow[] = [];
  for (const group of html.slice(at).split('<div class="pricing-group" id="').slice(1)) {
    if (!/^logo-(pro|premium)"/.test(group)) continue;
    for (const card of group.split('<div class="pricing-card"').slice(1)) {
      const name = strip(card.match(/<h3 class="pricing-card__name">([\s\S]*?)<\/h3>/)?.[1] ?? "");
      const price = strip(card.match(/<div class="pricing-card__price">[\s\S]*?<strong>([\s\S]*?)<\/strong>/)?.[1] ?? "");
      const vat = strip(card.match(/<span class="pricing-card__vat">([\s\S]*?)<\/span>/)?.[1] ?? "").replace(/\s+/g, "").toLowerCase();
      const items = [...card.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((item) => strip(item[1]!).replace(/^-\s*/, "").replace(/\s*\([^)]*\)/, "")).filter((item) => /시안|수정/.test(item)).slice(0, 2);
      const href = absolute(card.match(/href="([^"]+)"/)?.[1] ?? "", pageUrl);
      if (!name || !won(price)) continue;
      const basis = vat.includes("vat포함") ? "부가세 포함" : vat.includes("vat별도") ? "부가세 별도" : "";
      const notes = [basis, items.join(" · ")].filter(Boolean).join(", ");
      out.push({ name: `${source.name} ${name}`, price: `${price}${notes ? `(${notes})` : ""}`, unit: source.unit, region: "", url: href || pageUrl, place: null });
    }
  }
  return out;
}

/** 플로우웍스 로고 단가표 글 — '로고 디자인 단가표' 칸의 첫 표(등급 · 구성 · 단가). 범위 값('~' — 시안 추가)은 읽지 않는다 · 표 앞 문단이 'VAT 별도'라 적었으면 그 표시 */
export function readFlowworksLogoTable(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const at = html.indexOf("로고 디자인 단가표");
  if (at < 0) return [];
  const section = html.slice(at, html.indexOf("</table>", at) + 8);
  const lead = strip(section.match(/<p>([\s\S]*?)<\/p>/)?.[1] ?? "").replace(/\s+/g, "").toLowerCase();
  const basis = lead.includes("vat별도") || lead.includes("부가세별도") ? "부가세 별도" : lead.includes("vat포함") || lead.includes("부가세포함") ? "부가세 포함" : "";
  const out: SeedRow[] = [];
  for (const row of (section.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const [grade, what, price] = [...row[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) => strip(cell[1]!));
    if (!grade || !price || /[~∼〜]/.test(price) || !/\d\s*원$/.test(price)) continue;
    const kind = (what ?? "").split(/\s+—\s+/)[0]?.trim();
    out.push({ name: `${source.name} ${grade}${kind ? `(${kind})` : ""}`, price: `${price}${basis ? `(${basis})` : ""}`, unit: source.unit, region: "", url: pageUrl, place: null });
  }
  return out;
}

/** 행정사 사무소 업무 페이지의 수임료 칸 — '행정사 수임료' 묶음의 선택지(기본 · …) 값과 그 아래 부가세 말. 제목(업무 | 사무소 이름)에서 업무 · 사무소 이름 */
export function readAdminOfficeFee(html: string, pageUrl: string, source: PriceSource): SeedRow[] {
  const [work, office] = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").split("|").map((part) => part.trim());
  const box = html.match(/<article[^>]*>(?:(?!<\/article>)[\s\S])*?행정사 수임료[\s\S]*?<\/article>/)?.[0] ?? "";
  const said = strip(box.match(/<small[^>]*>([\s\S]*?)<\/small>/)?.[1] ?? "").replace(/\s+/g, "");
  const basis = /(VAT|부가가치세|부가세)[^별포]*별도/i.test(said) ? "부가세 별도" : /(VAT|부가가치세|부가세)[^별포]*포함/i.test(said) ? "부가세 포함" : "";
  const out: SeedRow[] = [];
  for (const option of box.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
    const label = strip(option[1]!.match(/class="option-label"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? "");
    const value = strip(option[1]!.match(/<strong[^>]*>([\s\S]*?)<\/strong>/)?.[1] ?? "");
    if (!/^[\d,]+원(부터)?$/.test(value)) continue;
    out.push({ name: [office || source.name, work].filter(Boolean).join(" "), price: `${label ? `${label} ` : ""}${value}${basis ? `(${basis})` : ""}`, unit: source.unit, region: "", url: pageUrl, place: null });
  }
  return out;
}

const READERS: Record<string, (html: string, pageUrl: string, hint: Place | null, source: PriceSource) => SeedRow[]> = {
  "findsemusa-hub": (html, url, hint) => readFindsemusaHub(html, url, hint),
  "coworkcity-offices": (html, url) => readCoworkcityOffices(html, url),
  "zaksimspace-locations": (html, url) => readZaksimspaceLocations(html, url),
  "jsonld-offers": (html, url, _hint, source) => readJsonLdOffers(html, url, source),
  "helpme-corp": (html, url, _hint, source) => readHelpmeCorp(html, url, source),
  "markup-plans": (html, url, _hint, source) => readMarkupPlans(html, url, source),
  "helpme-trademark": (html, url, _hint, source) => readHelpmeTrademark(html, url, source),
  "price-guide-table": (html, url, _hint, source) => readPriceGuideTable(html, url, source),
  "markinfo-cost": (html, url, _hint, source) => readMarkinfoCost(html, url, source),
  "kmong-price-guide": (html, url, _hint, source) => readKmongPriceGuide(html, url, source),
  "neverdesigning-pricing": (html, url, _hint, source) => readNeverdesigningPricing(html, url, source),
  "flowworks-logo-table": (html, url, _hint, source) => readFlowworksLogoTable(html, url, source),
  "admin-office-fee": (html, url, _hint, source) => readAdminOfficeFee(html, url, source),
};
export const SEED_READERS: readonly string[] = Object.keys(READERS);

/* ───────── 어느 페이지를 읽을지 — 지역 → 주소(표에서만) ───────── */
/** 지역 허브 고르기 — 목표 시군구의 허브(동네 허브보다 시군구 허브 먼저), 없으면 시도 허브. 둘 다 있으면 둘 다(넓힐 때 쓴다) */
export function hubPages(target: Place | null): Array<{ page: string; place: Place }> {
  if (!target) return [];
  const exact = target.unit ? HUBS.filter((hub) => hub.sido === target.sido && hub.sigungu && !hub.area && (hub.sigungu === target.unit || target.unit!.startsWith(`${hub.sigungu} `) || hub.sigungu.startsWith(`${target.unit} `))) : [];
  const area = target.unit && !exact.length ? HUBS.filter((hub) => hub.sido === target.sido && hub.sigungu === target.unit && hub.area) : [];
  const city = HUBS.filter((hub) => hub.sido === target.sido && !hub.sigungu && !hub.area);
  const pick = [...exact.slice(0, 1), ...area.slice(0, 1), ...city.slice(0, 1)];
  return pick.map((hub) => ({ page: hub.path, place: hub.sigungu ? { sido: hub.sido, unit: hub.sigungu } : { sido: hub.sido } }));
}
export function sourcePages(source: PriceSource, target: Place | null): Array<{ url: string; hint: Place | null }> {
  if (!source.url.includes("{page}")) return [{ url: source.url, hint: null }];
  if (source.pages === "findsemusa-hubs") return hubPages(target).map((hub) => ({ url: source.url.replace("{page}", hub.page), hint: hub.place }));
  return [];
}

/* ───────── robots.txt ───────── */
/** robots.txt 가 이 경로를 막는가 — 우리 이름(OneulstartPriceReader) 무리가 있으면 그것, 없으면 * 무리. 가장 긴 규칙이 이긴다(같으면 Allow) */
export function robotsAllows(robots: string, path: string, agent = "OneulstartPriceReader"): boolean {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; pattern: string }> }> = [];
  let current: (typeof groups)[number] | null = null, lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase(), value = line.slice(colon + 1).trim();
    if (key === "user-agent") { if (!current || !lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current); } current.agents.push(value.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (!current || (key !== "allow" && key !== "disallow")) continue;
    if (key === "disallow" && !value) continue;
    current.rules.push({ allow: key === "allow", pattern: value });
  }
  const mine = groups.filter((group) => group.agents.some((name) => name !== "*" && agent.toLowerCase().includes(name)));
  const chosen = mine.length ? mine : groups.filter((group) => group.agents.includes("*"));
  let best: { allow: boolean; length: number } | null = null;
  for (const rule of chosen.flatMap((group) => group.rules)) {
    const anchored = rule.pattern.endsWith("$");
    const source = rule.pattern.replace(/\$$/, "").split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    if (!new RegExp(`^${source}${anchored ? "$" : ""}`).test(path)) continue;
    const length = rule.pattern.length;
    if (!best || length > best.length || (length === best.length && rule.allow)) best = { allow: rule.allow, length };
  }
  return best ? best.allow : true;
}

/* ───────── 읽어 오기 — 표의 주소만 · 기억 ───────── */
type Memo = { at: number; text: string | null };
const memo = new Map<string, Memo>();
async function readText(url: string, fetcher: SeedFetch, now: number, maxBytes: number): Promise<string | null> {
  const hit = memo.get(url);
  if (hit && now - hit.at < SEED_LIMITS.cacheMs) return hit.text;
  let text: string | null = null;
  try {
    const res = await fetcher(url, { method: "GET", redirect: "follow", credentials: "omit", headers: { "user-agent": SEED_AGENT, accept: "text/html,text/plain" }, signal: AbortSignal.timeout(SEED_LIMITS.timeoutMs) });
    // 넘겨준 곳이 다른 사이트면 읽지 않는다
    if (res.ok && (!res.url || new URL(res.url).hostname === new URL(url).hostname)) {
      const body = await res.text();
      text = body.length > maxBytes ? body.slice(0, maxBytes) : body;
    }
  } catch { text = null; }
  if (memo.size > 200) memo.clear();
  memo.set(url, { at: now, text });
  return text;
}
export const clearSeedMemo = () => memo.clear();

/**
 * 한 서비스 · 한 지역의 줄 — 표의 읽는 곳을 차례로(페이지 SEED_PAGES_MAX 장까지) 읽고, 목표 시군구 안의 줄 → 없으면 시도 전체로 넓힌다.
 * regionWords: 손님이 말한 지역 글 · said: 손님 말(지역 글이 시도뿐이면 말에서 동 · 동네 이름을 더 찾는다)
 */
export async function seedRows(service: PricedService, regionWords: string, said: readonly string[], deps: { fetch: SeedFetch; now?: () => number }): Promise<SeedResult> {
  const target = targetPlace(regionWords, said);
  const empty: SeedResult = { rows: [], scope: "none", label: target ? placeLabel(target) : "", hosts: [], read: [], skipped: [] };
  const anyNational = service.sources.some((source) => source.area === "전국");
  if (!service.sources.length || (service.regional && !target && !anyNational)) return empty;
  const now = deps.now?.() ?? Date.now();
  const all: Array<SeedRow & { from: string; national: boolean }> = [];
  let pages = 0;
  for (const source of service.sources) {
    const read = READERS[source.reader];
    if (!read) continue;
    for (const page of sourcePages(source, target)) {
      if (pages >= SEED_PAGES_MAX) break;
      if (!checkUrl(page.url).ok) { empty.skipped.push({ url: page.url, why: "address" }); continue; }
      const origin = new URL(page.url).origin, path = new URL(page.url).pathname;
      const robots = await readText(`${origin}/robots.txt`, deps.fetch, now, 200_000);
      if (robots !== null && !robotsAllows(robots, path)) { empty.skipped.push({ url: page.url, why: "robots" }); continue; }
      pages += 1;
      const html = await readText(page.url, deps.fetch, now, SEED_LIMITS.maxBytes);
      if (!html) { empty.skipped.push({ url: page.url, why: "unread" }); continue; }
      empty.read.push(page.url);
      // 같은 업체는 한 번(같은 상세 주소 · 같은 이름 + 가격 — 시군구 허브와 시도 허브에 함께 나온다). 가격 페이지 자체가 줄인 곳(self)은 같은 주소에 상품 여럿 — 이름으로 가른다
      for (const row of read(html, page.url, page.hint, source)) {
        if (row.url === page.url && !source.self) continue;
        const same = (seen: SeedRow) => (source.self ? seen.url === row.url && seen.name === row.name : seen.url === row.url) || (seen.name === row.name && seen.price === row.price);
        if (!all.some(same)) all.push({ ...row, ...(source.label ? { kind: source.label } : {}), count: source.rows ?? "plans", from: new URL(page.url).hostname.replace(/^www\./, ""), national: source.area === "전국" });
      }
    }
  }
  const finish = (chosen: typeof all, scope: SeedResult["scope"], label: string): SeedResult => {
    const rows = fairPick(chosen, SEED_LIMITS.rows);
    return { ...empty, rows: rows.map(({ from: _from, national: _national, ...row }) => row), scope: rows.length ? scope : "none", label, hosts: [...new Set(rows.map((row) => row.from))] };
  };
  const national = all.filter((row) => row.national);
  if (!target) return finish(all, "none", "");
  const inUnit = all.filter((row) => !row.national && placeWithin(row.place, target, "unit"));
  const inSido = all.filter((row) => !row.national && placeWithin(row.place, target, "sido"));
  if (target.unit && inUnit.length) return finish(inUnit, "unit", placeOf(regionWords)?.unit ? regionWords.trim() : placeLabel(target));
  if (inSido.length) return finish(inSido, "sido", `${target.sido} 전체`);
  if (national.length) return finish(national, "national", "전국");
  return { ...empty, scope: "none" };
}

/**
 * 카드에 올릴 줄 고르기 — 출처(사이트)마다 가격 낮은 순으로 줄을 세운 뒤 번갈아 하나씩 뽑고, 뽑힌 줄을 가격 순으로 놓는다.
 * 2026-12-09 점검 4차 10 · 12: 한 사이트 줄이 조금 더 싸서 다섯 칸을 모두 차지했다(코워크시티 다섯 줄 · 작심스페이스 0줄). 사이트가 하나면 예전과 같다
 */
export function fairPick<T extends { price: string; from: string; reviews?: number }>(rows: readonly T[], max: number): T[] {
  const byHost = new Map<string, T[]>();
  for (const row of rows) byHost.set(row.from, [...(byHost.get(row.from) ?? []), row]);
  // 값이 같으면 후기 많은 줄 먼저 — 카드의 순서 · 픽(lib/providers/rank.ts)과 같은 기준으로 고른다
  const queues = [...byHost.values()].map((list) => [...list].sort((a, b) => wonValue(a.price) - wonValue(b.price) || (b.reviews ?? -1) - (a.reviews ?? -1)));
  const picked: T[] = [];
  while (picked.length < max && queues.some((queue) => queue.length)) for (const queue of queues) { const next = queue.shift(); if (next && picked.length < max) picked.push(next); }
  return picked.map((row, index) => ({ row, index })).sort((a, b) => wonValue(a.row.price) - wonValue(b.row.price) || a.index - b.index).map((item) => item.row);
}
const wonValue = (price: string) => Number(price.match(/([\d,]+)원/)?.[1].replace(/,/g, "") ?? Number.MAX_SAFE_INTEGER);

/** 손님이 말한 곳 — 지역 글이 시군구까지 있으면 그대로, 시도뿐이면 손님 말(최근부터)에서 동 · 동네 이름을 더 찾는다 */
export function targetPlace(regionWords: string, said: readonly string[]): Place | null {
  const given = regionWords.trim() ? placeOf(regionWords) : null;
  if (given?.unit) return given;
  for (let i = said.length - 1; i >= 0; i--) {
    const found = typeof said[i] === "string" ? placeOf(said[i]) : null;
    if (found?.unit && (!given || found.sido === given.sido)) return found;
  }
  return given;
}
