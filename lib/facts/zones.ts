import zonesRaw from "../../data/facts/place-zones.json";
import type { Place } from "../providers/place";
import type { Watch } from "./watch";

/*
 * 수도권 구역 판정 — 주소(시도 · 시군구)가 세금 규정의 어느 구역인지 구역 표(data/facts/place-zones.json) 한 곳으로 코드가 판정한다:
 *   과밀억제권역(crowded) · 수도권 그 밖(metro) · 수도권 인구감소지역(decline) · 수도권 밖(outside)
 *   한 시 · 구 안에서 동네마다 갈리는 곳은 mixed(어디가 어느 구역인지는 zoneSplit), 시도 전체를 고른 수도권은 span(그 시도에 있는 구역 모두)
 * 화면(지역 고르기 카드 components/talk-region-card.tsx)도 읽는 파일이다 — 구역 표(5KB)만 들인다.
 *   세금 표(data/facts/benefits.json) · 동 이름 표(lib/korea-emd.json)는 여기서 들이지 않는다(서버 쪽 lib/facts/benefits.ts 가 들인다 · 규칙 시험이 이 파일의 import 를 본다)
 * 규칙 시험: scripts/rule-benefit-attach.test.ts
 */
export type Zone = "crowded" | "metro" | "decline" | "outside" | "mixed" | "span";
export type BaseZone = "crowded" | "metro" | "decline" | "outside";
export const BASE_ZONES: readonly BaseZone[] = ["crowded", "metro", "decline", "outside"];
/**
 * 동네마다 갈리는 시 · 구의 가름. part 는 손님에게 그대로 보이는 글이라 지금의 이름으로만 쓴다 — 무엇으로 가르는지는 표에 함께 있다(규칙 시험 22 가 글과 칸을 맞춘다):
 *   area   지구 이름으로 가르는 곳(경계가 동 이름과 달라 이름으로 단정하지 않는다)
 *   units  동 이름으로 가르는 곳 — 조문이 적은 이름(law)을 지금의 이름으로 옮긴 것: 안(in) · 걸침(split: 이름 → 손님 글의 덧말) · 밖(out) · 지금 없는 이름이 간 곳(gone) · 까닭과 근거(why)
 */
export type Split = { /** 따로 구는 곳의 이름 */ part: string; /** 그 곳의 구역 — 나머지는 반대 */ is: "crowded" | "metro"; area?: string[]; units?: { law: string[]; in: string[]; split?: Record<string, string>; out?: string[]; gone?: Record<string, string[]>; why?: string } };
type ZoneTable = { id: string; checked: string; metro: string[]; crowded: Record<string, "*" | string[]>; mixed: Record<string, Record<string, Split>>; decline: Record<string, string[]>; names: Record<Zone, string>; sources: Array<{ name: string; url: string }>; watch: Watch[]; recheck?: Watch[] };

const ZONES = zonesRaw as unknown as ZoneTable;
/** 구역 표의 이름 — 이 표가 숨겨지면(held) 지역으로 판정하는 줄은 모두 보이지 않는다 */
export const PLACE_ZONES_ID = ZONES.id;
export const ZONE_WATCH: readonly Watch[] = ZONES.watch;
/** 바탕 글의 판(권역을 정하는 시행령 · 동 이름을 정하는 조례) — 바뀌면 숨기지는 않고 날마다 확인이 빨강이 된다(별표를 다시 읽어 견준다) */
export const ZONE_RECHECK: readonly Watch[] = ZONES.recheck ?? [];
export const ZONE_SOURCES: ReadonlyArray<{ name: string; url: string }> = ZONES.sources;

/** 주소 → 구역. 지역을 모르면 null */
export function zoneOf(place: Place | null | undefined): Zone | null {
  if (!place?.sido) return null;
  const { sido, unit } = place;
  if (!ZONES.metro.includes(sido)) return "outside";
  const crowded = ZONES.crowded[sido];
  if (crowded === "*") return "crowded";
  if (!unit) return "span";
  if (crowded?.includes(unit)) return "crowded";
  if (ZONES.mixed[sido]?.[unit]) return "mixed";
  if (ZONES.decline[sido]?.includes(unit)) return "decline";
  return "metro";
}
/** 동네마다 갈리는 시 · 구의 가름 — 그 밖에는 null */
export const zoneSplit = (place: Place | null | undefined): Split | null => (place?.unit ? ZONES.mixed[place.sido]?.[place.unit] ?? null : null);
export const zoneName = (zone: Zone) => ZONES.names[zone];
export const otherOf = (zone: "crowded" | "metro"): BaseZone => (zone === "crowded" ? "metro" : "crowded");
/** 그 구역이 걸치는 바탕 구역 — 갈리는 시 · 구는 둘, 시도 전체는 그 시도에 있는 것 모두 */
export function basesOf(zone: Zone, sido?: string): BaseZone[] {
  if (zone === "mixed") return ["crowded", "metro"];
  if (zone === "span") return ["crowded", "metro", ...(sido === undefined || ZONES.decline[sido]?.length ? (["decline"] as const) : [])];
  return [zone];
}
export const uniq = (values: readonly number[]) => [...new Set(values)].sort((a, b) => a - b);
/** 값 → 글: 하나 '50%' · 둘 '75% 또는 100%'(꼬리표는 '75~100%') · 셋부터 '25~70%' */
export const percent = (rates: readonly number[], style: "line" | "tag") => (rates.length === 1 ? `${rates[0]}%` : rates.length === 2 && style === "line" ? `${rates[0]}% 또는 ${rates[1]}%` : `${rates[0]}~${rates.at(-1)}%`);

/*
 * 지역 고르기 카드에 실리는 혜택 — 서버가 세금 표에서 계산해 싣는다(lib/facts/benefits.ts regionBenefit · 오늘 날짜의 판).
 *   legend  창 맨 위 한 줄(숫자가 무엇이고 어떤 조건인지) · summary  카드의 한 줄 · main  구역마다 조건을 채웠을 때의 비율(%)
 * 화면은 main 과 구역 표만으로 줄마다 꼬리표를 만든다(zoneTag) — 시군구 250여 줄의 글을 카드에 싣지 않는다.
 */
export type RegionBenefit = { id: string; legend: string; summary: string; main: Record<BaseZone, number[]> };
/** 줄 꼬리표 — '50%' · '50~75%'. 구역을 모르면 빈 글 */
export function zoneTag(main: Record<BaseZone, readonly number[]>, sido: string, unit?: string): string {
  const zone = zoneOf({ sido, ...(unit ? { unit } : {}) } as Place);
  if (!zone) return "";
  const rates = uniq(basesOf(zone, sido).flatMap((base) => main[base] ?? []));
  return rates.length ? percent(rates, "tag") : "";
}
const plain = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max && !/[<>\u0000-\u001f]/.test(value);
/** 저장소 · 서버 답에서 온 값 거르기 — 모양이 하나라도 다르면 통째로 버린다(카드는 혜택 없이 그려진다) */
export function cleanRegionBenefit(value: unknown): RegionBenefit | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { id, legend, summary, main } = value as Record<string, unknown>;
  if (typeof id !== "string" || !/^[a-z0-9-]{3,60}$/.test(id) || !plain(legend, 120) || !plain(summary, 120) || !main || typeof main !== "object") return undefined;
  const clean = {} as Record<BaseZone, number[]>;
  for (const zone of BASE_ZONES) {
    const rates = (main as Record<string, unknown>)[zone];
    if (!Array.isArray(rates) || rates.length < 1 || rates.length > 6 || !rates.every((rate) => Number.isInteger(rate) && rate >= 0 && rate <= 100)) return undefined;
    clean[zone] = uniq(rates as number[]);
  }
  return { id, legend, summary, main: clean };
}
