import raw from "../../data/providers/regions.json";

/*
 * 창업자가 말한 지역 — 손님 말에서 코드가 찾는다(AI 가 지역 칸을 빠뜨려도 신청서 · 찾는 말에 들어가게, 2026-12-09 손님 대화 점검 09: "전주에서 …"인데 지역 칸이 비었다).
 * 이름 표는 data/providers/regions.json(lib/korea-emd.json 의 행정구역에서 뽑음 — 시험이 원본과 같은지 본다). 낱말 목록을 손으로 늘리지 않는다.
 *   시도 · 시군구 온이름(마포구 · 전주시)은 앞뒤가 글자로 이어지지 않으면 잡는다
 *   줄인 이름(전주 · 해운대 · 강남)과 시도 이름(서울 · 대전)은 뒤에 장소를 가리키는 말(에 · 에서 · 쪽 · 근처 · 역 · 시군구 이름)이 올 때만 잡는다 — '고양이' · '양주 가게' 같은 말은 지역이 아니다
 *   돌려주는 값은 손님이 쓴 글자 그대로(시도 + 시군구, 예: "서울 마포구" · "부산 해운대" · "강남역")
 * 규칙 시험: scripts/rule-priced-providers.test.ts
 */
const TABLE = raw as { sido: string[]; sigungu: string[]; areas?: Record<string, string> };
const HANGUL = /[가-힣]/;
/** 줄인 이름 뒤에 와야 하는 장소 말 */
const PLACE_AFTER = /^(?:역|에서|에|쪽|근처|\s+(?:근처|쪽|기준|지역|일대))/;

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

function findIn(line: string, names: readonly Name[]): { start: number; text: string } | null {
  for (const name of names) {
    let from = 0;
    for (;;) {
      const at = line.indexOf(name.text, from);
      if (at < 0) break;
      from = at + 1;
      if (at > 0 && HANGUL.test(line[at - 1])) continue;
      const rest = line.slice(at + name.text.length);
      if (name.full ? !HANGUL.test(rest[0] ?? "") || /^(?:에서|에|쪽|의|은|는|도|청|역)/.test(rest) : PLACE_AFTER.test(rest) || NAMES.some((other) => other.full && rest.trimStart().startsWith(other.text))) {
        const station = !name.full && rest.startsWith("역");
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
const AREA_AFTER = /^(?:역|에서|쪽|근처|\s+(?:근처|쪽|기준|지역|일대))/;
function findArea(line: string): { start: number; text: string } | null {
  for (const area of AREAS) {
    let from = 0;
    for (;;) {
      const at = line.indexOf(area.text, from);
      if (at < 0) break;
      from = at + 1;
      if (at > 0 && HANGUL.test(line[at - 1])) continue;
      const rest = line.slice(at + area.text.length);
      const sidoBefore = Boolean(area.sido) && line.slice(0, at).trimEnd().endsWith(area.sido) && (!HANGUL.test(rest[0] ?? "") || /^(?:역|에서|에|쪽|근처)/.test(rest));
      if (sidoBefore || AREA_AFTER.test(rest)) return { start: at, text: rest.startsWith("역") && !area.text.endsWith("역") ? `${area.text}역` : area.text };
    }
  }
  return null;
}

/** 한 줄에서 지역 — 없으면 "" */
export function regionInLine(line: string): string {
  const text = line.replace(/\s+/g, " ");
  const sigungu = findIn(text, NAMES) ?? findArea(text);
  let sido = "";
  for (const name of TABLE.sido) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(name, from);
      if (at < 0) break;
      from = at + 1;
      if (at > 0 && HANGUL.test(text[at - 1])) continue;
      const rest = text.slice(at + name.length);
      // 시군구 바로 앞의 시도(서울 마포구) · 장소 말이 붙은 시도(대전에서) · 시도 온이름(서울시 · 제주도)
      if ((sigungu && sigungu.start > at && text.slice(at + name.length, sigungu.start).trim() === "") || PLACE_AFTER.test(rest) || /^(?:시|도|특별시|광역시)(?:[^가-힣]|에|에서|$)/.test(rest)) { sido = name; break; }
    }
    if (sido) break;
  }
  if (sigungu && sido && sigungu.text.startsWith(sido)) return sigungu.text;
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
