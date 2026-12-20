import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { adjustLine, applyAdjust, autoAdjust, CAPTION_MAX, CHANNEL_HREF, CHANNEL_KEY, cleanTags, composeCaption, FOOTER_MAX, newPost, nextSlot, NO_ADJUST, PHOTO_FILTERS, PHOTO_RATIOS, PHOTO_WIDTH, photoSize, POST_KINDS, postHref, postIdFrom, cutText, TITLE_MAX, fitTitle, TITLE_LINES, readPosts, removePost, savePost, TAG_MAX, WEEK_SLOTS } from "../lib/channel/posts";
import { CATALOGS, t } from "../lib/i18n";
import { closedMyScreen } from "../lib/prefs/off-screens";
import { MY_MENU_GROUPS } from "../lib/prefs/settings-menu";

/*
 * 내 채널(/plan/my/channel)의 일반 규칙 — 사례가 아니라 어떤 글 · 어떤 사진에도 지켜지는 것.
 *   (1) 글은 인스타그램 한도를 넘지 않는다: 어떤 입력에도 2,200자 안 · 해시태그 5개 안 · 늘 붙는 안내와 해시태그는 잘리지 않는다 · 제목이 첫 줄
 *   (2) 사진은 인스타그램 피드가 받는 비율(세로 4:5 ~ 가로 1.91:1) · 너비 1080 으로만 내보낸다
 *   (3) 보이는 것과 저장되는 것이 같다: 고치기 값이 0 이면 한 점도 안 바뀌고, 필터는 같은 계산의 값 묶음일 뿐이다
 *   (4) 하지 않는 일을 했다고 말하지 않는다: 대신 올리는 연결이 없는 동안 화면에 '올렸어요 · 예약됐어요 · 알아서 올려요'가 없고, 직접 올리는 길(사진 저장 · 글 복사)이 있다
 *       (올렸다 · 예약됐다는 글은 서버가 준 상태의 표 channel.ig.state.* 에만 있다 — 그 표의 규칙은 scripts/instagram-publish.test.ts 6)
 *   (5) 저장은 이 기기에만: 망가진 줄은 버리고 읽고, 화면 · 규칙 파일이 서버 · AI 를 부르지 않는다
 *       (2026-12-19 곳마다 맞춰 쓰기가 생겼다 — 글을 AI 에게 보내는 길은 lib/channel/adapt-client.ts 한 곳뿐이고, 내 채널의 다른 파일은 여전히 부르지 않는다: scripts/rule-channel-adapt.test.ts 7)
 *   (6) 올릴 날은 주 3개 자리(월 · 수 · 금)에서 겹치지 않게 잡힌다
 *   (7) 들어가는 길이 있다: 내 설정 표의 줄 → 화면 파일 + 들어가는 동안의 머리(loading)
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const fake = () => { const map = new Map<string, string>(); return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } }; };

// (1) 글 한도
{
  const long = "가".repeat(5000), footer = "영업 11시~20시 · 예약은 전화로", tags = ["성수동카페", "수제디저트"];
  for (const body of ["", "한 줄.", long]) for (const title of ["", "딸기 밀피유", long]) for (const foot of ["", footer, long]) {
    const caption = composeCaption({ title, body, footer: foot, tags });
    assert.ok(caption.length <= CAPTION_MAX, `글은 ${CAPTION_MAX}자 안 — ${caption.length}`);
    assert.ok(caption.endsWith("#성수동카페 #수제디저트"), "해시태그는 잘리지 않고 맨 끝에");
    if (foot === footer) assert.ok(caption.includes(footer), "늘 붙는 안내는 잘리지 않는다");
    if (title === "딸기 밀피유") assert.ok(caption.startsWith("<딸기 밀피유>"), "제목이 첫 줄");
    assert.ok(!/\n{3,}/.test(caption) && caption === caption.trim(), "빈 칸은 건너뛴다(빈 줄이 겹치지 않는다)");
  }
  assert.equal(composeCaption({ title: "", body: "", footer: "", tags: [] }), "", "아무것도 없으면 빈 글");
  assert.ok(long.slice(0, FOOTER_MAX).length === FOOTER_MAX);
  assert.equal(cleanTags("#a b,c #a d e f g").length, TAG_MAX, `해시태그는 ${TAG_MAX}개까지 · 겹치면 하나`);
  assert.deepEqual(cleanTags(" #성수동 카페!! "), ["성수동", "카페"], "기호는 빼고 낱말만");
}

// (2) 사진 비율
for (const item of PHOTO_RATIOS) {
  const size = photoSize(item.id);
  assert.equal(size.width, PHOTO_WIDTH, `${item.label}: 너비 ${PHOTO_WIDTH}`);
  assert.ok(size.width / size.height >= 0.8 - 0.001 && size.width / size.height <= 1.91 + 0.01, `${item.label}: 인스타그램 피드가 받는 비율 — ${size.width}x${size.height}`);
}
assert.deepEqual(photoSize("portrait"), { width: 1080, height: 1350 }, "기본은 세로 4:5 = 1080x1350");

// (3) 보이는 것 = 저장되는 것
{
  const sample = () => Uint8ClampedArray.from([10, 120, 250, 255, 0, 0, 0, 255, 255, 255, 255, 128, 90, 60, 30, 255]);
  const same = sample(); applyAdjust(same, NO_ADJUST);
  assert.deepEqual([...same], [...sample()], "값이 모두 0 이면 한 점도 바뀌지 않는다");
  for (const filter of PHOTO_FILTERS) {
    const pixels = sample(); applyAdjust(pixels, filter.adjust);
    assert.deepEqual([pixels[3], pixels[7], pixels[11], pixels[15]], [255, 255, 128, 255], `${filter.label}: 투명도는 건드리지 않는다`);
    for (const value of Object.values(filter.adjust)) assert.ok(value >= -100 && value <= 100, `${filter.label}: 값은 -100~100`);
  }
  assert.deepEqual(PHOTO_FILTERS[0].adjust, NO_ADJUST, "첫 필터는 원본");
  const mono = sample(); applyAdjust(mono, PHOTO_FILTERS.find((filter) => filter.id === "mono")!.adjust);
  assert.ok(mono[0] === mono[1] && mono[1] === mono[2], "흑백은 세 색이 같다");
  const dark = new Uint8ClampedArray(4000).fill(40), bright = new Uint8ClampedArray(4000).fill(235);
  assert.ok(autoAdjust(dark).bright > 0 && autoAdjust(bright).bright < 0, "알아서 맞추기 — 어두우면 밝게, 너무 밝으면 어둡게");
  assert.equal(autoAdjust(new Uint8ClampedArray(0)), NO_ADJUST, "빈 사진은 그대로");
  assert.match(adjustLine(autoAdjust(dark)), /밝기 \+\d+/, "무엇을 얼마나 바꿨는지 한 줄");
  assert.equal(adjustLine(NO_ADJUST), "이미 잘 나온 사진이라 그대로 뒀어요.");
}

// (4) 하지 않는 일을 했다고 말하지 않는다 · (5) 서버 · AI 를 부르지 않는다
{
  const files = ["app/plan/my/channel/Channel.tsx", "app/plan/my/channel/PhotoEdit.tsx", "lib/channel/posts.ts", "lib/channel/photo-db.ts", "lib/channel/render.ts"];
  for (const file of files) {
    const source = read(file), code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/올렸어요|예약됐어요|예약됨|알아서 올|자동으로 올|대신 올려/.test(code), `${file}: 대신 올리는 연결이 없는 동안 올렸다 · 예약됐다고 말하지 않는다`);
    assert.ok(!/\bfetch\(|\/api\/|server-only|supabase|lib\/llm/.test(code), `${file}: 이 기기 안에서만 — 서버 · AI 를 부르지 않는다`);
  }
  // 화면 글은 번역 표(channel.*)에 있다 — 다섯 언어 모두 같은 규칙
  for (const [locale, table] of Object.entries(CATALOGS)) for (const [key, value] of Object.entries(table)) {
    if (key.startsWith("channel.") && !key.startsWith("channel.ig.state.")) assert.ok(!/올렸어요|예약됐어요|예약됨|알아서 올|자동으로 올|대신 올려|\b(posted|scheduled|published)\b|投稿しました|予約しました|已发布|已發布|已预约|đã đăng|đã lên lịch/i.test(value), `${locale} ${key}: 올렸다 · 예약됐다고 말하지 않는다 — ${value}`);
  }
  const screen = read("app/plan/my/channel/Channel.tsx");
  for (const key of ["channel.notYet", "channel.savePhotos", "channel.copyText"]) assert.ok(screen.includes(`"${key}"`), `화면이 ${key} 를 보인다`);
  assert.equal(t("ko", "channel.savePhotos"), "사진 저장"); assert.equal(t("ko", "channel.copyText"), "글 복사");
  assert.match(t("ko", "channel.notYet"), /인스타그램에 대신 올리는 연결은 준비 중/, "대신 올리기가 아직 안 된다는 것을 화면이 말한다");
}

// (5) 저장
{
  const storage = fake();
  storage.setItem(CHANNEL_KEY, JSON.stringify([{ id: "a", kind: "new", at: 5, photos: [{ id: "p", x: 9, y: -1, zoom: 99, adjust: { bright: 999 } }, { nope: 1 }], tags: ["a", "a", 3], title: "가".repeat(99), ratio: "?", thumb: "http://x" }, { id: "b", kind: "없는 종류", at: 1 }, null, 3, { id: "", kind: "new", at: 1 }]));
  const posts = readPosts(storage);
  assert.equal(posts.length, 1, "망가진 줄은 버린다");
  assert.deepEqual(posts[0].photos, [{ id: "p", x: 1, y: 0, zoom: 4, adjust: { bright: 100, contrast: 0, sat: 0, warm: 0 } }], "사진 값은 범위 안으로");
  assert.ok(posts[0].title.length === 30 && posts[0].ratio === "portrait" && posts[0].thumb === undefined && posts[0].tags.length === 1);
  storage.setItem(CHANNEL_KEY, "{망가짐"); assert.deepEqual(readPosts(storage), [], "저장본이 망가졌으면 빈 목록");
  const now = new Date(2026, 11, 18, 9, 0).getTime(); // 금요일 아침
  const first = newPost(storage, "new", now, "one"), second = newPost(storage, "closed", now, "two"), third = newPost(storage, "work", now, "three");
  assert.equal(readPosts(storage).length, 3);
  assert.ok(savePost(storage, { ...first, title: "딸기 밀피유" }) && readPosts(storage).find((post) => post.id === "one")?.title === "딸기 밀피유", "고친 글이 저장된다");
  assert.equal(removePost(storage, "two")?.id, "two"); assert.equal(readPosts(storage).length, 2); assert.equal(removePost(storage, "없음"), null);
  // (6) 올릴 날
  const days = [first, second, third].map((post) => new Date(post.at));
  assert.deepEqual(days.map((date) => date.getDay()), [5, 1, 3], "금요일 아침에 만들면 금 → 월 → 수 자리");
  assert.equal(new Set(days.map((date) => date.toDateString())).size, 3, "같은 날에 겹치지 않는다");
  for (const date of days) assert.ok(WEEK_SLOTS.some((slot) => slot.day === date.getDay() && slot.hour === date.getHours()) && date.getTime() > now, "주 3개 자리 · 지금보다 뒤");
  assert.ok(nextSlot(new Date(2026, 11, 18, 20, 0).getTime(), []) > new Date(2026, 11, 18, 20, 0).getTime(), "지난 시간 자리는 잡지 않는다");
  assert.equal(POST_KINDS.length, new Set(POST_KINDS.map((kind) => kind.id)).size);
}

// (8) 어떤 제목도 사진에서 잘리지 않는다 — 넣은 글자가 모두 그려진다(빈칸만 줄바꿈으로 바뀐다) · 줄은 폭 안 · 되도록 두 줄
{
  const wide = (text: string, size: number) => [...text].length * size; // 가장 넓은 경우: 글자 하나가 1em
  const max = 1080 * 0.86, base = Math.round(1080 * 0.085), squash = (text: string) => text.replace(/\s+/g, "");
  const titles = ["딸기 밀피유", "가".repeat(TITLE_MAX), "이번 주 금요일까지만 딸기 밀피유 한정 판매해요", "Strawberry mille-feuille this week", "🍓".repeat(TITLE_MAX / 2), "a ".repeat(15), "  앞뒤 빈칸  ", "한글English섞인제목ABCDEFGHIJKLMNOPQR"];
  for (let length = 1; length <= TITLE_MAX; length++) titles.push("가나다 라마".repeat(6).slice(0, length));
  for (const title of titles) {
    const clean = cutText(title, TITLE_MAX), fit = fitTitle(wide, clean, max, base);
    assert.equal(squash(fit.lines.join("")), squash(clean), `제목이 잘렸다: ${title}`);
    for (const line of fit.lines) assert.ok(wide(line, fit.size) <= max, `줄이 사진 밖으로 나간다: ${line}`);
    assert.ok(fit.lines.length <= TITLE_LINES, `${TITLE_MAX}자 안의 제목은 두 줄 안에 들어간다: ${title} → ${fit.lines.length}줄`);
    assert.ok(fit.size <= base && fit.size >= base * 0.5 - 1, "글자 크기는 기본의 절반까지만 줄인다");
  }
  assert.equal(fitTitle(wide, "딸기 밀피유", max, base).size, base, "짧은 제목은 줄이지 않는다");
  assert.deepEqual(fitTitle(wide, "딸기 밀피유 새로 나왔어요", max, base).lines, ["딸기 밀피유 새로", "나왔어요"], "낱말 가운데서 끊지 않는다");
  // 폭이 아주 좁아도 버리지 않는다(줄을 더 쓴다)
  assert.equal(squash(fitTitle(wide, "가".repeat(TITLE_MAX), base, base).lines.join("")), "가".repeat(TITLE_MAX));
  // 반쪽 글자를 남기지 않는다 · 잘못 적힌 주소는 던지지 않는다
  assert.equal(cutText("가🍓", 2), "가"); assert.equal(cutText("가🍓", 3), "가🍓");
  const long = composeCaption({ title: "", body: "🍓".repeat(CAPTION_MAX), footer: "", tags: [] });
  assert.ok(long.length <= CAPTION_MAX && !/[\ud800-\udbff]$/.test(long), "긴 글 끝에 반쪽 글자 없음");
  assert.equal(postIdFrom("%zz"), ""); assert.equal(postIdFrom("abc"), "abc");
  assert.doesNotMatch(read("lib/channel/render.ts"), /lines\.length === 2\) break/, "그리는 쪽이 줄을 버리지 않는다");
  assert.match(read("lib/channel/render.ts"), /fitTitle\(/, "그리는 쪽은 fitTitle 을 쓴다");
}

// (9) 사진이 없는 사진 칸은 사진 비율만큼 자리를 잡지 않는다 — 빈 칸이 첫 화면을 다 차지하면 아래 단추가 안 보인다
{
  const edit = read("app/plan/my/channel/PhotoEdit.tsx"), css = read("app/plan/my/channel/channel.module.css");
  assert.doesNotMatch(edit, /className=\{styles\.frame\} style=\{\{ aspectRatio/, "사진 비율 높이는 사진이 있을 때만");
  assert.match(edit, /style=\{photo \? \{ aspectRatio: String\(ratio\.ratio\) \} : undefined\} data-channel-frame=\{photo \? "photo" : "empty"\}/);
  const empty = /\.frame\[data-channel-frame="empty"\] \{ height: (\d+)px; \}/.exec(css);
  // 375x667 휴대폰: 머리 60 + 빈 칸 + 사진 줄 44 + 비율 44 + 알아서 맞추기 48 + 사이 16x3 이 한 화면(667)의 절반 안
  assert.ok(empty && Number(empty[1]) >= 120 && 60 + Number(empty[1]) + 44 + 44 + 48 + 48 <= 667 / 2 + 100, "빈 사진 칸은 낮다 — 첫 화면에 아래 단추가 보인다");
}

// (7) 들어가는 길
{
  const row = MY_MENU_GROUPS.flatMap((group) => group.rows).find((item) => item.id === "channel");
  assert.ok(row && "href" in row && row.href === CHANNEL_HREF, "내 설정 표에 내 채널 줄이 있다");
  for (const dir of ["", "/[id]", "/[id]/text"]) for (const file of ["page.tsx", "loading.tsx"]) assert.ok(existsSync(join(ROOT, "app", CHANNEL_HREF + dir, file)), `app${CHANNEL_HREF}${dir}/${file}`);
  for (const path of [CHANNEL_HREF, postHref("abc"), postHref("abc", "text")]) assert.equal(closedMyScreen(path, {}), false, `${path}: 앞단이 막지 않는 주소`);
  assert.equal(postHref("가 나/다"), `${CHANNEL_HREF}/${encodeURIComponent("가 나/다")}`, "글 번호는 주소에 안전하게");
}
console.log("rule-my-channel: ok");
