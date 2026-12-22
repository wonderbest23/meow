import raw from "../../data/providers/regions.json";
import emdRaw from "../korea-emd.json";

/*
 * 창업자가 말한 지역 — 손님 말에서 코드가 찾는다(AI 가 지역 칸을 빠뜨려도 신청서 · 찾는 말에 들어가게, 2026-12-09 손님 대화 점검 09: "전주에서 …"인데 지역 칸이 비었다).
 * 이름 표는 data/providers/regions.json(lib/korea-emd.json 의 행정구역에서 뽑음 — 시험이 원본과 같은지 본다). 낱말 목록을 손으로 늘리지 않는다.
 *   시도 · 시군구 온이름(마포구 · 전주시)은 앞뒤가 글자로 이어지지 않으면 잡는다
 *   줄인 이름(전주 · 해운대 · 강남)과 시도 이름(서울 · 대전)은 뒤에 장소를 가리키는 말(에 · 에서 · 쪽 · 근처 · 역 · 시군구 이름)이 올 때만 잡는다 — '고양이' · '양주 가게' 같은 말은 지역이 아니다
 *   돌려주는 값은 손님이 쓴 글자 그대로(시도 + 시군구, 예: "서울 마포구" · "부산 해운대" · "강남역")
 *   지역을 묻고 받은 짧은 답(말 전체가 이름 + '요 · 이요 · 이에요 · 쪽이요 …' — '마포구요' · '강남이요' · '판교' · '성수동이요' · '부산 서면이요')도 지역이다(2026-12-20 PR #961 대조 2차)
 *   흔한 낱말이기도 한 이름(표 ordinary — 서면 · 기장 · 예산 …)은 그 이름을 품은 시도 · 그 구의 시가 바로 앞에 있거나('부산 기장에서' · '용인 수지에서') 역 · 쪽 · 근처 · 시군구동 뒤붙이가 붙었을 때만 — 짧은 답 · '에서 · 에'만으로는 아니다
 *   수 말과 같은 이름(이천 · 사천)의 짧은 답('이천이요')은 지역이 아니다 — 시도 · 시 · 쪽 · 근처를 붙였거나 '에서'로 말했을 때만
 *     (같은 말에 세무사 · 사무실이 있어도: '계약은 서면에서 하고 사무실 알아봐 주세요' — 2026-12-20 PR #961 3차 깨 보기)
 *   읽은 지역은 있는 이름뿐 — 짧은 답의 뒤붙이('강남도요' · '마포시요')는 붙인 말이 있는 이름(법정동 · 시도 온이름)일 때만, 시도를 붙였으면 그 시도 안의 이름일 때만('부산 강남이요'는 아니다)
 *   '역'은 '역'으로 시작하는 낱말이 아니면 역이다('마곡역사' · '서면역할' · '강남역량'은 아니다 — STATION). 숫자 바로 뒤의 이름('1분당')도 아니다
 *   시도 + '전체'('서울 전체' · '경기 전체요')는 그 시도다 — 지역 고르기 카드의 시도 줄이 보내는 글이고 가격 글의 '○○ 전체'와 같은 말(2026-12-22 · lib/providers/region-card.ts). 시도 이름일 때만('기장 전체'는 장부 이야기)
 *   지역을 가리지 않겠다는 말(전국 · 어디든 · 지역 상관없이 — 표 anywhere)은 지역이 아니다. anywhereSaid 가 따로 읽는다(묻지 않고 지역 없이 찾는 차례 — lib/providers/tools.ts regionWaived)
 * 규칙 시험: scripts/rule-priced-providers.test.ts 6 · scripts/rule-price-region-now.test.ts 9 · 10 · 11 · 12 · scripts/rule-region-pick.test.ts 2 · 5
 */
const TABLE = raw as { sido: string[]; sigungu: string[]; areas?: Record<string, string>; ordinary?: { names: string[]; joined?: string[] }; anywhere?: { words: string[] } };
const HANGUL = /[가-힣]/;
/** 이름 바로 앞에 오면 이름이 아닌 글자(낱말 가운데 · 숫자 뒤 — '고양이' · '1분당') */
const JOINED_BEFORE = /[가-힣0-9]/;
/** 흔한 낱말이기도 한 지역 이름 — 분명한 지역 말과 함께일 때만 */
const ORDINARY = new Set(TABLE.ordinary?.names ?? []);
export const ordinaryPlaceName = (name: string) => ORDINARY.has(name);
/** 이름 + '이'가 흔한 낱말인 말(고양이) — 그 말로 시작하는 짧은 답은 지역이 아니다 */
const JOINED_WORDS = TABLE.ordinary?.joined ?? [];
/**
 * 이름 뒤의 '역'이 역인가 — main 처럼 '역' 뒤를 무엇이든 받되('강남역이 가까운 · 마포역을 · 강남역인데 · 강남역쯤 · 강남역보다 · 강남역옆 · 강남역점'),
 *   '역'으로 시작하는 낱말(역사 · 역할 · 역량 · 역대 · 역효과 · 역주행 · 역부족 …) 뒤가 끊기거나 토씨일 때만 역이 아니다('강남역사 앞' · '강남역할을' · '강남역대 매출').
 *   역 쪽 말은 막을 낱말과 앞머리가 같아도 역이다('역사무실 · 역사거리 · 역모임 · 역학원 · 역경찰서 · 역대합실 · 역대로 · 역광장 · 역경유').
 *   시도 이름 뒤의 '역 …'은 main 처럼 시도다('서울역사 박물관' → 서울 — 역이 아니어도 시도 이름은 남는다 · 9차 탐침).
 *   (rule-price-region-now 10 — 2026-12-20 PR #961 독립 대조 7 · 8 · 9차: 받는 토씨를 표로 적어 '강남역인데 · 강남역쯤'을 놓쳤고, 막을 낱말을 앞머리로만 막아 '강남역사무실 · 강남역모임'을 놓쳤다)
 */
const STATION = /^역(?!(?:사|할|량|대(?!로)|효과|주행|발상|부족|차별|마진|성장|수입|수출|직구|지사지|추적|제안|설|습|학|류|풍|경|술|적|순|모)(?:[^가-힣]|$|(?:이|가|을|를|은|는|도|만|과|와|의|에|에서|으로|로|적|상|속|급|이에요|이야|예요|입니다|이라|이죠)(?![가-힣])))/;
/** 줄인 이름 뒤에 와야 하는 장소 말 — 분명한 것(역 · 쪽 · 근처 …)과 '에서 · 에'(흔한 낱말 이름은 아니다) */
const PLACE_CLEAR = /^(?:쪽|근처|\s+(?:근처|쪽|기준|지역|일대))/;
const PLACE_AT = /^(?:에서|에)/;
function placeAfter(rest: string, name: string): boolean {
  if (STATION.test(rest) || PLACE_CLEAR.test(rest)) return true;
  return PLACE_AT.test(rest) && !ORDINARY.has(name);
}

type Name = { text: string; full: boolean };
const NAMES: Name[] = (() => {
  const out: Name[] = [];
  for (const name of TABLE.sigungu) {
    out.push({ text: name, full: true });
    const stem = name.replace(/[시군구]$/, "");
    if (stem !== name && stem.length >= 2) out.push({ text: stem, full: false });
  }
  return out.sort((a, b) => b.text.length - a.text.length);
})();

/**
 * 이름 바로 앞이 그 이름을 품은 시도('부산 기장' · '서울 동작') 또는 그 구의 시('용인 수지' · '안양 동안')인가 — 지역임이 분명하다(흔한 낱말 이름도 '에서 · 에'로 읽는다).
 * 2026-12-20 PR #961 3차 깨 보기 셋째: '부산 기장에서 세무사 찾아 주세요' → ''(main 은 '부산 기장') — 머리 주석의 '시도를 앞에 붙였으면 지역'을 findIn 이 보지 않았다
 */
function placePrefixed(before: string, name: string): boolean {
  const word = /(?:^|\s)([가-힣]+)\s+$/.exec(before)?.[1];
  if (!word) return false;
  const sido = sidoOfWord(word);
  if (sido) return SIDOS_OF.get(name)?.has(sido) ?? false;
  return ["시", "군", "구"].some((unit) => CITY_WARD.has(`${word} ${name}${unit}`) || CITY_WARD.has(`${word} ${name}`));
}
function findIn(line: string, names: readonly Name[]): { start: number; text: string } | null {
  for (const name of names) {
    let from = 0;
    for (;;) {
      const at = line.indexOf(name.text, from);
      if (at < 0) break;
      from = at + 1;
      if (at > 0 && JOINED_BEFORE.test(line[at - 1])) continue;
      const rest = line.slice(at + name.text.length);
      const prefixed = !name.full && placePrefixed(line.slice(0, at), name.text) && (!HANGUL.test(rest[0] ?? "") || /^(?:에서|에|쪽|근처|의|은|는|도|으로|로)/.test(rest) || STATION.test(rest));
      if (name.full ? !HANGUL.test(rest[0] ?? "") || /^(?:에서|에|쪽|의|은|는|도|청)/.test(rest) || STATION.test(rest) : prefixed || placeAfter(rest, name.text) || NAMES.some((other) => other.full && rest.trimStart().startsWith(other.text))) {
        const station = !name.full && STATION.test(rest);
        return { start: at, text: station ? `${name.text}역` : name.text };
      }
    }
  }
  return null;
}

/**
 * 동네 이름(생활권 — 서면 · 판교 · 송도 …, 표 data/providers/regions.json areas 한 곳) — 시군구 이름이 없을 때만 본다.
 * 그 동네의 시도가 바로 앞에 있거나(부산 서면) 뒤에 장소 말(역 · 에서 · 쪽 · 근처)이 올 때만 — '서면으로 내다' · '서면에 적다' 같은 말은 지역이 아니다(맨 '에'는 받지 않는다).
 * 2026-12-20: '부산 서면에서 …'를 지역 없음으로 읽어, 지역을 말한 손님에게 지역을 다시 물을 뻔했다(scripts/rule-price-region-now.test.ts 9).
 */
const AREAS = Object.entries(TABLE.areas ?? {}).map(([name, where]) => ({ text: name, sido: where.split("|")[0] ?? "" })).sort((a, b) => b.text.length - a.text.length);
function findArea(line: string): { start: number; text: string } | null {
  for (const area of AREAS) {
    let from = 0;
    for (;;) {
      const at = line.indexOf(area.text, from);
      if (at < 0) break;
      from = at + 1;
      if (at > 0 && JOINED_BEFORE.test(line[at - 1])) continue;
      const rest = line.slice(at + area.text.length);
      const sidoBefore = Boolean(area.sido) && line.slice(0, at).trimEnd().endsWith(area.sido) && (!HANGUL.test(rest[0] ?? "") || /^(?:에서|에|쪽|근처)/.test(rest) || STATION.test(rest));
      // 맨 '에'는 받지 않는다('서면에 적다') — '에서'도 흔한 낱말 이름이면 받지 않는다
      if (sidoBefore || (!/^에(?!서)/.test(rest) && placeAfter(rest, area.text))) return { start: at, text: STATION.test(rest) && !area.text.endsWith("역") ? `${area.text}역` : area.text };
    }
  }
  return null;
}

/*
 * 짧은 답 — 말 전체가 [시도] + 이름 + [답 끝말]. 지역을 묻는 한 줄에 손님이 이름만 답한 차례.
 *   이름: 있는 이름만 — 시도 · 시도 온이름(서울시 · 경기도 · 충청북도) · 시군구(온이름 · 줄인 이름) · 동네 표 · 세 글자 넘는 법정동(lib/korea-emd.json — 성수동 · 판교동) · 그 이름 + 역.
 *   두 글자 법정동(수동 · 이동 · 작동 · 변동 · 행동 · 동면 …)은 흔한 낱말과 같아 짧은 답으로 읽지 않는다 — 손님 말은 지역을 물은 뒤인지 모르고 읽는다('자동이체로 할까요?' → '수동이요' · 2026-12-20 PR #961 3차 깨 보기 둘째).
 *   이름 + '이'가 흔한 낱말(표 ordinary.joined — 고양이)이면 그 말로 시작하는 답은 아니다(시도를 앞에 붙인 '경기 고양이요'는 지역).
 *   시도를 붙였으면 그 시도 안의 이름(시 + 구는 있는 짝 — '성남 수정구'). 흔한 낱말 이름은 시도 · 역 · 쪽 · 근처가 함께이거나 시군구동이 붙은 온이름(기장군)일 때만
 */
/** 한자 수 말(이천 · 사천 · 삼백 · 이만 …) — 짧은 답에서 지역 이름과 같은 꼴 */
const NUMBER_WORD = /^(?:[일이삼사오육칠팔구]?[십백천만])+$/;
const SHORT_WEAK = ["이에요", "입니다", "이고요", "에서요", "에서", "이요", "에요", "예요", "요", ""];
const SHORT_CLEAR = ["쪽입니다", "쪽이에요", "쪽이요", "쪽요", "쪽", "근처입니다", "근처요", "근처"];
const SHORT_MAX = 24;
/** 이름 → 그 이름이 있는 시도들 — 법정동 · 시군구(온이름 · 줄인 이름) · 동네 표 */
const SIDOS_OF = (() => {
  const out = new Map<string, Set<string>>();
  const add = (name: string, sido: string) => { if (!out.has(name)) out.set(name, new Set()); out.get(name)!.add(sido); };
  for (const [dong, value] of Object.entries(emdRaw as Record<string, string>)) for (const part of value.split(";")) {
    const [sido = "", unit = ""] = part.split("|");
    if (dong.length > 2) add(dong, sido);
    for (const word of unit.split(" ").filter(Boolean)) { add(word, sido); const stem = word.replace(/[시군구]$/, ""); if (stem !== word && stem.length >= 2) add(stem, sido); }
  }
  for (const area of AREAS) add(area.text, area.sido);
  return out;
})();
/** 시 + 구 짝(성남시 수정구 · 성남 수정구) — 짧은 답 '성남 수정구요' */
const CITY_WARD = new Set(Object.values(emdRaw as Record<string, string>).flatMap((value) => value.split(";").flatMap((part) => {
  const words = (part.split("|")[1] ?? "").split(" ");
  return words.length === 2 ? [`${words[0]} ${words[1]}`, `${words[0]!.replace(/시$/, "")} ${words[1]}`] : [];
})));
/** 시도 온이름 → 시도(서울시 · 서울특별시 · 경기도 · 충청북도 …). 시도 이름 그대로도 */
const SIDO_LONG: Record<string, string> = { 충청북도: "충북", 충청남도: "충남", 전라북도: "전북", 전라남도: "전남", 경상북도: "경북", 경상남도: "경남" };
const SIDO_CITY = new Set(["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종"]), SIDO_DO = new Set(["경기", "강원", "제주"]);
function sidoOfWord(word: string): string {
  if (TABLE.sido.includes(word)) return word;
  if (SIDO_LONG[word]) return SIDO_LONG[word]!;
  const stem = word.replace(/(?:특별자치시|특별자치도|특별시|광역시)$/, "");
  if (stem !== word && TABLE.sido.includes(stem)) return stem;
  if (word.endsWith("시") && SIDO_CITY.has(word.slice(0, -1))) return word.slice(0, -1);
  if (word.endsWith("도") && SIDO_DO.has(word.slice(0, -1))) return word.slice(0, -1);
  return "";
}
function shortAnswer(line: string): string {
  const body = line.trim().replace(/[\s.!?~…]+$/, "");
  if (!body || body.length > SHORT_MAX || !/^[가-힣\s]+$/.test(body) || JOINED_WORDS.some((word) => body.startsWith(word))) return "";
  // 시도 + '전체'('서울 전체' · '경기 전체요') — 시도 이름일 때만. 손님이 쓴 시도 글자 그대로 돌려준다
  const whole = /^([가-힣]+) ?전체(?:요|로|로요|에서|에서요)?$/.exec(body);
  if (whole && sidoOfWord(whole[1]!)) return whole[1]!;
  for (const [tails, clear] of [[SHORT_CLEAR, true], [SHORT_WEAK, false]] as const) for (const tail of tails) {
    if (!body.endsWith(tail)) continue;
    const core = body.slice(0, body.length - tail.length).trim();
    const words = core.split(" ");
    if (!core || words.length > 2) continue;
    // 시 + 구('성남 수정구요') — 있는 짝일 때만
    if (words.length === 2 && CITY_WARD.has(core)) return core;
    const sido = words.length === 2 ? words[0]! : "", inSido = sido ? sidoOfWord(sido) : "";
    if (sido && !inSido) continue;
    const word = words.at(-1)!;
    // 시도 · 시도 온이름 하나만('서울이요' · '경기도요')
    if (!sido && sidoOfWord(word)) return word;
    // 있는 이름 · 있는 이름 + 역 — 시도를 붙였으면 그 시도 안의 이름
    const base = SIDOS_OF.has(word) ? word : word.endsWith("역") && SIDOS_OF.has(word.slice(0, -1)) ? word.slice(0, -1) : "";
    if (!base || (inSido && !SIDOS_OF.get(base)!.has(inSido))) continue;
    // 흔한 낱말 이름 그대로는 시도 · 역 · 쪽 · 근처가 함께일 때만
    if (ORDINARY.has(word) && !sido && !clear) continue;
    // 수 말과 같은 이름(이천 · 사천 = 2천 · 4천 — 예산 · 수량 답으로 흔하다)은 시도 · 쪽 · 근처가 함께이거나 시군구를 붙였을 때 · '에서요'일 때만(2026-12-20 PR #961 3차 깨 보기 셋째: '이천이요'를 이천시로 읽어 다음 가격 찾기가 묻지 않고 이천에서 찾았다)
    if (NUMBER_WORD.test(word) && !sido && !clear && !tail.startsWith("에서")) continue;
    return [sido, word].filter(Boolean).join(" ");
  }
  return "";
}

/** 지역을 가리지 않겠다는 말(전국 · 어디든 · 지역 상관없이 — 표 anywhere)이 그 줄에 있는가. 띄어쓰기는 보지 않는다 */
const ANYWHERE = (TABLE.anywhere?.words ?? []).map((word) => word.replace(/\s+/g, "")).filter(Boolean);
export function anywhereSaid(line: string): boolean {
  const text = typeof line === "string" ? line.replace(/\s+/g, "") : "";
  return Boolean(text) && ANYWHERE.some((word) => text.includes(word));
}

/** 한 줄에서 지역 — 없으면 "" */
export function regionInLine(line: string): string {
  const text = line.replace(/\s+/g, " ");
  const short = shortAnswer(text);
  if (short) return short;
  const sigungu = findIn(text, NAMES) ?? findArea(text);
  let sido = "";
  for (const name of TABLE.sido) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(name, from);
      if (at < 0) break;
      from = at + 1;
      if (at > 0 && JOINED_BEFORE.test(text[at - 1])) continue;
      const rest = text.slice(at + name.length);
      // 시군구 바로 앞의 시도(서울 마포구) · 장소 말이 붙은 시도(대전에서) · 시도 온이름(서울시 · 제주도)
      if ((sigungu && sigungu.start > at && text.slice(at + name.length, sigungu.start).trim() === "") || rest.startsWith("역") || placeAfter(rest, name) || /^(?:시|도|특별시|광역시)(?:[^가-힣]|에|에서|$)/.test(rest)) { sido = name; break; }
    }
    if (sido) break;
  }
  if (sigungu && sido && sigungu.text.startsWith(sido)) return sigungu.text;
  // 시도와 이름이 어긋나면('부산 강남역') 어느 쪽이 맞는지 모른다 — 없는 지역을 만들지 않는다
  const base = sigungu ? (SIDOS_OF.has(sigungu.text) ? sigungu.text : sigungu.text.replace(/역$/, "")) : "";
  if (sido && base && SIDOS_OF.has(base) && !SIDOS_OF.get(base)!.has(sido)) return "";
  return [sido, sigungu?.text ?? ""].filter(Boolean).join(" ");
}

/** 손님이 이 대화에서 한 말(오래된 것 → 최근)에서 지역 — 가장 최근 말부터 본다. 없으면 "" */
export function detectRegion(said: readonly string[]): string {
  for (let i = said.length - 1; i >= 0; i--) {
    const found = typeof said[i] === "string" ? regionInLine(said[i]) : "";
    if (found) return found;
  }
  return "";
}
