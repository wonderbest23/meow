import { fail, ok, type ActionResult, type ActionTable, type ScreenSection, type Values } from "../system-actions/core";
import { briefFromMessage, RECEIVE_DAILY_LIMIT, RECEIVE_LIMIT_LINE } from "./share-rule";
import { HandleTaken, type Edge, type Profile, type SocialStore } from "./store";

/*
 * 사람끼리 · 가입 · 프로필 동작 — 참고 앱 이름 · 값 그대로(명세 05 의 7장 D · J, 23 문서 C-11 '사람 프로필' · '사람끼리' · '가입').
 * 가입 단계는 앱 코드 그대로(ND15 onboarding_scene_signup): login → phone → invite_waitlist → name → birthday → consent → jaum → character_name → character_voice
 *   → model_training_consent → contacts → guide → guide_privacy. 우리 가입은 이메일 계정이 먼저라, 이 판은 '가입 뒤 프로필 채우기'로 같은 순서를 따른다(대입).
 * 예외 하나: AI 끼리 만나기는 참고 앱 이름에 제품 이름이 들어 있어 우리 이름 meet_ai 로 쓴다(값은 그대로).
 * 대화방 종류는 앱 코드 그대로: direct(사람끼리) · character_direct(남의 AI 와) · character_pair(AI 끼리 — 주인은 지켜보기) · group.
 * user_id 값은 남에게 보이는 공개 번호(public_id) 또는 '@핸들' — 가명(owner_hash)은 어디에도 내보내지 않는다.
 * 대입: 받는 쪽 하루 상한 20(share-rule.ts) · 검색 10명 · 그룹 20개 · 신고 글 1000자 · 사진 200KB · 소개 150자 · 핸들 3~20자(영문 소문자 · 숫자 · _ . ) · 지역은 한국만 열림.
 * 바깥 연결부: 초대 문자(SmsPort — 가짜만, 업체 = 사장님 차례) · X 프로필 읽기(XProfilePort — 가짜만, 열쇠 X_BEARER_TOKEN = 사장님 차례).
 * 소개 자동 생성(bio_generate)은 AI 를 부르지 않는 틀 문장(구현(다른 길) — 실제 AI 시험은 사장님 허락 뒤).
 */
export const SOCIAL_ACTIONS = [
  "chat_request_accept", "chat_request_decline", "user_chat_request_send", "contact_phone_lookup", "contact_group_save", "contact_group_delete", "contact_group_move",
  "contacts_match", "contacts_candidate_query", "dismiss_contact_candidate", "dismiss_contact_match", "friend_block", "friend_unblock", "friend_remove",
  "friend_request_accept", "friend_request_decline", "friend_request_send", "invite_contact", "meet_ai", "cancel_meeting", "open_character_direct_room",
  "open_direct_room", "save_character_settings", "save_clone_brief", "save_friend_settings", "scan_friend_qr", "share_invite_link", "share_profile_link",
  "user_lookup", "user_report", "user_search",
] as const;
export const PROFILE_ACTIONS = [
  "invite_code_use", "invite_waitlist_join", "invite_code_claim", "onboarding_complete", "onboarding_bio_continue", "onboarding_region_check", "bio_generate",
  "x_bio_read", "profile_photo_choose", "profile_photo_delete", "profile_photo_take", "profile_link_update", "profile_update", "region_waitlist_join",
] as const;
export const ONBOARDING_STEPS = ["login", "phone", "invite_waitlist", "name", "birthday", "consent", "jaum", "character_name", "character_voice", "model_training_consent", "contacts", "guide", "guide_privacy"] as const;
/** 가입 단계 화면 이름(단계 값은 앱 코드 그대로) */
export const STEP_LABELS: Record<(typeof ONBOARDING_STEPS)[number], string> = { login: "로그인", phone: "전화번호", invite_waitlist: "초대 · 대기", name: "이름", birthday: "생일", consent: "동의", jaum: "글자 몸", character_name: "AI 이름", character_voice: "AI 목소리", model_training_consent: "학습 동의", contacts: "연락처", guide: "안내", guide_privacy: "개인정보 안내" };
export const ROOM_KINDS = ["direct", "character_direct", "character_pair", "group"] as const;
export const OPEN_REGIONS: readonly string[] = ["KR"];
export const LINK_KINDS = ["instagram", "x", "website", "kakao", "youtube", "blog"] as const;
export const LIMITS = { search: 10, groups: 20, report: 1000, photoChars: 280_000, bio: 150, briefs: 30 } as const;

export type SmsPort = { send(phone: string, text: string): Promise<{ ok: boolean }> };
export type XProfilePort = { read(connectionId: string): Promise<{ bio: string; photo: string | null } | null> };
export type SocialCtx = { owner: string; now: Date; store: SocialStore; origin: string; random(): string; sms: SmsPort | null; x: XProfilePort | null; hashPhone(phone: string): Promise<string> };

const kstDay = (now: Date) => new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
const USER = { kind: "text", max: 40, required: true, pattern: /^(@[a-z0-9_.]{3,20}|[0-9a-f-]{36})$/ } as const;
const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]) as [string, string];
const shown = (p: Profile) => `${p.doc.displayName ?? "이름 없음"}${p.handle ? ` (@${p.handle})` : ""}`;
const normalizeMobile = (raw: string) => { const d = raw.replace(/[^\d+]/g, "").replace(/^\+82/, "0"); return /^01[016789]\d{7,8}$/.test(d) ? d : null; };

async function resolve(ctx: SocialCtx, id: string): Promise<Profile | null> {
  const found = id.startsWith("@") ? await ctx.store.find({ handle: id.slice(1) }) : await ctx.store.find({ publicId: id });
  return found && found.owner !== ctx.owner ? found : null;
}
const blockedEither = async (ctx: SocialCtx, other: string) => (await ctx.store.edges({ from: ctx.owner, to: other, kind: "block" })).length > 0 || (await ctx.store.edges({ from: other, to: ctx.owner, kind: "block" })).length > 0;
const isFriend = async (ctx: SocialCtx, other: string) => { const [a, b] = pair(ctx.owner, other); return (await ctx.store.edges({ from: a, to: b, kind: "friend" })).length > 0; };
async function withOther(ctx: SocialCtx, id: string, run: (other: Profile) => Promise<ActionResult>, allowBlocked = false): Promise<ActionResult> {
  const other = await resolve(ctx, id);
  if (!other) return fail("USER_NOT_FOUND", "그 사람을 찾지 못했어요.");
  if (!allowBlocked && await blockedEither(ctx, other.owner)) return fail("BLOCKED", "이 사용자에게 메시지를 보낼 수 없어요.");
  return run(other);
}
async function me(ctx: SocialCtx, run: (profile: Profile) => Promise<ActionResult> | ActionResult): Promise<ActionResult> {
  const profile = await ctx.store.profile(ctx.owner);
  const result = await run(profile);
  if (result.ok) {
    try { await ctx.store.save(profile); } catch (error) { if (error instanceof HandleTaken) return fail("HANDLE_TAKEN", "이미 쓰는 핸들이에요. 다른 걸로 해 주세요."); throw error; }
  }
  return result;
}
async function openRoom(ctx: SocialCtx, other: Profile, kind: (typeof ROOM_KINDS)[number], data: Record<string, unknown> = {}) {
  const [a, b] = pair(ctx.owner, other.owner);
  const room = (await ctx.store.edges({ from: a, to: b, kind: `room:${kind}` }))[0] ?? await ctx.store.put({ from: a, to: b, kind: `room:${kind}`, data: { opener: ctx.owner === a ? "a" : "b", ...data } });
  return ok("대화방을 열었어요.", { room_id: room.id, kind });
}
const advance = (profile: Profile, done: (typeof ONBOARDING_STEPS)[number]) => {
  const at = ONBOARDING_STEPS.indexOf(profile.doc.onboarding.step as (typeof ONBOARDING_STEPS)[number]);
  const next = ONBOARDING_STEPS.indexOf(done) + 1;
  if (next > at) profile.doc.onboarding.step = ONBOARDING_STEPS[Math.min(next, ONBOARDING_STEPS.length - 1)]!;
};

export const SOCIAL_TABLE: ActionTable<SocialCtx> = {
  /* ── 친구 ── */
  friend_request_send: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => {
    if (await isFriend(ctx, other.owner)) return fail("ALREADY_FRIENDS", "이미 친구예요.");
    // 상대도 나에게 요청했으면 바로 친구
    if ((await ctx.store.edges({ from: other.owner, to: ctx.owner, kind: "request" })).length) { await ctx.store.drop(other.owner, ctx.owner, "request"); const [a, b] = pair(ctx.owner, other.owner); await ctx.store.put({ from: a, to: b, kind: "friend" }); return ok(`${shown(other)}님과 친구가 됐어요.`); }
    await ctx.store.put({ from: ctx.owner, to: other.owner, kind: "request" });
    return ok("친구 요청을 보냈어요.");
  }) },
  friend_request_accept: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => {
    if (!(await ctx.store.drop(other.owner, ctx.owner, "request"))) return fail("NO_REQUEST", "받은 친구 요청이 없어요.");
    const [a, b] = pair(ctx.owner, other.owner); await ctx.store.put({ from: a, to: b, kind: "friend" });
    return ok(`${shown(other)}님과 친구가 됐어요.`);
  }) },
  friend_request_decline: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => (await ctx.store.drop(other.owner, ctx.owner, "request")) ? ok("요청을 거절했어요.") : fail("NO_REQUEST", "받은 친구 요청이 없어요."), true) },
  friend_remove: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => { const [a, b] = pair(ctx.owner, other.owner); return (await ctx.store.drop(a, b, "friend")) ? ok("더 이상 친구가 아니에요.") : fail("NOT_FRIENDS", "친구가 아니에요."); }, true) },
  friend_block: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => {
    const [a, b] = pair(ctx.owner, other.owner);
    await ctx.store.drop(a, b, "friend"); await ctx.store.drop(ctx.owner, other.owner, "request"); await ctx.store.drop(other.owner, ctx.owner, "request"); await ctx.store.drop(other.owner, ctx.owner, "chat_request");
    await ctx.store.put({ from: ctx.owner, to: other.owner, kind: "block" });
    return ok("차단했어요. 서로 메시지를 보낼 수 없어요.");
  }, true) },
  friend_unblock: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => (await ctx.store.drop(ctx.owner, other.owner, "block")) ? ok("차단을 풀었어요.") : fail("NOT_BLOCKED", "차단한 사람이 아니에요."), true) },
  user_report: { params: { user_id: USER, description: { kind: "text", max: LIMITS.report, required: true } }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => {
    await ctx.store.put({ from: ctx.owner, to: other.owner, kind: "report", data: { description: v.description, at: ctx.now.toISOString(), status: "open" } });
    return ok("신고했어요. 운영자가 살펴볼게요.");
  }, true) },
  save_friend_settings: { params: { user_id: USER, relation_label: { kind: "text", max: 20 }, speech_style: { kind: "enum", values: ["formal", "casual", "auto"] } }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => me(ctx, (profile) => {
    profile.doc.friendSettings[other.publicId] = { relation: (v.relation_label as string | undefined) ?? null, speech: (v.speech_style as string | undefined) ?? null };
    return ok("이 친구의 호칭 · 말투를 저장했어요.");
  }), true) },

  /* ── 대화 요청 · 대화방 · 만남 ── */
  user_chat_request_send: { params: { user_id: USER, message: { kind: "text", max: 500, required: true } }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => {
    const today = kstDay(ctx.now);
    const received = (await ctx.store.edges({ to: other.owner, kind: "chat_request" })).filter((edge) => kstDay(new Date(edge.createdAt)) === today);
    if (received.length >= RECEIVE_DAILY_LIMIT) return fail("RECEIVER_LIMIT", RECEIVE_LIMIT_LINE);
    await ctx.store.put({ from: ctx.owner, to: other.owner, kind: "chat_request", data: { message: v.message } });
    return ok("대화 요청을 보냈어요. 상대가 수락하면 답장할 수 있어요.");
  }) },
  chat_request_accept: { params: { request_id: { kind: "text", max: 40, required: true } }, run: async (v, ctx) => {
    const request = (await ctx.store.edges({ to: ctx.owner, kind: "chat_request" })).find((edge) => edge.id === v.request_id);
    if (!request) return fail("NO_REQUEST", "받은 대화 요청이 없어요.");
    await ctx.store.drop(request.from, ctx.owner, "chat_request");
    const other = await ctx.store.profile(request.from);
    return openRoom(ctx, other, "direct", { first: request.data.message ?? null });
  } },
  chat_request_decline: { params: { request_id: { kind: "text", max: 40, required: true } }, run: async (v, ctx) => {
    const request = (await ctx.store.edges({ to: ctx.owner, kind: "chat_request" })).find((edge) => edge.id === v.request_id);
    if (!request) return fail("NO_REQUEST", "받은 대화 요청이 없어요.");
    await ctx.store.drop(request.from, ctx.owner, "chat_request");
    return ok("요청을 거절했어요.");
  } },
  open_direct_room: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => (await isFriend(ctx, other.owner)) ? openRoom(ctx, other, "direct") : fail("NOT_FRIENDS", "친구가 아니면 대화 요청을 먼저 보내 주세요.")) },
  open_character_direct_room: { params: { user_id: USER }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => {
    // 남의 AI 와 이야기 — 상대가 '모르는 사람에게도 공유'를 끄고 친구도 아니면 열리지 않는다
    if (!other.doc.sharing.shareStrangers && !(await isFriend(ctx, other.owner))) return fail("NOT_SHARED", "이 사람의 AI 는 친구에게만 열려 있어요.");
    return openRoom(ctx, other, "character_direct");
  }) },
  meet_ai: { params: { user_id: USER, mode: { kind: "enum", values: ["chat", "plan", "intro"] }, message: { kind: "text", max: 300 } }, run: (v, ctx) => withOther(ctx, v.user_id as string, async (other) => {
    if (!(await isFriend(ctx, other.owner))) return fail("NOT_FRIENDS", "AI 끼리 만나기는 친구 사이에서만 돼요.");
    const meeting = await ctx.store.put({ from: ctx.owner, to: other.owner, kind: "meeting", data: { mode: v.mode ?? "chat", message: v.message ?? null, status: "open" } });
    const room = await openRoom(ctx, other, "character_pair", { observers: "owners" });
    return ok("두 AI 가 만나요. 대화는 지켜보기만 할 수 있어요.", { meeting_id: meeting.id, ...(room.ok ? room.data : {}) });
  }) },
  cancel_meeting: { params: { meeting_id: { kind: "text", max: 40, required: true } }, run: async (v, ctx) => {
    const meeting = [...await ctx.store.edges({ from: ctx.owner, kind: "meeting" }), ...await ctx.store.edges({ to: ctx.owner, kind: "meeting" })].find((edge) => edge.id === v.meeting_id);
    if (!meeting) return fail("NOT_FOUND", "그 만남이 없어요.");
    await ctx.store.drop(meeting.from, meeting.to, "meeting");
    return ok("만남을 취소했어요.");
  } },

  /* ── 찾기 · 연락처 ── */
  user_search: { params: { handle: { kind: "text", max: 21, required: true, pattern: /^@?[a-z0-9_.]{1,20}$/ } }, run: async (v, ctx) => {
    const handle = (v.handle as string).replace(/^@/, "");
    const found = await ctx.store.find({ handle });
    return found && found.owner !== ctx.owner && !(await blockedEither(ctx, found.owner)) ? ok("찾았어요.", { users: [card(found)], show: shown(found) }) : ok("그 핸들을 쓰는 사람이 없어요.", { users: [] });
  } },
  user_lookup: { params: { query: { kind: "text", max: 40, required: true } }, run: async (v, ctx) => {
    const list = (await ctx.store.search(v.query as string, LIMITS.search)).filter((p) => p.owner !== ctx.owner && (p.doc.discoverable || p.handle === v.query));
    const visible: Profile[] = [];
    for (const p of list) if (!(await blockedEither(ctx, p.owner))) visible.push(p);
    return ok(visible.length ? `${visible.length}명을 찾았어요.` : "찾은 사람이 없어요.", { users: visible.map(card), show: visible.map(shown).join("\n") || undefined });
  } },
  contact_phone_lookup: { params: { phone: { kind: "text", max: 20, required: true }, selected_region: { kind: "enum", values: ["KR"], required: true } }, run: async (v, ctx) => {
    const phone = normalizeMobile(v.phone as string);
    if (!phone) return fail("BAD_PHONE", "휴대폰 번호(010으로 시작)를 넣어 주세요.");
    const found = await ctx.store.find({ phoneHash: await ctx.hashPhone(phone) });
    // 찾히기를 켠 사람만(전화번호로 남의 가입 여부를 알아내지 못하게)
    return found && found.owner !== ctx.owner && found.doc.discoverable ? ok("찾았어요.", { users: [card(found)], show: shown(found) }) : ok("이 번호로 찾을 수 있는 사람이 없어요. 초대해 보세요.", { users: [] });
  } },
  contacts_match: { params: { phones: { kind: "list", max: 500, item: 20 } }, run: async (v, ctx) => me(ctx, async (profile) => {
    const phones = ((v.phones as string[] | undefined) ?? profile.doc.contacts.map(() => "")).map(normalizeMobile).filter((p): p is string => Boolean(p));
    const matches: Profile[] = [];
    for (const phone of phones) { const found = await ctx.store.find({ phoneHash: await ctx.hashPhone(phone) }); if (found && found.owner !== ctx.owner && found.doc.discoverable && !profile.doc.dismissed.matches.includes(found.publicId)) matches.push(found); }
    return ok(matches.length ? `주소록에서 ${matches.length}명을 찾았어요.` : "주소록에서 찾은 사람이 없어요.", { users: matches.map(card), show: matches.map(shown).join("\n") || undefined });
  }) },
  contacts_candidate_query: { params: { query: { kind: "text", max: 40 } }, run: (v, ctx) => me(ctx, (profile) => {
    const q = String(v.query ?? "");
    const list = profile.doc.contacts.filter((c) => !profile.doc.dismissed.contacts.includes(c.id) && c.name.includes(q)).slice(0, 20);
    return ok(list.length ? `${list.length}명` : "후보가 없어요.", { candidates: list.map((c) => ({ id: c.id, name: c.name })), show: list.map((c) => c.name).join("\n") || undefined });
  }) },
  dismiss_contact_candidate: { params: { contact_id: { kind: "text", max: 40, required: true } }, run: (v, ctx) => me(ctx, (profile) => { profile.doc.dismissed.contacts = [...new Set([...profile.doc.dismissed.contacts, v.contact_id as string])].slice(-500); return ok("후보에서 숨겼어요."); }) },
  dismiss_contact_match: { params: { user_id: USER }, run: (v, ctx) => me(ctx, async (profile) => { const other = await resolve(ctx, v.user_id as string); if (!other) return fail("USER_NOT_FOUND", "그 사람을 찾지 못했어요."); profile.doc.dismissed.matches = [...new Set([...profile.doc.dismissed.matches, other.publicId])].slice(-500); return ok("찾은 사람에서 숨겼어요."); }) },
  contact_group_save: { params: { group_id: { kind: "text", max: 40 }, name: { kind: "text", max: 20 }, contact_ids: { kind: "list", max: 200, item: 40 }, add_contact_ids: { kind: "list", max: 200, item: 40 }, remove_contact_ids: { kind: "list", max: 200, item: 40 } }, run: (v, ctx) => me(ctx, (profile) => {
    let group = v.group_id ? profile.doc.groups.find((g) => g.id === v.group_id) : undefined;
    if (v.group_id && !group) return fail("NOT_FOUND", "그 그룹이 없어요.");
    if (!group) { if (!v.name) return fail("NAME_REQUIRED", "그룹 이름을 넣어 주세요."); if (profile.doc.groups.length >= LIMITS.groups) return fail("GROUPS_FULL", `그룹은 ${LIMITS.groups}개까지예요.`); group = { id: ctx.random(), name: v.name as string, contactIds: [] }; profile.doc.groups.push(group); }
    if (v.name) group.name = v.name as string;
    if (v.contact_ids) group.contactIds = [...(v.contact_ids as string[])];
    group.contactIds = [...new Set([...group.contactIds, ...((v.add_contact_ids as string[] | undefined) ?? [])])].filter((id) => !((v.remove_contact_ids as string[] | undefined) ?? []).includes(id));
    return ok("그룹을 저장했어요.", { group_id: group.id });
  }) },
  contact_group_delete: { params: { group_id: { kind: "text", max: 40, required: true } }, run: (v, ctx) => me(ctx, (profile) => { const before = profile.doc.groups.length; profile.doc.groups = profile.doc.groups.filter((g) => g.id !== v.group_id); return before === profile.doc.groups.length ? fail("NOT_FOUND", "그 그룹이 없어요.") : ok("그룹을 지웠어요. 사람은 그대로예요."); }) },
  contact_group_move: { params: { group_id: { kind: "text", max: 40, required: true }, direction: { kind: "enum", values: ["up", "down"], required: true } }, run: (v, ctx) => me(ctx, (profile) => {
    const at = profile.doc.groups.findIndex((g) => g.id === v.group_id);
    if (at < 0) return fail("NOT_FOUND", "그 그룹이 없어요.");
    const to = v.direction === "up" ? at - 1 : at + 1;
    if (to < 0 || to >= profile.doc.groups.length) return fail("EDGE", v.direction === "up" ? "이미 맨 위예요." : "이미 맨 아래예요.");
    const [group] = profile.doc.groups.splice(at, 1); profile.doc.groups.splice(to, 0, group!);
    return ok("순서를 바꿨어요.");
  }) },

  /* ── 공유 · 당부 ── */
  save_character_settings: { params: { share_strangers: { kind: "bool" }, share_friends: { kind: "bool" }, share_plans_free_only: { kind: "bool" }, map_visibility: { kind: "enum", values: ["off", "friends", "everyone"] }, roam_radius_m: { kind: "int", min: 0, max: 50_000 }, disclosure_default_invited: { kind: "int", min: 1, max: 4 }, disclosure_default_address_book: { kind: "int", min: 1, max: 4 }, disclosure_default_unknown: { kind: "int", min: 1, max: 4 } }, run: (v, ctx) => me(ctx, (profile) => {
    const s = profile.doc.sharing;
    profile.doc.sharing = { shareStrangers: (v.share_strangers as boolean | undefined) ?? s.shareStrangers, shareFriends: (v.share_friends as boolean | undefined) ?? s.shareFriends, sharePlansFreeOnly: (v.share_plans_free_only as boolean | undefined) ?? s.sharePlansFreeOnly, mapVisibility: (v.map_visibility as "off" | "friends" | "everyone" | undefined) ?? s.mapVisibility, roamRadiusM: (v.roam_radius_m as number | undefined) ?? s.roamRadiusM, defaultInvited: (v.disclosure_default_invited as number | undefined) ?? s.defaultInvited, defaultAddressBook: (v.disclosure_default_address_book as number | undefined) ?? s.defaultAddressBook, defaultUnknown: (v.disclosure_default_unknown as number | undefined) ?? s.defaultUnknown };
    return ok("공유 범위를 저장했어요.");
  }) },
  save_clone_brief: { params: { user_id: { ...USER, required: false }, text: { kind: "text", max: 200, required: true }, scope: { kind: "enum", values: ["one", "all"] } }, run: (v, ctx) => me(ctx, async (profile) => {
    const other = v.user_id ? await resolve(ctx, v.user_id as string) : null;
    if (v.user_id && !other) return fail("USER_NOT_FOUND", "그 사람을 찾지 못했어요.");
    const brief = briefFromMessage(v.text as string, other ? "one" : "all", other?.publicId ?? null);
    if (!brief) return fail("BAD_BRIEF", "당부 글을 넣어 주세요.");
    const list = profile.doc.briefs[brief.key] ?? [];
    if (list.length >= LIMITS.briefs) return fail("BRIEFS_FULL", "당부는 사람마다 30줄까지예요.");
    profile.doc.briefs[brief.key] = [...new Set([...list, brief.line])];
    return ok(other ? `이런 이야기는 ${shown(other)}님에게 말하지 않을게요.` : "이런 이야기는 아무에게도 말하지 않을게요.");
  }) },

  /* ── 초대 · 공유 링크 · QR ── */
  share_invite_link: { params: { message: { kind: "text", max: 200 }, app: { kind: "text", max: 30 } }, run: (v, ctx) => me(ctx, async (profile) => {
    if (!profile.doc.invite.myCode) { profile.doc.invite.myCode = ctx.random().replace(/-/g, "").slice(0, 8).toUpperCase(); await ctx.store.put({ from: ctx.owner, to: `code:${profile.doc.invite.myCode}`, kind: "invite" }); }
    const url = `${ctx.origin}/i/${profile.doc.invite.myCode}`;
    return ok("초대 링크를 만들었어요.", { share: { kind: "text", text: `${v.message ?? "오늘창업에서 같이 해요"} ${url}` }, url, app: v.app ?? null, show: url });
  }) },
  share_profile_link: { params: { message: { kind: "text", max: 200 } }, run: async (v, ctx) => {
    const profile = await ctx.store.profile(ctx.owner);
    if (!profile.handle) return fail("NO_HANDLE", "핸들을 먼저 정해 주세요.");
    const url = `${ctx.origin}/u/${profile.handle}`;
    return ok("내 프로필 주소예요. QR 로도 보여 줄 수 있어요.", { share: { kind: "text", text: `${v.message ?? ""} ${url}`.trim() }, url, qr: url, show: url });
  } },
  scan_friend_qr: { params: { code: { kind: "text", max: 200, required: true } }, run: async (v, ctx) => {
    // 웹: 카메라로 읽은 QR 글(BarcodeDetector) 또는 붙여 넣은 주소 — 우리 프로필 주소만 받는다
    const handle = /\/u\/([a-z0-9_.]{3,20})$/.exec(v.code as string)?.[1];
    if (!handle || !(v.code as string).startsWith(ctx.origin)) return fail("BAD_QR", "오늘창업 프로필 QR 이 아니에요.");
    return SOCIAL_TABLE.friend_request_send!.run({ user_id: `@${handle}` }, ctx);
  } },
  invite_contact: { params: { contact_id: { kind: "text", max: 40 }, phone: { kind: "text", max: 20 }, message: { kind: "text", max: 200 } }, run: async (v, ctx) => {
    const profile = await ctx.store.profile(ctx.owner);
    const phone = normalizeMobile(String(v.phone ?? ""));
    if (!phone) return fail("BAD_PHONE", "초대할 휴대폰 번호를 넣어 주세요.");
    const link = await SOCIAL_TABLE.share_invite_link!.run({ message: v.message }, ctx);
    if (!link.ok) return link;
    const text = `[오늘창업] ${profile.doc.displayName ?? "친구"}님의 초대 — ${(link.data as { url: string }).url}`;
    // 문자 업체가 없으면 휴대폰 공유창으로(같은 결과 — 손님 폰에서 손님이 보낸다)
    if (!ctx.sms) return ok("휴대폰 공유창으로 초대 문자를 보낼게요.", { share: { kind: "text", text } });
    const sent = await ctx.sms.send(phone, text);
    return sent.ok ? ok("초대 문자를 보냈어요.") : fail("SMS_FAILED", "문자를 보내지 못했어요.");
  } },
};

/* ── 가입 · 프로필 ── */
export const PROFILE_TABLE: ActionTable<SocialCtx> = {
  invite_code_use: { params: { code: { kind: "text", max: 12, required: true, pattern: /^[A-Z0-9]{6,12}$/ } }, run: (v, ctx) => me(ctx, async (profile) => {
    if (profile.doc.invite.usedCode) return fail("ALREADY_USED", "이미 초대 코드를 썼어요.");
    // 초대 링크(share_invite_link)를 만들 때 남긴 코드 줄(invite → code:코드)로 초대한 사람을 찾는다
    const from = (await ctx.store.edges({ to: `code:${v.code}`, kind: "invite" }))[0]?.from ?? null;
    if (!from || from === ctx.owner) return fail("BAD_CODE", "맞지 않는 초대 코드예요.");
    profile.doc.invite.usedCode = v.code as string; profile.doc.invite.invitedBy = (await ctx.store.profile(from)).publicId;
    advance(profile, "invite_waitlist");
    return ok("초대 코드를 썼어요. 환영해요!");
  }) },
  invite_waitlist_join: { params: {}, run: (_v, ctx) => me(ctx, (profile) => { profile.doc.invite.waitlistAt ??= ctx.now.toISOString(); return ok("대기 명단에 올렸어요. 자리가 나면 알려 드릴게요."); }) },
  invite_code_claim: { params: { code: { kind: "text", max: 12, required: true, pattern: /^[A-Z0-9]{6,12}$/ } }, run: (v, ctx) => me(ctx, (profile) => {
    if (!profile.doc.invite.offered || profile.doc.invite.offered !== v.code) return fail("BAD_CODE", "받은 초대 코드와 달라요.");
    profile.doc.invite.claimedAt = ctx.now.toISOString(); advance(profile, "invite_waitlist");
    return ok("초대 코드를 받았어요. 이제 시작할 수 있어요.");
  }) },
  onboarding_bio_continue: { params: {}, run: (_v, ctx) => me(ctx, (profile) => { if (!profile.doc.displayName) return fail("NAME_REQUIRED", "이름을 먼저 넣어 주세요."); profile.doc.onboarding.bioContinuedAt = ctx.now.toISOString(); advance(profile, "name"); return ok("다음 단계로 가요."); }) },
  onboarding_region_check: { params: {}, run: (_v, ctx) => me(ctx, (profile) => { const region = profile.doc.region ?? "KR"; profile.doc.onboarding.regionOk = OPEN_REGIONS.includes(region); return profile.doc.onboarding.regionOk ? ok("이 지역에서 쓸 수 있어요.") : ok("아직 열리지 않은 지역이에요. 지역 대기 명단에 올릴 수 있어요.", { region_open: false }); }) },
  onboarding_complete: { params: {}, run: (_v, ctx) => me(ctx, (profile) => {
    const missing = [!profile.doc.displayName && "이름", !profile.handle && "핸들", !profile.doc.birthday && "생일"].filter(Boolean);
    if (missing.length) return fail("STEPS_LEFT", `${missing.join(" · ")}을(를) 먼저 넣어 주세요.`);
    profile.doc.onboarding.completedAt ??= ctx.now.toISOString(); profile.doc.onboarding.step = "guide_privacy";
    return ok("가입을 마쳤어요.");
  }) },
  bio_generate: { params: { role: { kind: "text", max: 30 }, into: { kind: "text", max: 60 }, looking_for: { kind: "text", max: 60 }, custom: { kind: "text", max: 100 } }, run: (v, ctx) => me(ctx, (profile) => {
    const parts = [v.role && `${v.role}예요`, v.into && `요즘 ${v.into}에 빠져 있어요`, v.looking_for && `${v.looking_for} 찾고 있어요`, v.custom as string | undefined].filter(Boolean) as string[];
    if (!parts.length) return fail("NOTHING", "하는 일 · 관심사 중 하나는 넣어 주세요.");
    profile.doc.bioDraft = parts.join(". ").slice(0, LIMITS.bio);
    return ok("소개 초안을 만들었어요. 마음에 들면 저장해 주세요.", { bio: profile.doc.bioDraft, show: profile.doc.bioDraft });
  }) },
  x_bio_read: { params: { connection_id: { kind: "text", max: 60 }, fill_photo: { kind: "bool" } }, run: (v, ctx) => me(ctx, async (profile) => {
    if (!ctx.x) return fail("X_NOT_CONNECTED", "X 연결을 먼저 해 주세요(연결 열쇠는 운영자가 넣어요).");
    const read = await ctx.x.read(String(v.connection_id ?? "default"));
    if (!read) return fail("X_READ_FAILED", "X 프로필을 읽지 못했어요.");
    profile.doc.bioDraft = read.bio.slice(0, LIMITS.bio);
    if (v.fill_photo && read.photo?.startsWith("https://")) profile.doc.links.x_photo = read.photo;
    return ok("X 소개를 가져왔어요.", { bio: profile.doc.bioDraft, show: profile.doc.bioDraft });
  }) },
  profile_photo_choose: { params: { photo: { kind: "list", max: 1, item: LIMITS.photoChars } }, run: (v, ctx) => setPhoto(ctx, v) },
  profile_photo_take: { params: { photo: { kind: "list", max: 1, item: LIMITS.photoChars } }, run: (v, ctx) => setPhoto(ctx, v) },
  profile_photo_delete: { params: {}, run: (_v, ctx) => me(ctx, (profile) => { if (!profile.doc.photo) return fail("NO_PHOTO", "사진이 없어요."); profile.doc.photo = null; return ok("프로필 사진을 지웠어요."); }) },
  profile_link_update: { params: { kind: { kind: "enum", values: LINK_KINDS }, value: { kind: "text", max: 200 } }, run: (v, ctx) => me(ctx, (profile) => {
    const kind = (v.kind as string | undefined) ?? "website";
    const value = v.value as string | undefined;
    if (!value) { delete profile.doc.links[kind]; return ok("링크를 지웠어요."); }
    if (kind === "website" || kind === "blog" || kind === "youtube") { if (!/^https:\/\/[^\s]+$/.test(value)) return fail("BAD_LINK", "https:// 로 시작하는 주소를 넣어 주세요."); }
    else if (!/^@?[A-Za-z0-9_.]{1,30}$/.test(value)) return fail("BAD_LINK", "아이디만 넣어 주세요.");
    profile.doc.links[kind] = value;
    return ok("링크를 저장했어요.");
  }) },
  profile_update: { params: { display_name: { kind: "text", max: 20 }, handle: { kind: "text", max: 21, pattern: /^@?[a-z0-9_.]{3,20}$/ }, bio: { kind: "text", max: LIMITS.bio }, birthday: { kind: "text", max: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ }, discoverable: { kind: "bool" } }, run: (v, ctx) => me(ctx, (profile) => {
    if (v.birthday) { const at = Date.parse(`${v.birthday}T00:00:00Z`); if (!Number.isFinite(at) || at > ctx.now.getTime() || at < Date.parse("1900-01-01")) return fail("BAD_BIRTHDAY", "생일을 다시 확인해 주세요."); profile.doc.birthday = v.birthday as string; advance(profile, "birthday"); }
    if (v.display_name) { profile.doc.displayName = v.display_name as string; advance(profile, "name"); }
    if (v.handle) profile.handle = (v.handle as string).replace(/^@/, "");
    if (v.bio !== undefined) profile.doc.bio = v.bio as string;
    if (typeof v.discoverable === "boolean") profile.doc.discoverable = v.discoverable;
    return ok("프로필을 저장했어요.");
  }) },
  region_waitlist_join: { params: { phone: { kind: "text", max: 20, required: true }, region: { kind: "text", max: 6, pattern: /^[A-Z]{2}$/ } }, run: (v, ctx) => me(ctx, async (profile) => {
    const phone = normalizeMobile(v.phone as string) ?? (/^\+?\d{7,15}$/.test((v.phone as string).replace(/[\s-]/g, "")) ? (v.phone as string).replace(/[\s-]/g, "") : null);
    if (!phone) return fail("BAD_PHONE", "전화번호를 다시 확인해 주세요.");
    profile.doc.regionWaitlist = { region: (v.region as string | undefined) ?? profile.doc.region ?? "KR", phoneHash: await ctx.hashPhone(phone), at: ctx.now.toISOString() };
    return ok("지역이 열리면 알려 드릴게요.");
  }) },
};
async function setPhoto(ctx: SocialCtx, v: Values) {
  const photo = ((v.photo as string[] | undefined) ?? [])[0];
  if (!photo || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo)) return fail("BAD_PHOTO", "사진(jpg · png)을 골라 주세요.");
  return me(ctx, (profile) => { profile.doc.photo = photo; return ok("프로필 사진을 바꿨어요."); });
}
const card = (p: Profile) => ({ user_id: p.publicId, handle: p.handle, name: p.doc.displayName });

export const ALL_TABLE: ActionTable<SocialCtx> = { ...SOCIAL_TABLE, ...PROFILE_TABLE };

/* ── 화면(23 문서 C-11 '사람 프로필' · '사람끼리' · '가입' — 묶음 r20 · 줄) ── */
export async function socialScreen(ctx: SocialCtx): Promise<ScreenSection[]> {
  const profile = await ctx.store.profile(ctx.owner);
  const all = [...await ctx.store.edges({ from: ctx.owner }), ...await ctx.store.edges({ to: ctx.owner })];
  const name = async (owner: string) => { const p = await ctx.store.profile(owner); return { id: p.handle ? `@${p.handle}` : p.publicId, label: shown(p) }; };
  const other = (e: Edge) => (e.from === ctx.owner ? e.to : e.from);
  const rows = async (list: Edge[], make: (e: Edge, who: { id: string; label: string }) => ScreenSection["rows"][number]) => Promise.all(list.map(async (e) => make(e, await name(other(e)))));
  const step = profile.doc.onboarding.step;
  return [
    { id: "profile", title: "내 프로필", rows: [
      { id: "me", label: shown(profile), value: [profile.doc.bio, profile.doc.birthday && `생일 ${profile.doc.birthday}`, profile.doc.photo ? "사진 있음" : null].filter(Boolean).join(" · ") || "소개가 없어요", toggle: { action: "profile_update", params: {}, key: "discoverable", on: profile.doc.discoverable }, note: "켜면 이름 · 전화번호로 나를 찾을 수 있어요.", buttons: [
        { label: "고치기", action: "profile_update", fields: [{ name: "display_name", label: "이름", max: 20, value: profile.doc.displayName ?? "" }, { name: "handle", label: "핸들(영문 소문자 · 숫자)", max: 21, value: profile.handle ?? "" }, { name: "bio", label: "소개", max: LIMITS.bio, value: profile.doc.bio ?? "" }, { name: "birthday", label: "생일", type: "date", value: profile.doc.birthday ?? "" }] },
        { label: "사진", action: "profile_photo_choose", fields: [{ name: "photo", label: "사진 고르기", type: "image", required: true }] },
        ...(profile.doc.photo ? [{ label: "사진 지우기", action: "profile_photo_delete", danger: true }] : []),
        { label: "소개 만들기", action: "bio_generate", fields: [{ name: "role", label: "하는 일", max: 30 }, { name: "into", label: "요즘 빠진 것", max: 60 }, { name: "looking_for", label: "찾는 것", max: 60 }] },
        { label: "링크", action: "profile_link_update", fields: [{ name: "kind", label: `종류(${LINK_KINDS.join(" · ")})`, max: 10, value: "instagram" }, { name: "value", label: "아이디 또는 주소", max: 200 }] },
      ] },
      { id: "onboarding", label: `가입 단계 · ${ONBOARDING_STEPS.indexOf(step as (typeof ONBOARDING_STEPS)[number]) + 1}/${ONBOARDING_STEPS.length}`, value: profile.doc.onboarding.completedAt ? "마침" : STEP_LABELS[step as (typeof ONBOARDING_STEPS)[number]] ?? step, buttons: profile.doc.onboarding.completedAt ? [] : [
        { label: "초대 코드", action: "invite_code_use", fields: [{ name: "code", label: "초대 코드", required: true, max: 12 }] },
        { label: "대기 명단", action: "invite_waitlist_join" }, { label: "지역 확인", action: "onboarding_region_check" }, { label: "다음", action: "onboarding_bio_continue" }, { label: "가입 마치기", action: "onboarding_complete" },
      ] },
    ] },
    { id: "requests", title: "받은 요청", empty: "받은 요청이 없어요.", rows: [
      ...await rows(all.filter((e) => e.to === ctx.owner && e.kind === "request"), (e, who) => ({ id: e.id, label: who.label, value: "친구 요청", buttons: [{ label: "수락", action: "friend_request_accept", params: { user_id: who.id } }, { label: "거절", action: "friend_request_decline", params: { user_id: who.id }, danger: true }] })),
      ...await rows(all.filter((e) => e.to === ctx.owner && e.kind === "chat_request"), (e, who) => ({ id: e.id, label: who.label, value: `대화 요청 · ${String(e.data.message ?? "").slice(0, 40)}`, note: "요청을 수락하면 답장할 수 있어요.", buttons: [{ label: "요청 수락", action: "chat_request_accept", params: { request_id: e.id } }, { label: "요청 거절", action: "chat_request_decline", params: { request_id: e.id }, danger: true }] })),
    ] },
    { id: "friends", title: "친구", empty: "아직 친구가 없어요.", rows: await rows(all.filter((e) => e.kind === "friend"), (e, who) => ({ id: e.id, label: who.label, value: profile.doc.friendSettings[who.id]?.relation ?? undefined, buttons: [
      { label: "대화", action: "open_direct_room", params: { user_id: who.id } }, { label: "AI 와 대화", action: "open_character_direct_room", params: { user_id: who.id } }, { label: "AI 끼리 만나기", action: "meet_ai", params: { user_id: who.id, mode: "chat" } },
      { label: "호칭 · 말투", action: "save_friend_settings", params: { user_id: who.id }, fields: [{ name: "relation_label", label: "호칭(예: 동생)", max: 20 }] },
      { label: "말하지 말 것", action: "save_clone_brief", params: { user_id: who.id }, fields: [{ name: "text", label: "이런 이야기는 이 사람에게 말하지 않기", required: true, max: 200 }] },
      { label: "친구 끊기", action: "friend_remove", params: { user_id: who.id }, danger: true, confirm: "친구를 끊을까요?" }, { label: "차단", action: "friend_block", params: { user_id: who.id }, danger: true, confirm: "차단할까요? 서로 메시지를 보낼 수 없어요." },
      { label: "신고", action: "user_report", params: { user_id: who.id }, danger: true, fields: [{ name: "description", label: "무슨 일이 있었나요", required: true, max: LIMITS.report }] },
    ] })) },
    { id: "meetings", title: "AI 끼리 만남", empty: "만남이 없어요.", rows: await rows(all.filter((e) => e.kind === "meeting"), (e, who) => ({ id: e.id, label: who.label, value: "지켜보기만 할 수 있어요", buttons: [{ label: "취소", action: "cancel_meeting", params: { meeting_id: e.id }, danger: true }] })) },
    { id: "find", title: "사람 찾기 · 초대", rows: [{ id: "find", label: "찾기", buttons: [
      { label: "핸들로", action: "user_search", fields: [{ name: "handle", label: "@핸들", required: true, max: 21 }] },
      { label: "이름으로", action: "user_lookup", fields: [{ name: "query", label: "이름", required: true, max: 40 }] },
      { label: "전화번호로", action: "contact_phone_lookup", params: { selected_region: "KR" }, fields: [{ name: "phone", label: "휴대폰 번호", type: "tel", required: true, max: 20 }] },
      { label: "친구 요청", action: "friend_request_send", fields: [{ name: "user_id", label: "@핸들", required: true, max: 40 }] },
      { label: "대화 요청", action: "user_chat_request_send", fields: [{ name: "user_id", label: "@핸들", required: true, max: 40 }, { name: "message", label: "첫 메시지", required: true, max: 500 }] },
      { label: "QR · 주소로", action: "scan_friend_qr", fields: [{ name: "code", label: "프로필 주소", required: true, max: 200 }] },
    ] }, { id: "invite", label: "초대", buttons: [{ label: "초대 링크", action: "share_invite_link" }, { label: "내 프로필 주소", action: "share_profile_link" }, { label: "문자로 초대", action: "invite_contact", fields: [{ name: "phone", label: "휴대폰 번호", type: "tel", required: true, max: 20 }] }] }] },
    { id: "groups", title: "연락처 그룹", empty: "그룹이 없어요.", rows: profile.doc.groups.map((g, i) => ({ id: g.id, label: g.name, value: `${g.contactIds.length}명`, buttons: [
      ...(i > 0 ? [{ label: "위로", action: "contact_group_move", params: { group_id: g.id, direction: "up" } }] : []), ...(i < profile.doc.groups.length - 1 ? [{ label: "아래로", action: "contact_group_move", params: { group_id: g.id, direction: "down" } }] : []),
      { label: "이름 바꾸기", action: "contact_group_save", params: { group_id: g.id }, fields: [{ name: "name", label: "그룹 이름", required: true, max: 20 }] }, { label: "지우기", action: "contact_group_delete", params: { group_id: g.id }, danger: true },
    ] })), buttons: [{ label: "그룹 만들기", action: "contact_group_save", fields: [{ name: "name", label: "그룹 이름", required: true, max: 20 }] }] },
    { id: "sharing", title: "남이 나에 대해 물을 때", rows: [
      { id: "strangers", label: "모르는 사람의 AI 에게도 열기", toggle: { action: "save_character_settings", params: {}, key: "share_strangers", on: profile.doc.sharing.shareStrangers } },
      { id: "friends", label: "친구의 AI 에게 열기", toggle: { action: "save_character_settings", params: {}, key: "share_friends", on: profile.doc.sharing.shareFriends } },
      { id: "free", label: "일정은 빈 시간만", toggle: { action: "save_character_settings", params: {}, key: "share_plans_free_only", on: profile.doc.sharing.sharePlansFreeOnly } },
      { id: "defaults", label: "기본 단계", value: `초대한 사람 ${profile.doc.sharing.defaultInvited} · 주소록 ${profile.doc.sharing.defaultAddressBook} · 모르는 사람 ${profile.doc.sharing.defaultUnknown}`, buttons: [{ label: "바꾸기", action: "save_character_settings", fields: [{ name: "disclosure_default_invited", label: "초대한 사람(1~4)", type: "number", max: 1 }, { name: "disclosure_default_address_book", label: "주소록 사람(1~4)", type: "number", max: 1 }, { name: "disclosure_default_unknown", label: "모르는 사람(1~4)", type: "number", max: 1 }] }] },
      { id: "brief-all", label: "아무에게도 말하지 않을 것", value: (profile.doc.briefs["*"] ?? []).join(" · ") || "없음", buttons: [{ label: "더하기", action: "save_clone_brief", fields: [{ name: "text", label: "이런 이야기는 아무에게도 말하지 않기", required: true, max: 200 }] }] },
    ] },
    { id: "blocked", title: "차단한 사용자", empty: "차단한 사람이 없어요.", rows: await rows(all.filter((e) => e.kind === "block" && e.from === ctx.owner), (e, who) => ({ id: e.id, label: who.label, buttons: [{ label: "차단 풀기", action: "friend_unblock", params: { user_id: who.id } }] })) },
  ];
}
