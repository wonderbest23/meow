import type { BrainwaveNode } from "../../components/brainwave-page";
import { createLandingDraft, isFallbackSubheadline, type LandingDraft, type LandingSiteRecord } from "../landing/domain";
import { businessTemplateDefaults } from "../landing/brainwave/business-content";
import { TEST_VALUE, usablePhone } from "../landing/local-business-jsonld";
import { CS_REPLY_LIMITS } from "./config";
import { normalizeText } from "./mask";

/*
 * 답 초안의 근거 — 손님이 지금 홈페이지에서 볼 수 있는 내용만.
 *   공개한 판(published)만 읽는다 — 편집 중인 초안은 손님이 본 적 없는 말이라 쓰지 않는다.
 *   빈칸을 메운 기본 문구('가격 상담' · '문의 후 안내' · 기본 장점 셋 · 기본 자주 묻는 질문 · '○○을 위한 △△입니다.' · 칸 제목)는 사실이 아니다 — 뺀다.
 *   숨긴 자리와 숨긴 섹션의 하위 글은 뺀다(손님에게 안 보인다).
 *   대표자 이름 · 사업자등록번호 · 통신판매업 번호는 답에 쓸 일이 없다 — 보내지 않는다.
 */
export function publishedConfig(site: Pick<LandingSiteRecord, "status" | "publishedVersion" | "versions">): LandingDraft | null {
  if (site.status !== "published" || site.publishedVersion === null) return null;
  return site.versions.find((version) => version.version === site.publishedVersion)?.config ?? null;
}

const clean = (value: string | undefined | null) => normalizeText(value ?? "").replace(/[ \t]+/g, " ").trim();
const real = (value: string | undefined | null) => { const text = clean(value); return text.length >= 2 && !TEST_VALUE.test(text) ? text : ""; };
/** 영업시간 — '12/24 임시 휴무'처럼 시험값 낱말이 사실 속에 든 줄은 남기고, 숫자 없는 자리 채움('미정' · '테스트')만 뺀다 */
const hours = (value: string | undefined | null) => { const text = clean(value); return text.length >= 2 && (/\d/.test(text) || !TEST_VALUE.test(text)) ? text : ""; };

/** 빈칸을 메운 문구(사업마다 같은 말) — 이 사업 이름으로 새로 만든 홈페이지의 값과 같으면 사실이 아니다 */
function defaultsFor(config: LandingDraft) {
  const base = createLandingDraft({ title: config.businessName, oneLiner: "", customer: "", model: "" });
  return {
    price: new Set(["가격 상담", "문의 후 안내", base.priceLabel]),
    offerTitle: new Set([base.offerTitle]),
    offerDescription: new Set([base.offerDescription]),
    benefits: new Set(base.benefits.map((item) => `${item.title}|${item.description}`)),
    faq: new Set(base.faq.map((item) => `${item.question}|${item.answer}`)),
    labels: businessTemplateDefaults({ businessName: config.businessName, offer: "", description: "", customer: "", price: "", cta: "", image: "" }),
  };
}

/** 숨긴 노드와 그 하위 노드 id 전부 */
export function hiddenNodeIds(root: BrainwaveNode | null, hidden: readonly string[]): Set<string> {
  const out = new Set(hidden);
  if (!root || !hidden.length) return out;
  const walk = (node: BrainwaveNode, inside: boolean) => {
    const here = inside || Boolean(node.id && hidden.includes(node.id));
    if (here && node.id) out.add(node.id);
    for (const child of node.ch ?? []) walk(child, here);
  };
  walk(root, false);
  return out;
}

export type FactsInput = { config: LandingDraft; tree: BrainwaveNode | null };

export function buildFacts({ config, tree }: FactsInput, limit: number = CS_REPLY_LIMITS.factsChars): string {
  const defaults = defaultsFor(config);
  const lines: string[] = [];
  const add = (label: string, value: string | undefined | null) => { const text = clean(value); if (text) lines.push(`${label}: ${text}`); };
  const name = real(config.businessName);
  add("가게 이름", name);
  const headline = clean(config.headline);
  if (headline && headline !== name) add("한 줄 소개", headline);
  if (!isFallbackSubheadline(config.subheadline)) add("설명", config.subheadline);
  add("영업시간", hours(config.openHours));
  const address = real(config.businessAddress);
  if (/\d/.test(address)) add("주소", address);
  add("전화", usablePhone(config.businessPhone ?? "") ?? "");
  add("메일", real(config.businessEmail));
  const contact = config.contact;
  if (contact) {
    add("카카오톡 채널", contact.kakaoUrl);
    add("예약 주소", contact.bookingUrl);
    add("온라인 가게 주소", contact.storeUrl);
    add("인스타그램", contact.instagramUrl);
  }
  if (!defaults.price.has(clean(config.priceLabel))) add("가격", config.priceLabel);
  if (!defaults.offerTitle.has(clean(config.offerTitle))) add("대표 상품 · 서비스", config.offerTitle);
  if (!defaults.offerDescription.has(clean(config.offerDescription))) add("상품 · 서비스 설명", config.offerDescription);
  for (const item of config.benefits ?? []) if (!defaults.benefits.has(`${item.title}|${item.description}`)) add("특징", `${item.title} — ${item.description}`);
  for (const item of config.faq ?? []) if (!defaults.faq.has(`${item.question}|${item.answer}`)) add("자주 묻는 질문", `${item.question} → ${item.answer}`);
  add("환불 · 취소 규정", config.refundPolicy);
  const brainwave = config.pageData?.brainwave;
  // 숨긴 자리가 있는데 홈페이지 나무가 없으면 어느 글이 숨긴 섹션 아래인지 모른다 — 홈페이지 글은 하나도 넣지 않는다(닫힌 쪽 · 2026-12-20 독립 대조 6차)
  if (brainwave && (tree || !(brainwave.hidden ?? []).length)) {
    const hidden = hiddenNodeIds(tree, brainwave.hidden ?? []);
    const seen = new Set(lines.map((line) => line.slice(line.indexOf(": ") + 2)));
    for (const [id, raw] of Object.entries(brainwave.texts ?? {})) {
      const text = clean(raw);
      if (hidden.has(id) || text.length < 2 || defaults.labels.has(text) || seen.has(text) || /^\d{1,2}$/.test(text)) continue;
      seen.add(text);
      lines.push(`홈페이지 글: ${text}`);
    }
  }
  let out = "";
  for (const line of lines) {
    if (out.length + line.length + 1 > limit) break;
    out += `${line}\n`;
  }
  return out.trim();
}
