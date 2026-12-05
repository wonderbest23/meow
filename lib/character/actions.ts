import { fail, ok, type ActionResult, type ActionTable, type DocStore, type ScreenSection } from "../system-actions/core";

/*
 * AI 캐릭터 · 놀이 동작 — 참고 앱 이름 · 값 그대로(명세 05 의 7장 K · 23 문서 C-11 '캐릭터 화면', 가입 화면 정의 ND15):
 *   save_character_name(name!) · select_character_avatar(key!) · delete_character_avatar(key!) · set_character_body(kind!, glyph, material, color, solid_color)
 *   save_character_colors(body_color, line_id) · set_color_combo(combo_id!) · redraw_color_combo · level_up_character · level_down_character · level_up_presentation(active!)
 *   charge_energy · charge_jelly · claim_checkin_jelly · summon_jelly · acknowledge_jelly_notice(kind!) · character_say(text!) · bgm_command(command!)
 *   draw_character_line · draw_character_pose · draw_critter · character_takeoff · world_tour_advance · set_home_chrome_hidden(hidden!) · enter_voice_call_from_stage
 *   world_assets_download · world_assets_cancel · world_assets_enter · rig_package_download   ← 3D 무대(iOS 전용) 자료 — 웹은 상태만, 받기 · 그리기는 앱 새 버전(#602 · #605) 몫
 * 코드 그대로: 몸 kind 'jaum'(글자 캐릭터) · 자음 이름(ND15 jaum_glyph 기본 'pieup' — 코드에서 본 10개 + 나머지 4개는 한글 자음 이름 대입) · 가입 단계 'jaum' → 'character_name' → 'character_voice'.
 * 대입(값이 암호화 묶음): 색 견본 18개(10 문서 2-7 실측 '원 30 · 18개 · 첫 칸 기본') — 색값은 우리 것 · 색 조합 8개 · 레벨 1~10 · 에너지 0~100% ·
 *   젤리 = 놀이 점수(돈이 아니다 — 구현(다른 길): 참고 앱 젤리 충전의 결제는 하지 않고 하루 한 번 무료 채우기) · 레벨 올리기 젤리 10.
 * 이 기능은 사업 일에 쓰이지 않는 꾸밈 · 놀이 — 운영자 + CHARACTER_ENABLED(기본 꺼짐).
 */
export const CHARACTER_ACTIONS = [
  "save_character_name", "select_character_avatar", "delete_character_avatar", "set_character_body", "save_character_colors", "set_color_combo", "redraw_color_combo",
  "level_up_character", "level_down_character", "level_up_presentation", "charge_energy", "charge_jelly", "claim_checkin_jelly", "summon_jelly", "acknowledge_jelly_notice",
  "character_say", "bgm_command", "draw_character_line", "draw_character_pose", "draw_critter", "character_takeoff", "world_tour_advance", "set_home_chrome_hidden",
  "enter_voice_call_from_stage", "world_assets_download", "world_assets_cancel", "world_assets_enter", "rig_package_download",
] as const;
export const JAUM = ["giyeok", "nieun", "digeut", "rieul", "mieum", "bieup", "siot", "ieung", "jieut", "chieut", "kieuk", "tieut", "pieup", "hieut"] as const;
export const JAUM_CHAR: Record<(typeof JAUM)[number], string> = { giyeok: "ㄱ", nieun: "ㄴ", digeut: "ㄷ", rieul: "ㄹ", mieum: "ㅁ", bieup: "ㅂ", siot: "ㅅ", ieung: "ㅇ", jieut: "ㅈ", chieut: "ㅊ", kieuk: "ㅋ", tieut: "ㅌ", pieup: "ㅍ", hieut: "ㅎ" };
export const SWATCHES = ["default", "#FF6B6B", "#FF9F43", "#FECA57", "#1DD1A1", "#10AC84", "#48DBFB", "#2E86DE", "#5F27CD", "#A55EEA", "#FF9FF3", "#F368E0", "#C8D6E5", "#8395A7", "#576574", "#222F3E", "#B33771", "#3B3B98"] as const;
export const LINES = ["thin", "bold", "dash"] as const;
export const COMBOS = [["#FF6B6B", "thin"], ["#FECA57", "bold"], ["#1DD1A1", "thin"], ["#48DBFB", "dash"], ["#5F27CD", "bold"], ["#FF9FF3", "thin"], ["#222F3E", "bold"], ["#FF9F43", "dash"]] as const;
export const MATERIALS = ["matte", "glossy", "clay", "glass"] as const;
export const AVATARS = ["sprout", "cloud", "star", "drop", "leaf", "moon"] as const;
export const BGM = ["play", "pause", "next", "stop"] as const;
export const POSES = ["wave", "jump", "sit", "dance", "think", "sleep"] as const;
export const CRITTERS = ["bird", "cat", "fish", "bee", "snail", "frog"] as const;
export const LIMITS = { levelMin: 1, levelMax: 10, levelCost: 10, energyMax: 100, dailyJelly: 3, checkinJelly: 1, sayMax: 60, avatarHistory: 12, tourStops: 5 } as const;

export type CharacterDoc = {
  name: string | null; avatar: string; avatars: string[]; body: { kind: "jaum" | "solid"; glyph: string; material: string; color: string; solidColor: string | null };
  colors: { body: string; line: string }; combo: number; level: number; presentation: boolean; energy: number; energyDay: string | null;
  jelly: number; jellyDay: string | null; checkinDay: string | null; summoned: boolean; notices: string[]; say: string | null; bgm: string;
  drawn: { line: string | null; pose: string | null; critter: string | null }; flying: boolean; tour: number; chromeHidden: boolean; assets: "none" | "requested" | "ready" | "canceled"; rig: boolean;
};
export const freshCharacter = (): CharacterDoc => ({
  name: null, avatar: "sprout", avatars: ["sprout"], body: { kind: "jaum", glyph: "pieup", material: "matte", color: "default", solidColor: null }, colors: { body: "default", line: "thin" }, combo: 0,
  level: 1, presentation: false, energy: 100, energyDay: null, jelly: 0, jellyDay: null, checkinDay: null, summoned: false, notices: [], say: null, bgm: "stop",
  drawn: { line: null, pose: null, critter: null }, flying: false, tour: 0, chromeHidden: false, assets: "none", rig: false,
});
export const normalizeCharacter = (raw: unknown): CharacterDoc => { const base = freshCharacter(); if (!raw || typeof raw !== "object") return base; const doc = raw as Partial<CharacterDoc>; return { ...base, ...doc, body: { ...base.body, ...(doc.body ?? {}) }, colors: { ...base.colors, ...(doc.colors ?? {}) }, drawn: { ...base.drawn, ...(doc.drawn ?? {}) } }; };

export type CharacterCtx = { owner: string; now: Date; store: DocStore<CharacterDoc>; random(): number };
const kstDay = (now: Date) => new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
const pick = <T,>(list: readonly T[], random: () => number, not?: T) => { const pool = list.filter((item) => item !== not); return pool[Math.floor(random() * pool.length) % pool.length]!; };
async function edit(ctx: CharacterCtx, run: (doc: CharacterDoc) => ActionResult) { const doc = await ctx.store.read(ctx.owner); const result = run(doc); if (result.ok) await ctx.store.write(ctx.owner, doc); return result; }
const OTHER_OWNER = "3D 무대 자료는 앱 새 버전에서 받아요. 웹에서는 받을 준비만 해 둬요.";

export const CHARACTER_TABLE: ActionTable<CharacterCtx> = {
  save_character_name: { params: { name: { kind: "text", max: 12, required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.name = v.name as string; return ok(`이름을 '${doc.name}'(으)로 정했어요.`); }) },
  select_character_avatar: { params: { key: { kind: "enum", values: AVATARS, required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.avatar = v.key as string; doc.avatars = [doc.avatar, ...doc.avatars.filter((a) => a !== doc.avatar)].slice(0, LIMITS.avatarHistory); return ok("모습을 바꿨어요."); }) },
  delete_character_avatar: { params: { key: { kind: "enum", values: AVATARS, required: true } }, run: (v, ctx) => edit(ctx, (doc) => { if (v.key === doc.avatar) return fail("IN_USE", "지금 쓰는 모습은 지울 수 없어요."); if (!doc.avatars.includes(v.key as string)) return fail("NOT_FOUND", "이미 지운 모습이에요."); doc.avatars = doc.avatars.filter((a) => a !== v.key); return ok("지난 모습에서 지웠어요."); }) },
  set_character_body: {
    params: { kind: { kind: "enum", values: ["jaum", "solid"], required: true }, glyph: { kind: "enum", values: JAUM }, material: { kind: "enum", values: MATERIALS }, color: { kind: "enum", values: SWATCHES }, solid_color: { kind: "text", max: 7, pattern: /^#[0-9A-Fa-f]{6}$/ } },
    run: (v, ctx) => edit(ctx, (doc) => { doc.body = { kind: v.kind as "jaum" | "solid", glyph: (v.glyph as string) ?? doc.body.glyph, material: (v.material as string) ?? doc.body.material, color: (v.color as string) ?? doc.body.color, solidColor: (v.solid_color as string) ?? (v.kind === "solid" ? doc.body.solidColor ?? "#FFFFFF" : null) }; return ok("몸을 바꿨어요."); }),
  },
  save_character_colors: { params: { body_color: { kind: "enum", values: SWATCHES }, line_id: { kind: "enum", values: LINES } }, run: (v, ctx) => edit(ctx, (doc) => { doc.colors = { body: (v.body_color as string) ?? doc.colors.body, line: (v.line_id as string) ?? doc.colors.line }; return ok("색을 저장했어요."); }) },
  set_color_combo: { params: { combo_id: { kind: "int", min: 0, max: COMBOS.length - 1, required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.combo = v.combo_id as number; const [body, line] = COMBOS[doc.combo]!; doc.colors = { body, line }; return ok("색 조합을 정했어요."); }) },
  redraw_color_combo: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { const index = pick(COMBOS.map((_, i) => i), ctx.random, doc.combo); doc.combo = index; const [body, line] = COMBOS[index]!; doc.colors = { body, line }; return ok("새 색 조합을 뽑았어요."); }) },
  level_up_character: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { if (doc.level >= LIMITS.levelMax) return fail("MAX_LEVEL", "가장 높은 레벨이에요."); if (doc.jelly < LIMITS.levelCost) return fail("NEED_JELLY", `젤리 ${LIMITS.levelCost}개가 있어야 올릴 수 있어요.`); doc.jelly -= LIMITS.levelCost; doc.level += 1; doc.presentation = true; return ok(`레벨 ${doc.level}이 됐어요!`); }) },
  level_down_character: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { if (doc.level <= LIMITS.levelMin) return fail("MIN_LEVEL", "가장 낮은 레벨이에요."); doc.level -= 1; return ok(`레벨 ${doc.level}로 내렸어요. 쓴 젤리는 돌아오지 않아요.`); }) },
  level_up_presentation: { params: { active: { kind: "bool", required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.presentation = v.active as boolean; return ok(v.active ? "레벨업 장면을 보여요." : "레벨업 장면을 닫았어요."); }) },
  charge_energy: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { const day = kstDay(ctx.now); if (doc.energyDay === day) return fail("ALREADY_CHARGED", "오늘은 이미 채웠어요. 내일 다시 채울 수 있어요."); doc.energyDay = day; doc.energy = LIMITS.energyMax; return ok("에너지를 가득 채웠어요."); }) },
  charge_jelly: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { const day = kstDay(ctx.now); if (doc.jellyDay === day) return fail("ALREADY_CHARGED", "오늘 무료 젤리는 받았어요."); doc.jellyDay = day; doc.jelly += LIMITS.dailyJelly; doc.notices.push("charged"); return ok(`젤리 ${LIMITS.dailyJelly}개를 받았어요(무료 · 하루 한 번).`); }) },
  claim_checkin_jelly: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { const day = kstDay(ctx.now); if (doc.checkinDay === day) return fail("ALREADY_CHECKED", "오늘 출석은 했어요."); doc.checkinDay = day; doc.jelly += LIMITS.checkinJelly; doc.notices.push("checkin"); return ok("출석 젤리를 받았어요."); }) },
  summon_jelly: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { if (doc.jelly < 1) return fail("NEED_JELLY", "젤리가 없어요."); doc.summoned = !doc.summoned; return ok(doc.summoned ? "젤리를 불렀어요." : "젤리를 돌려보냈어요."); }) },
  acknowledge_jelly_notice: { params: { kind: { kind: "enum", values: ["charged", "checkin", "level"], required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.notices = doc.notices.filter((n) => n !== v.kind); return ok("확인했어요."); }) },
  character_say: { params: { text: { kind: "text", max: LIMITS.sayMax, required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.say = v.text as string; return ok("말풍선을 띄웠어요."); }) },
  bgm_command: { params: { command: { kind: "enum", values: BGM, required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.bgm = v.command === "next" ? "play" : (v.command as string); return ok(v.command === "pause" || v.command === "stop" ? "음악을 멈췄어요." : "음악을 틀어요."); }) },
  draw_character_line: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.drawn.line = pick(LINES, ctx.random, doc.drawn.line ?? undefined); doc.colors.line = doc.drawn.line; return ok("새 선을 뽑았어요."); }) },
  draw_character_pose: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.drawn.pose = pick(POSES, ctx.random, doc.drawn.pose ?? undefined); return ok("새 자세를 뽑았어요."); }) },
  draw_critter: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.drawn.critter = pick(CRITTERS, ctx.random, doc.drawn.critter ?? undefined); return ok("친구 생물을 뽑았어요."); }) },
  character_takeoff: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.flying = !doc.flying; return ok(doc.flying ? "날아올랐어요." : "내려앉았어요."); }) },
  world_tour_advance: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.tour = (doc.tour + 1) % LIMITS.tourStops; return ok(`둘러보기 ${doc.tour + 1}/${LIMITS.tourStops}`); }) },
  set_home_chrome_hidden: { params: { hidden: { kind: "bool", required: true } }, run: (v, ctx) => edit(ctx, (doc) => { doc.chromeHidden = v.hidden as boolean; return ok(v.hidden ? "꾸밈을 숨겼어요." : "꾸밈을 보여요."); }) },
  // 무대에서 바로 음성 대화 — 웹은 음성 대화 길(#598, /api/talk/voice)로 보낸다(다른 담당 · 같은 결과)
  enter_voice_call_from_stage: { params: {}, run: () => ok("음성 대화로 갈게요.", { go: "/plan/talk?voice=1" }) },
  world_assets_download: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.assets = "requested"; return ok(OTHER_OWNER); }) },
  world_assets_cancel: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { if (doc.assets !== "requested") return fail("NOT_DOWNLOADING", "받는 중인 자료가 없어요."); doc.assets = "canceled"; return ok("받기를 멈췄어요."); }) },
  world_assets_enter: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => (doc.assets === "ready" ? ok("무대로 들어가요.") : fail("ASSETS_NOT_READY", OTHER_OWNER))) },
  rig_package_download: { params: {}, run: (_v, ctx) => edit(ctx, (doc) => { doc.rig = true; return ok(OTHER_OWNER); }) },
};

/* 화면에 보이는 우리말 이름(동작 값은 앱 코드 그대로 영어 — 화면 글자만 바꾼다) */
const KO: Record<string, string> = { matte: "무광", glossy: "유광", clay: "점토", glass: "유리", sprout: "새싹", cloud: "구름", star: "별", drop: "물방울", leaf: "잎", moon: "달", thin: "가는 선", bold: "굵은 선", dash: "점선", default: "기본색" };
const ko = (value: string) => KO[value] ?? value;
export function characterScreen(doc: CharacterDoc): ScreenSection[] {
  const glyph = JAUM_CHAR[doc.body.glyph as keyof typeof JAUM_CHAR] ?? "ㅍ";
  return [
    { id: "me", title: "캐릭터", rows: [
      { id: "name", label: doc.name ?? "이름 없음", value: `${doc.body.kind === "jaum" ? `글자 ${glyph}` : "단색"} · ${ko(doc.body.material)} · 레벨 ${doc.level}`, buttons: [{ label: "이름 바꾸기", action: "save_character_name", fields: [{ name: "name", label: "이름(12자까지)", required: true, max: 12, value: doc.name ?? "" }] }] },
      { id: "glyph", label: "글자 몸", value: JAUM.map((g) => (g === doc.body.glyph ? `[${JAUM_CHAR[g]}]` : JAUM_CHAR[g])).join(" "), buttons: [{ label: "글자 고르기", action: "set_character_body", params: { kind: "jaum" }, fields: [{ name: "glyph", label: `자음(${JAUM.join(" · ")})`, required: true, max: 10, value: doc.body.glyph }] }] },
      { id: "avatar", label: "모습", value: `${ko(doc.avatar)} · 지난 모습 ${doc.avatars.length}개`, buttons: [...AVATARS.filter((a) => a !== doc.avatar).slice(0, 3).map((a) => ({ label: ko(a), action: "select_character_avatar", params: { key: a } })), ...doc.avatars.filter((a) => a !== doc.avatar).slice(0, 2).map((a) => ({ label: `${ko(a)} 지우기`, action: "delete_character_avatar", params: { key: a }, danger: true }))] },
    ] },
    { id: "colors", title: "색", rows: [
      { id: "combo", label: `색 조합 ${doc.combo + 1}/${COMBOS.length}`, value: `몸 ${ko(doc.colors.body)} · ${ko(doc.colors.line)}`, buttons: [{ label: "다시 뽑기", action: "redraw_color_combo" }, { label: "선 뽑기", action: "draw_character_line" }] },
    ] },
    { id: "play", title: "놀이", rows: [
      { id: "level", label: `레벨 ${doc.level} · 젤리 ${doc.jelly}개`, value: `에너지 ${doc.energy}%`, buttons: [{ label: "레벨 올리기", action: "level_up_character" }, { label: "출석 젤리", action: "claim_checkin_jelly" }, { label: "오늘 젤리", action: "charge_jelly" }, { label: "에너지 채우기", action: "charge_energy" }] },
      { id: "say", label: "말풍선", value: doc.say ?? undefined, buttons: [{ label: "말하게 하기", action: "character_say", fields: [{ name: "text", label: "할 말(60자)", required: true, max: 60 }] }, { label: "자세 뽑기", action: "draw_character_pose" }, { label: "친구 생물", action: "draw_critter" }] },
      { id: "bgm", label: "배경 음악", value: doc.bgm === "play" ? "트는 중" : "멈춤", buttons: [{ label: doc.bgm === "play" ? "멈추기" : "틀기", action: "bgm_command", params: { command: doc.bgm === "play" ? "pause" : "play" } }] },
      { id: "chrome", label: "홈 꾸밈 숨기기", toggle: { action: "set_home_chrome_hidden", params: {}, key: "hidden", on: doc.chromeHidden } },
    ] },
    { id: "stage", title: "3D 무대", rows: [{ id: "assets", label: "무대 자료", value: { none: "받기 전", requested: "앱에서 받을 준비", ready: "준비됨", canceled: "멈춤" }[doc.assets], note: OTHER_OWNER, buttons: [{ label: "음성 대화", action: "enter_voice_call_from_stage" }, { label: "받을 준비", action: "world_assets_download" }] }] },
  ];
}
