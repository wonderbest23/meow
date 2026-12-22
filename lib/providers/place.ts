import emdRaw from "../korea-emd.json";
import raw from "../../data/providers/regions.json";

/*
 * 지역 판정은 코드가 한다 — 손님이 말한 곳(목표)과 가격 줄의 지역 글(동 이름 · 주소)을 같은 행정구역 표(lib/korea-emd.json 법정동 → 시도 | 시군구)로 맞춘다.
 * 2026-12-09 손님 대화 점검 2차: '대구 수성구'인데 출처는 동구 세무사, '광주 서구'인데 광주 전체 모음 페이지가 줄로 나왔다 — AI 가 지역을 맞추게 두지 않는다.
 *   부모    법정동 → 시군구 → 시도(원본 표 그대로). 동네 이름(판교 · 송도 · 서면 …)은 data/providers/regions.json areas 표에서 시도 | 시군구로
 *   같은 곳  시도가 같고 시군구가 같거나 목표 시군구 안(목표 '전주시' ⊃ 줄 '전주시 완산구'). 줄 시군구를 모르면 같은 곳으로 치지 않는다
 *   넓히기  목표 시군구 안에 줄이 없으면 같은 시도로 넓히고, 화면 제목은 '대구 전체'처럼 넓힌 것을 말한다(lib/providers/seed.ts)
 * 규칙 시험: scripts/rule-price-seed-sources.test.ts
 */
export type Place = { sido: string; unit?: string };

const EMD = emdRaw as Record<string, string>;
const TABLE = raw as { sido: string[]; sigungu: string[]; areas?: Record<string, string> };
const AREAS: Record<string, string> = TABLE.areas ?? {};
/** 긴 시도 이름 → 짧은 이름(주소 글에 나오는 모양). 2026 통합 이름은 시도 후보 둘 */
const SIDO_LONG: Array<[string, string[]]> = [
  ["서울특별시", ["서울"]], ["부산광역시", ["부산"]], ["대구광역시", ["대구"]], ["인천광역시", ["인천"]], ["광주광역시", ["광주"]], ["대전광역시", ["대전"]], ["울산광역시", ["울산"]],
  ["세종특별자치시", ["세종"]], ["경기도", ["경기"]], ["강원특별자치도", ["강원"]], ["강원도", ["강원"]], ["충청북도", ["충북"]], ["충청남도", ["충남"]],
  ["전북특별자치도", ["전북"]], ["전라북도", ["전북"]], ["전라남도", ["전남"]], ["경상북도", ["경북"]], ["경상남도", ["경남"]], ["제주특별자치도", ["제주"]], ["제주도", ["제주"]],
  ["전남광주통합특별시", ["광주", "전남"]],
];
const parse = (value: string): Place[] => value.split(";").filter(Boolean).map((part) => { const [sido, unit] = part.split("|"); return unit ? { sido, unit } : { sido }; });
const UNITS = (() => {
  const out = new Map<string, Set<string>>();
  for (const value of Object.values(EMD)) for (const place of parse(value)) if (place.unit) { const set = out.get(place.sido) ?? new Set<string>(); set.add(place.unit); out.set(place.sido, set); }
  return out;
})();

function sidoOf(token: string): string[] {
  if (TABLE.sido.includes(token)) return [token];
  const long = SIDO_LONG.find(([name]) => token === name);
  if (long) return long[1];
  // '서울시' · '부산시' · '대구시'
  const short = token.replace(/(특별시|광역시|시|도)$/, "");
  return TABLE.sido.includes(short) && short !== token ? [short] : [];
}
/** 시군구 낱말(구미시 · 동대문구 · 덕진구 · 춘천 · 해운대)과 맞는 원본 시군구 이름 */
function unitsFor(token: string, sidos: readonly string[]): Place[] {
  if (token.length < 2 || !/[가-힣]$/.test(token)) return [];
  const out: Place[] = [];
  for (const [sido, units] of UNITS) {
    if (sidos.length && !sidos.includes(sido)) continue;
    for (const unit of units) {
      const words = unit.split(" ");
      const hit = words.some((word) => word === token || (!/[시군구]$/.test(token) && word.length > token.length && word.slice(0, -1) === token));
      if (hit) out.push({ sido, unit: words[0] === token || words[0].slice(0, -1) === token ? words[0] : unit });
    }
  }
  return dedupe(out);
}
function dedupe(list: readonly Place[]): Place[] {
  const seen = new Set<string>();
  return list.filter((place) => { const key = `${place.sido}|${place.unit ?? ""}`; if (seen.has(key)) return false; seen.add(key); return true; });
}
/** 법정동 · 동네 이름 → 후보 */
function dongFor(token: string): Place[] {
  const area = AREAS[token] ?? AREAS[token.replace(/(역|동)$/, "")];
  if (area) return parse(area);
  const direct = EMD[token];
  if (direct) return parse(direct);
  const stem = token.match(/^([가-힣]+?동)\d+가$/)?.[1] ?? token.match(/^([가-힣]+?)\d+동$/)?.[1];
  if (stem && EMD[stem]) return parse(EMD[stem]);
  if (stem && EMD[`${stem}동`]) return parse(EMD[`${stem}동`]);
  return [];
}

/** 낱말 끝 토씨 · 장소 말(성수동에서 · 판교 쪽 · 대구에)을 뗀다 — 뗀 말이 지역 이름일 때만 */
const TAIL = /(에서는|에서|에는|에|쪽|근처|으로|역)$/; // 이 · 가 · 은 · 는 · 의는 떼지 않는다(고양이 ≠ 고양)
function bare(token: string): string {
  const word = token.trim();
  const stem = word.replace(TAIL, "");
  if (stem === word || stem.length < 2) return word;
  return sidoOf(stem).length || dongFor(stem).length || unitsFor(stem, []).length ? stem : word;
}

/**
 * 글(주소 · 동 이름 · 손님이 말한 지역) → 행정구역. hint: 그 줄이 나온 페이지의 지역(동 이름만 적힌 줄을 가를 때 — 같은 이름 동이 여러 시도에 있다).
 * 모르면 null. 시도만 알면 { sido }
 */
export function placeOf(text: string, hint?: Place | null): Place | null {
  const tokens = text.replace(/[(),·/\[\]]/g, " ").split(/\s+/).map(bare).filter(Boolean);
  let sidos: string[] = [], sidoAt = -1;
  for (let i = 0; i < tokens.length; i++) { const found = sidoOf(tokens[i]); if (found.length) { sidos = found; sidoAt = i; break; } }
  let units: Place[] = [];
  for (let i = 0; i < tokens.length && !units.length; i++) {
    if (i === sidoAt) continue;
    // 시도를 준 낱말 뒤의, 시도 이름처럼 생긴 시 · 군 · 구(경기 '광주시' · 제주 '제주시')는 그 시도 안의 시군구인지 먼저 본다 — 예전에는 시도로만 보고 건너뛰어 '경기 광주시'가 경기 전체가 됐다(2026-12-22 · scripts/rule-region-pick.test.ts 2)
    if (sidoOf(tokens[i]).length) { if (/[시군구]$/.test(tokens[i])) units = unitsFor(tokens[i], sidos); continue; }
    // 두 낱말 시군구(창원시 의창구 · 성남시 분당구)
    const pair = i + 1 < tokens.length ? unitsFor(tokens[i + 1], sidos).filter((place) => place.unit === `${tokens[i]} ${tokens[i + 1]}`) : [];
    units = pair.length ? pair : /[시군구]$/.test(tokens[i]) || !dongFor(tokens[i]).length ? unitsFor(tokens[i], sidos) : [];
  }
  let dongs: Place[] = [];
  for (const token of tokens) { if (sidoOf(token).length) continue; const found = dongFor(token); if (found.length) { dongs = found; break; } }
  const within = (list: Place[]) => list.filter((place) => (!sidos.length || sidos.includes(place.sido)) && (!units.length || units.some((unit) => unit.sido === place.sido && place.unit && (place.unit === unit.unit || place.unit.startsWith(`${unit.unit} `) || unit.unit!.startsWith(`${place.unit} `)))));
  let candidates = dongs.length ? within(dongs) : [];
  if (!candidates.length) candidates = units.length ? units : [];
  if (!candidates.length && dongs.length && !sidos.length && !units.length) candidates = dongs;
  if (candidates.length > 1 && hint) {
    const sameUnit = candidates.filter((place) => place.sido === hint.sido && hint.unit && place.unit && (place.unit === hint.unit || place.unit.startsWith(`${hint.unit} `)));
    const sameSido = candidates.filter((place) => place.sido === hint.sido);
    candidates = sameUnit.length ? sameUnit : sameSido.length ? sameSido : candidates;
  }
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    const sido = candidates[0].sido;
    return candidates.every((place) => place.sido === sido) ? { sido } : null;
  }
  if (sidos.length === 1) return { sido: sidos[0] };
  if (!tokens.length && hint) return hint;
  return null;
}

/** 줄 지역이 목표 안인가 — level unit: 같은 시군구(목표 시군구 안 포함) · sido: 같은 시도 */
export function placeWithin(row: Place | null, target: Place, level: "unit" | "sido"): boolean {
  if (!row || row.sido !== target.sido) return false;
  if (level === "sido" || !target.unit) return true;
  return Boolean(row.unit) && (row.unit === target.unit || row.unit!.startsWith(`${target.unit} `));
}

/** 화면에 쓰는 이름 — 시도 + 시군구(시군구가 시도 이름으로 시작하면 하나만) */
export const placeLabel = (place: Place) => (place.unit ? `${place.sido} ${place.unit}` : place.sido);
