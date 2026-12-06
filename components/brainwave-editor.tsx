"use client";

import { PublicAppendixPreview, type PublicAppendix } from "./public-appendix-preview";
import { TOKEN_PACK_AMOUNT } from "../lib/payments/domain";
import { phoneDigits } from "../lib/landing/contact-method";
import { themeStyle } from "../lib/landing/themes";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Image as ImageIcon, LayoutTemplate, List, LoaderCircle, Monitor, Pencil, Plus, Redo2, RotateCcw, Rows3, Save, Smartphone, Sparkles, Trash2, Type, Undo2, Upload, X } from "lucide-react";
import type { LandingPageData } from "../lib/landing/page-data";
import { BRAINWAVE_PAGES } from "../lib/landing/brainwave/catalog";
import { BrainwaveTemplatePicker } from "./brainwave-template-picker";
import { createBusinessTemplate, restorableSections } from "../lib/landing/brainwave/business-content";
import { carryCopyToDesign, carryEditedTexts } from "../lib/landing/ai-fill";
import { BrainwavePage, loadBrainwavePage, menuItemsOf, orderedSections, sectionBands, type BrainwavePageData } from "./brainwave-page";
import { brainwaveSections } from "../lib/landing/brainwave/button-action";
import { resizeImage, uploadEditorImage, discardEditorImage, type EditorImageUpload } from "./landing-media-field";
import { useLandingEditorSave } from "./use-landing-editor-save";
import { useDialogFocus } from "./use-dialog-focus";
import { landingDraftFingerprint } from "../lib/landing/save-contract";
import { mergeEditorAsyncPatch, type EditorAsyncPatch, type EditorOverrides } from "../lib/landing/editor-async";
import { readEditorRecovery, type EditorRecovery } from "../lib/landing/editor-recovery";
import LandingImageCrop from "./landing-image-crop";
import { photoSetContaining, photoSetFor } from "../lib/landing/photo-library";
import { sectionNameKo } from "../lib/landing/brainwave/section-names";
import { askConfirm, showCopyText } from "./confirm-dialog";
import { koreanText, userErrorMessage } from "../lib/client/user-error";
import { useBackLayer } from "../lib/client/back-stack";

type KitNode = { id?: string; name?: string; ch?: KitNode[] };
function findNode(node: KitNode | undefined, id: string): KitNode | null {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.ch ?? []) { const hit = findNode(child, id); if (hit) return hit; }
  return null;
}

/*
 * Brainwave.io 킷 페이지 자리 편집기.
 *
 * 페이지는 킷 그대로이고, 손대는 것은 둘뿐이다 — 글 자리와 사진 자리.
 *   · 글을 누르면 그 자리에서 고친다(contentEditable). 줄바꿈은 Enter.
 *   · 사진을 누르면 파일을 골라 바꾼다(스토리지에 올리고 주소만 저장).
 *   · 위쪽에서 10가지 홈페이지로 바꿀 수 있다 — 바꾸면 고친 글은 그 페이지
 *     노드 id 와 맞지 않으므로 버린다(물어본 뒤).
 * 칸을 옮기거나 색을 바꾸는 기능은 없다 — 킷 구조를 그대로 지키기 위해서다.
 */
type Over = EditorOverrides;
/* 디자인 바꾸기도 되돌릴 수 있게 — 그 전의 디자인·글 묶음을 함께 기억한다(되돌리기 기록에만 붙고 저장되지 않는다) */
type PageSnap = { page: string; contentMode: NonNullable<LandingPageData["brainwave"]>["contentMode"]; businessContent: LandingPageData["businessContent"]; sourceSnapshot: LandingPageData["sourceSnapshot"] };
type HistoryEntry = Over & { restore?: PageSnap };
const stripRestore = (entry: HistoryEntry): Over => { const { restore: _restore, ...rest } = entry; void _restore; return rest; };

/* 버튼 판에서 고르는 이동 — contact(기본)·none 은 그대로, url 은 주소, sec 는 "sec:N"(섹션 스크롤) */
type LinkMode = "contact" | "url" | "none" | "sec" | "tel" | "sms";
type BtnPanel = { id: string; textId: string | null; label: string; mode: LinkMode; url: string; sec: number };

/* 저장된 링크 값("contact"·"none"·"sec:N"·"tel:…"·"sms:…"·주소) → 판에서 고르는 모드·값 */
function parseLink(saved: string): { mode: LinkMode; url: string; sec: number } {
  if (saved === "none" || saved === "contact") return { mode: saved, url: "", sec: 0 };
  const m = saved.match(/^sec:(\d+)$/);
  if (m) return { mode: "sec", url: "", sec: Number(m[1]) };
  const phone = saved.match(/^(tel|sms):(.+)$/i);
  if (phone) return { mode: phone[1].toLowerCase() as "tel" | "sms", url: phone[2], sec: 0 };
  return { mode: "url", url: saved, sec: 0 };
}

/*
 * 판에서 고른 것 → 저장할 링크 값("" 은 기본 그대로 = 항목 삭제).
 * 전화·문자는 번호만 받는다 — 사장님에게 'tel:' 같은 주소 형식을 요구하지 않는다.
 */
function serializeLink(mode: LinkMode, url: string, sec: number): string {
  if (mode === "sec") return `sec:${sec}`;
  if (mode === "tel" || mode === "sms") { const phone = phoneDigits(url); return phone ? `${mode}:${phone}` : ""; }
  if (mode !== "url") return mode;
  const u = url.trim();
  return /^(https?:\/\/|tel:|sms:|mailto:)/i.test(u) ? u : u ? `https://${u}` : "";
}

type TokenBalance = { purchased: number; used: number; remaining: number; packSize: number; expiresAt?: string | null };

export function BrainwaveEditor({
  data,
  onClose,
  onSave,
  projectId = null,
  business = { name: "", summary: "" },
  published = false,
  liveUrl = null,
  onPublish,
  appendix,
  liveUpToDate = false,
  pendingOutside = false,
  onEditAddress,
  onReloadLatest,
  initialView = "mobile",
  onDirtyChange,
}: {
  /** 저장하지 않은 수정이 있는지 바깥에 알린다 — 바깥 화면이 '나갈까요?'를 이 값으로만 묻는다(열려 있다는 것만으로 묻지 않게) */
  onDirtyChange?: (dirty: boolean) => void;
  /** 처음 보는 폭 — 작업실 PC 에서 미리보기를 '컴퓨터'로 보고 있었으면 편집기도 컴퓨터 폭으로 연다(작업실 PC 점검 r37) */
  initialView?: "pc" | "mobile";
  /** 다른 화면에서 먼저 저장돼 저장이 막혔을 때 — 이 편집기의 수정을 버리고 서버의 최신 내용으로 다시 연다 */
  onReloadLatest?: () => void;
  /** 공개 페이지 맨 아래에 자동으로 붙는 문의 양식 — 에디터에도 같은 자리에 보여 준다 */
  appendix?: PublicAppendix;
  /** 손님 화면이 지금 저장본과 같은지(방금 공개했으면 true) — 저장 안내 문구를 고른다 */
  liveUpToDate?: boolean;
  /** 홈페이지 화면에서 고치고 아직 저장하지 않은 것(분위기 색·사업자 정보 등)이 있는지 — 있으면 '저장됨'이라 하지 않고 함께 저장한다 */
  pendingOutside?: boolean;
  /** 공개 뒤 팝업의 '주소 바꾸기' — 편집기를 닫고 무료 주소 칸으로 간다 */
  onEditAddress?: () => void;
  /** 공개 중인 홈페이지 — 저장만으로는 손님 화면이 안 바뀐다('새 버전 공개' 필요) */
  published?: boolean;
  /** 손님이 보는 주소(공개 중일 때) */
  liveUrl?: string | null;
  /** 저장 팝업에서 바로 공개 — 성공하면 손님 주소. 사장님이 확인 창에서 멈추면 cancelled */
  onPublish?: () => Promise<{ url: string } | { error: string } | { cancelled: true }>;
  data: LandingPageData;
  onClose: () => void;
  onSave: (data: LandingPageData) => void | Promise<void>;
  /** AI 수정(토큰 차감)에 필요 — 없으면 AI 칸이 숨는다 */
  projectId?: string | null;
  business?: { name: string; summary: string };
}) {
  const init = data.brainwave!;
  const [page, setPage] = useState(init.page);
  const [contentMode, setContentMode] = useState(init.contentMode);
  const [businessContent, setBusinessContent] = useState(data.businessContent);
  const [sourceSnapshot, setSourceSnapshot] = useState(data.sourceSnapshot);
  const [over, renderOver] = useState<Over>({ texts: { ...init.texts }, images: { ...init.images }, links: { ...(init.links ?? {}) }, sizes: { ...(init.sizes ?? {}) }, hidden: [...(init.hidden ?? [])], order: [...(init.order ?? [])] });
  const overRef = useRef(over);
  /* 편집기를 연 순간의 모습 — '고친 곳' 수를 여기서부터 센다 */
  const openedOver = useRef(over);
  const openedPage = useRef(init.page);
  /* 디자인을 바꾼 바로 뒤 모습 — 바꾼 디자인에서는 디자인 바꾸기 1곳 + 그 뒤에 고친 곳만 센다 */
  const designBase = useRef<{ page: string; over: Over } | null>(null);
  const elementVersions = useRef<Record<string, number>>({});
  const session = useRef(0);
  const mounted = useRef(true);
  const aiRequest = useRef<AbortController | null>(null);
  const unusedImages = useRef(new Map<string, EditorImageUpload>());
  const [imageCrop, setImageCrop] = useState<{ file: File; id: string; session: number; before: Over; versions: Record<string, number> } | null>(null);
  const [pendingPatch, setPendingPatch] = useState<EditorAsyncPatch | null>(null);
  const pendingPatchRef = useRef<EditorAsyncPatch | null>(null);
  const setOver = (update: Over | ((current: Over) => Over)) => {
    const next = typeof update === "function" ? update(overRef.current) : update;
    for (const kind of ["texts", "images"] as const) {
      for (const id of new Set([...Object.keys(overRef.current[kind]), ...Object.keys(next[kind])])) {
        if (overRef.current[kind][id] !== next[kind][id]) elementVersions.current[`${kind}:${id}`] = (elementVersions.current[`${kind}:${id}`] ?? 0) + 1;
      }
    }
    overRef.current = next;
    renderOver(next);
  };
  const clearUnusedImage = (url: string) => {
    const receipt = unusedImages.current.get(url);
    if (receipt) { unusedImages.current.delete(url); void discardEditorImage(receipt); }
  };
  const invalidateAsync = () => {
    session.current++;
    aiRequest.current?.abort();
    aiRequest.current = null;
    for (const url of unusedImages.current.keys()) clearUnusedImage(url);
    pendingPatchRef.current = null;
    setPendingPatch(null);
    setUploading(null);
    setImageCrop(null);
    setAi(value => ({ ...value, busy: false, note: "" }));
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      session.current++;
      aiRequest.current?.abort();
      for (const receipt of unusedImages.current.values()) void discardEditorImage(receipt);
      unusedImages.current.clear();
    };
  }, []);
  const initial = useRef(landingDraftFingerprint({ page, ...over }));
  const [savedFingerprint, setSavedFingerprint] = useState(initial.current);
  const recoveryKey = projectId ? `oneul:homepage-editor:${projectId}` : null;
  const [recovery, setRecovery] = useState<EditorRecovery | null>(null);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");
  useEffect(() => {
    if (recoveryKey) {
      try { setRecovery(readEditorRecovery(sessionStorage.getItem(recoveryKey))); }
      catch { setRecoveryError("이 브라우저에서는 임시 복구본을 보관할 수 없어요. 편집 후 저장해 주세요."); }
    }
    setRecoveryReady(true);
  }, [recoveryKey]);
  const persistence = useLandingEditorSave(onSave);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [future, setFuture] = useState<HistoryEntry[]>([]);
  const [meta, setMeta] = useState<BrainwavePageData | null>(null);
  const [editing, setEditing] = useState<{ id: string; el: HTMLElement } | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  /*
   * 보는 폭 — 제품 정책과 같게 둘뿐이다: PC / 모바일 (태블릿 모드 없음, ≤640 은 모바일).
   * 기본은 모바일 — 손님 대부분이 휴대폰으로 보고, PC 폭은 화면에 다 안 들어와
   * 어디를 눌러 고치는지 헷갈렸다(사용자 지적). 단, 홈페이지 화면에서 '컴퓨터'를 골라 두었으면 그 폭으로 연다(initialView).
   */
  const [view, setView] = useState<"pc" | "mobile">(initialView);
  const VIEW_W = { pc: 1600, mobile: 390 } as const;
  /* 미리보기 — 손님이 보는 그대로(테두리·클릭 없음) */
  const [previewMode, setPreviewMode] = useState(false);

  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingImage = useRef<string | null>(null);

  useEffect(() => { let active = true; loadBrainwavePage(page).then(value => { if (active) setMeta(value); }).catch(() => { if (active) setMeta(null); }); return () => { active = false; }; }, [page]);

  /*
   * AI 로 고치기 — "전부 우리 가게 말투로", "가격은 25,000원" 같은 지시 한 줄.
   * 서버가 글 자리 목록을 보고 바꿀 자리만 돌려준다. 토큰은 쓴 만큼 차감되고,
   * 잔액이 모자라면 충전 결제로 보낸다. 결과는 되돌리기 한 번으로 전부 취소된다.
   */
  const [ai, setAi] = useState<{ open: boolean; instruction: string; busy: boolean; note: string; balance: TokenBalance | null; planId: string; packAmount: number }>({
    open: false, instruction: "", busy: false, note: "", balance: null, planId: "", packAmount: TOKEN_PACK_AMOUNT,
  });
  useEffect(() => {
    // AI 칸을 열었을 때만 잔액을 읽는다(지금은 AI 고치기 단추가 없어 칸이 열리지 않는다 — 쓸데없는 요청을 안 보낸다)
    if (!projectId || !ai.open) return;
    fetch(`/api/projects/${projectId}/landing/ai-tokens`, { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("TOKENS_UNAVAILABLE"); return r.json(); })
      .then((j: { planId?: string; balance?: TokenBalance; pack?: { amount: number } }) => setAi((s) => ({ ...s, balance: j.balance ?? null, planId: j.planId ?? "", packAmount: j.pack?.amount ?? TOKEN_PACK_AMOUNT })))
      .catch(() => setAi((s) => ({ ...s, note: "토큰 잔액을 확인하지 못했어요. 잠시 후 다시 열어 주세요." })));
  }, [projectId, ai.open]);
  const runAi = async () => {
    if (!projectId || uploading || aiRequest.current || pendingPatchRef.current || ai.instruction.trim().length < 2) return;
    const snapshot = finishText();
    const controller = new AbortController();
    aiRequest.current = controller;
    const requestSession = session.current;
    const versions = { ...elementVersions.current };
    setAi((s) => ({ ...s, busy: true, note: "" }));
    try {
      const res = await fetch(`/api/projects/${projectId}/landing/ai-edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction: ai.instruction, page, texts: snapshot.texts, business }),
        signal: controller.signal,
      });
      const j = (await res.json().catch(() => ({}))) as { texts?: Record<string, string>; changed?: number; balance?: TokenBalance; error?: { code?: string; message?: string } };
      if (!mounted.current || requestSession !== session.current) return;
      if (!res.ok) {
        setAi((s) => ({ ...s, busy: false, note: koreanText(j.error?.message, "AI로 고치지 못했어요. 잠시 후 다시 시도해 주세요."), balance: j.balance ?? s.balance }));
        return;
      }
      const applied = j.texts && Object.keys(j.texts).length ? receivePatch({ session: requestSession, kind: "texts", before: snapshot.texts, changes: j.texts, versions }) : null;
      setAi((s) => ({ ...s, busy: false, instruction: "", note: applied?.conflicts.length ? `${applied.applied.length}개 반영 · ${applied.conflicts.length}개 변경 내용 확인 필요` : `${applied?.applied.length ?? 0}개 반영`, balance: j.balance ?? s.balance }));
    } catch {
      if (!mounted.current || requestSession !== session.current) return;
      setAi((s) => ({ ...s, busy: false, note: "연결이 끊겼어요. 다시 시도해 주세요." }));
    } finally {
      if (aiRequest.current === controller) aiRequest.current = null;
    }
  };
  /* AI 수정 토큰은 팔지 않는다(2026-11-30 상품 정리) — 충전 링크를 두지 않는다 */
  const tokenPayHref = "";

  const commit = (next: Over) => {
    const before = overRef.current;
    setHistory((h) => [...h.slice(-40), before]);
    setFuture([]);
    setOver(next);
  };
  const finishTextRef = useRef<() => Over>(() => overRef.current);
  const snapPage = (): PageSnap => ({ page, contentMode, businessContent, sourceSnapshot });
  const applySnap = (snap: PageSnap) => {
    setBusinessContent(snap.businessContent);
    setSourceSnapshot(snap.sourceSnapshot);
    setContentMode(snap.contentMode);
    setSizeTarget(null);
    setPage(snap.page);
  };
  const undo = () => {
    const before = overRef.current;
    const current = finishTextRef.current();
    const pendingText = current !== before;
    const prev = pendingText ? before : history.at(-1);
    if (!prev) return;
    invalidateAsync();
    setHistory(pendingText ? history : history.slice(0, -1));
    const restore = !pendingText && "restore" in prev ? (prev as HistoryEntry).restore : undefined;
    setFuture((f) => [restore ? { ...current, restore: snapPage() } : current, ...f]);
    if (restore) { setMenu(null); setBtn(null); deselect(); applySnap(restore); }
    setOver(stripRestore(prev));
  };
  const redo = () => {
    const before = overRef.current;
    if (finishTextRef.current() !== before) { invalidateAsync(); return; }
    const next = future[0];
    if (!next) return;
    invalidateAsync();
    setFuture((f) => f.slice(1));
    setHistory((h) => [...h, next.restore ? { ...before, restore: snapPage() } : before]);
    if (next.restore) { setMenu(null); setBtn(null); deselect(); applySnap(next.restore); }
    setOver(stripRestore(next));
  };
  const receivePatch = (patch: EditorAsyncPatch) => {
    if (!mounted.current || patch.session !== session.current) {
      if (patch.kind === "images") Object.values(patch.changes).forEach(clearUnusedImage);
      return;
    }
    const current = finishTextRef.current();
    const result = mergeEditorAsyncPatch(current, session.current, patch, elementVersions.current);
    if (result.applied.length) commit(result.state);
    if (patch.kind === "images") for (const id of result.applied) unusedImages.current.delete(patch.changes[id]);
    if (result.conflicts.length) {
      const pending = { ...patch, changes: Object.fromEntries(result.conflicts.map(id => [id, patch.changes[id]])) };
      pendingPatchRef.current = pending;
      setPendingPatch(pending);
    }
    return result;
  };
  const resolvePatch = (id: string, useIncoming: boolean) => {
    const pending = pendingPatchRef.current;
    if (!pending || pending.session !== session.current) return;
    const current = finishTextRef.current();
    if (useIncoming) {
      commit({ ...current, [pending.kind]: { ...current[pending.kind], [id]: pending.changes[id] }, ...(pending.kind === "images" ? { hidden: current.hidden.filter(item => item !== id) } : {}) });
      if (pending.kind === "images") unusedImages.current.delete(pending.changes[id]);
    } else if (pending.kind === "images") clearUnusedImage(pending.changes[id]);
    const changes = { ...pending.changes };
    delete changes[id];
    const next = Object.keys(changes).length ? { ...pending, changes } : null;
    pendingPatchRef.current = next;
    setPendingPatch(next);
  };

  /*
   * 선택 툴바(Wix 식) — 요소를 '클릭'만 해도 그 위에 작은 액션 줄이 뜬다.
   * 우클릭 메뉴는 보조 수단으로 남긴다(둘 다 같은 hide 를 부른다).
   */
  const [sel, setSel] = useState<{ kind: "글" | "메뉴" | "사진" | "버튼"; id: string; el: HTMLElement; secId: string | null } | null>(null);
  const [selPos, setSelPos] = useState<{ x: number; y: number; below: boolean } | null>(null);
  /* 추천 사진 판을 연 사진 자리 */
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  /* '사진 바꾸기' 목록 — PC 화면에서 첫 화면 큰 사진은 글이 위에 덮여 눌러도 사진이 잡히지 않았다 */
  const [photoList, setPhotoList] = useState<Array<{ id: string; src: string }> | null>(null);
  const openPhotoList = () => {
    finishText(); setMenu(null); setBtn(null); setSecPanel(false); setHiddenOpen(false); setPhotoFor(null);
    if (photoList) { setPhotoList(null); return; }
    const canvas = document.querySelector(".bw-editor-canvas");
    const seen = new Set<string>();
    const items: Array<{ id: string; src: string }> = [];
    canvas?.querySelectorAll<HTMLElement>("[data-bw-image]").forEach((el) => {
      const id = el.dataset.bwImage!;
      if (seen.has(id) || !el.getClientRects().length) return;
      seen.add(id);
      const img = el.tagName === "IMG" ? (el as HTMLImageElement) : el.querySelector("img");
      const bg = getComputedStyle(el).backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1];
      /* 사진 없이 '사진 넣기' 칸으로 그려진 자리는 빈 자리로 — 저장된 값이 첫 화면 사진과 같아(되풀이) 화면에 안 보이는 경우다 */
      const rendered = img?.currentSrc || img?.src || bg || "";
      items.push({ id, src: rendered ? over.images[id] || rendered : "" });
    });
    setPhotoList(items);
  };
  const choosePhoto = (id: string) => {
    setPhotoList(null);
    document.querySelector(`.bw-editor-canvas [data-bw-image="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    pendingImage.current = id;
    if (suggestedPhotos.length) setPhotoFor(id); else fileRef.current?.click();
  };
  /*
   * 떠 있는 줄은 고른 것 바로 위 — 위에 자리가 없으면(맨 위 메뉴에 걸리면) 아래에 띄운다.
   * 예전엔 첫 화면 글을 누르면 줄이 위쪽 메뉴를 덮었다.
   */
  const placeSel = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    /* 오류 줄(사진을 올리지 못했어요 등)이 있으면 그 아래부터 — 떠 있는 줄이 오류 줄을 덮어 안 보였다(감사 r36) */
    const top = Math.max(document.querySelector(".bw-editor-bar")?.getBoundingClientRect().bottom ?? 64, document.querySelector(".bw-editor-error")?.getBoundingClientRect().bottom ?? 0);
    /* 휴대폰에서는 떠 있는 줄이 두 줄로 접힌다(globals.css) — 그만큼 위 자리가 더 있어야 위에 띄운다 */
    const below = r.top - (window.innerWidth <= 640 ? 100 : 56) < top;
    setSelPos({ x: Math.min(Math.max(r.left + r.width / 2, 170), window.innerWidth - 170), y: below ? r.bottom : r.top, below });
  };
  /* 이 요소가 든 최상위 섹션 id — 킷 트리 최상위 그룹을 조상 data-bw-node 에서 찾는다 */
  const secIdOf = (el: HTMLElement | null): string | null => {
    const sectionIds = new Set((meta?.root.ch ?? []).map((n) => n.id).filter(Boolean) as string[]);
    for (let cur: HTMLElement | null = el; cur; cur = cur.parentElement) {
      const nid = cur.dataset?.bwNode;
      if (nid && sectionIds.has(nid)) return nid;
    }
    return null;
  };
  const select = (kind: "글" | "메뉴" | "사진" | "버튼", id: string, el: HTMLElement) => {
    /* 다른 것을 고르면(다음 동작) 지난 오류 줄은 지운다 — 사진을 다시 올려 성공한 뒤에도 실패 안내가 남아 있었다 */
    setError("");
    setPhotoFor((current) => (current === id ? current : null));
    setSel({ kind, id, el, secId: secIdOf(el) });
    placeSel(el);
  };
  const deselect = () => { setSel(null); setSelPos(null); setPhotoFor(null); };
  /* 떠 있는 줄은 폭이 340px 라고 보고 자리를 잡아, 사진(다섯 칸)처럼 더 넓으면 휴대폰에서 양옆이 잘렸다 — 그려진 뒤 실제 폭으로 화면 안에 넣는다 */
  const clampToolbar = (node: HTMLDivElement | null) => {
    if (!node || !selPos) return;
    const half = node.offsetWidth / 2;
    const x = Math.min(Math.max(selPos.x, half + 8), window.innerWidth - half - 8);
    node.style.left = `${Math.round(x)}px`;
    /* 아래에 띄웠는데 고른 것(큰 첫 화면 사진)의 아래 끝이 화면 밖이면 줄도 잘렸다 — 화면 아래 끝 안으로 올린다 */
    node.style.top = `${selPos.y}px`;
    const rect = node.getBoundingClientRect();
    const overflow = rect.bottom - (window.innerHeight - 8);
    if (overflow > 0) node.style.top = `${Math.round(selPos.y - overflow)}px`;
  };
  useEffect(() => {
    if (!sel) return;
    const follow = () => placeSel(sel.el);
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => { window.removeEventListener("scroll", follow, { capture: true }); window.removeEventListener("resize", follow); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  /*
   * 글 자리 — 그 자리에서 고친다. 고르는 순간 오른쪽에 텍스트 판이 떠서
   * 내용·크기를 세세하게 만질 수 있다(화면의 글자와 양방향으로 같이 움직인다).
   */
  const hintText = useRef<string | null>(null);
  const pickText = (id: string, el: HTMLElement) => {
    if (editing?.el === el) return;
    finishText();
    /*
     * 머리글의 가로 메뉴 줄이면 그 자리 편집 대신 메뉴 판을 연다 —
     * 항목 이름과 '누르면 어디로'를 항목별로 정한다(Wix 메뉴 관리 식).
     */
    const current = over.texts[id] ?? meta?.slots.text.find((t) => t.id === id)?.text ?? el.innerText;
    const items = menuItemsOf(current);
    if (items) {
      setSecCount(brainwaveSections(document.querySelector(".bw-editor-canvas") ?? document).length);
      setMenu({
        id,
        items: items.map((name, i) => ({ name, ...parseLink(over.links[`${id}@${i}`] ?? "none") })),
      });
      select("메뉴", id, el);
      return;
    }
    setMenu(null);
    el.contentEditable = "plaintext-only";
    el.focus();
    /* 빈 칸의 흐린 안내 글(data-bw-hint)은 글이 아니다 — 통째로 골라 두어 치면 바로 바뀌게 하고, 그대로 나오면 빈 칸으로 둔다.
       예전엔 눌렀다 나오기만 해도 안내 글이 진짜 글로 저장돼 손님 화면에 나갔다 */
    hintText.current = el.dataset.bwHint !== undefined ? el.innerText : null;
    if (hintText.current !== null) window.getSelection()?.selectAllChildren(el);
    select("글", id, el);
    setEditing({ id, el });
    setSizeTarget(id);
    setDraftText(hintText.current !== null ? "" : el.innerText);
    editStartText.current = el.innerText;
    histPushed.current = false;
    el.oninput = () => setDraftText(el.innerText);
  };
  /* 텍스트 판의 내용 칸 — 화면의 글자와 같은 값을 비춘다 */
  const [draftText, setDraftText] = useState("");
  /* 글을 누른 순간의 글 — 누르기만 하고 안 고쳤으면 '저장' 단추를 고친 것처럼 바꾸지 않는다 */
  const editStartText = useRef("");
  useEffect(() => {
    if (!recoveryKey || !recoveryReady || recovery) return;
    const local = editing ? { ...over, texts: { ...over.texts, [editing.id]: draftText } } : over;
    if (landingDraftFingerprint({ page, ...local }) === initial.current) return;
    const draft: LandingPageData = { ...data, businessContent, sourceSnapshot, brainwave: { page, contentMode, ...local }, content: [] };
    try { sessionStorage.setItem(recoveryKey, JSON.stringify({ version: 1, base: initial.current, draft, savedAt: Date.now() } satisfies EditorRecovery)); }
    catch { setRecoveryError("임시 복구본을 보관하지 못했어요. 수정 내용은 열려 있는 화면에 유지하고 있어요."); }
  }, [over, page, businessContent, sourceSnapshot, contentMode, draftText, editing, data, recoveryKey, recoveryReady, recovery]);
  /* 판에서 한 글자라도 고치면 그 편집 전 상태를 한 번만 히스토리에 넣는다(타자마다 쌓지 않게) */
  const histPushed = useRef(false);
  /*
   * 판의 내용 칸으로 고칠 때는 DOM 을 직접 만지지 않는다 — innerText 대입은
   * React 가 아는 텍스트 노드를 갈아치워 다음 렌더에서 removeChild 오류가 난다.
   * 오버라이드 상태로 흘려 React 가 그리게 한다(같은 요소라 editing.el 은 유지).
   */
  const typeInPanel = (value: string) => {
    if (!editing) return;
    setDraftText(value);
    if (!histPushed.current) { histPushed.current = true; setHistory((h) => [...h.slice(-40), over]); setFuture([]); }
    const original = meta?.slots.text.find((t) => t.id === editing.id)?.text ?? "";
    setOver((o) => {
      const texts = { ...o.texts };
      if (!contentMode && value === original) delete texts[editing.id]; else texts[editing.id] = value;
      return { ...o, texts };
    });
  };
  /*
   * 글씨 크기 — 마지막으로 고른 글 자리에 적용된다.
   * 프리셋 네 단 + 미세 슬라이더(70~150%). 킷 칸은 절대좌표라 그 밖은 잘린다.
   */
  const [sizeTarget, setSizeTarget] = useState<string | null>(null);
  const SIZE_STEPS: Array<[number, string]> = [[0.85, "작게"], [1, "보통"], [1.15, "크게"], [1.3, "더 크게"]];
  const applySize = (scale: number) => {
    if (!sizeTarget) return;
    const sizes = { ...over.sizes };
    if (scale === 1) delete sizes[sizeTarget]; else sizes[sizeTarget] = scale;
    commit({ ...over, sizes });
  };
  /* 고치던 글을 마무리하고, 반영된 값을 돌려준다 — 저장 때 setState 가 늦어
     옛 값을 저장하는 일이 있었다 */
  const finishText = (): Over => {
    if (!editing) return overRef.current;
    const { id, el } = editing;
    el.contentEditable = "false";
    el.oninput = null;
    /* 판에서 글을 다 지우면 화면의 글 요소가 사라졌다가 새로 생긴다 — 그때 잡아 둔 옛 요소를 읽으면 고친 글이 옛 글로 돌아갔다.
       요소가 화면에서 떨어졌으면 판의 값(draftText)을 쓴다 */
    const typed = el.isConnected ? el.innerText : draftText;
    const text = typed === hintText.current ? "" : typed;
    const original = meta?.slots.text.find((t) => t.id === id)?.text ?? "";
    const current = overRef.current;
    const next = { ...current, texts: { ...current.texts } };
    if (!contentMode && text === original) delete next.texts[id]; else next.texts[id] = text;
    setEditing(null);
    setSizeTarget(null);
    histPushed.current = false;
    if (JSON.stringify(next.texts) !== JSON.stringify(current.texts)) { commit(next); return next; }
    return current;
  };
  finishTextRef.current = finishText;
  /* Esc — 글 판·단추 판·떠 있는 줄을 닫는다(예전엔 Esc 로 닫히지 않았다) */
  useEffect(() => {
    if (!sel && !editing && !btn) return;
    const onKey = (event: KeyboardEvent) => { if (event.key !== "Escape") return; finishTextRef.current?.(); setBtn(null); deselect(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /*
   * 버튼 자리 — 판을 열어 글자와 '누르면 어디로'를 한 번에 고친다.
   * 버튼 글은 그 자리 편집 대신 여기서 고친다(버튼을 누르는 순간 이동이 먼저냐
   * 글이 먼저냐가 모호해서 — 판 하나로 합쳤다).
   */
  const [btn, setBtn] = useState<BtnPanel | null>(null);
  const pickButton = (id: string, el?: HTMLElement) => {
    finishText();
    setMenu(null);
    if (el) select("버튼", id, el);
    const textSlot = meta?.slots.text.find((s) => s.id.startsWith(`I${id};`)) ?? null;
    const label = textSlot ? over.texts[textSlot.id] ?? textSlot.text : "";
    setSecCount(brainwaveSections(document.querySelector(".bw-editor-canvas") ?? document).length);
    setBtn({ id, textId: textSlot?.id ?? null, label, ...parseLink(over.links[id] ?? "contact") });
  };
  /*
   * 휴대폰에서는 버튼 판이 화면 아래 60%를 덮는 시트라, 고른 버튼이 시트 밑에 가려 무엇을 고치는지 안 보였다(감사 r36).
   * 판이 열리면 고른 버튼을 시트 위 남은 자리 가운데로 올린다(캔버스 아래 여백은 CSS — data-sheet-open).
   */
  const btnOpen = Boolean(btn);
  useEffect(() => {
    if (!btnOpen || !sel?.el || !window.matchMedia("(max-width: 640px)").matches) return;
    const frame = window.requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLElement>(".bw-btn-panel");
      const el = sel.el;
      if (!panel || !el.isConnected) return;
      const limit = panel.getBoundingClientRect().top - 12;
      const rect = el.getBoundingClientRect();
      let box: HTMLElement | null = el.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      const areaTop = Math.max(box?.getBoundingClientRect().top ?? 0, document.querySelector(".bw-editor-bar")?.getBoundingClientRect().bottom ?? 0) + 8;
      if (rect.top >= areaTop && rect.bottom <= limit) return;
      const desired = areaTop + Math.max(0, (limit - areaTop - rect.height) / 2);
      (box ?? document.scrollingElement)?.scrollBy({ top: rect.top - desired, behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [btnOpen, sel?.el]);
  const applyBtn = () => {
    if (!btn) return;
    const texts = { ...over.texts };
    if (btn.textId) {
      const original = meta?.slots.text.find((s) => s.id === btn.textId)?.text ?? "";
      if (!contentMode && btn.label === original) delete texts[btn.textId]; else texts[btn.textId] = btn.label;
    }
    const links = { ...over.links };
    /* 주소는 https/tel/mailto 만 — "www.…" 처럼 오면 https 를 붙여 준다 */
    const normalized = serializeLink(btn.mode, btn.url, btn.sec);
    if (normalized === "contact" || normalized === "") delete links[btn.id]; else links[btn.id] = normalized;
    commit({ ...over, texts, links });
    setBtn(null);
  };

  /*
   * 메뉴 판 — 머리글의 가로 메뉴 줄을 눌렀을 때. 항목별 이름·링크를 정한다.
   * 항목은 3~6개(3개 밑으로 줄면 메뉴 줄로 인식되지 않아 링크가 죽는다),
   * 이름은 8자까지(같은 이유 — 모바일 숨김 판정과 기준을 공유한다).
   */
  const [menu, setMenu] = useState<{ id: string; items: Array<{ name: string; mode: LinkMode; url: string; sec: number }> } | null>(null);
  /* 섹션 개수·미리 내려가 보기 — '섹션으로 이동'을 고를 때 어느 칸인지 눈으로 확인시킨다 */
  const [secCount, setSecCount] = useState(0);
  const jumpToSection = (n: number) => {
    const els = brainwaveSections(document.querySelector(".bw-editor-canvas") ?? document);
    els[Math.min(n, Math.max(0, els.length - 1))]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const applyMenu = () => {
    if (!menu) return;
    const kept = menu.items.filter((m) => m.name.trim());
    if (kept.length < 3) return;
    /* 간격은 지금 글의 공백을 그대로 살리고, 모자라면 4칸으로 잇는다 */
    const current = over.texts[menu.id] ?? meta?.slots.text.find((t) => t.id === menu.id)?.text ?? "";
    const seps = current.match(/\s{4,}/g) ?? [];
    const joined = kept.map((m, i) => (i ? (seps[i - 1] ?? "    ") + m.name.trim() : m.name.trim())).join("");
    const original = meta?.slots.text.find((t) => t.id === menu.id)?.text ?? "";
    const texts = { ...over.texts };
    if (!contentMode && joined === original) delete texts[menu.id]; else texts[menu.id] = joined;
    const links = { ...over.links };
    for (const k of Object.keys(links)) if (k.startsWith(`${menu.id}@`)) delete links[k];
    kept.forEach((m, i) => {
      const v = serializeLink(m.mode, m.url, m.sec);
      if (v && v !== "none") links[`${menu.id}@${i}`] = v;
    });
    commit({ ...over, texts, links });
    setMenu(null);
  };

  /*
   * 숨기기('삭제') — 킷 트리는 그대로 두고 그 자리만 안 그린다.
   * 섹션을 숨기면 데스크톱은 아래가 그만큼 올라오고, 복원은 숨김 목록에서 한다.
   */
  const hide = (id: string) => {
    finishText();
    setMenu(null);
    setBtn(null);
    setCtx(null);
    deselect();
    if (over.hidden.includes(id)) return;
    commit({ ...over, hidden: [...over.hidden, id] });
  };
  const restore = (id: string) => commit({ ...over, hidden: over.hidden.filter((h) => h !== id) });
  /*
   * 섹션 순서 — 보이는 섹션 전체의 위→아래 순서를 저장한다.
   * 맨 위(머리글·첫 화면)와 맨 아래(바닥글)는 잠근다(사용자 지시).
   */
  const sectionSeq = () => (meta ? orderedSections(sectionBands(meta), over.hidden, over.order) : []);
  const canMoveSec = (id: string): { up: boolean; down: boolean } => {
    const seq = sectionSeq();
    const i = seq.findIndex((b) => b.id === id);
    if (i < 0) return { up: false, down: false };
    return { up: i > 1, down: i >= 1 && i < seq.length - 2 };
  };
  const moveSection = (id: string, dir: -1 | 1) => {
    const seq = sectionSeq();
    const i = seq.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 1 || i > seq.length - 2 || j < 1 || j > seq.length - 2) return;
    const next = [...seq];
    [next[i], next[j]] = [next[j], next[i]];
    commit({ ...over, order: next.map((b) => b.id) });
    if (sel) requestAnimationFrame(() => placeSel(sel.el));
  };
  /* 섹션 순서 판의 드래그 상태 */
  const [secPanel, setSecPanel] = useState(false);
  const dragSec = useRef<string | null>(null);
  const dropSection = (targetId: string) => {
    const from = dragSec.current;
    dragSec.current = null;
    if (!from || from === targetId) return;
    const seq = sectionSeq();
    const i = seq.findIndex((b) => b.id === from);
    const j = seq.findIndex((b) => b.id === targetId);
    if (i < 1 || i > seq.length - 2 || j < 1 || j > seq.length - 2) return;
    const next = [...seq];
    const [moved] = next.splice(i, 1);
    next.splice(j, 0, moved);
    commit({ ...over, order: next.map((b) => b.id) });
  };
  const [hiddenOpen, setHiddenOpen] = useState(false);
  /*
   * 구역 이름 — 화면에 보이는 그 구역의 첫 제목(예: '우리 빵이 특별한 이유')을 쓴다. 디자인 파일 이름을 옮긴 '특징'·'소개 글 2'는
   * 화면 어디에도 없는 말이라 어느 구역인지 몰랐다. 제목을 못 찾으면(숨긴 채로 연 구역 등) 예전 이름으로.
   * 숨기면 화면에서 사라지므로, 한 번 읽은 제목은 기억해 둔다.
   */
  const secTitles = useRef<Record<string, string>>({});
  const [, setSecTitleTick] = useState(0);
  useEffect(() => {
    const canvas = document.querySelector(".bw-editor-canvas");
    if (!canvas || !meta) return;
    let changed = false;
    for (const node of meta.root.ch ?? []) {
      if (!node.id) continue;
      const band = canvas.querySelector(`[data-bw-node="${CSS.escape(node.id)}"]`);
      const heading = band?.querySelector("h1, h2, h3");
      const title = (heading?.textContent ?? "").replace(/\s+/g, " ").trim();
      if (title && secTitles.current[node.id] !== title) { secTitles.current[node.id] = title; changed = true; }
    }
    if (changed) setSecTitleTick((n) => n + 1);
  }, [secPanel, hiddenOpen, meta, over, page, view]);
  const sectionLabel = (id: string, name?: string | null) => {
    const title = secTitles.current[id];
    return title ? (title.length > 22 ? `${title.slice(0, 21)}…` : title) : sectionNameKo(name);
  };
  /* 숨긴 id 가 뭐였는지 사람이 읽게 — 글 미리보기·사진·섹션 이름 */
  const hiddenLabel = (id: string): string => {
    const slot = meta?.slots.text.find((s) => s.id === id);
    if (slot) return `글 — ${(over.texts[id] ?? slot.text).slice(0, 24)}`;
    if (meta?.slots.image.some((s) => s.id === id)) return "사진";
    const sec = meta?.root.ch?.find((n) => n.id === id);
    if (sec) return `구역 — ${sectionLabel(sec.id!, sec.name)}`;
    // 이름 없는 자리는 대부분 버튼이다 — '자리 0:295' 같은 내부 번호를 보이지 않는다
    return /button/i.test(findNode(meta?.root, id)?.name ?? "") ? "버튼" : "작은 장식";
  };
  /* 사장님이 직접 숨긴 것만 — 디자인이 처음부터 안 쓰는 칸까지 세면 '숨긴 적 없는데 9개'가 된다 */
  const baseHidden = useMemo(() => new Set(contentMode === "business" && businessContent ? createBusinessTemplate(businessContent, page).hidden : (init.hidden ?? [])), [contentMode, businessContent, page, init.hidden]);
  const userHidden = over.hidden.filter((id) => !baseHidden.has(id));
  /* 디자인이 처음엔 닫아 둔 구역(후기·자주 묻는 질문 등) — 구역 순서 판에서 켠다. 휴대폰 화면에는 켜는 단추가 없었고 PC 는 이름 없는 단추뿐이었다 */
  const offSections = restorableSections(page).filter((id) => baseHidden.has(id) && over.hidden.includes(id));

  /* 우클릭 메뉴(Wix 식) — 글/사진/버튼/섹션에서 숨기기·편집을 바로 연다 */
  const [ctx, setCtx] = useState<{ x: number; y: number; entries: Array<{ label: string; danger?: boolean; act: () => void }> } | null>(null);
  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("scroll", close, { capture: true }); };
  }, [ctx]);
  const onStageContext = (e: React.MouseEvent) => {
    if (previewMode) return;
    const target = e.target as HTMLElement;
    const textEl = target.closest<HTMLElement>("[data-bw-text]");
    const imgEl = target.closest<HTMLElement>("[data-bw-image]");
    const btnEl = target.closest<HTMLElement>("[data-bw-btn]");
    /* 섹션 = 킷 트리 최상위 그룹 — 조상의 data-bw-node(편집기에서만 붙는다)로 찾는다 */
    const sectionIds = new Set((meta?.root.ch ?? []).map((n) => n.id).filter(Boolean) as string[]);
    let secId: string | null = null;
    for (let el: HTMLElement | null = target; el; el = el.parentElement) {
      const nid = el.dataset?.bwNode;
      if (nid && sectionIds.has(nid)) { secId = nid; break; }
    }
    const entries: Array<{ label: string; danger?: boolean; act: () => void }> = [];
    if (textEl) {
      const id = textEl.dataset.bwText!;
      entries.push({ label: "글 고치기", act: () => pickText(id, textEl) });
      entries.push({ label: "이 글 숨기기", danger: true, act: () => hide(id) });
    }
    if (imgEl) {
      const id = imgEl.dataset.bwImage!;
      entries.push({ label: "사진 바꾸기", act: () => pickImage(id) });
      entries.push({ label: "이 사진 숨기기", danger: true, act: () => hide(id) });
    }
    if (btnEl && !textEl) {
      const id = btnEl.dataset.bwBtn!;
      entries.push({ label: "버튼 설정", act: () => pickButton(id) });
      entries.push({ label: "이 버튼 숨기기", danger: true, act: () => hide(id) });
    }
    if (secId) entries.push({ label: "구역 통째로 숨기기", danger: true, act: () => hide(secId!) });
    if (!entries.length) return;
    e.preventDefault();
    setCtx({ x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - entries.length * 40 - 16), entries });
  };

  /* 사진 자리 — 파일 고르기 */
  /*
   * 사진 자리 — 누르면 먼저 고르고(떠 있는 줄: 내 사진 올리기 · 추천 사진), 파일 창은 고른 다음에.
   * 예전엔 누르자마자 컴퓨터·휴대폰 파일 창이 떠서, 무엇을 하려던 건지 헷갈렸다.
   * 화면 위에서 누른 게 아니면(오른쪽 클릭 메뉴 '사진 바꾸기') 바로 파일 창을 연다.
   */
  const pickImage = (id: string, el?: HTMLElement) => {
    finishText(); setMenu(null); pendingImage.current = id;
    if (el) select("사진", id, el); else fileRef.current?.click();
  };
  /* 업종에 맞는 추천 사진(lib/landing/photo-library.ts) — 업종을 못 알아보면 비어 있다 */
  const suggestedPhotos = useMemo(() => {
    /*
     * 상호·대표 상품으로 업종 모음을 먼저 찾는다 — 설명·손님 글까지 섞으면 꽃집의 '카페·공방 손님'이 카페 사진을 불렀다.
     * 못 알아보면 홈페이지에 이미 깔린 사진의 업종 모음(만들 때 업종으로 고른 것)을 쓴다.
     * 깔린 사진을 먼저 보면, 업종 모음이 나뉘기 전에 만든 홈페이지(빵집에 깔린 카페 사진)가 계속 커피 사진을 추천했다.
     */
    const set = photoSetFor([businessContent?.businessName ?? business.name, businessContent?.offer].filter(Boolean).join(" "))
      ?? photoSetContaining(Object.values(init.images ?? {}));
    return set ? [...new Set([set.hero, ...set.cards, set.band, set.closing])] : [];
  }, [init.images, business.name, businessContent?.businessName, businessContent?.offer]);
  const usePhoto = (id: string, url: string) => {
    setPhotoFor(null);
    commit({ ...overRef.current, images: { ...overRef.current.images, [id]: url } });
  };
  const onFile = (file?: File) => {
    const id = pendingImage.current;
    if (!file || !id || uploading || aiRequest.current || pendingPatchRef.current) return;
    setImageCrop({ file, id, session: session.current, before: finishText(), versions: { ...elementVersions.current } });
    if (fileRef.current) fileRef.current.value = "";
  };
  const uploadCroppedImage = async (file: File) => {
    const request = imageCrop;
    setImageCrop(null);
    if (!request || !mounted.current || request.session !== session.current) return;
    const { id, before: snapshot, session: requestSession, versions } = request;
    setUploading(id); setError("");
    try {
      const blob = await resizeImage(file, "hero");
      if (!mounted.current || requestSession !== session.current) return;
      const receipt = await uploadEditorImage(blob, "hero");
      if (!mounted.current || requestSession !== session.current) { void discardEditorImage(receipt); return; }
      unusedImages.current.set(receipt.url, receipt);
      receivePatch({ session: requestSession, kind: "images", before: snapshot.images, changes: { [id]: receipt.url }, versions });
    } catch (e) {
      if (!mounted.current || requestSession !== session.current) return;
      setError(userErrorMessage(e, "사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      if (mounted.current && requestSession === session.current) {
        setUploading(null);
        if (fileRef.current) fileRef.current.value = "";
      }
    }
  };

  const changePage = (next: string) => {
    if (next === page) return;
    const before: HistoryEntry = { ...finishText(), restore: snapPage() };
    invalidateAsync();
    setMenu(null);
    setBtn(null);
    deselect();
    const source = { ...(businessContent ?? { businessName: String(data.root.props?.title || "내 사업"), offer: business.summary, description: business.summary, customer: "", price: "문의 후 안내", cta: "문의하기", image: "" }), ...(business.name ? { businessName: business.name } : {}) };
    /* AI 가 쓴 글은 새 디자인의 같은 역할 자리로 옮겨 담는다 — 예전엔 템플릿 기본 글로 돌아갔다 */
    const carried = carryCopyToDesign({ ...data, businessContent: source }, { page, contentMode, texts: before.texts, images: before.images, links: before.links, sizes: before.sizes, hidden: before.hidden, order: before.order }, createBusinessTemplate(source, next));
    /* 직접 고친 글(큰 제목 등)도 새 디자인의 같은 역할 자리로 — 예전엔 고친 큰 제목이 사업 이름으로 돌아갔다(감사 r36). 옮길 자리가 없으면 되돌리기로 */
    const generated = contentMode === "business" && businessContent ? { ...carried, texts: carryEditedTexts(page, before.texts, businessContent, data.aiFill?.texts ?? {}, next, carried.texts).texts } : carried;
    setBusinessContent(source);
    setSourceSnapshot(undefined);
    setOver(generated);
    designBase.current = { page: next, over: generated };
    /* 예전엔 기록을 비워, 고친 글이 사라진 뒤 되돌릴 길이 없었다 — 바꾸기 전 모습을 한 번 되돌릴 수 있게 남긴다 */
    setHistory((h) => [...h.slice(-40), before]); setFuture([]);
    setContentMode("business");
    setSizeTarget(null);
    setPage(next);
  };

  /*
   * '저장'을 직접 누르면 저장 뒤 팝업으로 주소·링크 복사·새 탭 보기를 바로 보여 준다(소유자 피드백 2026-10-07:
   * 그냥 '저장됨'만 바뀌어 초보자는 어디서 보는지 몰랐다). 자동 저장에는 팝업을 띄우지 않는다.
   */
  const [savePopup, setSavePopup] = useState<null | { phase: "saved" | "publishing" | "live" | "error"; url?: string; message?: string }>(null);
  const [copied, setCopied] = useState(false);
  const save = (manual = false) => {
    if (persistence.saving || uploading || ai.busy || pendingPatchRef.current) return;
    if (btn || menu) { setError("열려 있는 버튼이나 메뉴 설정을 먼저 적용해 주세요."); return; }
    setError("");
    const final = finishText();
    void persistence.save({ ...data, businessContent, sourceSnapshot, brainwave: { page, contentMode, texts: final.texts, images: final.images, links: final.links, sizes: final.sizes, hidden: final.hidden, order: final.order }, content: [] }).then(saved => {
      if (!saved) return;
      initial.current = landingDraftFingerprint({ page, ...final });
      if (mounted.current) setSavedFingerprint(initial.current);
      if (recoveryKey) try { sessionStorage.removeItem(recoveryKey); } catch { /* The server save already succeeded. */ }
      if (manual && mounted.current) { setCopied(false); setSavePopup({ phase: "saved", url: liveUrl ?? undefined }); }
    });
  };
  const publishFromPopup = async () => {
    if (!onPublish) return;
    // 새 탭은 공개가 끝난 뒤에 연다 — 예전엔 빈 탭이 먼저 떠 공개될 때까지 한참 비어 있었다(소유자 지적).
    // 오래 걸려 브라우저가 새 탭을 막으면 팝업의 '새 탭에서 보기'를 누르면 된다.
    setSavePopup({ phase: "publishing" });
    const result = await onPublish();
    if (!mounted.current) return;
    if ("cancelled" in result) { setSavePopup({ phase: "saved", url: liveUrl ?? undefined }); return; }
    if ("url" in result) {
      const tab = window.open(result.url, "_blank");
      if (tab) tab.opener = null;
      setSavePopup({ phase: "live", url: result.url, message: tab ? undefined : "브라우저가 새 탭을 막았어요. 아래 '새 탭에서 보기'를 눌러 주세요." });
    } else setSavePopup({ phase: "error", message: result.error });
  };
  const copyLink = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); void showCopyText(url); }
  };

  /*
   * 자동 저장 — 고치고 2.5초 동안 손을 떼면 서버에 저장한다. 예전엔 '저장'을 눌러야만 남아,
   * 저장을 잊고 창을 닫거나 다른 화면으로 가면 고친 글·사진이 사라졌다.
   * 글을 쓰는 중·버튼/메뉴 설정이 열린 중·올리는 중·지난 저장이 실패한 뒤(충돌 확인 필요)에는 기다린다.
   */
  const saveRef = useRef(save);
  saveRef.current = save;
  const currentFingerprint = landingDraftFingerprint({ page, ...over });
  /* 저장본과 같은지 — 글을 누르기만 한 것(내용 그대로)은 고친 게 아니다. 홈페이지 화면에서 고친 것(분위기 색 등)이 남았으면 아직 저장 전 */
  const typedNow = !!editing && draftText !== editStartText.current;
  const isSaved = currentFingerprint === savedFingerprint && !typedNow && !pendingOutside;
  /* 손님 여정 2026-11-30 2회차 장면 47: 바꾼 게 없고 '저장됨'인데도 편집기가 열려 있다는 이유만으로 브라우저가 '사이트에서 나갈까요?'를 물었다 */
  const dirtyNow = !isSaved || persistence.saving || !!uploading;
  const dirtyReport = useRef(onDirtyChange);
  dirtyReport.current = onDirtyChange;
  useEffect(() => { dirtyReport.current?.(dirtyNow); }, [dirtyNow]);
  /*
   * 다른 화면에서 먼저 저장된 뒤에는 저절로 저장하지 않는다 — '계속 고치기'를 골라도 남의 저장을 몰래 덮지 않게.
   * (저장 단추를 누르면 서버가 다시 충돌을 알려 준다. 최신 내용을 불러오면 편집기가 새로 열려 풀린다)
   */
  const [conflictHeld, setConflictHeld] = useState(false);
  useEffect(() => { if (persistence.errorCode === "LANDING_DRAFT_CONFLICT") setConflictHeld(true); }, [persistence.errorCode]);
  useEffect(() => { if (persistence.savedAt) setConflictHeld(false); }, [persistence.savedAt]);
  const autoSaveBlocked = !recoveryReady || !!recovery || !!editing || !!btn || !!menu || uploading || ai.busy || persistence.saving || !!persistence.error || conflictHeld;
  useEffect(() => {
    if (autoSaveBlocked || (currentFingerprint === savedFingerprint && !pendingOutside)) return;
    const timer = window.setTimeout(() => saveRef.current(), 2500);
    return () => window.clearTimeout(timer);
  }, [autoSaveBlocked, currentFingerprint, savedFingerprint, pendingOutside]);
  const restoreRecovery = () => {
    if (!recovery?.draft.brainwave || recovery.base !== initial.current) return;
    invalidateAsync();
    const restored = recovery.draft.brainwave;
    setPage(restored.page); setContentMode(restored.contentMode); setBusinessContent(recovery.draft.businessContent); setSourceSnapshot(recovery.draft.sourceSnapshot);
    commit({ texts: restored.texts, images: restored.images, links: restored.links, sizes: restored.sizes, hidden: restored.hidden, order: restored.order });
    setRecovery(null);
  };
  const downloadRecovery = () => {
    if (!recovery) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(recovery.draft, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "homepage-recovery.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const close = async () => {
    if (persistence.saving) return;
    const final = finishText();
    if ((btn || menu || uploading || ai.busy || pendingPatchRef.current) && !await askConfirm({ message: "진행 중인 작업을 마치지 않고 닫을까요?", confirmLabel: "닫기" })) return;
    const dirty = initial.current !== landingDraftFingerprint({ page, ...final });
    // 고친 것이 남았으면 닫으면서 저장한다 — 저장이 실패하면 닫지 않고 오류를 보여 준다
    if (dirty && !btn && !menu && !uploading && !ai.busy && !pendingPatchRef.current) {
      void persistence.save({ ...data, businessContent, sourceSnapshot, brainwave: { page, contentMode, texts: final.texts, images: final.images, links: final.links, sizes: final.sizes, hidden: final.hidden, order: final.order }, content: [] }).then(saved => {
        if (!saved) return;
        if (recoveryKey) try { sessionStorage.removeItem(recoveryKey); } catch { /* saved on the server */ }
        invalidateAsync();
        onClose();
      });
      return;
    }
    if (dirty && !await askConfirm({ message: "수정 내용을 저장하지 않고 닫을까요?", confirmLabel: "닫기" })) return;
    invalidateAsync();
    onClose();
  };

  /*
   * '고친 곳' — 이번에 편집기를 연 뒤 바꾼 것만 센다. 예전엔 AI 가 만든 기본본과 비교해
   * 아무것도 안 고쳤는데 열자마자 '고친 자리 5개'가 떴다.
   */
  /*
   * 디자인을 바꾸면 자동 저장 뒤 init.page 가 새 디자인이 되어, 새 디자인의 글 전부를 처음 글과 비교해 '고친 곳 212개'가 떴다(점검 r42).
   * 연 순간의 디자인과 견주고, 바꾼 디자인에서는 바꾼 직후 모습을 기준으로 센다.
   */
  const redesigned = page !== openedPage.current;
  const opened = redesigned && designBase.current?.page === page ? designBase.current.over : openedOver.current;
  const edits = (now: Record<string, string | number>, before: Record<string, string | number>) => new Set([...Object.keys(now), ...Object.keys(before)].filter((id) => now[id] !== before[id])).size;
  const changed = redesigned && opened === openedOver.current ? 1 : (redesigned ? 1 : 0) + edits(over.texts, opened.texts) + edits(over.images, opened.images) + edits(over.links, opened.links) + edits(over.sizes, opened.sizes)
    + over.hidden.filter((id) => !opened.hidden.includes(id)).length + opened.hidden.filter((id) => !over.hidden.includes(id)).length + (over.order.join() !== opened.order.join() ? 1 : 0);

  /*
   * 키보드 — 열면 편집기 안으로 초점을 옮기고 Tab 이 뒤 화면으로 빠지지 않게 한다. Esc 는 떠 있는 판부터 하나씩 닫고,
   * 아무것도 없으면 닫기 단추와 같은 길(close)로 닫는다 — 고친 것이 있으면 저장하고 닫거나 확인을 묻는다.
   */
  const dialogRef = useDialogFocus<HTMLDivElement>(true, {
    onEscape: () => {
      // 글·단추 판·선택 줄은 위쪽 Esc 처리(window)가 닫는다
      if (persistence.saving || sel || editing || btn || menu || ctx || imageCrop || pendingPatch) return;
      if (savePopup) { if (savePopup.phase !== "publishing") setSavePopup(null); return; }
      if (picking) { setPicking(false); return; }
      if (photoFor) { setPhotoFor(null); return; }
      if (photoList) { setPhotoList(null); return; }
      if (secPanel) { setSecPanel(false); return; }
      if (hiddenOpen) { setHiddenOpen(false); return; }
      if (previewMode) { setPreviewMode(false); return; }
      void close();
    },
  });

  // 안드로이드 뒤로 단추 — 떠 있는 판마다 한 층(나중에 연 판부터 닫힌다 · lib/client/back-stack.ts). 판이 없으면 위 onEscape(닫기 단추와 같은 길)
  useBackLayer(Boolean(sel || editing), () => { finishTextRef.current?.(); deselect(); });
  useBackLayer(Boolean(btn), () => setBtn(null));
  useBackLayer(Boolean(menu), () => setMenu(null));
  useBackLayer(hiddenOpen, () => setHiddenOpen(false));
  useBackLayer(secPanel, () => setSecPanel(false));
  useBackLayer(Boolean(photoList), () => setPhotoList(null));
  useBackLayer(Boolean(photoFor), () => setPhotoFor(null));
  useBackLayer(Boolean(ctx), () => setCtx(null));
  useBackLayer(Boolean(savePopup), () => { if (savePopup?.phase !== "publishing") setSavePopup(null); });
  return (
    <div ref={dialogRef} className={`landing-visual-builder bw-editor ${projectId && ai.open ? "with-ai" : ""}`} role="dialog" aria-modal="true" aria-label="홈페이지 고치기" aria-busy={persistence.saving}
      onClickCapture={(event) => { if (persistence.saving) { event.preventDefault(); event.stopPropagation(); } }}
      onKeyDownCapture={(event) => { if (persistence.saving && event.key !== "Tab") { event.preventDefault(); event.stopPropagation(); } }}>
      <header className="bw-editor-bar">
        <div className="bw-editor-left">
          <strong>홈페이지 고치기</strong>
          {/* 템플릿 이름(예: '상담 서비스')을 단추에 쓰면 꽃집 사장님이 무슨 단추인지 몰랐다 — 하는 일로 */}
          <button type="button" className="bw-editor-pick" onClick={() => setPicking(true)} title={`지금 디자인: ${BRAINWAVE_PAGES.find((p) => p.id === page)?.ko ?? "기본"}`}>
            <LayoutTemplate size={15} /> 디자인 바꾸기
          </button>
          <div className="bw-editor-views" role="group" aria-label="보는 폭">
            <button type="button" className={view === "pc" ? "on" : ""} onClick={() => setView("pc")} title="컴퓨터 화면"><Monitor size={15} /> 컴퓨터</button>
            <button type="button" className={view === "mobile" ? "on" : ""} onClick={() => setView("mobile")} title="휴대폰 화면"><Smartphone size={15} /> 휴대폰</button>
          </div>
          <button type="button" className={`bw-editor-preview ${previewMode ? "on" : ""}`} title={previewMode ? "편집으로" : "미리보기"} onClick={() => { finishText(); setMenu(null); deselect(); setPreviewMode((v) => !v); }}>
            {previewMode ? <><Pencil size={14} /> 편집으로</> : <><Eye size={14} /> 미리보기</>}
          </button>
        </div>
        <div className="bw-editor-right">
          {/* 휴대폰에서도 아이콘만 남지 않게 — 짧은 이름(bw-bar-label)을 아이콘 아래에 둔다 */}
          <button type="button" className={`bw-editor-hiddenbtn ${photoList ? "on" : ""}`} onClick={openPhotoList} title="이 페이지 사진 바꾸기">
            <ImageIcon /> <span className="bw-bar-label">사진<span className="bw-bar-long"> 바꾸기</span></span>
          </button>
          <button type="button" className={`bw-editor-hiddenbtn ${secPanel ? "on" : ""}`} onClick={() => { finishText(); setMenu(null); setBtn(null); setHiddenOpen(false); setPhotoFor(null); setPhotoList(null); setSecPanel((v) => !v); }} title="구역 순서 바꾸기">
            <Rows3 /> <span className="bw-bar-label">순서<span className="bw-bar-long"> 바꾸기</span></span>
          </button>
          {userHidden.length ? (
            <button type="button" className={`bw-editor-hiddenbtn ${hiddenOpen ? "on" : ""}`} onClick={() => { finishText(); setMenu(null); setBtn(null); setSecPanel(false); setPhotoFor(null); setPhotoList(null); setHiddenOpen((v) => !v); }} title="숨긴 것 보기·되살리기">
              <EyeOff /> <span className="bw-bar-label">숨긴 것 {userHidden.length}</span>
            </button>
          ) : null}
          <button type="button" onClick={undo} disabled={!history.length} title="되돌리기"><Undo2 /><span className="bw-bar-label bw-bar-mobile">되돌리기</span></button>
          <button type="button" onClick={redo} disabled={!future.length} title="다시"><Redo2 /><span className="bw-bar-label bw-bar-mobile">다시</span></button>
          <button type="button" className="bw-editor-save" data-saved={!persistence.saving && isSaved ? "" : undefined} title="저장" onClick={() => save(true)} disabled={persistence.saving || !!uploading || ai.busy || !!pendingPatch}>{persistence.saving ? <LoaderCircle className="spin" /> : <Save />} <span className="bw-bar-label">{persistence.saving ? "저장 중" : isSaved ? "저장됨" : "저장"}</span></button>
          <button type="button" onClick={close} disabled={persistence.saving} title="닫기"><X /><span className="bw-bar-label bw-bar-mobile">닫기</span></button>
        </div>
      </header>
      {error || persistence.error ? <div className="bw-editor-error" role="alert">
        <p>{error || persistence.error}</p>
        {/* 다음에 할 일 — 로그인이 풀렸으면 다시 로그인(고친 내용은 이 탭에 보관돼 돌아오면 복구할 수 있다), 먼저 저장된 내용이 있으면 고르게 */}
        {/* 편집기 안 오류(사진 올리기 등)는 닫을 수 있다 — 다른 것을 고르거나 다시 올리면 저절로도 지워진다 */}
        {error ? <div className="bw-editor-error-actions"><button type="button" onClick={() => setError("")}>닫기</button></div> : null}
        {!error && persistence.errorCode === "LOGIN_REQUIRED" ? <div className="bw-editor-error-actions">
          <a href={`/account?next=${encodeURIComponent(typeof window === "undefined" ? "/plan/homepage" : `${window.location.pathname}${window.location.search}`)}`}>다시 로그인하기</a>
        </div> : null}
        {!error && persistence.errorCode === "LANDING_DRAFT_CONFLICT" ? <div className="bw-editor-error-actions">
          {onReloadLatest ? <button type="button" onClick={onReloadLatest}>최신 내용 불러오기</button> : null}
          <button type="button" onClick={persistence.clearError}>계속 고치기</button>
        </div> : null}
      </div> : null}
      {recoveryError ? <p className="bw-editor-error" role="status">{recoveryError}</p> : null}
      {recovery ? <section className="bw-editor-recovery" aria-label="저장하지 않은 편집 복구">
        <p>{recovery.base === initial.current ? "이 탭에 저장하지 않은 수정 내용이 있어요" : "서버에 새 버전이 있어요. 이전 수정본을 보관한 뒤 필요한 내용을 옮겨 주세요"}</p>
        {recovery.base === initial.current ? <button type="button" onClick={restoreRecovery}>수정 내용 복구</button> : <button type="button" onClick={downloadRecovery}>복구본 내려받기</button>}
        <button type="button" onClick={() => { if (recoveryKey) try { sessionStorage.removeItem(recoveryKey); } catch {} setRecovery(null); }}>복구본 삭제</button>
      </section> : null}
      {savePopup ? (
        <div className="bw-save-backdrop" onClick={() => savePopup.phase !== "publishing" && setSavePopup(null)}>
          <div className="bw-save-popup" role="dialog" aria-modal="true" aria-labelledby="bw-save-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="bw-save-title">{savePopup.phase === "live" ? "공개했어요" : savePopup.phase === "publishing" ? "공개하는 중이에요" : savePopup.phase === "error" ? "공개하지 못했어요" : "저장했어요"}</h2>
            {savePopup.phase === "saved" && <p>{published ? (liveUpToDate ? "손님 화면도 지금 모습 그대로예요." : "방금 고친 내용은 '새 버전 공개'를 눌러야 손님 화면에 보여요.") : "아직 공개 전이에요. 공개하면 손님이 볼 수 있는 주소가 생겨요."}</p>}
            {savePopup.phase === "live" && <p>{savePopup.message ?? "새 탭에서 손님이 보는 화면을 열었어요. 주소를 복사해 손님에게 보내 보세요."}</p>}
            {savePopup.phase === "error" && <p role="alert">{savePopup.message}</p>}
            {savePopup.url && savePopup.phase !== "publishing" ? (
              <div className="bw-save-url">
                <span>{savePopup.phase === "live" ? "손님이 보는 주소" : "지금 공개된 주소"}</span>
                <input readOnly value={savePopup.url} onFocus={(event) => event.currentTarget.select()} aria-label="홈페이지 주소" />
                <div>
                  <button type="button" onClick={() => void copyLink(savePopup.url!)}>{copied ? "복사했어요" : "링크 복사"}</button>
                  <a href={savePopup.url} target="_blank" rel="noopener noreferrer">새 탭에서 보기</a>
                </div>
                {/* 처음 공개하면 주소가 저절로 정해진다 — 손님에게 보내기 전에 바꿀 수 있게 주소 칸으로 바로 데려간다 */}
                {savePopup.phase === "live" && onEditAddress ? <button type="button" className="bw-save-address" onClick={() => { setSavePopup(null); invalidateAsync(); onEditAddress(); }}>주소 바꾸기</button> : null}
              </div>
            ) : null}
            <div className="bw-save-actions">
              <button type="button" className="secondary" disabled={savePopup.phase === "publishing"} onClick={() => setSavePopup(null)}>{savePopup.phase === "live" ? "닫기" : "계속 고치기"}</button>
              {onPublish && (savePopup.phase === "error" || (savePopup.phase === "saved" && !(published && liveUpToDate))) ? <button type="button" className="primary" onClick={() => void publishFromPopup()}>{published ? "새 버전 공개하기" : "공개하고 주소 받기"}</button> : null}
              {savePopup.phase === "publishing" ? <button type="button" className="primary" disabled><LoaderCircle className="spin" /> 공개하는 중</button> : null}
            </div>
          </div>
        </div>
      ) : null}
      {pendingPatch ? <section className="bw-editor-conflicts" aria-label="변경 내용 비교" aria-live="polite">
        <strong>기다리는 동안 같은 내용을 수정했어요</strong>
        {Object.entries(pendingPatch.changes).map(([id, incoming]) => <div key={id}>
          {pendingPatch.kind === "texts" ? <><p>내 수정: {over.texts[id] ?? ""}</p><p>AI 수정: {incoming}</p></> : <div className="bw-editor-conflict-images"><img src={over.images[id]} alt="현재 사진" /><img src={incoming} alt="새로 올린 사진" /></div>}
          <button type="button" onClick={() => resolvePatch(id, false)}>내 수정 유지</button>
          <button type="button" onClick={() => resolvePatch(id, true)}>새 내용 적용</button>
        </div>)}
      </section> : null}
      {/* 선택 툴바 — 누른 요소 바로 위에 뜨는 액션 줄(Wix 식). 숨기기는 우클릭 없이 여기서 */}
      {!previewMode && sel && selPos && !photoFor ? (
        <div ref={clampToolbar} className={`bw-eltool ${selPos.below ? "below" : ""}`} role="toolbar" aria-label={`선택: ${sel.kind}`} style={{ left: selPos.x, top: selPos.y }} onMouseDown={(e) => e.preventDefault()}>
          <span className="bw-eltool-kind">{sel.kind}</span>
          {/* 사진은 누르자마자 파일 창을 띄우지 않는다 — 내 사진과 추천 사진 중에서 고르게 */}
          {sel.kind === "사진" ? <button type="button" onClick={() => { pendingImage.current = sel.id; fileRef.current?.click(); }}><Upload size={13} /> 내 사진 올리기</button> : null}
          {sel.kind === "사진" && suggestedPhotos.length ? <button type="button" onClick={() => setPhotoFor(sel.id)}><ImageIcon size={13} /> 추천 사진</button> : null}
          {/* '숨기기'는 지우는 게 아니다 — 휴지통 대신 눈 감은 아이콘, 무엇을 숨기는지 이름으로 */}
          <button type="button" className="danger" onClick={() => hide(sel.id)}><EyeOff size={13} /> 이 {sel.kind} 숨기기</button>
          {sel.secId && canMoveSec(sel.secId).up ? <button type="button" title="이 구역을 위로" onClick={() => moveSection(sel.secId!, -1)}><ArrowUp size={13} /></button> : null}
          {sel.secId && canMoveSec(sel.secId).down ? <button type="button" title="이 구역을 아래로" onClick={() => moveSection(sel.secId!, 1)}><ArrowDown size={13} /></button> : null}
          {sel.secId ? <button type="button" className="danger" title="이 글·사진이 든 구역 전체를 숨겨요" onClick={() => hide(sel.secId!)}>구역 통째로 숨기기</button> : null}
        </div>
      ) : null}
      {/* 텍스트 판 — 글자를 고르면 오른쪽에 떠서 내용·크기를 세세하게 고친다(Wix 식 도킹 패널) */}
      {!previewMode && editing && sizeTarget ? (
        <aside className="bw-inspector" role="dialog" aria-label="텍스트 편집">
          <header>
            <strong><Type size={15} /> 텍스트</strong>
            <button type="button" onClick={() => { finishText(); deselect(); }} title="닫기" aria-label="닫기"><X size={16} /></button>
          </header>
          <label className="bw-ins-field">
            <span>내용</span>
            <textarea
              value={draftText}
              rows={Math.min(6, Math.max(2, draftText.split("\n").length + 1))}
              maxLength={2000}
              onChange={(e) => typeInPanel(e.target.value)}
            />
            <small>화면의 글자를 직접 눌러 고쳐도 돼요.</small>
          </label>
          <div className="bw-ins-field">
            {/* 슬라이더(70~150%)와 단추 넷이 같이 있어 무엇을 쓸지 헷갈렸다 — 단추만 */}
            <span>글씨 크기</span>
            <div className="bw-ins-steps" role="group" aria-label="크기 프리셋">
              {SIZE_STEPS.map(([scale, label]) => (
                <button
                  key={scale}
                  type="button"
                  className={(over.sizes[sizeTarget] ?? 1) === scale ? "on" : ""}
                  onClick={() => applySize(scale)}
                >{label}</button>
              ))}
            </div>
          </div>
          <button type="button" className="bw-ins-done" onClick={() => { finishText(); deselect(); }}>완료</button>
        </aside>
      ) : null}
      {/* 메뉴 판 — 머리글 가로 메뉴를 누르면 항목별 이름·링크를 정한다(Wix 메뉴 관리 식) */}
      {!previewMode && menu ? (
        <aside className="bw-inspector bw-menu-panel" role="dialog" aria-label="메뉴 관리">
          <header>
            <strong><List size={15} /> 메뉴 관리</strong>
            <button type="button" onClick={() => setMenu(null)} title="닫기"><X size={16} /></button>
          </header>
          <p className="bw-menu-hint">항목 이름(8자까지)과 누르면 갈 곳을 정해요. 휴대폰 화면에는 가로 메뉴가 보이지 않아요.</p>
          {menu.items.map((m, i) => (
            <div className="bw-menu-item" key={i}>
              <div className="bw-menu-row">
                <input
                  value={m.name}
                  maxLength={8}
                  aria-label={`메뉴 ${i + 1} 이름`}
                  onChange={(e) => { const items = [...menu.items]; items[i] = { ...m, name: e.target.value.replace(/\s+/g, " ") }; setMenu({ ...menu, items }); }}
                />
                <select
                  value={m.mode}
                  aria-label={`메뉴 ${i + 1} 이동`}
                  onChange={(e) => { const mode = e.target.value as LinkMode; const items = [...menu.items]; items[i] = { ...m, mode }; setMenu({ ...menu, items }); if (mode === "sec") jumpToSection(m.sec); }}
                >
                  <option value="none">이동 없음</option>
                  <option value="contact">문의 양식</option>
                  {secCount > 1 ? <option value="sec">다른 구역으로 이동</option> : null}
                  <option value="url">다른 사이트 주소</option>
                </select>
                <button
                  type="button"
                  title={menu.items.length <= 3 ? "메뉴는 3개까지 줄일 수 있어요" : "삭제"}
                  disabled={menu.items.length <= 3}
                  onClick={() => setMenu({ ...menu, items: menu.items.filter((_, j) => j !== i) })}
                ><Trash2 size={14} /></button>
              </div>
              {m.mode === "url" ? (
                <input
                  className="bw-menu-url"
                  placeholder="예: https://smartstore.naver.com/…"
                  maxLength={600}
                  value={m.url}
                  onChange={(e) => { const items = [...menu.items]; items[i] = { ...m, url: e.target.value }; setMenu({ ...menu, items }); }}
                />
              ) : null}
              {m.mode === "sec" ? (
                <select
                  className="bw-menu-url"
                  value={m.sec}
                  aria-label={`메뉴 ${i + 1} 이동할 구역`}
                  onChange={(e) => { const sec = Number(e.target.value); const items = [...menu.items]; items[i] = { ...m, sec }; setMenu({ ...menu, items }); jumpToSection(sec); }}
                >
                  {Array.from({ length: secCount }, (_, s) => (
                    <option key={s} value={s}>{s === 0 ? "맨 위(첫 화면)" : `위에서 ${s + 1}번째 구역`}</option>
                  ))}
                </select>
              ) : null}
            </div>
          ))}
          {menu.items.length < 6 ? (
            <button type="button" className="bw-menu-add" onClick={() => setMenu({ ...menu, items: [...menu.items, { name: "메뉴", mode: "none", url: "", sec: 0 }] })}>
              <Plus size={14} /> 항목 추가
            </button>
          ) : null}
          <div className="bw-btn-actions">
            <button type="button" onClick={() => setMenu(null)}>취소</button>
            <button type="button" className="bw-btn-apply" onClick={applyMenu} disabled={menu.items.filter((m) => m.name.trim()).length < 3}>적용</button>
          </div>
        </aside>
      ) : null}
      {/* 우클릭 메뉴 — Wix 식 컨텍스트 메뉴(숨기기·바로 편집) */}
      {ctx ? (
        <div className="bw-ctx" role="menu" style={{ left: ctx.x, top: ctx.y }} onMouseDown={(e) => e.stopPropagation()}>
          {ctx.entries.map((en, i) => (
            <button key={i} type="button" role="menuitem" className={en.danger ? "danger" : ""} onClick={() => { setCtx(null); en.act(); }}>{en.label}</button>
          ))}
        </div>
      ) : null}
      {/* 숨긴 자리 목록 — 복원은 여기서 */}
      {hiddenOpen && userHidden.length ? (
        <aside className="bw-inspector bw-hidden-panel" role="dialog" aria-label="숨긴 것">
          <header>
            <strong><EyeOff size={15} /> 숨긴 것 {userHidden.length}개</strong>
            <button type="button" onClick={() => setHiddenOpen(false)} title="닫기"><X size={16} /></button>
          </header>
          <p className="bw-menu-hint">숨긴 것은 지워진 게 아니라 손님에게 안 보일 뿐이에요. 언제든 되살릴 수 있어요.</p>
          <ul className="bw-hidden-list">
            {userHidden.map((id) => (
              <li key={id}>
                <span>{hiddenLabel(id)}</span>
                <button type="button" onClick={() => restore(id)}><RotateCcw size={13} /> 되살리기</button>
              </li>
            ))}
          </ul>
          <button type="button" className="bw-ins-done" onClick={() => { commit({ ...over, hidden: over.hidden.filter((id) => baseHidden.has(id)) }); setHiddenOpen(false); }}>모두 되살리기</button>
        </aside>
      ) : null}
      {/* 섹션 순서 판 — 드래그(또는 ↑↓)로 순서 바꾸기. 맨 위·바닥글은 고정 */}
      {secPanel ? (
        <aside className="bw-inspector bw-sec-panel" role="dialog" aria-label="구역 순서">
          <header>
            <strong><Rows3 size={15} /> 구역 순서 바꾸기</strong>
            <button type="button" onClick={() => setSecPanel(false)} title="닫기" aria-label="닫기"><X size={16} /></button>
          </header>
          {/* 움직일 수 있는 구역이 하나뿐이면 화살표가 모두 꺼져 할 일이 없다 — 그렇다고 알려 준다 */}
          <p className="bw-menu-hint">{sectionSeq().length - 2 < 2 ? "이 디자인은 구역 순서가 정해져 있어요. 보이고 싶지 않은 구역은 숨길 수 있어요." : "홈페이지는 위에서 아래로 여러 구역으로 나뉘어 있어요. 끌거나 화살표로 순서를 바꿔요. 첫 화면과 맨 아래 정보는 고정이에요."}</p>
          <ul className="bw-sec-list">
            {sectionSeq().map((b, i, seq) => {
              const locked = i === 0 || i === seq.length - 1;
              return (
                <li
                  key={b.id}
                  className={locked ? "locked" : ""}
                  draggable={!locked}
                  onDragStart={() => { dragSec.current = b.id; }}
                  onDragOver={(e) => { if (!locked) e.preventDefault(); }}
                  onDrop={() => dropSection(b.id)}
                >
                  {locked ? <em>고정</em> : <GripVertical size={14} aria-hidden />}
                  <span>{i + 1}. {sectionLabel(b.id, b.name)}</span>
                  {!locked ? (
                    <span className="bw-sec-arrows">
                      <button type="button" disabled={!canMoveSec(b.id).up} onClick={() => moveSection(b.id, -1)} title="위로"><ArrowUp size={13} /></button>
                      <button type="button" disabled={!canMoveSec(b.id).down} onClick={() => moveSection(b.id, 1)} title="아래로"><ArrowDown size={13} /></button>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {offSections.length ? (
            <>
              <p className="bw-menu-hint">아직 안 쓰는 구역이에요. 켜면 빈 칸이 생겨 직접 적을 수 있어요.</p>
              <ul className="bw-hidden-list">
                {offSections.map((id) => (
                  <li key={id}>
                    <span>{sectionNameKo(meta?.root.ch?.find((n) => n.id === id)?.name)}</span>
                    <button type="button" onClick={() => restore(id)}><Plus size={13} /> 켜기</button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {userHidden.length ? (
            <>
              <p className="bw-menu-hint">숨긴 구역·글은 아래에서 되살릴 수 있어요.</p>
              <ul className="bw-hidden-list">
                {userHidden.map((id) => (
                  <li key={id}>
                    <span>{hiddenLabel(id)}</span>
                    <button type="button" onClick={() => restore(id)}><RotateCcw size={13} /> 되살리기</button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {over.order.length ? <button type="button" className="bw-ins-done" onClick={() => commit({ ...over, order: [] })}>원래 순서로</button> : null}
        </aside>
      ) : null}
      {projectId && ai.open ? (
        <div className="bw-ai">
          <div className="bw-ai-row">
            <input
              value={ai.instruction}
              onChange={(e) => setAi((s) => ({ ...s, instruction: e.target.value }))}
              onKeyDown={(e) => { if (e.key === "Enter") void runAi(); }}
              placeholder='예: "전부 우리 가게 말투로 바꿔줘. 가격은 25,000원, 성수동 카페야"'
              maxLength={1000}
              disabled={ai.busy}
            />
            <button type="button" onClick={() => void runAi()} disabled={ai.busy || !!uploading || !!pendingPatch || ai.instruction.trim().length < 2 || (ai.balance ? ai.balance.remaining < 2000 : false)}>
              {ai.busy ? <><LoaderCircle className="spin" /> 고치는 중</> : "AI 로 고치기"}
            </button>
          </div>
          <div className="bw-ai-meta">
            {ai.balance ? (
              <span>
                남은 토큰 <b>{ai.balance.remaining.toLocaleString("ko-KR")}</b>
                {ai.balance.remaining < 2000 ? " — 충전이 필요해요" : ` (페이지 전체 고치기 약 ${Math.max(0, Math.floor(ai.balance.remaining / 8000))}회)`}
                {/* 충전일부터 1년 유효 — 먼저 사라지는 충전분의 만료일 */}
                {ai.balance.remaining > 0 && ai.balance.expiresAt ? ` · ${new Date(ai.balance.expiresAt).toLocaleDateString("ko-KR")}까지 사용` : ""}
              </span>
            ) : <span>토큰 잔액 확인 중…</span>}
            {tokenPayHref ? <a href={tokenPayHref}>토큰 20만 충전 · {ai.packAmount.toLocaleString("ko-KR")}원</a> : null}
            {ai.note ? <em>{ai.note}</em> : null}
          </div>
        </div>
      ) : null}
      {picking ? <BrainwaveTemplatePicker current={page} aiFilled={Boolean(data.aiFill)} onPick={(id) => { setPicking(false); changePage(id); }} onClose={() => setPicking(false)} /> : null}
      {/*
        * 빈 곳을 누르면 선택 해제 — 다만 그 아래에 사진이 깔려 있으면(첫 화면 큰 사진 위의 어두운 덮개·글 상자 빈칸) 그 사진을 고른다.
        * 예전엔 PC 화면에서 첫 화면 사진을 아무리 눌러도 잡히지 않았다.
        */}
      <div className="bw-editor-stage" inert={persistence.saving} onContextMenu={onStageContext} onClick={(event) => {
        finishText();
        const under = previewMode ? undefined : document.elementsFromPoint(event.clientX, event.clientY)
          .find((el): el is HTMLElement => el instanceof HTMLElement && el.matches(".bw-editor-canvas [data-bw-image]"));
        if (under) pickImage(under.dataset.bwImage!, under); else deselect();
      }}>
        {/* 분위기(색 조합)도 편집 화면에 그대로 */}
        {/* data-lead-form — 공개 화면은 문의 양식이 바로 아래 붙으면 마무리 띠의 문의 단추를 숨긴다(globals.css). 편집 화면은 그 단추에 '공개 화면에는 안 보여요'를 단다 */}
        <div className={`bw-editor-canvas view-${view} ${previewMode ? "previewing" : ""}`} data-lead-form={appendix?.leadCaptureEnabled ? "" : undefined} data-sheet-open={btn || menu ? "" : undefined} style={{ maxWidth: VIEW_W[view], ...themeStyle(data.theme) }}>
          <BrainwavePage
            pageId={page}
            overrides={{ ...over, contentMode }}
            mode={view === "mobile" ? "mobile" : "desktop"}
            onPick={previewMode ? undefined : (kind, id, el) => (kind === "text" ? pickText(id, el) : kind === "image" ? pickImage(id, el) : kind === "restore" ? restore(id) : pickButton(id, el))}
          />
          {appendix ? <PublicAppendixPreview appendix={appendix} where="editor" /> : null}
          {uploading ? <div className="bw-editor-uploading" role="status"><LoaderCircle className="spin" aria-hidden /> 사진 올리는 중</div> : null}
        </div>
      </div>
      {photoList && !previewMode ? (
        <aside className="bw-inspector bw-photo-panel" role="dialog" aria-label="이 페이지 사진">
          <header>
            <strong><ImageIcon size={15} /> 바꿀 사진 고르기</strong>
            <button type="button" onClick={() => setPhotoList(null)} title="닫기"><X size={16} /></button>
          </header>
          <p className="bw-menu-hint">바꿀 사진을 누르면 내 사진을 올리거나 추천 사진으로 바꿀 수 있어요.</p>
          {photoList.length ? <div className="bw-photo-grid">
            {photoList.map((item) => (
              <button key={item.id} type="button" onClick={() => choosePhoto(item.id)} title="이 사진 바꾸기">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {item.src ? <img src={item.src.replace(/w=\d+/, "w=360")} alt="" loading="lazy" /> : <span className="bw-photo-empty">빈 사진 자리</span>}
              </button>
            ))}
          </div> : <p className="bw-menu-hint">이 디자인에는 바꿀 사진이 없어요.</p>}
        </aside>
      ) : null}
      {photoFor && !previewMode ? (
        <aside className="bw-inspector bw-photo-panel" role="dialog" aria-label="추천 사진">
          <header>
            <strong><ImageIcon size={15} /> 추천 사진</strong>
            <button type="button" onClick={() => setPhotoFor(null)} title="닫기"><X size={16} /></button>
          </header>
          <p className="bw-menu-hint">업종에 맞춰 고른 사진이에요. 누르면 바로 바뀌고, 되돌리기로 취소할 수 있어요.</p>
          <div className="bw-photo-grid">
            {suggestedPhotos.map((url) => (
              <button key={url} type="button" className={over.images[photoFor] === url ? "on" : ""} onClick={() => usePhoto(photoFor, url)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url.replace(/w=\d+/, "w=360")} alt="" loading="lazy" />
              </button>
            ))}
          </div>
          <button type="button" className="bw-ins-done" onClick={() => { pendingImage.current = photoFor; setPhotoFor(null); fileRef.current?.click(); }}><Upload size={14} /> 내 사진 올리기</button>
        </aside>
      ) : null}
      {btn ? (
        <div className="bw-btn-panel" role="dialog" aria-label="버튼 설정">
          <header className="bw-btn-head"><strong>이 버튼을 누르면</strong><button type="button" onClick={() => setBtn(null)} aria-label="닫기"><X size={16} /></button></header>
          <div className="bw-btn-opts" role="radiogroup">
            <label><input type="radio" name="bw-btn-dest" checked={btn.mode === "contact"} onChange={() => setBtn({ ...btn, mode: "contact" })} /> 문의·신청 양식으로 <small>페이지 아래 양식으로 내려가요</small></label>
            {secCount > 1 ? (
              <label><input type="radio" name="bw-btn-dest" checked={btn.mode === "sec"} onChange={() => { setBtn({ ...btn, mode: "sec" }); jumpToSection(btn.sec); }} /> 이 페이지의 다른 구역으로 <small>이 페이지 안의 다른 칸으로 내려가요</small></label>
            ) : null}
            <label><input type="radio" name="bw-btn-dest" checked={btn.mode === "tel"} onChange={() => setBtn({ ...btn, mode: "tel", url: btn.mode === "sms" ? btn.url : "" })} /> 전화 걸기 <small>휴대폰에서 누르면 바로 전화가 걸려요</small></label>
            <label><input type="radio" name="bw-btn-dest" checked={btn.mode === "sms"} onChange={() => setBtn({ ...btn, mode: "sms", url: btn.mode === "tel" ? btn.url : "" })} /> 문자 보내기 <small>휴대폰에서 누르면 문자 쓰기 화면이 열려요</small></label>
            <label><input type="radio" name="bw-btn-dest" checked={btn.mode === "url"} onChange={() => setBtn({ ...btn, mode: "url" })} /> 다른 사이트 주소 열기 <small>카카오톡 채널·네이버 예약·스마트스토어 등</small></label>
            <label><input type="radio" name="bw-btn-dest" checked={btn.mode === "none"} onChange={() => setBtn({ ...btn, mode: "none" })} /> 아무 동작 없음</label>
          </div>
          {btn.mode === "sec" ? (
            <select
              className="bw-btn-url"
              value={btn.sec}
              aria-label="이동할 구역"
              onChange={(e) => { const sec = Number(e.target.value); setBtn({ ...btn, sec }); jumpToSection(sec); }}
            >
              {Array.from({ length: secCount }, (_, s) => (
                <option key={s} value={s}>{s === 0 ? "맨 위(첫 화면)" : `위에서 ${s + 1}번째 구역`}</option>
              ))}
            </select>
          ) : null}
          {btn.mode === "tel" || btn.mode === "sms" ? (
            <input
              className="bw-btn-url"
              value={btn.url}
              inputMode="tel"
              placeholder="전화번호 (예: 010-1234-5678)"
              maxLength={30}
              autoFocus
              aria-invalid={Boolean(btn.url.trim()) && !phoneDigits(btn.url)}
              onChange={(e) => setBtn({ ...btn, url: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter") applyBtn(); }}
            />
          ) : null}
          {btn.mode === "url" ? (
            <input
              className="bw-btn-url"
              value={btn.url}
              placeholder="예: https://pf.kakao.com/…  https://booking.naver.com/…  https://smartstore.naver.com/…"
              maxLength={600}
              autoFocus
              onChange={(e) => setBtn({ ...btn, url: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter") applyBtn(); }}
            />
          ) : null}
          {btn.textId ? (
            <label className="bw-btn-label"><span>버튼 글자</span>
              <input value={btn.label} maxLength={80} onChange={(e) => setBtn({ ...btn, label: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") applyBtn(); }} />
            </label>
          ) : null}
          <div className="bw-btn-actions">
            <button type="button" onClick={() => setBtn(null)}>취소</button>
            <button type="button" className="bw-btn-apply" onClick={applyBtn}>적용</button>
          </div>
        </div>
      ) : null}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      <LandingImageCrop file={imageCrop?.file ?? null} onApply={file => void uploadCroppedImage(file)} onCancel={() => setImageCrop(null)} />
      <p className="bw-editor-hint">
        {previewMode ? <><Eye /> 손님에게 보이는 모습이에요. 맨 아래 문의 양식은 모양만 보여요.</> : <><Pencil /> 글이나 사진을 누르면 고칠 수 있어요. 떠 있는 줄에서 숨기기도 할 수 있어요.</>}
        {changed ? <b> 고친 곳 {changed}개</b> : null}
        {/* 저장 안내 — 예전엔 화면 오른쪽 아래에 떠서 이 안내 줄을 덮었다. 같은 줄 오른쪽에 둔다.
            공개 중이어도 방금 공개해 손님 화면이 저장본과 같으면 '새 버전 공개 후'라고 하지 않는다 */}
        {/* 버튼·메뉴 판이 열려 있으면 감춘다 — 휴대폰에서 판의 [적용] 위에 겹쳤다(감사 r36) */}
        {persistence.savedAt && !persistence.saving && !persistence.error && !btn && !menu ? <span className="bw-editor-saved" role="status">{isSaved ? (published ? (liveUpToDate ? "저장 완료 · 손님 화면에도 반영됐어요" : "저장 완료 · 손님 화면은 ‘새 버전 공개’ 후 바뀌어요") : "저장 완료") : "저장하지 않은 수정"}</span> : null}
      </p>
    </div>
  );
}
