"use client";

import { useCallback, useEffect, useState } from "react";
import type { LandingLeadRecord } from "../../../lib/landing/domain";
import { fetchWithTimeout } from "../../../lib/client/user-error";
import type { TalkInboxItem } from "../../../lib/cs-talktalk/server";
import type { KakaoInboxItem } from "../../../lib/cs-kakao/server";

/*
 * 내 문의 — 모든 사업의 홈페이지 문의를 한곳에 모은다(소유자 요청 2026-10-07: 홈페이지 화면 5번 칸 대신
 * 왼쪽 메뉴 '내 문의'에서 메신저처럼 보기). 서버의 /api/plan/inquiries 한 번으로 이 주인의 모든 사업 문의를 읽는다
 * (이 기기에 저장된 사업만 보던 예전 방식은 다른 기기에서 만든 사업의 문의를 빠뜨렸다).
 */
export type Inquiry = { lead: LandingLeadRecord; planId: string; planTitle: string; projectId: string; businessName: string };
/** 네이버 톡톡 대화(lib/cs-talktalk — 스위치가 꺼지면 늘 빈 목록) — 홈페이지 문의와 같은 목록에 '톡톡' 표시로 섞인다 */
export type TalkInquiry = TalkInboxItem & { planTitle: string };
/** 카카오톡 채널 대화(lib/cs-kakao — 스위치가 꺼지면 늘 빈 목록) — 같은 목록에 '카카오' 표시로 섞인다. 처리 완료 기록 · 못 읽음 줄은 톡톡과 같은 칸을 쓴다(대화 번호는 서로 겹치지 않는다) */
export type KakaoInquiry = KakaoInboxItem & { planTitle: string };
/** talkError · kakaoError: 톡톡 · 카카오 대화를 읽지 못함(홈페이지 문의는 읽음) — '문의 없음'으로 바꾸지 않고 채널마다 제 문구 한 줄로 알린다 */
type Loaded = { items: Inquiry[]; talk: TalkInquiry[]; kakao: KakaoInquiry[]; talkError: boolean; kakaoError: boolean; published: number | null; at: number };

let cache: Loaded | null = null;
let pending: Promise<Loaded> | null = null;
/*
 * 처리 완료를 바꾼 기록 — 그보다 먼저 출발한 목록 요청이 늦게 도착해도 바꾼 값을 덮어쓰지 않게 얹어 둔다.
 * (예전엔 처리 완료를 누른 직후 늦게 온 옛 목록이 '답할 문의'로 되돌렸다)
 */
const overrides = new Map<string, { handledAt: string | null; at: number }>();
/** 톡톡 대화의 처리 완료(답한 때)를 바꾼 기록 — 위와 같은 까닭 */
const talkOverrides = new Map<string, { answeredAt: string | null; at: number }>();
/** 목록이 바뀌면(새로 불러옴·처리 완료) 이 이름으로 알린다 — 왼쪽 메뉴 숫자와 목록 화면이 같이 바뀐다 */
export const INQUIRIES_EVENT = "oneulstart:inquiries-changed";
const FRESH_MS = 180_000;
const LOAD_ERROR = "문의를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.";
const SLOW_ERROR = "불러오기가 늦어지고 있어요. 연결을 확인하고 다시 시도해 주세요.";
export const AUTH_ERROR = "로그인이 풀렸어요. 다시 로그인하면 이어서 볼 수 있어요.";

function applyOverrides(items: Inquiry[], startedAt: number): Inquiry[] {
  // 목록 요청이 출발한 뒤에 바꾼 것만 얹는다 — 그 전에 바꾼 것은 서버 목록에 이미 들어 있다
  for (const [leadId, change] of overrides) if (change.at < startedAt - 60_000) overrides.delete(leadId);
  return items.map(item => {
    const change = overrides.get(item.lead.id);
    return change && change.at >= startedAt ? { ...item, lead: { ...item.lead, handledAt: change.handledAt } } : item;
  });
}

function applyTalkOverrides<T extends { id: string; answeredAt: string | null }>(talk: T[], startedAt: number): T[] {
  for (const [threadId, change] of talkOverrides) if (change.at < startedAt - 60_000) talkOverrides.delete(threadId);
  return talk.map(item => {
    const change = talkOverrides.get(item.id);
    return change && change.at >= startedAt ? { ...item, answeredAt: change.answeredAt } : item;
  });
}

async function fetchAll(): Promise<Loaded> {
  const startedAt = Date.now();
  // 서버가 답을 주지 않으면 20초 뒤 끊는다 — '문의를 불러오고 있어요'가 끝없이 돌지 않게
  const response = await fetchWithTimeout("/api/plan/inquiries", { cache: "no-store" });
  if (response.status === 401) throw new Error("INQUIRIES_AUTH_REQUIRED");
  const data = await response.json().catch(() => null) as { items?: Inquiry[]; talk?: TalkInquiry[] | null; kakao?: KakaoInquiry[] | null; published?: number | null } | null;
  // 실패를 '문의 없음'으로 바꾸지 않는다 — 예전엔 연결이 끊기면 '아직 들어온 문의가 없어요'가 3분 동안 남았다
  if (!response.ok || !Array.isArray(data?.items)) throw new Error("INQUIRIES_LOAD_FAILED");
  const talk = Array.isArray(data.talk) ? applyTalkOverrides(data.talk, startedAt) : [];
  const kakao = Array.isArray(data.kakao) ? applyTalkOverrides(data.kakao, startedAt) : [];
  return { items: applyOverrides(data.items, startedAt), talk, kakao, talkError: data.talk === null, kakaoError: data.kakao === null, published: typeof data.published === "number" ? data.published : null, at: Date.now() };
}

function announce() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(INQUIRIES_EVENT));
}

export function loadInquiries(force = false): Promise<Loaded> {
  if (!force && cache && Date.now() - cache.at < FRESH_MS) return Promise.resolve(cache);
  if (!pending) pending = fetchAll().then(value => { cache = value; announce(); return value; }).finally(() => { pending = null; });
  return pending;
}

/** 처리 완료를 바꾼 뒤 — 기억한 목록을 고치고 메뉴 숫자에 알린다 */
export function markInquiryHandled(leadId: string, handledAt: string | null) {
  overrides.set(leadId, { handledAt, at: Date.now() });
  if (cache) cache = { ...cache, items: cache.items.map(item => item.lead.id === leadId ? { ...item, lead: { ...item.lead, handledAt } } : item) };
  announce();
}

/** 톡톡 대화의 처리 완료를 바꾼 뒤(보냄 · 처리 완료 표시) — 위와 같다 */
export function markTalkInquiryHandled(threadId: string, answeredAt: string | null) {
  talkOverrides.set(threadId, { answeredAt, at: Date.now() });
  if (cache) cache = { ...cache, talk: cache.talk.map(item => item.id === threadId ? { ...item, answeredAt } : item), kakao: cache.kakao.map(item => item.id === threadId ? { ...item, answeredAt } : item) };
  announce();
}

/** 답할 문의 수 — 홈페이지 문의 + 톡톡 대화(넘기면) */
export function unansweredCount(items: Inquiry[] | LandingLeadRecord[], talk: readonly TalkInquiry[] | null = null, kakao: readonly KakaoInquiry[] | null = null): number {
  return items.filter(item => ("lead" in item ? item.lead : item).handledAt === null).length + (talk ?? []).filter(item => item.answeredAt === null).length + (kakao ?? []).filter(item => item.answeredAt === null).length;
}

/** enabled=false 면 부르지 않는다(로그인 전 왼쪽 메뉴) */
export function useInquiries(enabled = true) {
  // 첫 화면은 서버와 같게 비워 두고, 올라온 뒤에 기억한 목록을 채운다(서버 화면과 어긋나지 않게)
  const [state, setState] = useState<{ items: Inquiry[] | null; talk: TalkInquiry[]; kakao: KakaoInquiry[]; talkError: boolean; kakaoError: boolean; published: number | null; error: string }>({ items: null, talk: [], kakao: [], talkError: false, kakaoError: false, published: null, error: "" });
  const refresh = useCallback((force = false) => {
    if (!enabled) return;
    loadInquiries(force)
      .then(value => setState({ items: value.items, talk: value.talk, kakao: value.kakao, talkError: value.talkError, kakaoError: value.kakaoError, published: value.published, error: "" }))
      .catch((error: unknown) => {
        const name = error instanceof Error ? error.name : "";
        const message = error instanceof Error && error.message === "INQUIRIES_AUTH_REQUIRED" ? AUTH_ERROR : name === "TimeoutError" || name === "AbortError" ? SLOW_ERROR : LOAD_ERROR;
        setState(current => ({ ...current, error: message }));
      });
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    if (cache) setState({ items: cache.items, talk: cache.talk, kakao: cache.kakao, talkError: cache.talkError, kakaoError: cache.kakaoError, published: cache.published, error: "" });
    refresh();
    const changed = () => { if (cache) setState({ items: cache.items, talk: cache.talk, kakao: cache.kakao, talkError: cache.talkError, kakaoError: cache.kakaoError, published: cache.published, error: "" }); };
    window.addEventListener(INQUIRIES_EVENT, changed);
    return () => window.removeEventListener(INQUIRIES_EVENT, changed);
  }, [enabled, refresh]);
  return { ...state, refresh };
}
