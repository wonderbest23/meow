"use client";

import { appendixFromDraft, PublicAppendixPreview } from "./public-appendix-preview";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, PauseCircle, Pencil, Rocket, Save, Share2, Target } from "lucide-react";
import { applyContactMethod, CONTACT_METHOD_INFO, CONTACT_METHODS, contactHref, DEFAULT_CONTACT, draftPhone, normalizeWebUrl, quickActions, type LandingContact } from "../lib/landing/contact-method";
import { landingEmailIssue, landingSlugIssue, privacyPolicyWithContact, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { unansweredCount, useInquiries } from "../app/plan/inquiries/use-inquiries";
import { isLiveUpToDate } from "../lib/landing/save-contract";
import { LandingBlocksRenderer } from "./landing-blocks";
import { LandingDomainConnector } from "./landing-domain-connector";
import { HomepageAlertSettings } from "./homepage-alert-settings";
import { InquiryReplySwitch } from "./inquiry-reply-switch";
import { TalkTalkConnect } from "./talktalk-connect";
import { KakaoConnect } from "./kakao-connect";
import { HomepageExpertConsult } from "./homepage-expert-consult";
import { homepageWorkDoor } from "../lib/landing/homepage-work";
import { homepageWorkAsks, homepageWorkFold, HomepageWorkOffer, homepageWorkPrice, homepageWorkTag, type HomepageWorkAsk, HomepageWorkStatus, useHomepageWork } from "./homepage-work-card";
import { useT } from "../lib/i18n/client";
import { BRAINWAVE_PAGES } from "../lib/landing/brainwave/catalog";
import { homepageMissingInfo } from "../lib/landing/publish-check";
import { StatusBadge } from "./status-badge";
import { applyBusinessContent } from "../lib/landing/page-data";
import PlanLoading, { Spinner } from "../app/plan/PlanLoading";
import { AddressSearchButton } from "./address-search";
import { nativePlatform } from "../lib/native-app";
import { showCopyText } from "./confirm-dialog";
import { FieldError, FieldGroup, FieldHelp, FieldLabel, Select, TextField } from "./app-field";
import "./homepage-kit.css";

/*
 * 킷 페이지 홈페이지 화면.
 *
 * 예전 화면은 옛 블록 편집기 시절의 3단계(디자인 8종 고르기 → 문구 폼 →
 * 사업자)와 '자유 편집' 단추, 포함 안내, 전문가 제작 광고가 한 화면에 쌓여
 * 있었다. 킷 페이지에서는 디자인 고르기·문구 폼이 편집기 안으로 들어갔으니
 * 밖에 남길 것은 넷뿐이다:
 *   1) 페이지 미리보기 + 편집 열기 (주된 행동 하나)
 *   2) 사업자 정보 — 법으로 적어야 하는 것, 공개 전 필수
 *   3) 내 도메인
 *   4) 접수된 문의 — 신청폼으로 들어온 것
 * 저장·공개는 맨 위 한 줄에만 둔다.
 *
 * 2026-12-28(사장님 "총체적으로 다문제지? 규칙도없고, 색상은 왜 선택하며, 2줄까지왜이어지며, 대화로고치기는 왜있으며"):
 *   - 미리보기에는 단추가 하나 — '홈페이지 고치기'. 디자인을 바꾸는 일은 그 안(편집기)에 있고, 색은 디자인을 따라온다. 같은 일을 하는 길을 둘 두지 않는다.
 *   - 나머지는 상자 없는 접는 줄 하나씩. 번호 · 아이콘 상자 · 제목 아래 설명을 두지 않는다.
 *   - 모양은 components/homepage-kit.css 하나(값은 lib/look/tidy.json).
 *   - 공개 전의 /launch/ 주소는 눌러도 404 라서 링크 대신 안내로만 보여 준다.
 */
type Action = "idle" | "saving" | "saved" | "publishing" | "unpublishing";

/* 접는 줄 — 이름 · 지금 상태 · 화살표. 누르면 그 자리에서 펼쳐진다. id 는 왼쪽 목록에서 바로 찾아오는 자리 */
function Fold({ title, tag, badge, children, id }: { title: string; /** 이름 옆 한 낱말 */ tag?: string; badge?: ReactNode; children: ReactNode; id: string }) {
  return (
    <details className="hk-fold" id={id}>
      <summary><strong>{title}{tag ? <> <small>{tag}</small></> : null}</strong>{badge}<ChevronDown size={18} className="hk-fold-chev" aria-hidden /></summary>
      <div className="hk-fold-body">{children}</div>
    </details>
  );
}

/* 방침 '처리 항목' 줄을 실제로 받는 연락처에 맞춘다(사장님이 손댄 문구면 그 줄만 바꾼다) */
function leadPolicyItems(policy: string, phone: boolean, email: boolean): string {
  const items = ["이름", ...(phone ? ["휴대폰 번호"] : []), ...(email ? ["이메일"] : []), "문의 내용"].join(", ");
  return policy.replace(/^2\. 처리 항목: .*$/m, `2. 처리 항목: ${items} 중 신청폼에 표시된 항목`);
}

/** 홈페이지 글에 바로 들어가는 사업 정보 칸 — 고치면 applyBusinessContent 로 곧바로 반영한다 */
const BUSINESS_CONTENT_KEYS: Array<keyof LandingDraft> = ["businessName", "offerTitle", "offerDescription", "priceLabel", "ctaLabel", "heroImageUrl"];

export function contentSourceOf(draft: LandingDraft) {
  return { businessName: draft.businessName, ...(draft.pageData?.businessContent?.headline ? { headline: draft.pageData.businessContent.headline } : {}), offer: draft.offerTitle, description: draft.offerDescription, customer: draft.pageData?.businessContent?.customer ?? "", price: draft.priceLabel, cta: draft.ctaLabel, image: draft.heroImageUrl };
}

/* 공개 전 '채울 것' 목록 — 화면 없이 시험할 수 있게 lib 로 옮겼다(공개 확인창도 같은 목록을 쓴다) */
export { homepageMissingInfo, looksDescriptiveName } from "../lib/landing/publish-check";

/**
 * 가게 이름 바꾸기 — 이름이 들어가는 곳(맨 위 이름 등 자동 문구, 개인정보 '처리 주체')을 함께 바꾼다.
 * 처리 주체는 예전 이름과 같았을 때만 따라 바꾼다(사장님이 따로 적은 법인명 등은 그대로). 직접 고친 홈페이지 글은 그대로 둔다.
 * 예전엔 큰 제목이나 사업 이름 칸을 고쳐도 머리줄·처리 주체·문의 문자에 옛 이름이 남았다(여정 점검 2026-10-22).
 */
export function withBusinessName(draft: LandingDraft, name: string): LandingDraft {
  const old = draft.businessName.trim();
  const controller = draft.privacyController.trim();
  const next: LandingDraft = { ...draft, businessName: name, ...(!controller || controller === old ? { privacyController: name } : {}) };
  const brainwave = next.pageData?.brainwave;
  const landing = Boolean(brainwave && BRAINWAVE_PAGES.some(page => page.id === brainwave.page && page.group === "landing"));
  return next.pageData && landing && name.trim() ? { ...next, pageData: applyBusinessContent(next.pageData, contentSourceOf(next)) } : next;
}

const SR_ONLY = { position: "absolute", width: 1, height: 1, margin: -1, padding: 0, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0 } as const;

export function HomepageKitPanel({
  draft,
  site,
  projectId,
  publicPath,
  action,
  message,
  messageAlert = false,
  onChange,
  onSave,
  onPublish,
  onUnpublish,
  slugError = "",
  slugFocus = 0,
  onOpenEditor,
  onSiteUpdated,
  onSourceApplied,
  aiFill,
  inChrome = false,
  planId,
  nameCandidates = false,
  previewView,
  studio = false,
  pick,
  onAsking,
  headShares = false,
}: {
  /** 머리줄에 [공유]가 있다(작업실) — 여기 또 두지 않는다 */
  headShares?: boolean;
  /** 맨 위 칸이 지금 맡은 일 — 머리줄이 같은 단추를 또 두지 않게 알린다(homepageWorkAsks) */
  onAsking?: (asking: HomepageWorkAsk) => void;
  /** 작업실(PC) 배치 — 미리보기가 카드 끝까지 차고, 아래 '홈페이지 설정' 칸에 접는 줄을 모은다 */
  studio?: boolean;
  /** 대화로 고치기 제안이 떠 있는 동안 바뀔 글(글 자리 id · 지금 글) — 미리보기에서 그 글을 테두리로 짚는다 */
  pick?: { ids: string[]; texts: string[] } | null;
  /** 계획서에 가게 이름 후보가 있고 아직 이름을 정하지 않았는지 — '채울 것'에 가게 이름을 넣는다 */
  nameCandidates?: boolean;
  /** 공개 멈추기 — 손님 주소로 안 열리게(초안·주소는 남는다) */
  onUnpublish?: () => void;
  /** 무료 주소 끝부분 저장 오류(서버·저장 전 확인) — 그 칸 바로 아래에 보인다 */
  slugError?: string;
  /** 바뀌면 사업자 정보 칸을 펼쳐 무료 주소 칸으로 데려간다(저장 오류·공개 뒤 '주소 바꾸기') */
  slugFocus?: number;
  /** 이 홈페이지의 사업 — 6번 전문가 상담 신청에 쓴다 */
  planId?: string | null;
  draft: LandingDraft;
  site: LandingSiteRecord | null;
  projectId: string | null;
  publicPath: string;
  action: Action;
  message: string;
  /** message가 실패·충돌 안내인지 — 낭독기에 alert로 바로 읽힌다(나머지는 status) */
  messageAlert?: boolean;
  onChange: (draft: LandingDraft) => void;
  onSave: () => void;
  onPublish: () => void;
  onOpenEditor: () => void;
  onSiteUpdated: (site: LandingSiteRecord) => void;
  onSourceApplied?: (site: LandingSiteRecord, expectedUpdatedAt: string) => void;
  /** 계획서로 채우기(AI) — 카드·이용 순서·마무리 문구와 업종 사진 */
  /** note — 도는 동안 읽기 프로그램에 알릴 한 줄(없으면 글 채우기 안내). 사진 만들기 때 화면이 넘긴다 */
  aiFill?: { running: boolean; note?: string };
  /** 앱 머리줄(← 홈페이지 · 저장 · 공개) 안에 놓일 때 — 이 패널의 뒤로가기·제목·저장/공개 줄을 빼고 주소 상태만 남긴다 */
  inChrome?: boolean;
  /** 작업실 안 — 미리보기 모양(휴대폰/컴퓨터)을 작업실 머리줄이 정한다. 없으면 휴대폰 모양 */
  previewView?: "mobile" | "pc";
}) {
  /*
   * 앱 안에서는 '내 도메인 연결'(웹에서만 파는 상품 — 앱 결제 상품이 아니다)을 보이지 않는다. 앱에서 결제 단추를 누르면
   * '앱에서 결제할 수 없어요'로 막혔다. 연결된 도메인은 그대로 동작하고, 관리는 웹에서 한다.
   */
  const [inApp, setInApp] = useState(false);
  useEffect(() => { setInApp(nativePlatform() !== null); }, []);
  /*
   * 사업 정보 칸(상호·소개·가격·버튼 문구·대표 사진)을 고치면 홈페이지 글에 바로 넣는다 — 예전엔 '사업 정보 적용' 단추를 따로 눌러야 했다.
   * 직접 고친 글과 사진은 그대로 둔다(applyBusinessContent). 랜딩 템플릿일 때만.
   */
  const update = (patch: Partial<LandingDraft>) => {
    const next = { ...draft, ...patch };
    /* 사업 이름을 고치면 개인정보 '처리 주체'도 같은 이름이었을 때 따라간다 */
    if (patch.businessName !== undefined && (!draft.privacyController.trim() || draft.privacyController.trim() === draft.businessName.trim())) next.privacyController = patch.businessName;
    const brainwave = next.pageData?.brainwave;
    const landing = Boolean(brainwave && BRAINWAVE_PAGES.some(page => page.id === brainwave.page && page.group === "landing"));
    if (next.pageData && landing && next.businessName.trim() && BUSINESS_CONTENT_KEYS.some(key => key in patch)) {
      onChange({ ...next, pageData: applyBusinessContent(next.pageData, contentSourceOf(next)) });
      return;
    }
    onChange(next);
  };
  const busy = action === "saving" || action === "publishing" || action === "unpublishing" || Boolean(aiFill?.running);
  /*
   * 미리보기는 휴대폰 모양이 먼저 — PC 모양은 화면에 다 안 들어와 '눌러서 고치는 건지' 헷갈렸다(사용자 지적).
   * 휴대폰 틀(390px) 안에서는 템플릿이 폭을 보고 스스로 모바일 배치로 그린다.
   */
  const view = previewView ?? "mobile";
  /*
   * '바꿀 곳' 표시 — 제안이 바꿀 글을 미리보기에서 찾아 테두리를 두르고, 컴퓨터 모양이면 그 자리에 이름표를 얹는다.
   * 미리보기에는 글 자리 표시(data-bw-text, 편집기에서만 붙는다)가 없어 지금 글과 똑같은 글을 찾는다 — 단추 안 글이면 단추를 짚는다.
   * 템플릿이 그린 요소에 표시용 속성만 붙인다(글·모양은 건드리지 않는다). 못 찾으면 아무것도 그리지 않는다.
   */
  const previewBodyRef = useRef<HTMLDivElement>(null);
  const [pickBox, setPickBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const pickKey = pick ? JSON.stringify(pick) : "";
  useEffect(() => {
    const body = previewBodyRef.current;
    setPickBox(null);
    if (!body || !pickKey) return;
    const { ids, texts } = JSON.parse(pickKey) as { ids: string[]; texts: string[] };
    const norm = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
    const byText = (text: string) => {
      const want = norm(text);
      if (!want) return [];
      const hits = [...body.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,p,span,a,button,li,strong,em,b,small,div,label")].filter(el => norm(el.textContent) === want);
      /* 가장 안쪽 것만 — 단추·링크 안의 글이면 그 단추를 */
      return hits.filter(el => !hits.some(other => other !== el && el.contains(other))).slice(0, 1)
        .map(el => { const box = el.parentElement?.closest<HTMLElement>("button, a"); return box && body.contains(box) && norm(box.textContent) === want ? box : el; });
    };
    const tagged = ids.flatMap(id => [...body.querySelectorAll<HTMLElement>(`[data-bw-text="${CSS.escape(id)}"]`)]);
    const marked = tagged.length ? tagged : texts.flatMap(byText);
    for (const el of marked) el.setAttribute("data-hk-pick", "");
    const first = marked[0];
    const place = () => {
      if (!first || view === "mobile") { setPickBox(null); return; }
      const outer = body.getBoundingClientRect();
      const rect = first.getBoundingClientRect();
      if (!rect.width && !rect.height) { setPickBox(null); return; }
      setPickBox({ left: rect.left - outer.left - 4, top: rect.top - outer.top - 4, width: rect.width + 8, height: rect.height + 8 });
    };
    place();
    first?.scrollIntoView?.({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    observer?.observe(body);
    return () => { observer?.disconnect(); for (const el of marked) el.removeAttribute("data-hk-pick"); };
  }, [pickKey, view, draft.pageData]);
  /* AI 채우기 진행 — 보통 30초. 몇 초째인지 보여 줘야 언제까지 기다릴지 안다 */
  const [fillSeconds, setFillSeconds] = useState(0);
  useEffect(() => {
    if (!aiFill?.running) { setFillSeconds(0); return; }
    const started = Date.now();
    const timer = window.setInterval(() => setFillSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [aiFill?.running]);
  const published = site?.status === "published";
  const stopped = site?.status === "unpublished";
  /*
   * 무료 주소 끝부분 — 예전엔 한글·띄어쓰기를 소리 없이 지워('Dongne 빵집' → 'dongne') 무엇이 바뀌었는지 몰랐고,
   * 틀린 주소는 저장할 때 맨 위 한 줄로만 알렸다. 이제 적은 그대로 두고 칸 바로 아래에 이유를 보인다.
   * 한글·기호처럼 바로 알 수 있는 것은 적는 동안, 길이·맨 앞뒤 - 는 칸을 떠날 때 알린다.
   */
  const [slugLeft, setSlugLeft] = useState(false);
  // 이메일 형식 안내는 칸을 떠난 뒤에만 보인다(입력 중 'hello@'에서 미리 혼내지 않게)
  const [emailLeft, setEmailLeft] = useState(false);
  const emailMessage = emailLeft ? landingEmailIssue(draft.businessEmail) : "";
  const slugIssue = landingSlugIssue(draft.slug);
  const slugMessage = slugError || (slugIssue && (slugLeft || /[^a-z0-9-]/.test(draft.slug)) ? slugIssue : "");
  const liveSlug = published ? site?.publishedSlug ?? null : null;
  const slugRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!slugFocus) return;
    const timer = window.setTimeout(() => {
      const fold = document.getElementById("hk-business");
      if (fold instanceof HTMLDetailsElement) fold.open = true;
      slugRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      slugRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [slugFocus]);
  /* 홈페이지 제작 · 관리를 맡긴 홈페이지의 지금 단계 */
  const publishedAt = site?.versions.find(version => version.version === site.publishedVersion)?.publishedAt ?? null;
  /* 예시 사업 · 아직 저장 안 된 홈페이지에는 맡기기가 없다 */
  const work = useHomepageWork(projectId && planId ? planId : null, publishedAt), t = useT();
  const workFold = homepageWorkFold(work.view, inApp, t), asking = homepageWorkAsks(work.view, publishedAt);
  /* 권할 상품과 값 — 접힌 줄에서 바로 보인다 */
  const workDoor = homepageWorkDoor(work.view, inApp);
  /* 공개했으면 이 칸이 미리보기 위로 올라온다(2027-01-02 사장님 "시작해" — 막 공개한 손님이 맨 아래까지 내려가야 보였다). 손님이 답할 차례면 그 칸이 먼저 */
  const workUp = Boolean(workFold && planId && published && !asking);
  useEffect(() => { onAsking?.(asking); }, [asking]); // eslint-disable-line react-hooks/exhaustive-deps -- 묻는지가 바뀔 때만 알린다
  const liveUpToDate = isLiveUpToDate(site);
  const [domainReady, setDomainReady] = useState(false);
  /*
   * 주소 끝의 #hk-… 로 왔으면(내 문의의 '번호 등록하러 가기' 등) 그 칸을 펼쳐 내려 준다 —
   * 이 화면은 늦게 그려져 브라우저가 스스로 그 칸을 못 찾고, 칸이 접혀 있으면 찾아도 안 보인다.
   * 맡기는 칸은 서버 답이 와야 이름과 자리가 정해진다 — 답을 기다렸다가 편다(답이 없으면 1.5초 뒤). 한 번 편 뒤에는 공개로 자리가 바뀌어도 다시 펴지 않는다.
   */
  const hashShown = useRef(false), workRead = work.view !== null;
  useEffect(() => {
    let timer = 0;
    const show = (again: boolean) => {
      const id = window.location.hash.slice(1);
      if (!/^hk-[a-z-]+$/.test(id)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const target = document.getElementById(id);
        if (!target || (!again && hashShown.current)) return;
        hashShown.current = true;
        if (target instanceof HTMLDetailsElement) target.open = true;
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }, id === "hk-expert" && !workRead ? 1500 : 150);
    };
    const onHash = () => show(true);
    show(false);
    window.addEventListener("hashchange", onHash);
    return () => { window.clearTimeout(timer); window.removeEventListener("hashchange", onHash); };
  }, [workRead]);
  /* 손님 연락 방법 — 바꾸면 문의 버튼의 이동·글이 한 번에 따라간다(applyContactMethod) */
  const contact = draft.contact ?? DEFAULT_CONTACT;
  const contactInfo = CONTACT_METHOD_INFO[contact.method];
  const setContact = (patch: Partial<LandingContact>) => onChange(applyContactMethod(draft, { ...draft, contact: { ...contact, ...patch } }));
  const setPhone = (value: string) => onChange(applyContactMethod(draft, { ...draft, businessPhone: value, businessContact: value }));
  /* '문의 양식'인데 양식이 꺼져 있으면 손님 문의 버튼이 갈 곳이 없다 — 준비 안 됨으로 알린다 */
  const formOff = contact.method === "form" && !draft.leadCaptureEnabled;
  const contactReady = contactHref(contact, draftPhone(draft)) !== null && !formOff;
  const quickCount = quickActions(contact, draftPhone(draft), draft.leadCaptureEnabled).length;
  /* 공개한 주소 복사·공유 — 오픈하자마자 단골·단지 커뮤니티에 뿌릴 수 있게 */
  const [copied, setCopied] = useState(false);
  const publicUrl = typeof window !== "undefined" && publicPath ? `${window.location.origin}${publicPath}` : publicPath;
  const copyUrl = async () => {
    try { await navigator.clipboard.writeText(publicUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { void showCopyText(publicUrl); }
  };
  const shareUrl = async () => {
    if (typeof navigator.share === "function") { try { await navigator.share({ title: draft.businessName, text: `${draft.businessName} 홈페이지`, url: publicUrl }); return; } catch { return; } }
    await copyUrl();
  };
  /* 접수된 문의 수 — '내 문의'와 같은 목록을 함께 쓴다(따로 무거운 landing API 를 다시 부르지 않는다) */
  const inquiries = useInquiries(Boolean(projectId));
  /* 네이버 톡톡 대화도 이 홈페이지의 문의로 센다(lib/cs-talktalk — 스위치가 꺼지면 빈 목록) */
  const talkLeads = inquiries.talk.filter(item => item.projectId === projectId);
  /* 카카오톡 채널 대화도 같다(lib/cs-kakao) */
  const kakaoLeads = inquiries.kakao.filter(item => item.projectId === projectId);
  const siteLeads = inquiries.items ? inquiries.items.filter(item => item.projectId === projectId) : null;
  const leads = siteLeads ? [...siteLeads, ...talkLeads, ...kakaoLeads] : null;
  const leadsError = inquiries.items ? "" : inquiries.error;
  const openLeads = siteLeads ? unansweredCount(siteLeads, talkLeads, kakaoLeads) : 0;

  /* 공개 전에 비어 있으면 안 되는 것 — 법정 표기 */
  const missing = homepageMissingInfo(draft, { nameCandidates });

  /*
   * 손님 주소 줄 — 공개한 뒤에만. 공개 전 · 멈춤 · 고친 내용은 위쪽 단추 이름(공개하기 · 다시 공개 · 새 버전 공개)이 이미 말한다
   * (2026-12-28 사장님 "아직비공개 공개하면생겨요 이것도 굳이 섹션나뉘어서 보일일이냐고").
   */
  const address = published && publicPath ? <p className="hk-url">
    <span title={publicUrl}>{publicUrl.replace(/^https?:\/\//, "")}</span>
    <span className="hk-url-tools">
      <a className="hk-url-btn" href={publicPath} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden /> 홈페이지 열기</a>
      <button type="button" className="hk-url-btn" aria-label={copied ? "복사됨" : "주소 복사"} title={copied ? "복사됨" : "주소 복사"} onClick={copyUrl}>{copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}</button>
      {headShares ? null : <button type="button" className="hk-url-btn" aria-label="공유" title="공유" onClick={shareUrl}><Share2 size={16} aria-hidden /></button>}
      {onUnpublish ? <button type="button" className="hk-url-btn hk-url-stop" aria-label="공개 멈추기" title="공개 멈추기" disabled={busy} onClick={onUnpublish}>{action === "unpublishing" ? <Spinner /> : <PauseCircle size={16} aria-hidden />}</button> : null}
    </span>
  </p> : null;
  const top = inChrome ? address : (
    <header className="hk-top">
      <a href="/plan/overview" className="hk-back" aria-label="플랜 개요로">←</a>
      <div>
        <h3>내 사업 홈페이지</h3>
        {address}
      </div>
      <div className="hk-actions">
        <button type="button" disabled={busy} onClick={onSave}>{action === "saving" ? <Spinner /> : <Save size={15} />} 저장</button>
        <button type="button" className="hk-primary" data-done={liveUpToDate || undefined} disabled={busy || liveUpToDate} onClick={onPublish}>{action === "publishing" ? <Spinner /> : liveUpToDate ? <Check size={15} /> : <Rocket size={15} />} {liveUpToDate ? "공개됨" : published ? "새 버전 공개" : stopped ? "다시 공개" : "공개하기"}</button>
      </div>
    </header>
  );

  /* 홈페이지 제작 · 관리(2026-12-28) — 맡길 수 있거나 관리받는 중일 때. 만드는 동안은 맨 위 칸이 알리므로 비우고, 그 밖(앱 안 · 아직 안 파는 때)은 전문가 상담 그대로 */
  const expert = workFold && planId ? <Fold id="hk-expert" title={workFold} tag={workDoor ? homepageWorkTag(workDoor.kind, t) : undefined} badge={workDoor ? <span className="hk-fold-price">{homepageWorkPrice(workDoor.amount, t)}</span> : null}><HomepageWorkOffer state={work} planId={planId} inApp={inApp} /></Fold>
    : work.view?.make ? null : <Fold id="hk-expert" title="전문가 상담"><HomepageExpertConsult planId={planId ?? null} /></Fold>;

  /* 접는 줄 — 연락 방법 · 사업자 정보 · 도메인 · 문의 · 맡기기 */
  const rest = <div className="hk-folds">
    {/* 손님 연락 방법 — 문의·예약 버튼과 휴대폰 아래 고정 버튼이 어디로 연결될지 */}
    <Fold id="hk-contact" title="손님 연락 방법"
      badge={<StatusBadge tone={contactReady ? "success" : "warning"}>{contactReady ? contactInfo.label : formOff ? "꺼져 있음" : "입력 필요"}</StatusBadge>}>
      {/* 고를 것이 일곱이라 단추로 늘어놓지 않고 고르는 칸 하나로 — 단추는 세 줄로 넘어갔다 */}
      <FieldLabel><span>문의 버튼을 누르면</span>
        <Select value={contact.method} onChange={(e) => setContact({ method: e.target.value as LandingContact["method"] })} aria-describedby="hk-contact-hint">
          {CONTACT_METHODS.map((method) => <option key={method} value={method}>{CONTACT_METHOD_INFO[method].label}</option>)}
        </Select>
      </FieldLabel>
      <p className="hk-contact-hint" id="hk-contact-hint">{contactInfo.hint}</p>
      {formOff && <p className="hk-contact-warn" role="status">문의 양식이 꺼져 있어요. 아래 ‘사업자 정보’에서 켜 주세요.</p>}
      {contactInfo.field === "phone" ? <FieldLabel><span>전화번호</span><TextField inputMode="tel" value={draft.businessPhone} onChange={(e) => setPhone(e.target.value)} placeholder={contactInfo.placeholder} /></FieldLabel> : null}
      {contactInfo.field && contactInfo.field !== "phone" ? <FieldLabel><span>{contactInfo.label} 주소</span>
        <TextField inputMode="url" value={contact[contactInfo.field]} onChange={(e) => setContact({ [contactInfo.field as string]: e.target.value } as Partial<LandingContact>)}
          onBlur={(e) => setContact({ [contactInfo.field as string]: normalizeWebUrl(e.target.value) } as Partial<LandingContact>)} placeholder={contactInfo.placeholder} />
      </FieldLabel> : null}
      {!contactReady && !formOff ? <p className="hk-contact-warn">{contactInfo.field === "phone" ? "전화번호" : "주소"}를 넣으면 버튼이 연결돼요.{draft.leadCaptureEnabled ? " 그 전까지는 문의 양식으로 연결돼요." : " 지금은 문의 양식도 꺼져 있어 손님이 연락할 곳이 없어요."}</p> : null}
      <label className="hk-switch">
        <input type="checkbox" checked={contact.quickBar} onChange={(e) => setContact({ quickBar: e.target.checked })} />
        <span>휴대폰 화면 아래 고정 버튼 <small>{quickCount ? `손님 휴대폰에 ${quickCount}개가 떠 있어요` : "연락 방법을 넣으면 나타나요"}</small></span>
      </label>
      {contact.quickBar ? <div className="hk-grid">
        {contactInfo.field !== "phone" ? <FieldLabel><span>전화번호</span><TextField inputMode="tel" value={draft.businessPhone} onChange={(e) => setPhone(e.target.value)} placeholder="010-1234-5678" /></FieldLabel> : null}
        {contact.method !== "kakao" ? <FieldLabel><span>카카오톡 채널</span><TextField inputMode="url" value={contact.kakaoUrl} onChange={(e) => setContact({ kakaoUrl: e.target.value })} onBlur={(e) => setContact({ kakaoUrl: normalizeWebUrl(e.target.value) })} placeholder="https://pf.kakao.com/_xxxxx" /></FieldLabel> : null}
        {contact.method !== "booking" ? <FieldLabel><span>예약 페이지</span><TextField inputMode="url" value={contact.bookingUrl} onChange={(e) => setContact({ bookingUrl: e.target.value })} onBlur={(e) => setContact({ bookingUrl: normalizeWebUrl(e.target.value) })} placeholder="https://booking.naver.com/…" /></FieldLabel> : null}
      </div> : null}
      <div className="hk-fold-save">
        <button type="button" disabled={busy} onClick={onSave}>{action === "saving" ? <Spinner /> : null}연락 방법 저장</button>
      </div>
    </Fold>

    <Fold id="hk-business" title="사업자 정보"
      badge={missing.length ? <StatusBadge tone="warning">미입력 {missing.length}개</StatusBadge> : <StatusBadge tone="success" done>완료</StatusBadge>}>
      <div className="hk-grid">
        <FieldLabel><span>사업 이름</span><TextField value={draft.businessName} maxLength={120} onChange={(e) => update({ businessName: e.target.value })} /></FieldLabel>
        <FieldLabel><span>대표자</span><TextField value={draft.businessRepresentative} onChange={(e) => update({ businessRepresentative: e.target.value })} placeholder="사업자등록증과 같은 이름" /></FieldLabel>
        <FieldLabel><span>전화번호</span><TextField type="tel" inputMode="tel" autoComplete="tel" value={draft.businessPhone} onChange={(e) => update({ businessPhone: e.target.value, businessContact: e.target.value })} placeholder="010-0000-0000" /></FieldLabel>
        <FieldLabel><span>이메일</span><TextField type="email" autoComplete="email" value={draft.businessEmail} onChange={(e) => update({ businessEmail: e.target.value })} onBlur={() => setEmailLeft(true)} placeholder="hello@mybusiness.kr" aria-invalid={emailMessage ? true : undefined} aria-describedby={emailMessage ? "hk-email-error" : undefined} />{emailMessage && <small id="hk-email-error" className="hk-slug-error" role="alert">{emailMessage}</small>}</FieldLabel>
        <FieldLabel><span>사업자등록번호</span><TextField inputMode="numeric" value={draft.businessRegistrationNumber} onChange={(e) => update({ businessRegistrationNumber: e.target.value })} placeholder="000-00-00000" /></FieldLabel>
        <FieldLabel><span>통신판매업 신고번호</span><TextField value={draft.mailOrderSalesNumber} onChange={(e) => update({ mailOrderSalesNumber: e.target.value })} placeholder="없으면 비워 두세요" /></FieldLabel>
        <div className="address-field"><FieldLabel><span>사업장 주소</span><TextField value={draft.businessAddress} onChange={(e) => update({ businessAddress: e.target.value })} placeholder="고객 문의를 처리할 수 있는 실제 주소" /></FieldLabel><AddressSearchButton onPick={(picked) => update({ businessAddress: picked.address })} /></div>
        <FieldLabel><span>영업시간</span><TextField value={draft.openHours} onChange={(e) => update({ openHours: e.target.value })} placeholder="예: 평일 09:00–19:00 · 일요일 휴무" /></FieldLabel>
        <div className="hk-switches">
        <label className="hk-switch">
          <input type="checkbox" checked={draft.leadCaptureEnabled} onChange={(e) => update({ leadCaptureEnabled: e.target.checked })} />
          <span>고객 문의 양식 받기 <small>문의는 손님 문의에 모여요</small></span>
        </label>
        {/*
         * 받을 연락처 — 예전 편집 화면에 있던 토글이 사라져 휴대폰 칸을 켤 방법이 없었다. 그래서 '문의자 이름·연락처 문자',
         * 손님 '접수됐어요' 문자, [전화]·[문자] 바로 답하기가 늘 비어 있었다. 켜면 방침의 처리 항목도 함께 맞춘다
         */}
        {draft.leadCaptureEnabled ? <>
          <label className="hk-switch"><input type="checkbox" checked={draft.collectPhone} onChange={(e) => update({ collectPhone: e.target.checked, ...(e.target.checked || draft.collectEmail ? {} : { collectEmail: true }), privacyPolicy: leadPolicyItems(draft.privacyPolicy, e.target.checked, e.target.checked || draft.collectEmail ? draft.collectEmail : true) })} /><span>휴대폰 번호 받기</span></label>
          <label className="hk-switch"><input type="checkbox" checked={draft.collectEmail} onChange={(e) => update({ collectEmail: e.target.checked, ...(e.target.checked || draft.collectPhone ? {} : { collectPhone: true }), privacyPolicy: leadPolicyItems(draft.privacyPolicy, e.target.checked || draft.collectPhone ? draft.collectPhone : true, e.target.checked) })} /><span>이메일 받기</span></label>
        </> : null}
        <label className="hk-switch">
          <input type="checkbox" checked={draft.analyticsEnabled} onChange={(e) => update({ analyticsEnabled: e.target.checked })} />
          <span>방문자 통계 <small>동의한 손님만 세요</small></span>
        </label>
        </div>
        {draft.leadCaptureEnabled ? <FieldLabel><span>개인정보 문의처</span><TextField value={draft.privacyContact} onChange={(e) => update({ privacyContact: e.target.value, privacyPolicy: privacyPolicyWithContact(draft.privacyPolicy, e.target.value) })} placeholder="이메일 또는 전화번호" /></FieldLabel> : null}
        <FieldLabel><span>문의 버튼 문구</span><TextField value={draft.ctaLabel} maxLength={40} onChange={(e) => update({ ctaLabel: e.target.value })} /></FieldLabel>
        <div className="hk-slug-field">
          <FieldLabel htmlFor="hk-slug"><span>무료 주소</span></FieldLabel>
          <FieldGroup className="slug-input"><em>/launch/</em><input id="hk-slug" ref={slugRef} value={draft.slug} maxLength={60} autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url"
            aria-invalid={slugMessage ? true : undefined} aria-describedby="hk-slug-help"
            onChange={(e) => update({ slug: e.target.value.toLowerCase() })} onBlur={() => setSlugLeft(true)} /></FieldGroup>
          {slugMessage
            ? <FieldError id="hk-slug-help" className="hk-slug-note" role="alert">{slugMessage}</FieldError>
            : <FieldHelp id="hk-slug-help" className="hk-slug-note">{liveSlug && liveSlug !== draft.slug
              ? `지금 손님 주소는 /launch/${liveSlug} 예요. 공개하면 주소가 바뀌고 예전 주소로는 열리지 않아요.`
              : "영어 소문자·숫자·- 로 3글자 이상"}</FieldHelp>}
        </div>
      </div>
      {/* 이 칸에서 고친 것을 바로 저장 — 위로 스크롤해 전체 저장을 찾지 않게 */}
      <div className="hk-fold-save">
        <button type="button" disabled={busy} onClick={onSave}>{action === "saving" ? <Spinner /> : null}사업자 정보 저장</button>
      </div>
    </Fold>

    {/* 연결 칸의 자체 제목은 CSS 로 숨긴다(이 줄의 이름과 중복) */}
    {!inApp && <Fold id="hk-domain" title="내 도메인 연결"
      badge={site?.customDomain ? <StatusBadge tone={domainReady ? "success" : "warning"}>{domainReady ? site.customDomain : "연결 확인 중"}</StatusBadge> : null}>
      <LandingDomainConnector
        onReadyChange={setDomainReady}
        projectId={projectId}
        initialCustomDomain={site?.customDomain ?? ""}
        published={Boolean(published)}
        demo={false}
        onSiteUpdated={onSiteUpdated}
      />
    </Fold>}

    {/* 문의 알림 번호 — 문의 목록은 '손님 문의' 화면에 */}
    <Fold id="hk-leads" title="손님 문의"
      badge={leadsError ? <StatusBadge tone="danger">확인 필요</StatusBadge> : leads === null ? <StatusBadge tone="neutral">불러오는 중</StatusBadge> : <StatusBadge tone={openLeads ? "info" : "neutral"}>{openLeads ? `답변 대기 ${openLeads}건` : `${leads.length}건`}</StatusBadge>}>
      <HomepageAlertSettings projectId={projectId} suggestedPhone={draft.businessPhone} />
      <InquiryReplySwitch projectId={projectId} />
      <TalkTalkConnect projectId={projectId} />
      <KakaoConnect projectId={projectId} />
      <a className="hk-inquiries-link" href="/plan/inquiries">받은 문의 보기<ChevronRight size={18} aria-hidden /></a>
    </Fold>

    {workUp ? null : expert}
  </div>;

  return (
    <section className="hk" aria-busy={busy} data-studio={studio || undefined}>
      {/* AI 채우기·저장·공개 중에는 입력 칸을 잠근다 — 예전엔 입력이 받아지는 것처럼 보였지만 고친 글이 조용히 버려졌다 */}
      <fieldset className="hk-lock" disabled={busy}>
      {!studio && top}
      {message ? <p className="hk-msg">{message}</p> : null}
      {/* 낭독기 알림 — 늘 붙어 있는 칸에 넣어야 빠짐없이 읽힌다(내용과 같이 생기는 칸은 놓칠 때가 있다). 실패·충돌은 alert로 */}
      <span style={SR_ONLY} role="status" aria-live="polite">{messageAlert ? "" : message}</span>
      <span style={SR_ONLY} role="alert">{messageAlert ? message : ""}</span>

      <HomepageWorkStatus state={work} busy={busy} publishedAt={publishedAt} onPublish={onPublish} />
      {workUp ? <div className="hk-folds">{expert}</div> : null}

      {/* 미리보기 하나와 그 아래 단추 하나 — 디자인을 바꾸는 일은 '홈페이지 고치기' 안에, 색은 디자인을 따라온다 */}
      <div className="hk-mock" id="hk-preview">
        {/* 미리보기 안에 킷 템플릿의 <button>·<input> 이 있어서 <button> 으로 감싸면 invalid HTML(하이드레이션 오류) */}
        <div role="button" tabIndex={busy ? -1 : 0} aria-disabled={busy} aria-busy={aiFill?.running || undefined} ref={previewBodyRef} className={`hk-preview-body ${view === "mobile" ? "hk-preview-phone" : ""}`} onClick={() => { if (!busy) onOpenEditor(); }} onKeyDown={(e) => { if (!busy && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpenEditor(); } }} aria-label="홈페이지 수정">
          {/* 미리보기 속 단추·입력칸은 진짜가 아니다 — inert로 Tab·낭독기에서 빼고, 바깥 '홈페이지 고치기' 단추 하나만 남긴다(휴대폰 틀은 스크롤되게 틀 안쪽에만) */}
          {view === "mobile"
            ? <div className="hk-phone"><div inert aria-hidden="true"><LandingBlocksRenderer data={draft.pageData!} /><PublicAppendixPreview appendix={appendixFromDraft(draft)} /></div></div>
            : <div inert aria-hidden="true"><LandingBlocksRenderer data={draft.pageData!} /><PublicAppendixPreview appendix={appendixFromDraft(draft)} /></div>}
          {/* AI가 채우는 동안 — 다른 화면과 같은 로딩 모양으로, 몇 초째인지 함께 */}
          {/* 대화로 고칠 곳 — 제안 카드가 떠 있는 동안 그 글 위에 '바꿀 곳' 표시(컴퓨터 모양에서만 이름표, 휴대폰 틀은 테두리만) */}
          {pickBox ? <span className="hk-target" aria-hidden="true" style={{ left: pickBox.left, top: pickBox.top, width: pickBox.width, height: pickBox.height }}><span className="hk-target-label"><Target size={12} /> 수정할 부분</span></span> : null}
          {aiFill?.running ? <div className="hk-preview-loading">
            <PlanLoading note={aiFill.note ?? `AI가 계획서를 읽고 홈페이지를 채우고 있어요. 보통 30초쯤 걸려요 · ${fillSeconds}초`} />
          </div> : null}
        </div>
        {!studio && <button type="button" className="hk-mock-edit" disabled={busy} onClick={onOpenEditor}><Pencil size={16} aria-hidden /> 홈페이지 수정</button>}
      </div>
      {studio ? <div className="hk-studio-settings">
        <p className="hk-studio-settings-head">홈페이지 설정</p>
        {top}
        {rest}
      </div> : rest}
      </fieldset>
    </section>
  );
}
