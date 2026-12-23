import raw from "../../data/providers/services.json";
import type { ApplyKind } from "../apply/fields";
import { rowVat, type VatBasis } from "./rank";

/*
 * 가격을 공개한 업체 찾기의 서비스 표 — 정본은 data/providers/services.json 한 곳(지침에 글로 넣지 않는다 — '지침 = 자료 표').
 * 2026-12-09 사장님: 세무사 · 비상주/소호 사무실 · 법무사 · 변리사 · 간판 · 카드 단말기 · 정책자금 · 통신판매업 신고 대행은 모두 같은 모양 —
 *   "창업자의 지역 + 필요한 서비스 → 가격을 공개한 근처 업체 찾기 → 비교 → 신청". 새 서비스는 표에 줄 하나(코드 없음). 표에 없는 서비스는 맨 끝 'other' 줄이 같은 길로 받는다.
 *   names     창업자가 쓰는 말(같은 뜻 말) — 가장 길게 맞는 줄이 이긴다(같으면 표 순서)
 *   queries   찾는 말 틀 — {region} = 창업자가 말한 지역, {service} = 창업자가 쓴 서비스 말(other 줄). regional 이면 적어도 하나에 {region}
 *   unit      가격으로 보는 단위(월 기장료 · 월 이용료 · 건당 수수료 · 기기 값 …) — 비교 카드 한 줄에 그대로
 *   cautions  늘 덧붙이는 주의 줄(부가세 별도 여부 · 약정 …)
 *   vatCautions 주의 줄 가운데 '부가세가 따로인지'를 묻는 줄(cautions 의 글 그대로) — 보이는 줄이 모두 부가세 기준을 스스로 말하면 싣지 않는다(cautionsFor · 2026-12-11 점검 25차 13)
 *   next      카드 다음 길 — tax · office = 이미 있는 신청 카드(lib/apply) · provider_page = 카드의 업체 줄을 누르면 그 업체 페이지
 *   sources   가격을 공개한 페이지를 코드가 직접 읽는 곳(빈 줄 = 아직 못 찾음 — 웹 검색으로만 찾는다 · lib/providers/seed.ts)
 *   순서 · 픽 모든 서비스가 같은 한 문(lib/providers/rank.ts — 저렴한 순 · 값이 같으면 후기 많은 순 · 믿을 수 있는 픽). 2026-12-10 사장님 결정으로 '고른 순서가 아니에요'(noRank) 칸은 없앴다
 * 규칙 시험: scripts/rule-priced-providers.test.ts
 */
export type ServiceNext = ApplyKind | "provider_page";
/** 가격을 공개한 페이지를 코드가 직접 읽는 곳(lib/providers/seed.ts) — url 의 {page} 는 pages 표에서 지역으로 고른다. unit: 그 페이지 가격의 단위 */
export type PriceSource = { id: string; name: string; reader: string; url: string; pages?: string; unit: string;
  /** 전국 어디서나 맡기는 곳(온라인 대행 · 기기) — 줄에 지역이 없고 어느 지역에서 찾아도 줄이 된다 */ area?: "전국";
  /** 읽는 페이지가 곧 가격 페이지 — 줄 주소가 그 페이지여도 된다(목록 페이지가 아니다) */ self?: boolean;
  /** JSON-LD 읽는 법이 고르는 상품 이름 */ pick?: string[];
  /** 시세 표 읽는 법 — 값 줄 이름(기기값 · 구매가 …) · 줄 이름 앞에 붙는 종류 말. label 은 이 페이지 줄의 종류(표의 kinds 이름 — 카드 제목이 덮는다) */ rowsOf?: string[]; label?: string;
  /** 이 페이지 줄을 '곳'으로 세는 법 — places: 줄마다 다른 업체 · 지점(찾아줘세무사 · 사무실 지점) / plans: 한 업체의 요금제(사이트 하나 = 한 곳, 기본) / guide: 한 사이트가 안내하는 시세 */
  rows?: RowCount;
  /** 그 페이지가 스스로 적은 부가세 기준(포함 · 별도) — 줄 가격 글에 표시가 없을 때 이 출처 줄의 기준. vatSaid 는 그 페이지의 말 그대로(2026-12-10 점검 11차 14 · scripts/rule-pick-always-guides.test.ts) */
  vat?: "included" | "excluded"; vatSaid?: string };
export type RowCount = "places" | "plans" | "guide";
/**
 * 서비스 안의 종류(비상주 사무실 · 1인 소호 자리 / 카드 단말기 · 키오스크 · 포스) — 손님이 한 종류를 말하면 그 종류 페이지(sources.label)의 줄만, 카드 제목은 줄의 종류를 모두 덮는다.
 * queries: 그 종류만 물었을 때 웹에서 찾는 말(없으면 서비스의 queries). 2026-12-10 점검 6차 11 · 12 · 16 — 규칙 시험: scripts/rule-price-count-kind.test.ts
 */
export type ServiceKind = { label: string; /** 이 종류에만 맞는 주의 줄 — 서비스의 cautions(모든 종류에 맞는 줄) 뒤에 붙는다. 손님이 다른 종류를 물었으면 싣지 않는다(2026-12-11 점검 22차 11 · scripts/rule-price-zero-kind-cautions.test.ts) */ cautions?: string[]; /** 길잡이 문장의 '… 값' 말(주식회사 설립 값 · 등기만 맡기는 값 — 없으면 '{label} 값' · 13차 13) */ value?: string; names: string[]; queries?: string[]; /** 이 종류에 가격 페이지가 없을 때 못 찾은 답의 끝줄(한 문장) — 무엇이 공개돼 있는지 · 이어서 할 일(2026-12-10 점검 7차 11 · scripts/rule-price-zero-clean.test.ts) */ zero?: ZeroNext;
  /** 값이 같은 줄을 고르는 법 한 줄(없으면 서비스의 tieClose) · visited: 손님이 직접 다니는 종류('다니기' 말은 이런 종류에만) — 2026-12-10 점검 12차 B · scripts/rule-pick-always-guides.test.ts 6 */ tieClose?: string; visited?: boolean;
  /** 손님이 종류를 말하지 않았을 때 픽 · 가장 저렴한 문장이 견주는 종류(서비스에 하나까지) · marks: 줄 이름 · 가격 글에서 이 종류를 알아보는 말(names 에 더한다) — 12차 D · 같은 시험 7 */ default?: boolean; marks?: string[];
  /** 이 종류를 물었을 때 신청서(lib/apply/fields.ts)에 미리 채우는 칸 값(칸 id → 고르는 값) — 13차 10 · 12: 비상주를 비교한 차례의 사무실 신청서 종류 칸. 규칙 시험: scripts/rule-apply-prefill-known.test.ts */ apply?: Record<string, string>;
  /**
   * 종류 이름 가운데 그 말 하나만으로는 이 서비스라 볼 수 없는 말과 까닭(묶음마다) — 서비스 이름(names)에 넣지 않는다(2026-12-20 · scripts/rule-priced-providers.test.ts 4 · 4-2).
   * with: 그 말 바로 뒤(토씨만 사이)에 서면 이 서비스를 가리키는 말('주소지 대여' · '사업자등록 주소 가격') — 없으면 그 말로는 서비스를 고르지 않는다(종류 표시로만 쓴다).
   *   문장 어딘가에 있기만 해서는 안 되고('주소지 변경 렌탈 정수기'), with 말 뒤는 찾는 말(표 pointedThen) · 글 끝이어야 한다('임대인' · '임대료' · '얼마나' · '가격 변동'은 아니다).
   *   except: with 말로 시작하는 다른 낱말('임대차')
   */
  notAlone?: Array<{ names: string[]; why: string; with?: string[]; except?: string[] }> };
/** 가격을 공개한 곳을 하나도 못 찾았을 때 덧붙이는 확인된 다음 길 한 줄 — 사람이 공식 페이지를 읽고 적은 것만(출처 · 확인 날짜). 없으면 이 칸이 없다 */
export type NoneNext = { say: string; sources: Array<{ name: string; url: string }>; checked: string };
/**
 * 가격을 공개한 곳을 하나도 못 찾았을 때 이 앱이 이어서 해 줄 수 있는 일 한 줄(밖의 사실이 아니라 우리가 하는 일 — 견적 문의 글 쓰기 · 신청서 · 그림 그리기).
 * needs: 그 일이 이 차례에 있어야 쓰는 줄(apply = 신청 카드 · image = 그림 만들기 도구) — 없으면 else 줄. 없던 차례에 없는 기능을 말하지 않는다
 * 모든 서비스 줄에 none(확인된 밖의 길) 이나 zero 가 있다 — 못 찾은 답이 막다른 곳으로 끝나지 않게(2026-12-09 점검 5차 15 · 19). 규칙 시험: scripts/rule-price-zero-next.test.ts
 */
export type ZeroNext = { say: string; needs?: "apply" | "image"; else?: string; /** 이 끝줄이 값을 보여 주겠다고 하는 다른 종류(kinds[].label) — 그 종류 페이지를 지금 읽을 수 없으면(지역 모름) 끝줄은 지역 한 줄로 바뀐다(2026-12-20 · lib/providers/tools.ts zeroNextLine) */ offers?: string;
  /** else 줄 뒤에 붙는 문의 글 쓰기 제안(써 드릴게요 + 넣을 것) — else 줄이 옆 종류를 보여 줄지 묻기만 해서 손님이 지금 할 수 있는 일이 없을 때(2026-12-11 점검 22차 11 · scripts/rule-price-zero-kind-cautions.test.ts) */ ask?: string;
  /** say 의 {what} 자리 — 손님이 종류를 둘 이상 물었으면 그 종류 이름들(표 순서 · '카드 단말기와 키오스크'), 아니면 이 낱말(2026-12-11 점검 20차 16 · scripts/rule-price-kind-order.test.ts) */ what?: string };
export type PricedService = { id: string; /** 사업장 주소를 고르는 일 — 지역 고르기 카드에 주소지별 혜택(lib/facts/benefits.ts regionBenefit)을 싣는다 */ address?: boolean; label: string; names: string[]; regional: boolean; queries: string[]; unit: string; cautions: string[]; /** 부가세가 따로인지 묻는 주의 줄(cautions 의 글 그대로) */ vatCautions?: string[]; /** 줄이 한 곳이 안내하는 시세라는 주의 줄(cautions 의 글 그대로) — 29차 16 */ guideCautions?: string[]; next: ServiceNext; emoji: string; sources: PriceSource[]; none?: NoneNext; zero?: ZeroNext; kinds?: ServiceKind[];
  /** 값이 같은 줄을 고르는 법 한 줄(종류가 덮을 수 있다) · visited: 손님이 직접 다니는 서비스 — 12차 B */ tieClose?: string; visited?: boolean;
  /**
   * 이 서비스를 뜻하지만 어느 종류인지는 말하지 않는 이름(코워킹 · 렌탈 오피스 — 여러 종류를 함께 파는 곳)과 까닭 — 종류의 notAlone 과 같은 꼴(with 말이 바로 뒤에 설 때만 서비스를 고른다).
   * 종류 표시 말이 아니라서 줄을 종류로 거르지 않는다(lib/providers/tools.ts kindRows — 이 말이 든 업체 이름은 어느 종류 줄도 될 수 있다 · 2026-12-20 PR #961 3차 깨 보기 셋째)
   */
  notAlone?: Array<{ names: string[]; why: string; with?: string[]; except?: string[] }>;
  /**
   * 같은 페이지 · 같은 카드에 함께 오르는 상품 종류(법인 설립의 주식회사 · 유한회사 · 등기만 · 설립 + 주소). kinds 와 달리 읽는 곳을 나누지 않고 카드에서 줄을 거르지 않는다 —
   * 픽 · 가장 저렴한 문장만 한 상품(물은 상품 · 없으면 default) 줄끼리 견주고 그 상품을 말한다(2026-12-10 점검 12차 D · scripts/rule-pick-always-guides.test.ts 7)
   */
  products?: ServiceKind[] };

export const PRICED_SERVICES: readonly PricedService[] = (raw as { services: PricedService[] }).services;
export const FALLBACK_SERVICE_ID = "other";
/** 한 번 부를 때 찾는 말 상한 — 서버 웹 검색의 걸음당 상한(TALK_WEB_SEARCH_MAX_USES)과 같게 둔다(시험이 맞춰 본다). 손님 하루 검색 수 상한은 그대로 센다 */
export const PROVIDER_QUERIES_MAX = 3;
const SERVICE_WORDS_MAX = 20;

const squash = (value: string) => value.toLowerCase().replace(/[\s.,!?~·"'“”‘’()/-]/g, "");
const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export const fallbackService = (): PricedService => PRICED_SERVICES.find((row) => row.id === FALLBACK_SERVICE_ID)!;

/** with 말 뒤에 와야 하는 말(찾는 말 · 짧은 이름 말 · 동사 줄기 + 끝)과 사이에 둘 수 있는 토씨 — 표 한 곳(data/providers/services.json pointedThen) */
const POINTED_THEN = (raw as unknown as { pointedThen: { words: string[]; short: string[]; stems: string[]; endings: string[]; josa: string[]; verbs: string[] } }).pointedThen;
/** 이름 바로 뒤에 붙어도 되는 토씨 — notAlone 이름과 with 말 사이 */
const NAME_JOSA = ["", ...POINTED_THEN.josa, "로", "으로", "용"];
const ENDINGS = ["", ...POINTED_THEN.endings];
/**
 * 찾는 말로 시작하는가(토씨 없이) — 찾는 말(뒤가 끝 · 토씨 · 끝말 · 다시 찾는 말 — 3차 독립 대조: '수수료율' · '계약서' · '서비스업' · '인가증'이 맞았다) · 짧은 이름 말(뒤가 끝 · 수 · 다시 찾는 말 — '월 얼마'이지 '월말'이 아니다) ·
 * 동사 줄기 + 끝(뒤가 끝 · 다시 찾는 말 — '해 주세요' · '하는 곳'이지 '해지' · '하자' · '할인' · '주택' · '받는 정수기'가 아니다)
 */
function pointerAt(text: string): boolean {
  // 같은 남은 글(모두 text 의 끝 조각이라 길이로 가린다) · 같은 깊이는 한 번만 본다 — 끝말 · 찾는 말이 수십 번 이어지다 끝에서 깨지는 글에서
  //   모든 쪼개기를 다 시도하지 않는다(2026-12-20 PR #961 독립 대조 4차: 71자 글에 matchService 한 번 0.8~1초 · 규칙 시험 scripts/rule-priced-providers.test.ts 4-3)
  const seen = new Map<string, boolean>();
  const once = (key: string, find: () => boolean): boolean => {
    const known = seen.get(key);
    if (known !== undefined) return known;
    seen.set(key, false);
    const found = find();
    seen.set(key, found);
    return found;
  };
  const at = (rest: string, depth: number): boolean => depth <= 6 && once(`p${rest.length}:${depth}`, () => {
    const more = (next: string) => !next || at(next, depth + 1);
    // 끝말(어미)이 이어진 뒤 — 글 끝 · 다시 찾는 말('해 주세요' · '빌리고 싶어요' · '가능한가요')
    const verbTail = (next: string, left = 3): boolean => once(`v${next.length}:${left}:${depth}`, () => more(next) || (left > 0 && POINTED_THEN.endings.some((ending) => next.startsWith(ending) && verbTail(next.slice(ending.length), left - 1))));
    // 찾는 말 뒤 — 글 끝 · 토씨 · 끝말 · 다시 찾는 말이어야 그 낱말이다('수수료는'이지 '수수료율'이 아니다 · '계약하려고'이지 '계약서' · '계약 해지'가 아니다)
    const wordTail = (next: string) => verbTail(next) || POINTED_THEN.josa.some((josa) => next.startsWith(josa) && more(next.slice(josa.length)));
    if (POINTED_THEN.words.some((word) => rest.startsWith(word) && wordTail(rest.slice(word.length)))) return true;
    for (const word of POINTED_THEN.short) if (rest.startsWith(word)) { const next = rest.slice(word.length); if (/^\d/.test(next) || more(next) || POINTED_THEN.josa.some((josa) => next.startsWith(josa) && more(next.slice(josa.length)))) return true; }
    for (const stem of POINTED_THEN.stems) if (rest.startsWith(stem)) for (const ending of ENDINGS) if (rest.slice(stem.length).startsWith(ending) && verbTail(rest.slice(stem.length + ending.length))) return true;
    return false;
  });
  return at(text, 0);
}
/** with 말 뒤 — 글 끝 · 찾는 말 · 토씨 하나 + (글 끝 · 찾는 말) */
const pointedTail = (tail: string) => !tail || pointerAt(tail) || POINTED_THEN.josa.some((josa) => tail.startsWith(josa) && (tail === josa || pointerAt(tail.slice(josa.length))));
/**
 * 붙여 쓴 글(said)에서 notAlone 이름 바로 뒤(토씨만 사이)에 with 말이 서고, 그 뒤가 찾는 말 · 글 끝인지 — except 낱말의 앞머리인 with 말은 세지 않는다.
 * 2026-12-20 PR #961 3차 깨 보기 둘째: with 말을 앞머리로만 맞춰 '주소지 임대인 동의서' · '주소지 임대료' · '주민등록 주소지 얼마나 걸려요' · '주소지 가격 변동 신고'가 사무실로 갔다
 */
export function pointedName(said: string, name: string, alone: { with?: string[]; except?: string[] }): boolean {
  if (!name) return false;
  for (let at = said.indexOf(name); at >= 0; at = said.indexOf(name, at + 1)) {
    const rest = said.slice(at + name.length);
    for (const josa of NAME_JOSA) {
      if (!rest.startsWith(josa)) continue;
      const after = rest.slice(josa.length);
      if ((alone.with ?? []).some((word) => after.startsWith(squash(word)) && !(alone.except ?? []).some((bad) => after.startsWith(squash(bad))) && (POINTED_THEN.verbs.includes(word) || pointedTail(after.slice(squash(word).length))))) return true;
    }
  }
  return false;
}
/** 창업자의 서비스 말 → 표의 줄. 가장 길게 맞는 같은 뜻 말의 줄, 없으면 other */
export function matchService(words: unknown): PricedService {
  const said = squash(flat(words, 80));
  const best: { row: PricedService | null; length: number } = { row: null, length: 0 };
  const consider = (row: PricedService, name: string) => {
    const needle = squash(name);
    if (needle && said.includes(needle) && (!best.row || needle.length > best.length)) Object.assign(best, { row, length: needle.length });
  };
  if (said) for (const row of PRICED_SERVICES) {
    for (const name of row.names) consider(row, name);
    // 그 말 하나로는 이 서비스라 볼 수 없는 종류 이름 — 서비스를 가리키는 말(with)이 그 이름 바로 뒤에 설 때만(2026-12-20 PR #961 대조 2차: '주민등록 주소지' · '배송 주소지 변경'이 사무실로 ·
    //   3차 깨 보기: '사업자등록 주소 변경' · '주소지 임대차' · '주소지 변경 렌탈 정수기')
    //   3차 깨 보기 둘째: 이 PR 이 서비스 이름에 더한 코워킹 · 공용 오피스 · 주소 대여도 찾는 말과 함께일 때만('코워킹 행사 대관 비용' · '주소 대여 사기 신고'는 기타)
    for (const alone of [...(row.notAlone ?? []), ...(row.kinds ?? []).flatMap((kind) => kind.notAlone ?? [])]) for (const name of alone.names) if (pointedName(said, squash(name), alone)) consider(row, name);
  }
  return best.row ?? fallbackService();
}

/** 카드 · 줄에 쓰는 서비스 이름 — other 줄은 창업자가 쓴 말 */
export function serviceLabel(row: PricedService, words: unknown): string {
  const own = flat(words, SERVICE_WORDS_MAX);
  return row.label.replace("{service}", own || "서비스");
}

/**
 * 손님이 말한 종류(표의 kinds 이름) — 서비스 말 · 이번 손님 말에서 이름이 가장 길게 맞는 것들. 종류 표가 없거나 아무 종류도 말하지 않았으면 []
 * '비상주 · 소호'처럼 둘 다 말하면 둘 다(그 서비스의 모든 줄)
 */
export function askedKinds(row: PricedService, texts: readonly unknown[]): string[] {
  // 상품 종류(products)도 같은 셈 — 그 이름은 kinds 를 쓰는 곳(읽는 곳 · 줄 거르기 · 제목 · 못 찾은 끝줄)에 없어 거르지 않고, 픽이 견주는 상품만 정한다(targetKind)
  const kinds = [...(row.kinds ?? []), ...(row.products ?? [])];
  if (!kinds.length) return [];
  const said = squash(texts.map((text) => flat(text, 400)).join(" "));
  return kinds.filter((kind) => kind.names.some((name) => { const needle = squash(name); return needle && said.includes(needle); })).map((kind) => kind.label);
}
/** 종류만 남긴 서비스 줄 — 그 종류 페이지만 읽고, 그 종류의 찾는 말(하나만 물었을 때). 물은 종류가 없으면 그대로 */
export function scopedService(row: PricedService, kinds: readonly string[]): PricedService {
  if (!kinds.length) return row;
  const one = kinds.length === 1 ? row.kinds?.find((kind) => kind.label === kinds[0]) : undefined;
  return { ...row, sources: row.sources.filter((source) => !source.label || kinds.includes(source.label)), ...(one?.queries?.length ? { queries: one.queries } : {}) };
}
/** 카드 · 글의 서비스 이름 — 종류가 있는 서비스는 보이는 줄의 종류(없으면 물은 종류)를 표 순서로 모두(카드 단말기 · 키오스크). 그 밖에는 serviceLabel */
export function kindLabel(row: PricedService, words: unknown, kinds: readonly string[]): string {
  const ordered = (row.kinds ?? []).map((kind) => kind.label).filter((label) => kinds.includes(label));
  return ordered.length ? ordered.join(" · ") : serviceLabel(row, words);
}

/**
 * 보일 주의 줄 — 서비스의 주의(모든 종류) + 물은 종류의 주의(종류를 말하지 않았으면 모든 종류의 주의). 다른 종류에만 맞는 주의는 싣지 않는다(22차 11).
 * shown(카드에 보이는 줄)을 주면 '부가세가 따로인지' 묻는 줄(표 vatCautions)은 부가세 기준을 모르는 줄이 하나라도 있을 때만 — 모든 줄이 '부가세 포함' · '부가세 별도'를 스스로 말하면
 * 그 물음은 줄과 어긋난다(2026-12-11 점검 25차 13: 모든 줄이 부가세 포함인데 '부가세가 따로인지 확인하세요.'). 규칙 시험: scripts/rule-price-tail-plain.test.ts
 * said(같은 답에서 코드가 이미 쓴 찾은 수 · 길잡이 문장)가 '안내하는 시세'를 말했으면 같은 사실의 주의 줄(표 guideCautions)은 뺀다 — 2026-12-11 점검 29차 16:
 *   '카드 단말기 둘, 키오스크 둘, 이렇게 4가지 모두 한 곳이 안내하는 시세라 …' 다음 주의 말풍선이 같은 사실(그 줄이 한 업체 값이 아닌 시세)로 시작했다. 규칙 시험: scripts/rule-caution-not-in-guide.test.ts
 */
export function cautionsFor(row: Pick<PricedService, "cautions" | "kinds"> & { vatCautions?: readonly string[]; guideCautions?: readonly string[] }, kinds: readonly string[] = [], shown?: ReadonlyArray<{ price: string; vat?: Exclude<VatBasis, "unknown"> }>, said = ""): string[] {
  const own = (row.kinds ?? []).filter((kind) => !kinds.length || kinds.includes(kind.label)).flatMap((kind) => kind.cautions ?? []);
  const all = [...row.cautions, ...own.filter((line, index) => !row.cautions.includes(line) && own.indexOf(line) === index)];
  const stated = Boolean(shown?.length) && shown!.every((item) => rowVat(item.price, item.vat) !== "unknown");
  const vatOk = stated ? all.filter((line) => !(row.vatCautions ?? []).includes(line)) : all;
  // 같은 답의 찾은 수 · 길잡이 문장이 이미 '…이 안내하는 시세'라 말했으면 같은 사실의 주의 줄(표 guideCautions)은 싣지 않는다(2026-12-11 점검 29차 16)
  return GOING_RATE_SAID.test(said) ? vatOk.filter((line) => !(row.guideCautions ?? []).includes(line)) : vatOk;
}
/** 줄이 한 곳 · 그 사이트가 안내하는 시세라는 말 — 찾은 수 문장(PRICE_SAY) · 길잡이(goingRate) · 표의 guideCautions 가 모두 이 말로 말한다. 규칙 시험: scripts/rule-caution-not-in-guide.test.ts */
export const GOING_RATE_SAID = /안내하는\s*시세/;

/** 값이 같은 줄을 고르는 법 한 줄 — 그 종류의 tieClose → 서비스의 tieClose → 빈 글(부르는 쪽이 전국 기본 줄을 쓴다). 12차 B */
export function tieClose(row: Pick<PricedService, "tieClose" | "kinds">, kind?: string): string {
  return (kind ? row.kinds?.find((item) => item.label === kind)?.tieClose : undefined) ?? row.tieClose ?? "";
}
/** 픽이 견주는 종류 — 손님이 한 종류만 말했으면 그것, 아니면 표의 기본 종류(없으면 빈 글 — 줄이 가장 많은 종류) */
export function targetKind(row: Partial<Pick<PricedService, "kinds" | "products">>, asked: readonly string[] = []): string {
  return asked.length === 1 ? asked[0]! : rowKinds(row).find((kind) => kind.default)?.label ?? "";
}
/** 줄이 가질 수 있는 종류 — 표의 kinds + products */
export const rowKinds = (row: Partial<Pick<PricedService, "kinds" | "products">>): ServiceKind[] => [...(row.kinds ?? []), ...(row.products ?? [])];
/** 그 종류를 알아보는 말 — 이름(names) + 줄 표시(marks) */
export const kindMarks = (kind: ServiceKind): string[] => [...kind.names, ...(kind.marks ?? [])];
const hostOfUrl = (url: string) => { try { return new URL(url.replace(/\{[^}]*\}/g, "x")).hostname.replace(/^www\./, ""); } catch { return ""; } };
/**
 * 줄의 종류 — 줄에 적힌 종류(코드가 읽은 페이지의 sources.label) → 그 사이트가 표에 한 종류로만 등록됐으면 그 종류 → 이름 · 가격 글에 한 종류의 표시 말(kindMarks — 업체 이름 첫 낱말은 빼고 본다)
 * → 모르면 presume(물은 · 기본 종류 — 종류 표시가 없는 줄은 그 종류로 본다 · kindRows 가 물은 종류에서 남기는 줄과 같은 셈). 종류 표가 없는 서비스는 줄에 적힌 종류 그대로
 */
export function rowKindOf(row: Partial<Pick<PricedService, "kinds" | "products" | "sources">>, item: { kind?: string; name: string; price: string; url: string }, presume = ""): string | undefined {
  if (item.kind) return item.kind;
  const kinds = rowKinds(row);
  if (!kinds.length) return undefined;
  const host = hostOfUrl(item.url), labels = new Set((row.sources ?? []).filter((source) => host && hostOfUrl(source.url) === host).map((source) => source.label));
  if (labels.size === 1) { const only = [...labels][0]; if (only) return only; }
  const squashed = (text: string) => text.toLowerCase().replace(/\s+/g, "");
  const brands = [...new Set((row.sources ?? []).map((source) => source.name.split(/\s+/)[0] ?? "").filter((word) => word.length > 1))];
  const text = squashed(brands.reduce((all, brand) => all.split(brand).join(" "), `${item.name} ${item.price}`));
  const hits = kinds.filter((kind) => kindMarks(kind).some((mark) => { const needle = squashed(mark); return needle && text.includes(needle); }));
  return hits.length === 1 ? hits[0]!.label : hits.length ? undefined : presume || undefined;
}

/** 찾는 말 — 표의 틀에 지역 · 서비스 말을 넣는다. 지역이 없으면 그 자리를 비운다. 같은 말은 한 번, PROVIDER_QUERIES_MAX 까지 */
export function serviceQueries(row: PricedService, region: string, words: unknown): string[] {
  const service = flat(words, SERVICE_WORDS_MAX) || "서비스";
  const out: string[] = [];
  for (const template of row.queries) {
    const query = template.replace("{region}", flat(region, 30)).replace("{service}", service).replace(/\s+/g, " ").trim();
    if (query && !out.includes(query)) out.push(query);
  }
  return out.slice(0, PROVIDER_QUERIES_MAX);
}

/*
 * 가격 · 업체 비교 부탁인가 — 이런 부탁은 서버 브라우저 일(start_work)로 가지 않는다(2026-12-09 손님 대화 점검 2차 13:
 * 가격 찾기가 서버 브라우저 일로 새어 검색 결과 링크 누르기 승인을 기다리다 대화가 멈췄다). 가격 찾기의 길은 하나 — find_priced_providers.
 *   가격 말(가격 · 비용 · 요금 · 견적 · 기장료 · 수수료 · 이용료 …)이 있고 ① 서비스 표의 업체 서비스(세무사 · 사무실 · 간판 …)를 찾는 말이거나 ② 여러 곳을 견주는 말(비교 · 싼 곳 · 근처 …)이면 가격 부탁이다
 *   한 가게 · 한 상품의 값(교보문고에서 책 가격)은 그 사이트를 여는 일이라 여기 들지 않는다. 손님이 직접 말한 사이트 주소에서 하는 일도 start_work 가 막지 않는다
 * 규칙 시험: scripts/rule-price-never-browser.test.ts
 */
const PRICE_WORD = /(가격|비용|요금|시세|얼마|견적|기장료|수수료|이용료|임대료|월세|단가)/;
const FIND_WORD = /(비교|찾|알아|어디|싼|싸게|저렴|공개|모아|목록|근처|추천|리스트|알려|조사|뽑아)/;
const COMPARE_WORD = /(비교|견줘|견주|어디가\s*(?:더\s*)?싸|싼\s*곳|저렴한\s*곳|가격\s*공개|공개된\s*곳|근처|여러\s*곳)/;
/*
 * 이번 말이 몇 곳을 물었나 · 비교를 물었나 — 찾은 곳이 모자라면 코드가 그렇다고 말한다(lib/providers/tools.ts priceTail · 2026-12-10 점검 7차 14 · 16 · 19).
 * n: '두 곳 · 세 군데 · 3곳 · 업체 3개' 의 수(하나는 비교가 아니다 — null). compare: 비교 · 어디가 얼마 · 어디가 싼 · 여러 곳. 규칙 시험: scripts/rule-price-shortfall.test.ts
 */
const NATIVE: Record<string, number> = { 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
const ASKED_COUNT = /(\d{1,2}|두|세|석|네|넉|다섯|여섯|일곱|여덟|아홉|열)\s*(?:곳|군데|개\s*(?:업체|사무소|회사|사이트)|업체|사무소)|(?:업체|사무소|회사|곳)\s*(\d{1,2}|두|세|네|다섯)\s*(?:개|곳|군데)/;
const COMPARE_ASK = /비교|견줘|견주|어디(?:가|서)?\s*(?:더\s*)?(?:얼마|싸|싼|저렴)|여러\s*곳|곳마다/;
export function compareAsk(text: string): { n: number | null; compare: boolean } {
  const said = text.replace(/\s+/g, " ");
  const match = said.match(ASKED_COUNT), word = match?.[1] ?? match?.[2];
  const n = word ? (/^\d+$/.test(word) ? Number(word) : NATIVE[word] ?? null) : null;
  return { n: n !== null && n >= 2 ? n : null, compare: COMPARE_ASK.test(said) || (n !== null && n >= 2) };
}
export function isPriceAsk(text: string): boolean {
  const said = text.replace(/\s+/g, " ");
  if (!PRICE_WORD.test(said)) return false;
  return COMPARE_WORD.test(said) || (FIND_WORD.test(said) && matchService(said).id !== FALLBACK_SERVICE_ID);
}
