import { fail, ok, type ActionResult, type ActionTable, type DocStore, type ScreenSection } from "../system-actions/core";

/*
 * 앱 설정 동작 — 참고 앱 이름 · 값 그대로(명세 05 의 7장 L · 앱 코드 VOC.system_actions, 23 문서 C-11):
 *   welcome_chat_now · share_screenshot(app, message) · copy_text(text!, sensitive) · share_text(text!) · issue_report(description!, category)
 *   leave_room(room_id!) · set_room_notifications(room_id!, muted!) · set_room_pinned(room_id!, pinned!)
 *   extra_conversation_rename(id!, title!) · extra_conversation_store(id!, stored!) · extra_conversation_delete(id!)
 *   set_guide_dismissed(guide!, dismissed!) · mark_seen(flag!) · set_language(language!) · tab_layout_move(id!, after!)
 * 값:
 *   언어      앱 코드 그대로 5개(en · ko · ja · tr · zh-Hant — RES/res/xml/locales_config.xml, 23 문서 C-11 '언어'). 화면 글은 지금 한국어 한 벌이라
 *             고른 언어는 AI 답 언어 · 날짜 표기에 쓰고, 화면 글 번역은 대입(한국어 그대로) — 구현(다른 길)
 *   신고 분류  참고 앱 분류 값은 암호화 묶음 → 대입: 우리 문의 분류(대화 · 대신 하는 일 · 결제 · 계정 · 그 밖) · 첨부 그림 3장(issue_media_picker 자리)
 *             보낸 신고는 1:1 문의(support_conversations)에 그대로 들어간다 — 사장님이 보는 곳이 같다
 *   복사      sensitive 면 60초 뒤 클립보드를 비운다(안드로이드 EXTRA_IS_SENSITIVE 대신 — 웹에는 그 표시가 없다, 다른 길)
 *   화면 공유  share_screenshot 은 고른 말을 그림 카드(PNG, /api/app-prefs/share-card)로 만들어 휴대폰 공유창에 넘긴다(웹은 앱을 고를 수 없어 공유창이 고른다)
 *   탭 순서    아래 탭 5칸(대화 · 둘러보기 · 사람 · 보관함 · 나) 순서 — 맨 앞 '대화'는 고정
 */
export const APP_PREFS_ACTIONS = ["welcome_chat_now", "share_screenshot", "copy_text", "share_text", "issue_report", "leave_room", "set_room_notifications", "set_room_pinned", "extra_conversation_rename", "extra_conversation_store", "extra_conversation_delete", "set_guide_dismissed", "mark_seen", "set_language", "tab_layout_move"] as const;
export const LANGUAGES = [{ id: "ko", label: "한국어" }, { id: "en", label: "English" }, { id: "ja", label: "日本語" }, { id: "tr", label: "Türkçe" }, { id: "zh-Hant", label: "繁體中文" }] as const;
export const REPORT_CATEGORIES = [{ id: "chat", label: "대화" }, { id: "work", label: "대신 하는 일" }, { id: "payment", label: "결제" }, { id: "account", label: "계정" }, { id: "other", label: "그 밖" }] as const;
export const TABS = ["talk", "explore", "people", "files", "my"] as const;
export const GUIDES = ["talk-first", "explore-intro", "people-intro", "files-intro", "connections-intro"] as const;
export const SENSITIVE_CLEAR_MS = 60_000;
const ID = { kind: "text", max: 80, required: true, pattern: /^[A-Za-z0-9:_-]+$/ } as const;

export type Room = { muted?: boolean; pinned?: boolean; leftAt?: string; title?: string; stored?: boolean; deletedAt?: string };
export type Report = { id: string; category: string; description: string; images: number; at: string };
export type AppPrefsDoc = { language: string; guides: Record<string, boolean>; seen: Record<string, string>; tabs: string[]; rooms: Record<string, Room>; reports: Report[]; welcomeChatAt: string | null };
export const freshAppPrefs = (): AppPrefsDoc => ({ language: "ko", guides: {}, seen: {}, tabs: [...TABS], rooms: {}, reports: [], welcomeChatAt: null });
export function normalizeAppPrefs(raw: unknown): AppPrefsDoc {
  const base = freshAppPrefs();
  if (!raw || typeof raw !== "object") return base;
  const doc = { ...base, ...(raw as Partial<AppPrefsDoc>) };
  const tabs = Array.isArray(doc.tabs) && doc.tabs.length === TABS.length && TABS.every((tab) => doc.tabs.includes(tab)) && doc.tabs[0] === "talk" ? doc.tabs : base.tabs;
  return { ...doc, tabs, reports: Array.isArray(doc.reports) ? doc.reports.slice(-20) : [] };
}

export type ReportPort = { send(input: { id: string; body: string }): Promise<boolean> };
export type HistoryPort = { clear(planKey: string): Promise<number> } | null;
export type AppPrefsCtx = { owner: string; now: Date; store: DocStore<AppPrefsDoc>; report: ReportPort; history: HistoryPort; random(): string };

async function edit(ctx: AppPrefsCtx, run: (doc: AppPrefsDoc) => Promise<ActionResult> | ActionResult) {
  const doc = await ctx.store.read(ctx.owner);
  const result = await run(doc);
  if (result.ok) await ctx.store.write(ctx.owner, doc);
  return result;
}
const room = (doc: AppPrefsDoc, id: string) => (doc.rooms[id] ??= {});
/** 아래 탭 순서 — 저장된 순서대로(모르는 값 · 빠진 값이 있으면 기본) */
export const orderedTabs = <T extends { id: string }>(order: readonly string[], tabs: readonly T[]): T[] => {
  const clean = normalizeAppPrefs({ tabs: [...order] }).tabs;
  return clean.map((id) => tabs.find((tab) => tab.id === id)).filter((tab): tab is T => Boolean(tab));
};

export const APP_PREFS_TABLE: ActionTable<AppPrefsCtx> = {
  welcome_chat_now: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.welcomeChatAt = ctx.now.toISOString(); return ok("첫 대화를 열어요.", { go: "/plan/talk?new=1" }); }) },
  share_screenshot: {
    params: { app: { kind: "text", max: 30 }, message: { kind: "text", max: 500 } },
    run: (v) => ok("공유할 그림을 만들었어요.", { share: { kind: "image", card: `/api/app-prefs/share-card?text=${encodeURIComponent(String(v.message ?? "오늘창업"))}`, app: v.app ?? null } }),
  },
  copy_text: { params: { text: { kind: "text", max: 4000, required: true }, sensitive: { kind: "bool" } }, run: (v) => ok(v.sensitive ? "복사했어요. 1분 뒤 지워져요." : "복사했어요.", { copy: { text: v.text, clearAfterMs: v.sensitive ? SENSITIVE_CLEAR_MS : null } }) },
  share_text: { params: { text: { kind: "text", max: 4000, required: true } }, run: (v) => ok("공유창을 열어요.", { share: { kind: "text", text: v.text } }) },
  issue_report: {
    params: { description: { kind: "text", max: 2000, required: true }, category: { kind: "enum", values: REPORT_CATEGORIES.map((c) => c.id) }, images: { kind: "list", max: 3, item: 400_000 } },
    run: (v, ctx) => edit(ctx, async (doc) => {
      const images = ((v.images as string[] | undefined) ?? []).filter((image) => /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image));
      const category = REPORT_CATEGORIES.find((c) => c.id === (v.category ?? "other"))!;
      const id = ctx.random();
      const sent = await ctx.report.send({ id, body: `[문제 신고 · ${category.label}]\n${v.description as string}${images.length ? `\n(그림 ${images.length}장 첨부)` : ""}` });
      if (!sent) return fail("REPORT_FAILED", "신고를 보내지 못했어요. 잠시 후 다시 해 주세요.");
      doc.reports = [...doc.reports, { id, category: category.id, description: (v.description as string).slice(0, 200), images: images.length, at: ctx.now.toISOString() }].slice(-20);
      return ok("신고를 보냈어요. 답은 문의 · 문제 알리기에서 볼 수 있어요.");
    }),
  },
  leave_room: { params: { room_id: ID }, run: (v, ctx) => edit(ctx, (doc) => { const r = room(doc, v.room_id as string); if (r.leftAt) return fail("ALREADY_LEFT", "이미 나간 대화방이에요."); r.leftAt = ctx.now.toISOString(); r.pinned = false; return ok("대화방에서 나갔어요."); }) },
  set_room_notifications: { params: { room_id: ID, muted: { kind: "bool", required: true } }, run: (v, ctx) => edit(ctx, (doc) => { room(doc, v.room_id as string).muted = v.muted as boolean; return ok(v.muted ? "이 대화방 알림을 껐어요." : "이 대화방 알림을 켰어요."); }) },
  set_room_pinned: {
    params: { room_id: ID, pinned: { kind: "bool", required: true } },
    run: (v, ctx) => edit(ctx, (doc) => {
      // 고정은 5개까지(대입: 아래 탭 5칸과 같은 수 — 참고 앱 상한 값은 암호화 묶음)
      if (v.pinned && Object.values(doc.rooms).filter((r) => r.pinned).length >= 5 && !doc.rooms[v.room_id as string]?.pinned) return fail("PIN_FULL", "고정은 5개까지예요.");
      room(doc, v.room_id as string).pinned = v.pinned as boolean; return ok(v.pinned ? "맨 위에 고정했어요." : "고정을 풀었어요.");
    }),
  },
  extra_conversation_rename: { params: { id: ID, title: { kind: "text", max: 40, required: true } }, run: (v, ctx) => edit(ctx, (doc) => { room(doc, v.id as string).title = v.title as string; return ok("이름을 바꿨어요."); }) },
  extra_conversation_store: { params: { id: ID, stored: { kind: "bool", required: true } }, run: (v, ctx) => edit(ctx, (doc) => { room(doc, v.id as string).stored = v.stored as boolean; return ok(v.stored ? "보관했어요." : "보관을 풀었어요."); }) },
  extra_conversation_delete: {
    params: { id: ID },
    run: (v, ctx) => edit(ctx, async (doc) => {
      // 대화 기록이 서버에 있으면 그 대화의 말을 실제로 지운다(talk_messages) — 없으면 이 기기 목록에서만
      const removed = ctx.history ? await ctx.history.clear(v.id as string) : 0;
      room(doc, v.id as string).deletedAt = ctx.now.toISOString();
      return ok(removed ? `대화를 지웠어요(말 ${removed}개).` : "대화를 지웠어요.");
    }),
  },
  set_guide_dismissed: { params: { guide: { kind: "enum", values: GUIDES, required: true }, dismissed: { kind: "bool", required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.guides[v.guide as string] = v.dismissed as boolean; return ok(v.dismissed ? "안내를 닫았어요." : "안내를 다시 보여 드려요."); }) },
  mark_seen: { params: { flag: { kind: "text", max: 60, required: true, pattern: /^[a-z0-9_.-]+$/ } }, run: (v, ctx) => edit(ctx, (doc) => { if (Object.keys(doc.seen).length >= 100 && !doc.seen[v.flag as string]) return fail("TOO_MANY", "표시를 더 넣을 수 없어요."); doc.seen[v.flag as string] = ctx.now.toISOString(); return ok("봤어요."); }) },
  set_language: { params: { language: { kind: "enum", values: LANGUAGES.map((l) => l.id), required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.language = v.language as string; return ok(v.language === "ko" ? "한국어로 바꿨어요." : "AI 답과 날짜를 그 언어로 써요. 화면 글은 아직 한국어예요."); }) },
  tab_layout_move: {
    params: { id: { kind: "enum", values: TABS, required: true }, after: { kind: "enum", values: TABS, required: true } },
    run: (v, ctx) => edit(ctx, (doc) => {
      const id = v.id as string, after = v.after as string;
      if (id === "talk") return fail("FIXED_TAB", "'대화' 탭은 맨 앞에 고정이에요.");
      if (id === after) return fail("SAME_TAB", "같은 탭이에요.");
      const rest = doc.tabs.filter((tab) => tab !== id);
      rest.splice(rest.indexOf(after) + 1, 0, id);
      doc.tabs = rest;
      return ok("탭 순서를 바꿨어요.");
    }),
  },
};

const TAB_LABEL: Record<string, string> = { talk: "대화", explore: "둘러보기", people: "사람", files: "보관함", my: "나" };
export function appPrefsScreen(doc: AppPrefsDoc): ScreenSection[] {
  const rooms = Object.entries(doc.rooms).filter(([, r]) => !r.deletedAt && !r.leftAt);
  return [
    { id: "language", title: "언어", rows: LANGUAGES.map((lang) => ({ id: lang.id, label: lang.label, value: doc.language === lang.id ? "✓ 쓰는 중" : undefined, buttons: doc.language === lang.id ? [] : [{ label: "고르기", action: "set_language", params: { language: lang.id } }] })) },
    { id: "tabs", title: "아래 탭 순서", rows: doc.tabs.map((tab, index) => ({ id: tab, label: `${index + 1}. ${TAB_LABEL[tab]}`, buttons: tab === "talk" || index <= 1 ? [] : [{ label: "앞으로", action: "tab_layout_move", params: { id: tab, after: doc.tabs[index - 2]! } }] })) },
    { id: "guides", title: "안내", rows: GUIDES.map((guide) => ({ id: guide, label: GUIDE_LABEL[guide], toggle: { action: "set_guide_dismissed", params: { guide }, key: "dismissed", on: Boolean(doc.guides[guide]) } })), buttons: [{ label: "첫 대화 다시 시작", action: "welcome_chat_now" }] },
    { id: "rooms", title: "대화방", empty: "아직 바꾼 대화방이 없어요. 대화방에서 길게 누르면 여기 모여요.", rows: rooms.map(([id, r]) => ({ id, label: r.title ?? "대화", value: [r.pinned ? "고정" : "", r.muted ? "알림 끔" : "", r.stored ? "보관" : ""].filter(Boolean).join(" · ") || undefined, toggle: { action: "set_room_notifications", params: { room_id: id }, key: "muted", on: Boolean(r.muted) }, buttons: [
      { label: r.pinned ? "고정 풀기" : "고정", action: "set_room_pinned", params: { room_id: id, pinned: !r.pinned } },
      { label: "이름 바꾸기", action: "extra_conversation_rename", params: { id }, fields: [{ name: "title", label: "새 이름", required: true, max: 40 }] },
      { label: r.stored ? "보관 풀기" : "보관", action: "extra_conversation_store", params: { id, stored: !r.stored } },
      { label: "나가기", action: "leave_room", params: { room_id: id }, danger: true, confirm: "이 대화방에서 나갈까요?" },
      { label: "지우기", action: "extra_conversation_delete", params: { id }, danger: true, confirm: "이 대화를 지울까요? 되돌릴 수 없어요." },
    ] })) },
    { id: "report", title: "문제 신고", rows: doc.reports.slice(-3).reverse().map((report) => ({ id: report.id, label: REPORT_CATEGORIES.find((c) => c.id === report.category)?.label ?? "그 밖", value: `${report.at.slice(0, 10)} · ${report.description.slice(0, 40)}${report.images ? ` · 그림 ${report.images}장` : ""}` })), empty: "보낸 신고가 없어요.", buttons: [{ label: "문제 알리기", action: "issue_report", fields: [{ name: "category", label: `분류(${REPORT_CATEGORIES.map((c) => c.id).join(" · ")})`, max: 10, value: "other" }, { name: "description", label: "무슨 일이 있었나요", required: true, max: 2000 }, { name: "images", label: "그림(3장까지)", type: "image" }] }] },
  ];
}
const GUIDE_LABEL: Record<(typeof GUIDES)[number], string> = { "talk-first": "대화 첫 안내 닫기", "explore-intro": "둘러보기 안내 닫기", "people-intro": "사람 안내 닫기", "files-intro": "보관함 안내 닫기", "connections-intro": "연결 안내 닫기" };
