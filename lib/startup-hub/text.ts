import type { HubCase, HubSource } from "./types";

/*
 * 창업 정보 네 칸(지원사업 · 성공 사례 · 투자 · 배우기)의 글 한 곳. 찾아보기 폴더 밖에 둔다 —
 *   그 폴더의 글은 투자 낱말 검사(lib/reward-words.ts · 예시 사업 펀딩은 보상형 하나)를 받는다. 여기는 공식 자료를 읽는 칸이라 낱말은 쓰되,
 *   권하는 말 · 이어 주는 말 · 버는 돈을 약속하는 말은 scripts/startup-hub.test.ts 가 막는다.
 */
export type HubTab = "support" | "cases" | "invest" | "learn";
export const HUB_TABS: ReadonlyArray<{ id: HubTab; label: string; /** 무엇이 있는지 한 줄 — 칸을 고르는 창에서 */ line: string }> = [
  { id: "support", label: "지원사업", line: "지금 신청받는 나라 지원금과 교육" }, { id: "cases", label: "성공 사례", line: "실제 회사가 해낸 일과 숫자" },
  { id: "invest", label: "투자", line: "요즘 투자금이 가는 곳" }, { id: "learn", label: "배우기", line: "처음 사업할 때 자주 묻는 것" },
];
/** 주소 끝 — #startup(첫 칸) · #startup/cases … */
export const hubTabOf = (hash: string, support: boolean): HubTab => {
  const id = hash.match(/^#startup\/([a-z]+)/)?.[1];
  const tab = HUB_TABS.find((item) => item.id === id)?.id ?? "support";
  return tab === "support" && !support ? "cases" : tab;
};
export const hubTabs = (support: boolean) => HUB_TABS.filter((item) => support || item.id !== "support");

const KINDS: Record<HubCase["kind"], string> = { first: "작은 가게", award: "수상", unicorn: "1조 원 기업", listed: "상장" };
export const HUB_CASE_KINDS: ReadonlyArray<{ id: HubCase["kind"]; label: string }> = (["first", "award", "unicorn", "listed"] as const).map((id) => ({ id, label: KINDS[id] }));

export const HUB_TEXT = {
  tabs: "창업 정보", all: "전체", more: "더 보기", fold: "접기", read: "읽음", askThis: "이 일 맡기기",
  source: "출처", checked: (day: string) => `${day} 확인`,
  caseList: "성공 사례", listedNote: "상장은 이익이 난다는 뜻이 아니에요",
  yearTitle: "해마다 받은 투자", yearUnit: "조 원", sectorTitle: "어디에 투자했나", sectorNote: "많이 받은 다섯 업종 · 올해 1~9월",
  statTitle: "함께 볼 숫자", stepTitle: "투자받는 순서", whoTitle: "누가 투자하나", whoLine: (count: number) => `처음 시작한 회사에 투자하는 ${count}곳`,
  region: "지역", kind: "종류", none: "맞는 곳이 없어요", official: "공식 목록",
  investNote: "오늘창업은 투자를 권하거나 이어 주지 않아요. 나라에서 낸 자료만 모았어요.",
  lessonTitle: "첫 사업자를 위한 7가지", minutes: (n: number) => `${n}분`, numberTitle: "숫자로 보는 창업", paperTitle: "연구로 확인된 것", classTitle: "무료 강의", original: "원문",
  tune: "맞추기", own: "내 조건", ownLine: "넣으면 맞는 것부터 보여드려요", see: (count: number) => `${count.toLocaleString("ko-KR")}개 보기`, others: "다른 것도 보기", tasks: "맡길 일",
  fitClear: "지우기", fitClose: "닫기",
  fitLine: "고른 것과 본 것에 맞춰 순서를 바꿔요.",
  recent: "최근에 본 일", because: (field: string) => `자주 보신 ${field}부터 보여드려요`,
  take: "가져와서 고치기", share: "공유", shared: "주소를 복사했어요", shareFailed: "주소를 복사하지 못했어요",
  photoNote: "사진은 AI로 그렸어요",
} as const;

/** 다시 확인할 날이 지난 자료는 화면에 내지 않는다 — 오래된 숫자를 지금 것처럼 보이지 않게 */
export const hubFresh = <T extends { source: HubSource }>(items: readonly T[], today: string): T[] => items.filter((item) => item.source.recheckBy >= today);
/** 출처 한 줄 — 이름 · 자료가 나온 날 · 우리가 확인한 날 */
export const hubSourceLine = (source: HubSource) => `${source.name} · ${source.date.replaceAll("-", ".")} · ${HUB_TEXT.checked(source.checkedAt.replaceAll("-", "."))}`;
