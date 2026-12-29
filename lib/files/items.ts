/*
 * 보관함(/plan/files) '파일' 칸의 목록 — 이 계정의 사업마다 이미 있는 결과물만, 누르면 그 결과 화면으로.
 *   사업계획서  본문이 있는 장이 하나라도 있으면(/plan/document)
 *   홈페이지    만든 홈페이지가 있으면(초안 · 공개 — /api/plan/landing 이 알려 준 상태, /plan/homepage)
 *   시작 준비   계획서가 있으면(실행판은 계획서에서 나온다 — /plan/agent)
 * 서류 묶음은 아직 서버 메모리에만 있어(lib/talk/server.ts) 목록에 넣지 않는다.
 * 날짜 묶음은 한국 시각으로 오늘 · 어제 · M월 D일, 새 사업이 위. 규칙 시험: scripts/five-tabs-measured.test.ts
 * 누르면 그 결과가 열린다 — 여는 방법은 주소가 정한다(opensInSheet): 옛 화면 주소(계획서 · 홈페이지)는 링크로 두면 대화 틀(TalkFrame)이
 *   대화의 일로 바꿔 "홈페이지 만들어 줘"를 보낸다(말 한 번 = 비용 · 파일은 안 열림 — 2026-12-29 운영 앱 점검). 그래서 이 화면 위 시트로 연다.
 *   규칙 시험: scripts/rule-files-open-result.test.ts · 화면 scripts/ui-rules.d/files-open-result.mjs
 * 줄 이름(사업 이름에서 나옴)의 숨은 방향 글자는 지운다(명세 05 R-SHARE-2, lib/text/bidi.ts — 규칙 시험 scripts/bidi-names.test.ts)
 */
import { talkLinkAction } from "../talk/talk-links";
import { stripBidiControls } from "../text/bidi";

export type FilePlan = { id: string; title: string; updatedAt: string; sections: Record<string, { markdown?: string } | undefined> };
export type FileKind = "plan" | "homepage" | "prep";
export type FileItem = { key: string; kind: FileKind; title: string; /** 사업 이름만 — 연 시트의 제목(종류는 안쪽 화면이 말한다) */ name: string; href: string; at: number };
export type HomepageState = "published" | "draft" | "none" | null | undefined;

const KIND_TITLE: Record<FileKind, string> = { plan: "사업계획서", homepage: "홈페이지", prep: "시작 준비" };
const KIND_PATH: Record<FileKind, string> = { plan: "/plan/document", homepage: "/plan/homepage", prep: "/plan/agent" };

export function fileItems(plans: FilePlan[], homepages: Record<string, HomepageState>): FileItem[] {
  const items: FileItem[] = [];
  const sorted = [...plans].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  for (const plan of sorted) {
    const hasPlan = Object.values(plan.sections ?? {}).some((section) => Boolean(section?.markdown?.trim()));
    const hasHomepage = homepages[plan.id] === "published" || homepages[plan.id] === "draft";
    const kinds: FileKind[] = [...(hasPlan ? ["plan" as const] : []), ...(hasHomepage ? ["homepage" as const] : []), ...(hasPlan ? ["prep" as const] : [])];
    const name = stripBidiControls(plan.title).trim() || "내 사업";
    for (const kind of kinds) items.push({ key: `${plan.id}:${kind}`, kind, title: `${name} ${KIND_TITLE[kind]}`, name, href: `${KIND_PATH[kind]}?planId=${encodeURIComponent(plan.id)}`, at: Date.parse(plan.updatedAt) || 0 });
  }
  return items;
}

/** 이 주소를 링크로 두면 대화 틀이 대화의 일로 바꾸나 — 그렇다면 결과물 시트로 연다. 표는 lib/talk/talk-links.ts 하나 */
export const opensInSheet = (href: string): boolean => talkLinkAction(href) !== null;

const KST = 9 * 3600_000;
const koreaDay = (at: number) => Math.floor((at + KST) / 86400_000);

/** 날짜 묶음 — 새 것이 위로 정렬된 줄(보관함 파일 · 결과물 lib/artifacts/files.ts)을 오늘 · 어제 · M월 D일로 */
export function fileGroups<T extends { at: number }>(items: T[], now = Date.now()): Array<{ label: string; items: T[] }> {
  const groups: Array<{ label: string; items: T[] }> = [];
  for (const item of items) {
    const diff = koreaDay(now) - koreaDay(item.at);
    const day = new Date(item.at + KST);
    const label = diff <= 0 ? "오늘" : diff === 1 ? "어제" : `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일`;
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(item); else groups.push({ label, items: [item] });
  }
  return groups;
}

/** /api/plan/landing 이 돌려준 홈페이지(없으면 null) — 상태와 가장 최근 판의 사진만 본다 */
export type FileSite = { status?: string; versions?: Array<{ config?: { heroImageUrl?: unknown; images?: unknown } | null }> } | null | undefined;
export type MediaItem = { key: string; src: string; title: string; name: string; href: string };

export function siteState(site: FileSite): HomepageState {
  return site ? (site.status === "published" ? "published" : "draft") : "none";
}

/** '미디어' 칸 — 홈페이지에 넣은 사진(첫 화면 사진 + 칸별 사진). 예시 사진 · 빈 값 · 같은 사진은 뺀다 */
export function siteMedia(planId: string, title: string, site: FileSite, placeholder: (url: string) => boolean): MediaItem[] {
  const config = site?.versions?.[0]?.config;
  if (!config) return [];
  const images = config.images && typeof config.images === "object" ? Object.values(config.images as Record<string, unknown>) : [];
  const urls = [config.heroImageUrl, ...images].filter((url): url is string => typeof url === "string" && /^(https:\/\/|\/(?!\/))/.test(url) && !placeholder(url));
  const name = stripBidiControls(title).trim() || "내 사업";
  return [...new Set(urls)].map((src, index) => ({ key: `${planId}:${index}`, src, title: `${name} 홈페이지 사진`, name, href: `/plan/homepage?planId=${encodeURIComponent(planId)}` }));
}
