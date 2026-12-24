import type { HubPlace, HubSource, HubStat } from "./types";
import tips from "./tips.json";

/*
 * 투자 — 얼마가 어디로 갔는지, 누가 투자하는지. 정보만 싣는다: 투자를 권하거나 이어 주지 않는다
 *   (자본시장법 제6조 · 제11조 · 제117조의3 — 중개 · 자문 · 온라인 모집은 인가 · 등록한 곳만 한다).
 *   해마다 · 업종 숫자는 같은 기준(벤처투자회사 · 조합 + 신기술금융)끼리만 견준다. 벤처투자종합포털의 업종표(벤처투자회사 · 조합만)는 기준이 달라 섞지 않는다.
 *   업종은 보도자료에 나온 다섯뿐이라 '많이 받은 다섯 업종'이라고 쓴다(더해서 전체처럼 보이지 않게).
 * 규칙 시험: scripts/startup-hub.test.ts
 */
const gov = (newsId: string, date: string): HubSource => ({ name: "중소벤처기업부 보도자료", url: `https://www.korea.kr/briefing/pressReleaseView.do?newsId=${newsId}`, date, checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "text" });
const NOW: HubSource = { name: "중소벤처기업부 보도자료", url: "https://m.korea.kr/briefing/pressReleaseView.do?newsId=156789863", date: "2026-11-19", checkedAt: "2026-12-25", recheckBy: "2027-03-31", use: "text" };
const Y2023 = gov("156616172", "2024-02-20");

/** 올해 — 화면 맨 위의 큰 숫자 */
export const HUB_INVEST_NOW = { value: "12조 6,248억 원", label: "올해 1~9월 스타트업이 받은 투자", change: "지난해 같은 때보다 28.4% 늘었어요", source: NOW } as const;
/** 해마다(조 원) — 올해는 아홉 달치라 막대에 '1~9월'을 붙인다 */
export const HUB_INVEST_YEARS: ReadonlyArray<{ year: string; value: number; partial?: string; source: HubSource }> = [
  { year: "2021", value: 15.9, source: { name: "정책브리핑 · 중소벤처기업부", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148959558", date: "2026-02-13", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "text" } },
  { year: "2022", value: 12.5, source: Y2023 },
  { year: "2023", value: 10.9, source: Y2023 },
  { year: "2024", value: 11.9, source: gov("156673996", "2025-02-12") },
  { year: "2025", value: 13.6, source: gov("156744828", "2026-02-13") },
  { year: "2026", value: 12.6, partial: "1~9월", source: NOW },
];
/** 많이 받은 다섯 업종(억 원) */
export const HUB_INVEST_SECTORS: ReadonlyArray<{ name: string; say: string; value: number; share: string }> = [
  { name: "ICT 서비스", say: "앱 · 온라인 서비스", value: 25061, share: "19.9%" },
  { name: "전기 · 기계 · 장비", say: "로봇 · 부품", value: 22447, share: "17.8%" },
  { name: "바이오 · 의료", say: "약 · 의료기기", value: 19174, share: "15.2%" },
  { name: "ICT 제조", say: "반도체 · 전자기기", value: 15952, share: "12.6%" },
  { name: "화학 · 소재", say: "새 소재", value: 10032, share: "7.9%" },
];

export const HUB_INVEST_STATS: readonly HubStat[] = [
  { id: "young", value: "2조 5,476억 원", label: "창업 3년이 안 된 회사가 받은 투자", note: "지난해 같은 때보다 47.6% 늘었어요", source: NOW },
  { id: "average", value: "37억 원", label: "투자받은 회사 하나가 받은 돈(평균)", note: "큰 투자가 평균을 끌어올려요", source: NOW },
  { id: "local", value: "1조 5,199억 원", label: "수도권 밖의 회사가 받은 투자", note: "지난해 같은 때보다 66.7% 늘었어요 · 맨 위 숫자와 세는 범위가 달라요", source: { name: "정책브리핑 · 중소벤처기업부", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148975903", date: "2026-11-17", checkedAt: "2026-12-25", recheckBy: "2027-03-31", use: "text" } },
];

/** 투자받는 순서 — 단계마다 누가 보는지. 금액은 적지 않는다(회사마다 다르고 공식 통계가 없다) */
export const HUB_INVEST_STEPS: ReadonlyArray<{ id: string; title: string; line: string }> = [
  { id: "own", title: "내 돈 · 지원사업", line: "갚지 않아도 되는 지원사업부터 봐요" },
  { id: "ac", title: "창업기획자", line: "아주 처음인 회사에 투자하고 함께 다듬어요" },
  { id: "vc", title: "벤처투자회사", line: "팔리기 시작한 회사에 더 크게 투자해요" },
  { id: "list", title: "상장", line: "누구나 그 회사 주식을 살 수 있게 돼요" },
];

const VCS = "https://www.vcs.go.kr/web/portal/statistics/list";
export const HUB_INVEST_PLACES: readonly HubPlace[] = [
  { id: "vcs", name: "벤처투자종합포털", line: "등록된 투자회사와 투자 통계", url: VCS, source: { name: "벤처투자종합포털", url: VCS, date: "2026-12-25", checkedAt: "2026-12-25", recheckBy: "2027-06-30", use: "fact" } },
];

export type HubInvestor = { name: string; kind: string; region: string; fields: readonly string[] };
export const HUB_INVESTORS: readonly HubInvestor[] = tips.items;
export const HUB_INVESTORS_SOURCE: HubSource = { name: "TIPS 운영사 소개", url: tips.source, date: tips.checkedAt, checkedAt: tips.checkedAt, recheckBy: tips.recheckBy, use: "fact" };
/** 지역마다 몇 곳 — 많은 순(같으면 이름순) */
export const hubInvestorRegions = (list: readonly HubInvestor[] = HUB_INVESTORS): Array<{ region: string; count: number }> => {
  const counts = new Map<string, number>();
  for (const item of list) counts.set(item.region, (counts.get(item.region) ?? 0) + 1);
  return [...counts].map(([region, count]) => ({ region, count })).sort((a, b) => b.count - a.count || a.region.localeCompare(b.region, "ko"));
};
