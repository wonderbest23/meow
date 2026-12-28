import raw from "../../data/facts/benefits.json";
import { placeLabel, placeOf, type Place } from "../providers/place";
import type { Watch } from "./watch";
import { BASE_ZONES, PLACE_ZONES_ID, ZONE_RECHECK, ZONE_WATCH, basesOf, otherOf, percent, uniq, zoneName, zoneOf, zoneSplit, zoneTag, type BaseZone, type RegionBenefit, type Zone } from "./zones";
import { standardWatch } from "./standards";

export { PLACE_ZONES_ID, zoneName, zoneOf, zoneSplit, zoneTag } from "./zones";
export type { BaseZone, RegionBenefit, Zone } from "./zones";

/*
 * 혜택 붙이기 — 사업을 유리하게 여는 사실(세금 감면 · 공제 · 면제 · 수수료)의 확인된 표 한 곳(data/facts/benefits.json)을 읽어,
 * 손님이 있는 길에 코드가 붙인다. 2026-12-22 사장님: "사업자를 어디에 내야에 따라 … 소득세 무료 이런 거 … 디테일하게 우리가 알려줘야",
 *   "모든 사업에 관련된 부분들도 저렇게 세금감면, 정책이나 도움이 되는 게 있으면 다 자동으로 붙여주거나 알려주거나 선택할 수 있게 … 사업을 유리하게 열어주는 게 우리 플랫폼의 정체성"
 *   붙는 곳 셋(틀 하나):
 *     ① 가격 답 끝(서비스마다 한 단락 — benefitFor · lib/providers/tools.ts showPriceRows)                         자동으로 붙임
 *     ② 지역 고르기 카드의 한 줄 · 창의 줄 꼬리표(사업장 주소를 고르는 서비스 — regionBenefit · components/talk-region-card.tsx)  보고 고름
 *     ③ 대화 배경 자료(물은 말과 맞는 줄 — benefitState · app/api/talk/route.ts)                                   AI 가 이 자료로 답을 쓴다(숫자 · 조건을 그대로 쓰라는 지침 — 지키는지는 실제 AI 시험으로만 본다)
 *        넓게 물으면('세금 아끼는 방법' — 표의 topics) 그 묶음의 줄을 모두 한 줄씩 싣는다(자세한 것은 그 줄을 물을 때) — 맞는 줄을 수 제한으로 말없이 버리지 않는다
 *   값은 사람이 공식 글을 직접 읽고 적은 것만. 코드는 고르고(서비스 · 물은 말) 판정한다(주소 → 구역 · 오늘 → 판) — 새 숫자를 짓지 않는다('지침 = 자료 표' · lib/facts/tax-basics.ts 와 같은 틀).
 *   지역 — 주소가 수도권의 어느 구역인지는 구역 표로 코드가 판정한다(lib/facts/zones.ts). 한 시 · 구 안에서 동네마다 갈리는 곳은 '어디 안은 얼마, 그 밖은 얼마'로,
 *          시도 전체는 범위로 말한다 — 한 값으로 단정하지 않는다.
 *   날짜 — 법은 바뀐다(창업 감면 조문은 2026-12-22 개정 공포 · 2027-01-01 시행). 줄은 판(versions: 창업일 from~through)을 갖고, 오늘 날짜의 판만 보인다.
 *          다음 판에서 값이 달라지면 '그날부터 창업하면 …'을 함께 말한다. 판이 없는 날 · 끝난 줄(through)은 보이지 않는다.
 *          다음 판에서 아직 정해지지 않은 것(lineNote)은 값이 그대로인 곳의 글에도 그 날짜와 함께 붙는다(nextAlone) — 손님은 창업일을 말하지 않았다.
 *          날짜를 말하지 않는 글(지역 고르기의 꼬리표 · 카드 한 줄)은 그 사이 두 판의 값을 합쳐 범위로 말한다(sheetMain) — 주소를 고르는 사람은 창업일을 아직 정하지 않았다.
 *   숨김 — 공식 글을 다시 읽어 적어 둔 구절이 없어진 줄(held — lib/facts/fresh.ts)은 어디에도 보이지 않는다.
 * 서버 쪽 파일이다(세금 표 34KB · 동 이름 표를 들인다) — 화면은 lib/facts/zones.ts 만 읽는다.
 * 규칙 시험: scripts/rule-benefit-attach.test.ts
 */
/** main: 조건을 채웠을 때의 비율(%) · rest: 못 채웠을 때 — 값이 여럿이면 아직 한 값으로 정해지지 않은 것(시행령 대기) */
export type Rates = { main: number[]; rest: number[] };
export type BenefitVersion = { id: string; /** 이 판이 적용되는 창업일 */ from: string; through: string; values: Record<BaseZone, Rates>; /** 값이 여럿인 까닭 — 줄에 붙는 짧은 말 · 배경 자료의 긴 말 */ pendingShort?: string; pending?: string; /** 아직 정해지지 않은 판이 시행되는 동안 줄 끝에 붙는 문장 — 값이 한 가지인 곳에서도 '확정 전'을 말한다(규칙 시험 21) */ lineNote?: string; detail: string[]; watch?: Watch[] };
export type BenefitSource = { name: string; url: string };
export type BenefitRow = {
  id: string; name: string;
  /** 가격 답 끝에 한 단락을 붙일 서비스(data/providers/services.json 의 id) */ services?: string[];
  /** 물은 말과 맞추는 낱말 묶음 — 한 묶음의 낱말이 모두 손님 말에 있으면 맞다(띄어쓰기 무시) */ match: string[][];
  /** 넓은 물음의 묶음(표의 topics 이름) — 그 묶음의 말로 물으면 이 줄이 한 줄로 실린다 */ topics?: string[];
  /** 손님에게 보이는 한 줄. 지역 줄은 {place} · {main} · {note} 자리를 코드가 채운다 */ line: string;
  /** 다음 판에서 값이 달라질 때 덧붙는 문장({from} · {main} · {note}) */ nextChanged?: string; /** 그 예고 뒤에 붙는, 다음 판의 '확정 전' 말({note} = 다음 판의 lineNote) — 다음 판을 말하는 글에는 그 판에서 아직 정해지지 않은 것도 함께 간다 */ nextNote?: string; /** 값이 그대로라 예고가 없는 곳에서 다음 판의 '확정 전' 말을 날짜와 함께 혼자 말하는 문장({from} · {note}) — 예고가 없어도 다음 판에서 아직 정해지지 않은 것은 말한다 */ nextAlone?: string; /** 속 값은 달라지는데 글로는 같은 범위일 때(시도 전체) 덧붙는 문장({from} · {note}) — 같은 범위를 두 번 말하지 않는다 */ nextSpan?: string; /** 시도 전체일 때 비율 앞에 붙는 말 */ spanNote?: string;
  /** 빼면 더 약속하게 되는 조건 — 가격 답에 붙는 글(line)에는 조건마다 say 의 낱말 하나가 꼭 있고, 자리가 좁은 글(sheet)은 다 말하거나 '조건이 맞으면'이라고만 말한다(규칙 시험 14) */ core?: Array<{ why: string; say: string[]; /** AI 에게 주는 배경 자료에서 같은 조건을 말하는 구절(손님 글과 낱말이 다를 때) */ bg?: string[]; /** 값에 걸린 조건 — below100: 100%가 아닌 비율이 나오는 글에만 붙는다(문장은 below100 칸) */ when?: "below100"; /** 자리가 좁은 글에서 깎이는 몫을 단정하지 않는 말('까지' · '감면율') */ narrow?: string[] }>;
  /** 100%가 아닌 비율이 글에 나올 때 줄 끝에 붙는 문장(최저한세 — 조세특례제한법 제132조). 100%뿐인 글에는 붙지 않는다 */ below100?: string;
  /** 비율이 걸린 조건(배경 자료) · 그 지역의 값 한 줄(배경 자료) */ condition?: string; stateLine?: string;
  /** 지역 고르기 — 창 맨 위 한 줄 · 다음 판에서 값이 달라지는 동안의 창 맨 위 한 줄({from} = 바뀌는 날) · 카드의 한 줄({groups}) · 가장 많은 값의 시도 묶음을 부르는 말 */ sheet?: { legend: string; legendNext?: string; summary: string; others: string };
  /** 줄 뒤에 붙는 주의 — kinds 가 있으면 손님이 그 종류를 물었거나 종류를 말하지 않았을 때만 */ cautions?: Array<{ text: string; kinds?: string[] }>;
  /** 이 줄이 더 정확히 말하는 것 — 이 낱말이 든 서비스 주의 줄(서비스 표 cautions)은 이 줄이 붙는 답에서 뺀다(같은 말 두 번 없음) */ covers?: string[];
  /** 배경 자료에 싣는 사실(자세히 물으면 이 글로만 답한다) */ detail: string[];
  law: string; sources: BenefitSource[]; checked: string; /** 판이 없는 줄이 끝나는 날 */ through?: string;
  versions?: BenefitVersion[]; watch?: Watch[]; /** 나오길 기다리는 공식 글(나오면 알림만) */ waiting?: Watch[];
};

export const BENEFITS: readonly BenefitRow[] = (raw as unknown as { rows: BenefitRow[] }).rows;
/** 넓은 물음의 묶음 — 여러 줄을 한꺼번에 부르는 말(절세 방법 같은). 줄은 topics 로 묶음에 든다 */
export type BenefitTopic = { about: string; match: string[][] };
export const BENEFIT_TOPICS: Readonly<Record<string, BenefitTopic>> = (raw as unknown as { topics?: Record<string, BenefitTopic> }).topics ?? {};
/** 공식 출처로 받는 곳 — 이 밖의 주소는 출처도, 다시 읽을 주소도 아니다 */
export const OFFICIAL_BENEFIT_HOSTS: readonly string[] = ["www.law.go.kr", "www.nts.go.kr", "www.easylaw.go.kr", "www.mois.go.kr", "www.ifez.go.kr", "www.fsc.go.kr"];
/** 한 차례에 자세히 싣는 줄 수 · 한 줄로만 싣는 줄 수 */
export const BENEFITS_PER_TURN = 3;
export const BENEFIT_BRIEFS_PER_TURN = 8;

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, "");
/** 오늘(한국 시간) — YYYY-MM-DD */
export const kstDay = (now: Date) => new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
/** '2027-01-01' → '2027년 1월 1일' */
export const koreanDate = (day: string) => { const [year, month, date] = day.split("-").map(Number); return `${year}년 ${month}월 ${date}일`; };

/* ───────── 오늘 보이는 줄 ───────── */
const versionOn = (row: BenefitRow, today: string) => row.versions?.find((version) => version.from <= today && today <= version.through);
const versionAfter = (row: BenefitRow, today: string) => row.versions?.find((version) => version.from > today);
/** 오늘 보이는가 — 숨김(held) 아님 · 판이 있는 줄은 오늘의 판이 있을 때 · 판이 없는 줄은 끝나는 날까지 */
function shown(row: BenefitRow, today: string, held?: ReadonlySet<string>): boolean {
  if (held?.has(row.id)) return false;
  return row.versions?.length ? Boolean(versionOn(row, today)) : !row.through || today <= row.through;
}
/** 지역으로 값이 갈리는 줄인가(판을 가진 줄) — 이런 줄은 구역 표가 숨겨지면 함께 숨는다 */
const zoned = (row: BenefitRow) => Boolean(row.versions?.length);
const zonedRow = (id: string) => BENEFITS.find((row) => row.id === id && zoned(row));
const zonesHeld = (held?: ReadonlySet<string>) => Boolean(held?.has(PLACE_ZONES_ID));

/** 그 구역의 비율 — 갈리는 곳은 걸친 구역 값을 모두 모은 것 */
export function ratesFor(version: BenefitVersion, zone: Zone, sido?: string): Rates {
  const bases = basesOf(zone, sido);
  return { main: uniq(bases.flatMap((base) => version.values[base].main)), rest: uniq(bases.flatMap((base) => version.values[base].rest)) };
}
const restText = (rates: readonly number[]) => { const some = rates.filter((rate) => rate > 0); return !some.length ? "감면 없음" : some.length < rates.length ? `감면이 없거나 ${percent(some, "line")}` : percent(some, "line"); };
/** 그 곳의 비율 글 — 한 구역이면 값, 동네마다 갈리면 '○○ 안은 A, 그 밖은 B', 시도 전체면 '시 · 군 · 구에 따라 A~B' */
function ratesText(row: BenefitRow, version: BenefitVersion, place: Place, key: "main" | "rest"): string {
  const zone = zoneOf(place)!, split = zoneSplit(place);
  const say = (rates: readonly number[]) => (key === "main" ? percent(rates, "line") : restText(rates));
  if (zone === "mixed" && split) return `${split.part} 안은 ${say(version.values[split.is][key])}, 그 외는 ${say(version.values[otherOf(split.is)][key])}`;
  const rates = ratesFor(version, zone, place.sido)[key];
  return zone === "span" ? `${row.spanNote ?? ""} ${key === "main" ? percent(rates, "tag") : say(rates)}`.trim() : say(rates);
}
/** 100%가 아닌 비율(0 빼고)이 있는가 — 이런 값이 글에 나오면 최저한세 문장이 함께 간다 */
const below100 = (rates: readonly number[]) => rates.some((rate) => rate > 0 && rate < 100);
/** 아직 한 값으로 정해지지 않은 곳이면 그 까닭 한마디(괄호) */
const openNote = (version: BenefitVersion, bases: readonly BaseZone[]) => (version.pendingShort && bases.some((base) => version.values[base].main.length > 1) ? `(${version.pendingShort})` : "");

/** 지역 줄(+ 다음 판에서 값이 달라지면 그 예고) — 지역을 모르면 빈 글 */
function zoneLine(row: BenefitRow, place: Place, today: string): string {
  const version = versionOn(row, today), zone = zoneOf(place);
  if (!version || !zone) return "";
  const bases = basesOf(zone, place.sido);
  const said = row.line.replace("{place}", placeLabel(place)).replace("{main}", ratesText(row, version, place, "main")).replace("{note}", openNote(version, bases));
  const first = version.lineNote ? `${said} ${version.lineNote}` : said;
  const shown = bases.flatMap((base) => version.values[base].main);
  // 값에 걸린 문장(최저한세) — 이 글에 나온 비율 가운데 100%가 아닌 것이 있을 때만, 맨 끝에
  const close = (text: string, rates: readonly number[]) => (row.below100 && below100(rates) ? `${text} ${row.below100}` : text);
  const next = versionAfter(row, today);
  // 다음 판에서 아직 정해지지 않은 것(lineNote) — 이 글이 다음 판의 값을 말하든 말하지 않든 함께 간다. 손님은 창업일을 말하지 않았다(다음 판의 날에 창업할 수 있다)
  const pending = next?.lineNote && next.lineNote !== version.lineNote ? next.lineNote : "";
  // 다음 판에서도 값이 같으면 값은 덧붙이지 않는다(같은 값을 두 번 말하지 않는다 — 두 판의 사실은 배경 자료가 싣는다).
  //   다만 그 판에서 아직 정해지지 않은 것이 있으면 날짜와 함께 한 문장으로 말한다(2026-12-22 4차 대조: 서울처럼 값이 그대로인 곳은 예고가 없어, 1월에 창업할 손님에게 청년 기준이 정해진 것처럼 읽혔다)
  const moves = (base: BaseZone) => Boolean(next) && version.values[base].main.join() !== next!.values[base].main.join();
  if (!next || !row.nextChanged || !bases.some(moves)) return close(next && pending && row.nextAlone ? `${first} ${row.nextAlone.replace("{from}", koreanDate(next.from)).replace("{note}", pending)}` : first, shown);
  // 동네마다 갈리는 곳 — 달라지는 쪽만 말한다(긴 동 이름 목록을 두 번 읽히지 않는다)
  const split = zone === "mixed" ? zoneSplit(place) : null;
  const sides = split ? [{ base: split.is, where: `${split.part} 안은` }, { base: otherOf(split.is), where: "그 외는" }].filter((side) => moves(side.base)) : [];
  const main = split && sides.length === 1 ? `${sides[0]!.where} ${percent(next.values[sides[0]!.base].main, "line")}` : ratesText(row, next, place, "main");
  const note = openNote(next, split && sides.length === 1 ? [sides[0]!.base] : bases);
  // 다음 판을 말하는 글에는 그 판에서 아직 정해지지 않은 것(lineNote)도 함께 간다 — 예고 문장 바로 뒤에, '그때의 …'로(지금 판의 창업에 붙는 말로 읽히지 않게)
  const ahead = row.nextNote && pending ? ` ${row.nextNote.replace("{note}", pending)}` : "";
  // 속 값은 달라지는데 글로는 지금과 같은 범위(시도 전체 '시 · 군 · 구에 따라 50~100%')면 같은 범위를 되풀이하지 않고 '달라질 수 있다'고만 말한다
  if (row.nextSpan && main === ratesText(row, version, place, "main")) return close(`${first} ${row.nextSpan.replace("{from}", koreanDate(next.from)).replace("{note}", note)}${ahead}`, shown);
  const later = split && sides.length === 1 ? next.values[sides[0]!.base].main : bases.flatMap((base) => next.values[base].main);
  return close(`${first} ${row.nextChanged.replace("{from}", koreanDate(next.from)).replace("{main}", main).replace("{note}", note)}${ahead}`, [...shown, ...later]);
}

/* ───────── ① 가격 답 끝 ───────── */
/** 가격 답 끝에 붙는 한 단락 — 그 서비스에 붙는 첫 줄 하나(표 순서). 없으면 null. kinds: 손님이 물은 종류 */
export function benefitFor(input: { service: string; kinds?: readonly string[]; place?: string; today: string; held?: ReadonlySet<string> }): { id: string; text: string; covers: readonly string[] } | null {
  const row = BENEFITS.find((item) => item.services?.includes(input.service) && shown(item, input.today, input.held));
  if (!row) return null;
  let line = row.line;
  if (zoned(row)) {
    if (zonesHeld(input.held)) return null;
    const place = placeOf(input.place ?? "");
    line = place ? zoneLine(row, place, input.today) : "";
    if (!line) return null;
  }
  // 종류에 매인 주의 — 그 종류를 물었을 때, 그리고 종류를 말하지 않았을 때(어느 종류의 줄이 보일지 모른다)
  const cautions = (row.cautions ?? []).filter((item) => !item.kinds || !input.kinds?.length || item.kinds.some((kind) => input.kinds!.includes(kind))).map((item) => item.text);
  return { id: row.id, text: [line, ...cautions].join(" "), covers: row.covers ?? [] };
}
export const benefitLine = (input: Parameters<typeof benefitFor>[0]): string => benefitFor(input)?.text ?? "";

/* ───────── ② 지역 고르기 ───────── */
/** 사업장 주소를 고르는 서비스(서비스 표 address)의 꼬리표 줄 이름 — 없으면 빈 글 */
export function sheetBenefit(service: { id: string; address?: boolean }, today: string, held?: ReadonlySet<string>): string {
  if (!service.address || zonesHeld(held)) return "";
  return BENEFITS.find((row) => zoned(row) && row.sheet && row.services?.includes(service.id) && shown(row, today, held))?.id ?? "";
}
/**
 * 날짜를 말하지 않는 글(지역 고르기의 꼬리표 · 카드 한 줄)에 쓰는 값 — 오늘의 판에, 예고된 다음 판에서 값이 달라지면 그 값까지 합친다(next = 그 다음 판).
 *   사업장 주소를 고르는 사람은 창업일을 아직 정하지 않았다 — 오늘의 판만 말하면 다음 판에서 낮아지는 곳을 더 약속하게 된다
 *   (2026-12-22 3차 대조: 12월에 '100%'로만 보인 수도권 밖이 2027-01-01부터 '75% 또는 100%'). 다음 판이 시행되는 날부터는 그 판만. 판이 없는 날은 null
 */
function sheetMain(row: BenefitRow, today: string): { main: Record<BaseZone, number[]>; next?: BenefitVersion } | null {
  const version = versionOn(row, today), next = versionAfter(row, today);
  if (!version) return null;
  const moves = Boolean(next) && BASE_ZONES.some((zone) => version.values[zone].main.join() !== next!.values[zone].main.join());
  const main = Object.fromEntries(BASE_ZONES.map((zone) => [zone, uniq([...version.values[zone].main, ...(moves ? next!.values[zone].main : [])])])) as Record<BaseZone, number[]>;
  return moves ? { main, next } : { main };
}
/** 줄 꼬리표 — '50%' · '50~75%'. 보이지 않는 줄이면 빈 글 */
export function benefitTag(id: string, sido: string, unit: string | undefined, today: string, held?: ReadonlySet<string>): string {
  const row = zonedRow(id);
  const sheet = row && shown(row, today, held) && !zonesHeld(held) ? sheetMain(row, today) : null;
  return sheet ? zoneTag(sheet.main, sido, unit) : "";
}
/** 카드의 한 줄 — 시도를 값이 같은 것끼리 묶어 '서울 50%, 인천 · 경기 50~100%, 그 밖 100%'(가장 많은 묶음은 '그 밖'으로 맨 끝) */
export function benefitSummary(id: string, sidos: readonly string[], today: string, held?: ReadonlySet<string>): string {
  const row = zonedRow(id);
  if (!row?.sheet || !sidos.length) return "";
  const groups = new Map<string, string[]>();
  for (const sido of sidos) {
    const tag = benefitTag(id, sido, undefined, today, held);
    if (!tag) return "";
    groups.set(tag, [...(groups.get(tag) ?? []), sido]);
  }
  const most = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0]![0];
  const named = [...groups.entries()].filter(([tag]) => groups.size === 1 || tag !== most).map(([tag, names]) => `${names.join(" · ")} ${tag}`);
  const said = groups.size > 1 ? [...named, `${row.sheet.others} ${most}`] : [most];
  return row.sheet.summary.replace("{groups}", said.join(", "));
}
/** 지역 고르기 카드에 싣는 혜택 — 그 서비스가 사업장 주소를 고르는 일이고 오늘 보이는 지역 줄이 있을 때만 */
export function regionBenefit(service: { id: string; address?: boolean }, sidos: readonly string[], today: string, held?: ReadonlySet<string>): RegionBenefit | undefined {
  const id = sheetBenefit(service, today, held);
  const row = id ? zonedRow(id) : undefined, sheet = row ? sheetMain(row, today) : null;
  const summary = id ? benefitSummary(id, sidos, today, held) : "";
  if (!row?.sheet || !sheet || !summary) return undefined;
  // 두 판의 값을 합쳐 보이는 동안에는 창의 설명이 바뀌는 날을 말한다(꼬리표가 왜 범위인지)
  const legend = sheet.next && row.sheet.legendNext ? row.sheet.legendNext.replace("{from}", koreanDate(sheet.next.from)) : row.sheet.legend;
  return { id, legend, summary, main: sheet.main };
}

/* ───────── ③ 대화 배경 자료 ───────── */
export const BENEFIT_HEAD = "[혜택 사실 — 공식 조문 · 공식 안내를 직접 읽고 적은 줄. 손님 말과 맞는 줄만 실었다. 손님에게 근거를 말할 때는 이 자료를 부르는 내부 이름(무슨 표 · 무슨 사실 같은 말)을 쓰지 말고 출처 이름으로 말한다 — 예: '국가법령정보센터 조문 기준이에요']";
export const BENEFIT_RULE = "When a row below answers the founder's question, answer with that row's numbers, dates and conditions exactly, then name its source in a few words. Do not add numbers, rates, dates or law article numbers that are not in the row, and do not hedge it as your memory. A rate holds only under the conditions written with it: say the condition together with the rate. When a row says a part is not decided yet, say so plainly instead of guessing. Never suggest registering a business address where the founder will not actually work in order to get a tax cut. If the question is outside these rows, say you have not confirmed it and suggest asking a tax accountant. Rows marked 한 줄 are a short list for a broad question (what can lower my tax): say each in one short sentence with its number and condition and offer to explain any one in detail; when the founder asked about one specific benefit, answer that one and do not list the others.";

const says = (said: string, groups: readonly string[][]) => groups.some((words) => words.length > 0 && words.every((word) => said.includes(norm(word))));
/**
 * 손님 말과 맞는 줄 — 표 순서대로.
 *   detailed  그 줄의 낱말과 맞음 — 자세히 싣는다(BENEFITS_PER_TURN 까지)
 *   brief     넓은 물음의 묶음(topics)과만 맞거나, 자세히 싣는 수를 넘은 줄 — 한 줄만 싣는다(말없이 버리지 않는다)
 */
export function matchBenefits(text: unknown, today: string, held?: ReadonlySet<string>): { detailed: BenefitRow[]; brief: BenefitRow[] } {
  const said = typeof text === "string" ? norm(text.slice(0, 600)) : "";
  if (!said) return { detailed: [], brief: [] };
  const live = BENEFITS.filter((row) => shown(row, today, held));
  const own = live.filter((row) => says(said, row.match));
  const detailed = own.slice(0, BENEFITS_PER_TURN);
  const brief = live.filter((row) => !detailed.includes(row) && (own.includes(row) || (row.topics ?? []).some((id) => says(said, BENEFIT_TOPICS[id]?.match ?? [])))).slice(0, BENEFIT_BRIEFS_PER_TURN);
  return { detailed, brief };
}
/** 이 대화에서 말한 지역 — 이번 말 먼저, 없으면 앞 말(가까운 것부터 여섯 줄) */
function saidPlace(text: unknown, said: readonly string[]): Place | null {
  for (const line of [typeof text === "string" ? text : "", ...said.slice(-6).reverse()]) { const place = placeOf(line.slice(0, 200)); if (place) return place; }
  return null;
}
/** 판의 값을 글로 — 값은 표의 values 에서만 */
function versionFacts(version: BenefitVersion): string {
  const order: BaseZone[] = ["outside", "decline", "metro", "crowded"];
  const list = (key: "main" | "rest") => order.map((zone) => `${zoneName(zone)} ${key === "main" ? percent(version.values[zone].main, "line") : restText(version.values[zone].rest)}`).join(", ");
  return `조건을 채울 때 — ${list("main")}. 조건을 못 채울 때 — ${list("rest")}.`;
}
/** 상태 덩어리에 싣는 칸 — 맞는 줄이 없으면 빈 글(아무것도 붙지 않는다) */
export function benefitState(text: unknown, said: readonly string[], today: string, held?: ReadonlySet<string>): string {
  const { detailed: rows, brief } = matchBenefits(text, today, held);
  if (!rows.length && !brief.length) return "";
  const zonesOn = !zonesHeld(held);
  const place = [...rows, ...brief].some(zoned) && zonesOn ? saidPlace(text, said) : null;
  const zone = zoneOf(place), split = zoneSplit(place);
  const here = place && zone ? `- 이 손님 지역: ${placeLabel(place)} = ${zoneName(zone)}${split ? ` (${split.part} 안은 ${zoneName(split.is)}, 그 외는 ${zoneName(otherOf(split.is))})` : ""}` : "";
  const lines = rows.map((row) => {
    const parts = [`- 혜택: ${row.name}`];
    if (zoned(row)) {
      if (row.condition) parts.push(`조건: ${row.condition}`);
      for (const version of row.versions ?? []) {
        const label = version.through < today ? "앞 판" : version.from > today ? "다음 판" : "지금 판";
        const local = place && zone && zonesOn && row.stateLine ? ` ${row.stateLine.replace("{place}", placeLabel(place)).replace("{main}", ratesText(row, version, place, "main")).replace("{rest}", ratesText(row, version, place, "rest"))}` : "";
        parts.push(`${label}(${koreanDate(version.from)}~${koreanDate(version.through)} 창업): ${version.detail.join(" ")}${zonesOn ? ` ${versionFacts(version)}` : ""}${version.pending ? ` ${version.pending}` : ""}${local}`);
      }
    } else parts.push(`한 줄: ${row.line}`);
    if (row.detail.length) parts.push(`자세히: ${row.detail.join(" ")}`);
    if (row.cautions?.length) parts.push(`주의: ${row.cautions.map((item) => item.text).join(" ")}`);
    if (row.through) parts.push(`이 내용은 ${koreanDate(row.through)}까지 확인된 것`);
    parts.push(`조문: ${row.law}`, `출처: ${row.sources.map((source) => source.name).join(" · ")}`, `확인: ${row.checked}`);
    return parts.join(" / ");
  });
  // 한 줄만 싣는 줄 — 지역 줄은 손님 지역을 알면 그 지역의 줄, 모르면 구역별 값(조건과 함께). 구역 표가 숨겨졌으면 값 없이 이름만
  const mains = (version: BenefitVersion) => `${(["outside", "decline", "metro", "crowded"] as BaseZone[]).map((base) => `${zoneName(base)} ${percent(version.values[base].main, "line")}`).join(", ")}.${version.pending ? ` ${version.pending}` : ""}`;
  const shorts = brief.map((row) => {
    const version = zoned(row) ? versionOn(row, today) : undefined, next = zoned(row) ? versionAfter(row, today) : undefined;
    // 다음 판에서 값이 달라지면 그 날짜와 값도 — 언제 창업하느냐로 갈리는 것은 손님에게 쓸모 있는 사실이다
    const later = version && next && BASE_ZONES.some((base) => version.values[base].main.join() !== next.values[base].main.join()) ? ` ${koreanDate(next.from)}부터 창업하면 — ${mains(next)}` : "";
    const one = !zoned(row) ? row.line
      : !version || !zonesOn ? "창업한 곳과 조건에 따라 달라진다"
      : place && zone ? zoneLine(row, place, today)
      : `창업한 곳에 따라 다르다. ${row.condition ? `조건(${row.condition})을 채울 때 — ` : ""}${mains(version)}${later}${row.below100 && below100([version, ...(later && next ? [next] : [])].flatMap((each) => BASE_ZONES.flatMap((base) => each.values[base].main))) ? ` ${row.below100}` : ""}`;
    return `- 혜택(한 줄): ${row.name} — ${one} / 출처: ${row.sources[0]?.name ?? ""} / 확인: ${row.checked}`;
  });
  return [BENEFIT_HEAD, BENEFIT_RULE, ...(here ? [here] : []), ...lines, ...shorts].join("\n");
}

/* ───────── 다시 읽기 목록 ───────── */
export type WatchItem = { id: string; label: string; watch: Watch; /** 이 판이 시행되는 날(그 전에는 미리보기 주소로 읽는다) */ from?: string; /** 기다리는 글 — 줄을 숨기지 않는다(나오면 날마다 확인이 빨강) */ waiting?: boolean; /** 바탕 글의 판 — 줄을 숨기지 않는다(바뀌면 날마다 확인이 빨강 · 본문을 다시 읽어 견준다) */ recheck?: boolean };
/** 오늘 견줄 것 — 구역 표 + 줄마다(끝난 줄은 뺀다 · 판은 모두 — 지난 판은 그 날짜로 고정한 주소를 읽는다) */
export function watchItems(today: string, options: { /** 어느 가게나 지킬 것(lib/facts/standards.ts)도 — 날마다 확인에만. 운영 서버의 다시 읽기는 응답 뒤 30초 안에 끝나야 해서 싣지 않는다 */ standards?: boolean } = {}): WatchItem[] {
  const items: WatchItem[] = ZONE_WATCH.map((watch) => ({ id: PLACE_ZONES_ID, label: "수도권 구역 표", watch }));
  if (options.standards) items.push(...standardWatch(today));
  for (const watch of ZONE_RECHECK) items.push({ id: PLACE_ZONES_ID, label: "수도권 구역 표 — 바탕 글의 판", watch, recheck: true });
  for (const row of BENEFITS) {
    if (row.versions?.length ? today > row.versions.at(-1)!.through : Boolean(row.through && today > row.through)) continue;
    for (const watch of row.watch ?? []) items.push({ id: row.id, label: row.name, watch, from: watch.from });
    for (const version of row.versions ?? []) for (const watch of version.watch ?? []) items.push({ id: row.id, label: `${row.name} — ${version.id}년 창업 기준`, watch, from: version.from });
    for (const watch of row.waiting ?? []) items.push({ id: row.id, label: `${row.name} — 기다리는 글`, watch, from: watch.from, waiting: true });
  }
  return items;
}
/** 곧 끝나는 줄(다시 확인해 날짜를 고쳐야 계속 보인다) — days 일 안에 through 가 오는 것 */
export function endingSoon(today: string, days: number): Array<{ id: string; label: string; through: string }> {
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  return BENEFITS.flatMap((row) => {
    const through = row.versions?.length ? row.versions.at(-1)!.through : row.through;
    return through && today <= through && through <= until ? [{ id: row.id, label: row.name, through }] : [];
  });
}
