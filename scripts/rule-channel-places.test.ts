import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_CONNECTIONS } from "../lib/agent/connections";
import { AUTO_REPLY_NEVER, canForward, cleanLineSetup, DEFAULT_LINE_SETUP, LINE_KEEP_DAYS_MAX } from "../lib/channel/lines";
import { igCanSendHere, igSendStage } from "../lib/channel/instagram-view";
import { cleanPlaces, countTags, countLow, countText, span, DEFAULT_POST_PLACES, FIT_KEYS, findPlace, fitPost, inboxByKind, inboxSum, KIND_KEYS, PLACES, POST_PLACES, REPLY_KINDS, replyKind, sumFits, sumKeys, type PostShape } from "../lib/channel/places";
import { placeShape } from "../lib/channel/versions";
import { CAPTION_MAX, composeCaption, newPost, PHOTO_MAX, PHOTO_RATIOS, readPosts, TAG_MAX, CHANNEL_KEY } from "../lib/channel/posts";
import { CATALOGS, t } from "../lib/i18n";

/*
 * 내 채널의 곳 표(lib/channel/places.ts · lines.ts) — 곳이 몇이든 지켜지는 것.
 *   (1) 표 한 곳: 이름이 겹치지 않고, 연결 줄은 lib/agent/connections.ts 에 실제로 있고, 받는 것의 종류는 여섯 가지 안
 *   (2) 못 찾은 값은 빈칸이다: checked 가 unknown 인 규격은 '맞아요'라고 말하지 않는다 · 어떤 글에도 fit 은 넘친 것이 하나도 없을 때만
 *   (3) 우리가 만드는 글 · 사진은 인스타그램 규격 안(이미 대신 올리는 곳) — 표의 숫자와 글 만드는 쪽의 한도가 어긋나지 않는다
 *   (4) 하지 않는 일을 한다고 말하지 않는다: ready 가 아닌 곳은 화면에서 '여기서 올려요' · '받는 중'이 아니다 · 지금 ready 인 것은 인스타그램 올리기와 홈페이지 문의뿐
 *   (5) 예전 글(곳 칸 없음)은 인스타그램으로 읽히고, 표에 없는 곳 이름은 버린다 · 한 곳은 늘 남는다
 *   (6) 화면 글은 다섯 언어 모두 · 화면은 표만 그린다(곳 이름 · 숫자를 화면 파일에 적지 않는다)
 *   (7) 번호로 받는 응대: AI 라고 밝히지 않는 설정은 없다 · 휴대폰 번호 착신전환은 안 된다 · 보관 날수에 끝이 있다 · 예약 확정은 늘 사장님
 *   (8) 한눈에 보이게 줄여도 감추는 것은 없다(2026-12-19 사장님 "저런 형태로 운영된 페이지가 있으면 안 돼, 너무 어렵잖아"): 곳을 다 늘어놓지 않고 고른 곳만 · 고칠 것은 곳마다 한 줄로 빠짐없이 ·
 *       나머지는 수로만('그대로 맞아요'는 고른 곳이 모두 우리가 올리는 곳일 때만) · 곳마다의 문장은 고르는 시트 안에 그대로 · 준비 중인 받는 곳은 접어 두되 수는 표에서 · 주 단추는 화면에 하나
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const fake = () => { const map = new Map<string, string>(); return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } }; };

// (1) 표 한 곳
{
  assert.equal(new Set(PLACES.map((place) => place.id)).size, PLACES.length, "곳 이름이 겹치지 않는다");
  const connections = new Set(AGENT_CONNECTIONS.map((item) => item.id)), kinds = new Set<string>(REPLY_KINDS.map((kind) => kind.id));
  for (const place of PLACES) {
    assert.match(place.id, /^[a-z][a-z0-9-]*$/); assert.ok(place.name.trim());
    if (place.connection) assert.ok(connections.has(place.connection), `${place.id}: 연결 줄 ${place.connection} 이 있다`);
    assert.ok(place.post || place.inbox.length, `${place.id}: 올리거나 받거나 하나는 한다`);
    for (const item of place.inbox) assert.ok(kinds.has(item.kind), `${place.id}: ${item.kind}`);
    if (place.post) {
      const spec = place.post;
      assert.ok(PHOTO_RATIOS.some((ratio) => ratio.id === spec.best));
      if (spec.ratioMin !== null && spec.ratioMax !== null) {
        const best = PHOTO_RATIOS.find((ratio) => ratio.id === spec.best)!.ratio;
        assert.ok(best >= spec.ratioMin - 0.001 && best <= spec.ratioMax + 0.001, `${place.id}: 가장 잘 맞는 비율은 받는 범위 안`);
      }
      if (spec.title) assert.ok(spec.title.min >= 0 && (spec.title.max === null || spec.title.max >= spec.title.min));
      if (spec.bodyMax !== null) assert.ok(spec.bodyMax > spec.bodyMin);
    }
  }
  assert.deepEqual(inboxByKind().map((group) => group.kind), REPLY_KINDS.map((kind) => kind.id), "여섯 모양 모두 받는 곳이 있다");
  for (const id of ["instagram", "naver-place", "kakao-channel", "daangn", "google-business", "site", "sms", "phone"]) assert.ok(findPlace(id), `${id} 줄이 있다`);
  assert.equal(findPlace("nope"), undefined); assert.equal(findPlace(3), undefined);
}

// (2) 못 찾은 값은 빈칸 — 맞다고 말하지 않는다
{
  const shapes: PostShape[] = [];
  for (const text of ["", "한 줄.", "가".repeat(300), "가".repeat(1200), "가".repeat(3000)]) for (const title of ["", "딸기 밀피유", "가".repeat(60)]) for (const tags of [0, 1, 5, 9]) for (const photos of [0, 1, 5, 10]) for (const ratio of PHOTO_RATIOS) shapes.push({ title, text, tags, photos, ratio: ratio.ratio });
  for (const place of POST_PLACES) for (const shape of shapes) {
    const fit = fitPost(place.post, shape), spec = place.post;
    assert.equal(fit.state === "fix", fit.issues.length > 0, `${place.id}: 고칠 것이 있을 때만 fix`);
    // 규격을 통째로 못 찾은 곳은 고칠 것도 말하지 않는다
    if (spec.checked === "unknown" || spec.bodyMax === null) assert.equal(fit.state, "unknown", place.id);
    for (const issue of fit.issues) if (issue.code === "tags.off") assert.equal(spec.tags.works, false, `${place.id}: 태그가 안 먹는다는 말은 확인한 곳에서만`);
    { const size = span(shape.text, spec.weighted, spec.emojiBytes), head = span(shape.title.trim(), false), max = spec.bodyMax ?? Infinity, t = spec.title;
      const between = (s: { low: number; high: number }, min: number, top: number | null) => s.low < min && s.high >= min || top !== null && s.low <= top && s.high > top;
      if (fit.state === "count") assert.ok(between(size, spec.bodyMin, spec.bodyMax) || !!t && between(head, t.min, t.max), `${place.id}: 못 셌다는 말은 한도가 두 셈 사이에 낄 때만`);
      for (const issue of fit.issues) {
        const least = issue.code.endsWith("Min"), base = issue.code.replace(/Min$/, ""), s = base.startsWith("body.") ? size : head;
        if (base === "body.over") assert.ok(size.low - max === issue.n && issue.n > 0, `${place.id}: 넘는다는 말은 적은 쪽 셈으로`);
        if (base === "title.over") assert.ok(t && t.max !== null && head.low - t.max === issue.n && issue.n > 0, `${place.id}: 제목이 넘는다는 말은 적은 쪽 셈으로`);
        if (base === "body.short") assert.ok(spec.bodyMin - size.high === issue.n && issue.n > 0, `${place.id}: 모자라다는 말은 많은 쪽 셈으로`);
        if (base === "title.need") assert.ok(t && t.min - head.high === issue.n && issue.n > 0, `${place.id}: 제목이 모자라다는 말은 많은 쪽 셈으로`);
        if (["body.over", "body.short", "title.over", "title.need"].includes(base)) assert.equal(least, s.low !== s.high, `${place.id} ${issue.code}: 두 셈이 같을 때만 'n자', 다르면 '적어도 n자'`);
      } }
    if (fit.state === "text") assert.ok(shape.photos > 0 || shape.tags > 0, `${place.id}: 글만 있는 글은 text 가 아니다`);
    if (fit.state === "fit") {
      assert.notEqual(spec.checked, "unknown", `${place.id}: 규격을 못 찾은 곳은 맞다고 말하지 않는다`);
      // 이 글이 쓰는 것의 규격을 모두 안다
      if (shape.photos > 0) assert.ok(spec.photosMax !== null && spec.ratioMin !== null && spec.ratioMax !== null, `${place.id}: 사진 규격을 못 찾았는데 맞다고 했다`);
      if (shape.tags > 0) assert.equal(spec.tags.works, true, `${place.id}: 태그 규격을 못 찾았는데 맞다고 했다`);
      assert.ok(spec.bodyMax !== null && span(shape.text, spec.weighted, spec.emojiBytes).high <= spec.bodyMax && span(shape.text, spec.weighted, spec.emojiBytes).low >= spec.bodyMin, `${place.id}: 맞다는 글은 많은 쪽 셈도 한도 안 · 적은 쪽 셈도 최소 위`);
      if (spec.needsPhoto) assert.ok(shape.photos >= 1);
      if (spec.title) assert.ok([...shape.title].length >= spec.title.min && (spec.title.max === null || [...shape.title].length <= spec.title.max));
      if (shape.photos > 0) assert.ok(shape.photos <= spec.photosMax!);
      if (shape.tags) assert.ok(spec.tags.max === null || shape.tags <= spec.tags.max);
    }
    for (const issue of fit.issues) assert.ok(issue.n >= 0 && FIT_KEYS[issue.code], `${place.id}: ${issue.code}`);
  }
  // 한글은 X 에서 2로 센다 — 140자가 끝
  const x = findPlace("x")!.post!;
  assert.equal(countText("가".repeat(140), true), 280); assert.equal(countText("abc", true), 3); assert.equal(countText("가🍓", false), 3, "그림 글자는 2(화면의 글자 수와 같은 셈)");
  // 가벼운 범위의 끝 값
  for (const [code, n] of [[0x10ff, 1], [0x1100, 2], [0x1fff, 2], [0x2000, 1], [0x200d, 1], [0x200e, 2], [0x2010, 1], [0x201f, 1], [0x2020, 2], [0x2032, 1], [0x2037, 1], [0x2038, 2]] as const) assert.equal(countText(String.fromCodePoint(code), true), n, `U+${code.toString(16)}`);
  assert.equal(countText("ế", true), 2, "U+10FF 위 글자는 2(베트남어)"); assert.equal(countText("é—“", true), 3, "라틴 글자 · 긴 줄표 · 둥근 따옴표는 1씩");
  assert.equal(fitPost(x, { title: "", text: "가".repeat(140), tags: 0, photos: 0, ratio: 1 }).state, "fit");
  assert.deepEqual(fitPost(x, { title: "", text: "가".repeat(141), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "body.over", n: 2 }]);
  // 네이버 플레이스 소식은 제목이 있어야 한다 · 구글 지도는 해시태그가 먹지 않는다 · 못 찾은 곳(카카오 · 네이버)은 먹는다고도 안 먹는다고도 말하지 않는다
  assert.ok(fitPost(findPlace("naver-place")!.post!, { title: "", text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }).issues.some((issue) => issue.code === "title.need"));
  assert.ok(fitPost(findPlace("google-business")!.post!, { title: "", text: "가".repeat(20), tags: 2, photos: 1, ratio: 1 }).issues.some((issue) => issue.code === "tags.off"));
  assert.equal(fitPost(findPlace("kakao-channel")!.post!, { title: "", text: "가".repeat(20), tags: 2, photos: 1, ratio: 1 }).state, "text");
  assert.equal(fitPost(findPlace("naver-place")!.post!, { title: "딸기 밀피유 소식", text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }).state, "fit", "글만이면 아는 규격으로 맞다");
  assert.equal(fitPost(findPlace("naver-place")!.post!, { title: "딸기 밀피유 소식", text: "가".repeat(20), tags: 0, photos: 2, ratio: 1 }).state, "text", "사진 규격을 못 찾은 곳에 사진을 넣으면 '그대로 맞아요'가 아니다");
  assert.equal(fitPost(findPlace("daangn")!.post!, { title: "", text: "가", tags: 3, photos: 1, ratio: 1 }).state, "unknown");
}

// (3) 우리가 만드는 글은 인스타그램 규격 안
{
  const ig = findPlace("instagram")!.post!;
  assert.equal(ig.bodyMax, CAPTION_MAX); assert.equal(ig.tags.max, TAG_MAX); assert.ok(ig.photosMax !== null && PHOTO_MAX <= ig.photosMax);
  for (const ratio of PHOTO_RATIOS) for (const body of ["", "가".repeat(5000)]) {
    const text = composeCaption({ title: "딸기 밀피유", body, footer: "영업 11시~20시", tags: ["성수동카페", "수제디저트"] });
    assert.equal(fitPost(ig, { title: "딸기 밀피유", text, tags: 2, photos: 1, ratio: ratio.ratio }).state, "fit", `인스타그램: ${ratio.id}`);
  }
}

// (4) 하지 않는 일을 한다고 말하지 않는다
{
  assert.deepEqual(PLACES.filter((place) => place.ready.post).map((place) => place.id), ["instagram"], "지금 대신 올리는 곳은 인스타그램뿐 — 곳을 열 때 이 줄과 그 곳의 시험을 같이 고친다");
  assert.deepEqual(PLACES.filter((place) => place.ready.inbox).map((place) => place.id), ["site"], "지금 모이는 것은 홈페이지 문의뿐");
  for (const place of PLACES) if (place.ready.post) assert.ok(place.post, `${place.id}: 올리는 규격이 있다`);
  const pick = read("app/plan/my/channel/Places.tsx"), inbox = read("app/plan/my/channel/Inbox.tsx");
  assert.match(pick, /say\(place\.ready\.post && live \? "channel\.place\.here" : "channel\.place\.byHand"\)/, "'여기서 올려요'는 ready 인 곳에, 올리기가 열려 있을 때만");
  // '여기서 올려요'는 올리기 단추가 있는 모양과 같은 값을 본다 — 모든 경우에 둘이 같다
  assert.match(read("app/plan/my/channel/Channel.tsx"), /<PlacePick [^>]*live=\{igCanSendHere\(ig\)\}/);
  assert.equal(igCanSendHere(undefined), false, "읽는 중"); assert.equal(igCanSendHere(null), false, "꺼짐");
  for (const via of ["browser", "api"] as const) for (const ready of [true, false]) for (const account of [null, { username: "a", reconnect: false }, { username: "a", reconnect: true }]) {
    const ig = { via, ready, account }, stage = igSendStage(ig);
    assert.equal(igCanSendHere(ig), stage === "login" || stage === "ready", `${via} ${ready} ${JSON.stringify(account)}`);
  }
  assert.match(read("app/plan/my/channel/Instagram.tsx"), /data-ig-send=\{sent \? sent\.state : loginFirst \? "login" : "ready"\}/, "올리기 단추가 있는 칸은 login · ready 뿐");
  // 해시태그는 글 전체에서 센다 — 글마다 붙는 안내 글에 적은 것도. 곳마다 그 곳에 나가는 글 전체로 잰다(맞춰 쓴 글이 있으면 그 글 + 늘 붙는 안내 + 붙인 해시태그 — lib/channel/versions.ts placeShape)
  assert.match(pick, /fitPost\(place\.post, placeShape\(place, base, liveVersion\(post\.versions, place\.id, mark\), footer\)\)/);
  assert.match(pick, /const base = \{ title: post\.title, caption, photos: post\.photos\.length, ratio: photoRatio\(post\.ratio\)\.ratio \}/);
  {
    const base = { title: "", caption: "새 메뉴 #딸기\n\n영업 11시 #카페", photos: 0, ratio: 1 }, ig = POST_PLACES.find((place) => place.id === "instagram")!;
    assert.deepEqual(placeShape(ig, base, undefined, "영업 11시 #카페"), { title: "", text: base.caption, tags: 2, photos: 0, ratio: 1 }, "쓴 글 그대로: 안내 글에 적은 것도 센다");
    assert.equal(placeShape(ig, base, { title: "", text: "새 메뉴예요", tags: ["딸기", "빵"] }, "영업 11시 #카페").tags, 3, "맞춰 쓴 글: 붙인 해시태그 + 안내 글에 적은 것");
  }
  // '그대로 맞아요'는 우리가 대신 올리는 곳에만 — 손으로 올리는 곳은 '알려진 규격 안'
  assert.match(pick, /fit\.state === "fit" \? say\(ours \? "channel\.fit\.ok" : "channel\.fit\.okByHand"\)/); assert.match(pick, /fitLine\(say, fit, place\.ready\.post\)/);
  assert.equal(countTags("딸기 #성수동카페 #수제_디저트\n영업 11시 #카페"), 3); assert.equal(countTags("C# 과 ## 와 # 혼자는 아니다"), 0); assert.equal(countTags("#첫줄"), 1);
  // 모자라게 세지 않는다 — 붙여 쓴 것 · 글자 뒤에 붙은 것 · 전각 ＃ 도 센다. 주소 안의 # 은 아니다
  assert.equal(countTags("#성수카페#디저트맛집#딸기"), 3); assert.equal(countTags("카페#디저트"), 1); assert.equal(countTags("＃성수 ＃카페 ＃빵"), 3);
  // 글에서 무엇을 빼고 세지 않는다 — 점이 든 태그 · 주소 뒤에 붙은 태그가 사라지지 않는다(주소 끝의 #조각도 태그로 센다)
  for (const [text, n] of [["#Seoul.Korea", 1], ["#cafe.kr", 1], ["＃cafe.kr", 1], ["oneulstart.com#카페", 1], ["a.kr/x#카페#빵", 2], ["me@cafe.com#tag", 1], ["https://a.kr/menu#today", 1]] as const) assert.equal(countTags(text), n, text);
  assert.equal(fitPost(findPlace("threads")!.post!, { title: "", text: "가", tags: countTags("새 메뉴 나왔어요 #Seoul.Korea\n\n#커피"), photos: 0, ratio: 1 }).state, "fix");
  assert.equal(fitPost(findPlace("instagram")!.post!, { title: "", text: "가", tags: countTags("#a #b #c #d #Seoul.Korea\n\n#x"), photos: 1, ratio: 1 }).state, "fix");
  assert.ok(fitPost(findPlace("google-business")!.post!, { title: "", text: "가".repeat(20), tags: countTags("소식 oneulstart.com#카페"), photos: 0, ratio: 1 }).issues.some((issue) => issue.code === "tags.off"));
  assert.equal(fitPost(findPlace("instagram")!.post!, { title: "", text: "가", tags: countTags("#a #b #c #성수카페#디저트맛집#딸기"), photos: 1, ratio: 1 }).state, "fix", "인스타그램: 붙여 쓴 태그까지 6개");
  assert.equal(fitPost(findPlace("threads")!.post!, { title: "", text: "가", tags: countTags("＃카페 ＃빵"), photos: 0, ratio: 1 }).state, "fix");
  assert.ok(fitPost(findPlace("google-business")!.post!, { title: "", text: "가".repeat(20), tags: countTags("소식 #카페"), photos: 0, ratio: 1 }).issues.some((issue) => issue.code === "tags.off"));
  // X 의 셈은 윗값 — 주소일 수 있는 자리마다 23을 더하고 아무것도 줄여 세지 않는다. 윗값이 한도 안이면 맞다, 주소 때문에 부풀어 넘으면 넘는다고도 맞다고도 말하지 않는다
  const xs = findPlace("x")!.post!, xfit = (text: string) => fitPost(xs, { title: "", text, tags: 0, photos: 0, ratio: 1 }).state;
  assert.equal(countText("https://a.kr", false), 12); assert.equal(countText("abc", true), 3);
  for (const text of ["https://a.kr", "oneulstart.com/s/abc", "a.kr", "http://가나다.com", "https://a.kr에서", "xhttp://a.com/b", "http://" + "a".repeat(30)]) assert.ok(countText(text, true) >= 23 + [...text].length, `주소 꼴은 제 글자에 23을 더: ${text}`);
  for (const text of ["1.Americano/2.Latte/3.Mocha", "3.5만원", "v1.2", "오전10.am", "Mr.Kim 과 SALE.EVENT", "가나다 abc!?"]) assert.ok(countText(text, true) >= [...text].length, `줄여 세지 않는다: ${text}`);
  // 합친 꼴(NFC)로 센다 — 풀어 쓴 글자가 덜 세지지 않는다
  assert.equal(countText("\u{1D160}".repeat(140), true), 840); assert.equal(countText("\u0958".repeat(280), true), 560); assert.equal(xfit("\u0958".repeat(280)), "fix");
  assert.equal(countText("©®", true), 4);
  assert.equal(xfit("가".repeat(100) + " a.kr"), "fit", "200 + 1 + 4 + 23 = 228");
  assert.equal(xfit("가".repeat(129) + " a.kr"), "count", "주소 때문에 부푼 값이 넘으면 넘는다고도 맞다고도 말하지 않는다 — 규격을 모른다고도 말하지 않는다(X 한도는 아는 값)");
  assert.equal(xfit("http://" + "a".repeat(300)), "count"); assert.equal(xfit('http://a.co"' + "x".repeat(270)), "count"); assert.equal(xfit("a".repeat(262) + " http://가나다.com"), "count");
  assert.match(read("app/plan/my/channel/Places.tsx"), /fit\.state === "count" \? say\("channel\.fit\.count"\)/);
  for (const place of POST_PLACES) if (!place.post.weighted) for (const text of ["가 a.kr", "가".repeat(5000) + " a.kr"]) assert.notEqual(fitPost(place.post, { title: "", text, tags: 0, photos: 0, ratio: 1 }).state, "count", place.id);
  // 스레드는 그림 글자를 UTF-8 바이트로 센다(개발 문서) — 그림 글자가 많은 글을 맞다고 하지 않는다
  const th = findPlace("threads")!.post!;
  assert.equal(th.emojiBytes, true); assert.equal(countText("가🍰", false, true), 5); assert.equal(countText("☕️", false, true), 6); assert.equal(countText("가나다 abc", false, true), 7);
  for (const text of ["🍰", "☕️", "👨‍👩‍👧", "🇰🇷", "1️⃣", "👍🏽", "가🍓나"]) assert.ok(countText(text, false, true) >= new TextEncoder().encode(text).length - 2 * [...text].filter((char) => /[가-힣]/.test(char)).length, text);
  assert.equal(fitPost(th, { title: "", text: "오늘 새 메뉴가 나왔어요! ".repeat(10) + "🍰☕️🎉".repeat(40), tags: 0, photos: 1, ratio: 0.8 }).state, "count", "많은 쪽 셈은 넘는다 — 맞다고 하지 않는다");
  // 그림 글자 목록에 기대지 않는다 — 글자 · 숫자 · 문장부호 · 빈칸이 아닌 것은 전부 바이트(깃발 꼬리표 · 글자 꼴 꾸밈까지)
  { const bytes = (text: string) => new TextEncoder().encode(text).length, england = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
    for (const text of [england, "\u2764\uFE0E", "\u2764\uFE0F", "👨‍👩‍👧", "🇰🇷", "1️⃣", "👍🏽", "©️", "™️", "\u{1F9B0}", "🍰"]) assert.equal(countText(text, false, true), bytes(text), text);
    assert.equal(fitPost(th, { title: "", text: england.repeat(31), tags: 0, photos: 0, ratio: 1 }).state, "count", "많은 쪽 셈(868)은 넘고 적은 쪽 셈(0)은 안 넘는다 — 맞다고 하지 않는다");
    for (let code = 0x80; code < 0x30000; code += 7) { const char = String.fromCodePoint(code); if (code >= 0xd800 && code <= 0xdfff) continue; if (/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}/u.test(char)) assert.equal(countText(char, false, true), bytes(char), `U+${code.toString(16)}`); } }
  assert.equal(fitPost(th, { title: "", text: "가".repeat(500), tags: 0, photos: 1, ratio: 0.8 }).state, "fit", "한글은 1씩");
  // 기호(그림 글자 아님)가 든 보통 글 — 스레드에서 넘는다고 잘못 말하지 않는다. 적은 쪽 셈도 넘을 때만 넘는다
  for (const text of ["아메리카노 ₩4,500 ～ 라떼 ₩5,000 " + "가".repeat(470), "→ 영업시간 ♡ " + "가".repeat(488)]) { const fit = fitPost(th, { title: "", text, tags: 0, photos: 0, ratio: 1 }); assert.equal(fit.state, "count"); assert.deepEqual(fit.issues, []); }
  assert.deepEqual(fitPost(th, { title: "", text: "♡" + "가".repeat(503), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "body.overMin", n: 3 }]);
  assert.deepEqual(fitPost(th, { title: "", text: "가".repeat(503), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "body.over", n: 3 }]);
  assert.equal(fitPost(th, { title: "", text: "♡".repeat(100) + "가".repeat(100), tags: 0, photos: 0, ratio: 1 }).state, "fit");
  for (const text of ["가나다 abc!?", "₩♡→🍰", "a.kr 가", "𝐒𝐀𝐋𝐄 가", "<가>+=|~^`$", "▶ 위치 ☎ 예약 ♥ ✔", "1️⃣ 🇰🇷 👍🏽 ♥︎", "e\u0301 \u{1D15E} \uFB2A"]) for (const w of [false, true]) for (const e of [false, true]) { const s = span(text, w, e); assert.ok(s.low <= s.high && s.low <= [...text.normalize("NFC")].length * 2 && (w || s.low <= [...text].length), `적은 쪽 셈은 많은 쪽 셈 · 글자 낱개 수를 넘지 않는다: ${text}`); }
  assert.equal(countLow("가".repeat(141), true), 282); assert.equal(countLow("가 a.kr", true), 0); assert.equal(countLow("𝐒𝐀𝐋𝐄", false), 4); assert.equal(countLow("<가>+=", false), 5, "아스키 기호는 어디서나 1"); assert.equal(countLow("가\r\n나", false), 3); assert.equal(countLow("\u1100\u1161\u11a8", false) >= 1 && span("\u1100\u1161\u11a8", false).low === 1, true, "풀어 쓴 한글은 합친 꼴로 하나");
  // 그림 글자 · 기호는 적은 쪽 셈에서 0 — 무엇이 그림 글자인지 가리지 않는다(▶ ☎ ♥ ✔ 는 글자 꼴일 수도 그림 꼴일 수도 있다)
  for (const text of ["▶☎♥✔©®™‼", "🍰☕️🎉", "\u200d\ufe0f\ufe0e\u20e3", "🇰🇷👍🏽", "₩～→♡★℃"]) assert.equal(countLow(text, false), 0, text);
  { const text = "▶ 위치 ☎ 예약 ♥ 딸기 ✔ 주차 " + "가".repeat(475), fit = fitPost(th, { title: "", text, tags: 0, photos: 0, ratio: 1 }); assert.equal(fit.state, "count", "기호가 든 495자 — 넘는다고 하지 않는다"); assert.deepEqual(fit.issues, []); }
  assert.deepEqual(fitPost(th, { title: "", text: "▶ ☎ ♥ " + "가".repeat(531), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "body.overMin", n: 34 }], "적은 쪽 셈(빈칸 3 + 531)으로 '적어도'");
  // 넘는지는 많은 쪽 셈, 모자란지는 적은 쪽 셈
  const np = findPlace("naver-place")!.post!;
  // 제목 · 최소 글자도 같은 법 — 한도가 두 셈 사이면 넘는다고도 모자라다고도 말하지 않는다
  { const fit = fitPost(np, { title: "가".repeat(38) + "😀😀", text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }); assert.equal(fit.state, "count"); assert.deepEqual(fit.issues, []); }
  assert.deepEqual(fitPost(np, { title: "가".repeat(41), text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "title.over", n: 1 }]);
  assert.deepEqual(fitPost(np, { title: "가".repeat(42) + "😀", text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "title.overMin", n: 2 }]);
  { const fit = fitPost(np, { title: "🎄🎂🍰🎁", text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }); assert.equal(fit.state, "count"); assert.deepEqual(fit.issues, []); }
  assert.deepEqual(fitPost(np, { title: "가나", text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "title.need", n: 3 }]);
  assert.deepEqual(fitPost(np, { title: "가♡", text: "가".repeat(20), tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "title.needMin", n: 3 }]);
  { const fit = fitPost(np, { title: "가게소식요", text: "<가게소식요>\n😀", tags: 0, photos: 0, ratio: 1 }); assert.equal(fit.state, "count"); assert.deepEqual(fit.issues, []); }
  assert.deepEqual(fitPost(np, { title: "가게소식요", text: "<가게소식요>\n가", tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "body.short", n: 1 }]);
  assert.deepEqual(fitPost(np, { title: "가게소식요", text: "<가게소식>\n♡", tags: 0, photos: 0, ratio: 1 }).issues, [{ code: "body.shortMin", n: 2 }]);
  assert.equal(xfit("가".repeat(141)), "fix", "주소가 없으면 넘는다고 말한다");
  { const long = ("a.".repeat(50000) + "#://").repeat(2), t0 = Date.now(); countText(long, true); countTags(long); fitPost(xs, { title: "", text: long, tags: 0, photos: 0, ratio: 1 }); assert.ok(Date.now() - t0 < 1500, "긴 글에도 멈추지 않는다"); }
  // 그림 글자 태그도 센다
  assert.equal(countTags("오늘 메뉴 #🍕 #🍔 #🍟 #🌭 #🥤 #🍦"), 6); assert.equal(fitPost(findPlace("instagram")!.post!, { title: "", text: "가", tags: countTags("#🍕 #🍔 #🍟 #🌭 #🥤 #🍦"), photos: 1, ratio: 1 }).state, "fix");
  assert.match(inbox, /\{error \? <p [^>]*data-inbox-failed=""[^>]*>\{say\("channel\.inbox\.failed"\)\}<\/p>\s*: items === null \?/, "못 읽었으면 그 말만 — '받은 말이 없어요'를 같이 보이지 않는다");
  assert.match(inbox, /say\(place\.ready\.inbox \? "channel\.inbox\.on" : "channel\.inbox\.soon"\)/, "'받는 중'은 ready 인 곳에만");
  assert.match(inbox, /useInquiries\(\)/, "응대 목록은 실제 문의 자료에서");
  // 응대 화면은 답을 보내지 않는다 — 보냈다 · 답했다는 말이 없다
  for (const locale of Object.keys(CATALOGS) as Array<keyof typeof CATALOGS>) for (const key of Object.keys(CATALOGS[locale]).filter((name) => name.startsWith("channel.inbox.") || name.startsWith("channel.place."))) {
    assert.doesNotMatch(t(locale, key as never), /보냈어요|답했어요|자동으로 답|대신 답/, key);
  }
  assert.doesNotMatch(pick + inbox, /fetch\(|sendInstagram|anthropic/i, "이 두 화면은 서버에 보내지 않고 AI 를 부르지 않는다");
}

// (5) 예전 글 · 표에 없는 곳
{
  assert.deepEqual(cleanPlaces(undefined), [...DEFAULT_POST_PLACES]); assert.deepEqual(cleanPlaces([]), [...DEFAULT_POST_PLACES]); assert.deepEqual(cleanPlaces(["nope", 3, null]), [...DEFAULT_POST_PLACES]);
  assert.deepEqual(cleanPlaces(["x", "instagram", "x", "site", "phone"]), ["instagram", "x"], "표의 차례 · 겹침 없음 · 글을 못 올리는 곳은 뺀다");
  const store = fake(), made = newPost(store, "new", Date.now(), "abc");
  assert.deepEqual(made.places, [...DEFAULT_POST_PLACES]);
  const old = JSON.parse(store.getItem(CHANNEL_KEY)!); delete old[0].places; store.setItem(CHANNEL_KEY, JSON.stringify(old));
  assert.deepEqual(readPosts(store)[0].places, ["instagram"], "곳 칸이 없는 예전 글은 인스타그램");
  assert.match(read("app/plan/my/channel/Places.tsx"), /return next\.length \? \{ \.\.\.before, places: cleanPlaces\(next\) \} : before;/, "한 곳은 늘 남는다");
}

// (6) 화면 글 · 화면은 표만 그린다
{
  const keys = [...Object.values(FIT_KEYS), ...Object.values(KIND_KEYS), "channel.tab.label", "channel.tab.post", "channel.tab.inbox", "channel.places.label", "channel.places.note", "channel.fit.ok", "channel.fit.okByHand", "channel.fit.text", "channel.fit.count", "channel.fit.unknown", "channel.place.here", "channel.place.byHand",
    "channel.inbox.filter", "channel.inbox.all", "channel.inbox.empty.title", "channel.inbox.empty.line", "channel.inbox.failed", "channel.inbox.todo", "channel.inbox.done", "channel.inbox.places", "channel.inbox.on", "channel.inbox.soon", "channel.inbox.note"] as const;
  for (const locale of Object.keys(CATALOGS) as Array<keyof typeof CATALOGS>) for (const key of keys) assert.ok(t(locale, key).trim().length > 0 && t(locale, key) !== key, `${locale} ${key}`);
  for (const key of ["channel.fit.body.over", "channel.fit.body.overMin", "channel.fit.body.short", "channel.fit.body.shortMin", "channel.fit.title.need", "channel.fit.title.needMin", "channel.fit.title.over", "channel.fit.title.overMin", "channel.fit.photos.over", "channel.fit.tags.over"] as const) for (const locale of Object.keys(CATALOGS) as Array<keyof typeof CATALOGS>) assert.match(t(locale, key), /\{n\}/, `${locale} ${key} 에 수가 들어간다`);
  for (const file of ["app/plan/my/channel/Places.tsx", "app/plan/my/channel/Inbox.tsx"]) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const place of PLACES) assert.ok(!text.includes(place.name), `${file}: 곳 이름(${place.name})을 화면에 적지 않는다 — 표에서 읽는다`);
    assert.doesNotMatch(text, /2200|1000|280|1500/, `${file}: 규격 숫자를 화면에 적지 않는다`);
  }
  assert.match(read("scripts/reliability-tests.mts"), /suites\.push\("rule-channel-places"\)/, "PR마다 도는 시험에 들어 있다");
}

// (7) 번호로 받는 응대
{
  assert.equal(replyKind("booking").auto, "owner", "예약 확정은 늘 사장님이 누른다"); assert.equal(replyKind("booking").answer, "buttons");
  for (const kind of REPLY_KINDS) if (kind.public) assert.notEqual(kind.auto, "facts", `${kind.id}: 모두가 보는 답은 스스로 올리지 않는다(초안까지)`);
  for (const raw of [undefined, null, {}, { aiNotice: 0 }, { aiNotice: -3, keepDays: 99999, recordNotice: -1 }, { route: "x", when: "y", lineType: "z" }, "글"]) {
    const setup = cleanLineSetup(raw);
    assert.ok(setup.aiNotice >= 1, "AI 라고 밝히지 않는 설정은 없다");
    assert.ok(setup.keepDays >= 1 && setup.keepDays <= LINE_KEEP_DAYS_MAX, "보관 날수에 끝이 있다"); assert.ok(setup.recordNotice >= 0);
  }
  assert.equal(canForward(DEFAULT_LINE_SETUP), true); assert.equal(DEFAULT_LINE_SETUP.when, "noanswer", "가게가 받을 수 있으면 가게가 먼저");
  assert.equal(canForward(cleanLineSetup({ route: "forward", lineType: "mobile" })), false, "휴대폰 번호 착신전환은 안 된다");
  assert.equal(canForward(cleanLineSetup({ route: "new", lineType: "mobile" })), true);
  for (const id of ["unknown-fact", "confirm-booking", "ad-in-reply", "hide-ai", "silent-record"]) assert.ok(AUTO_REPLY_NEVER.some((item) => item.id === id), id);
  assert.equal(new Set(AUTO_REPLY_NEVER.map((item) => item.id)).size, AUTO_REPLY_NEVER.length);
  for (const id of ["sms", "phone"]) { const place = findPlace(id)!; assert.equal(place.path, "line"); assert.equal(place.ready.inbox, false, `${id}: 회선 전에는 받는다고 말하지 않는다`); }
}
// (8) 한눈에 보이게 줄여도 감추는 것은 없다
{
  const shapes: PostShape[] = [
    { title: "", text: "", tags: 0, photos: 0, ratio: 1 },
    { title: "딸기 케이크 예약 받아요", text: "이번 주 금요일까지만 구워요. #성수동카페 #딸기케이크", tags: 2, photos: 1, ratio: 0.8 },
    { title: "가게소식", text: "가".repeat(3000), tags: 7, photos: 12, ratio: 3 },
    { title: "🎄🎂", text: "▶ 위치 ☎ 예약 ♥ " + "가".repeat(495) + " a.kr", tags: 0, photos: 1, ratio: 1 },
    { title: "새 메뉴", text: "가".repeat(270), tags: 1, photos: 0, ratio: 1 },
  ];
  for (const shape of shapes) {
    const all = POST_PLACES.map((place) => ({ place, fit: fitPost(place.post, shape) }));
    for (let mask = 1; mask < 1 << all.length; mask++) {
      const rows = all.filter((_, order) => (mask >> order) & 1), sum = sumFits(rows), keys = sumKeys(sum);
      assert.deepEqual(sum.fix.map((row) => row.place.id), rows.filter((row) => row.fit.state === "fix").map((row) => row.place.id), "고칠 것이 있는 곳은 요약에서 하나도 빠지지 않는다");
      assert.equal(sum.fix.length + sum.ok + sum.look, rows.length, "세 수의 합은 고른 곳 수");
      assert.equal(sum.look, rows.filter((row) => row.fit.state === "text" || row.fit.state === "count" || row.fit.state === "unknown").length);
      const names = keys.map((item) => item.key);
      assert.equal(names.includes("channel.fit.ok"), rows.every((row) => row.place.ready.post && row.fit.state === "fit"), "'그대로 맞아요'는 고른 곳이 모두 우리가 올리는 곳이고 모두 맞을 때만");
      assert.equal(names.includes("channel.sum.look"), sum.look > 0, "다 확인하지 못한 곳이 있으면 그 말이 꼭 있다");
      assert.equal(names.includes("channel.sum.ok"), sum.ok > 0 && !names.includes("channel.fit.ok"));
      for (const item of keys) if (item.key === "channel.sum.ok") assert.equal(item.n, sum.ok); else if (item.key === "channel.sum.look") assert.equal(item.n, sum.look);
    }
  }
  // 화면: 곳 칩을 다 늘어놓지 않는다 — 고른 곳만 한 줄, 고르기는 아래 시트에서. 시트 안의 곳마다 한 줄은 예전 그대로(fitLine)
  const pick = read("app/plan/my/channel/Places.tsx"), inbox = read("app/plan/my/channel/Inbox.tsx"), fold = read("app/plan/my/channel/Fold.tsx"), css = read("app/plan/my/channel/channel.module.css");
  assert.match(pick, /<TalkSheet name="channel-places"/, "곳 고르기는 아래 시트");
  assert.match(pick, /sumKeys\(sum\)/, "요약 글은 표 한 곳(sumKeys)에서");
  assert.match(pick, /sum\.fix\.map\(/, "고칠 곳은 곳마다 한 줄");
  assert.doesNotMatch(pick.split("<TalkSheet")[0], /POST_PLACES\.map\(\(place\) => <button/, "시트 밖에 곳 칩 열두 개를 늘어놓지 않는다");
  assert.match(pick, /role="checkbox" aria-checked=\{on\}/, "시트의 줄은 누르면 바로 고른다(저장 단계 없음)");
  // 응대: 준비 중인 곳은 접어 둔다 — 수는 표에서 세고, 펼치면 곳마다 그대로
  assert.deepEqual(inboxSum("all"), { on: PLACES.filter((place) => place.inbox.length && place.ready.inbox).length, soon: PLACES.filter((place) => place.inbox.length && !place.ready.inbox).length });
  assert.equal(inboxSum("all").on, 1, "지금 받는 곳은 홈페이지 하나");
  for (const kind of REPLY_KINDS) { const sum = inboxSum(kind.id); assert.equal(sum.on + sum.soon, PLACES.filter((place) => place.inbox.some((item) => item.kind === kind.id)).length, kind.id); }
  assert.match(inbox, /<Fold name="inbox-places"[^>]*line=\{say\("channel\.inbox\.places\.sum", inboxSum\(kind\)\)\}[^>]*open=\{open\}/, "받는 곳은 접힌 한 줄 — 수는 inboxSum");
  assert.match(inbox, /useState\(false\)/, "처음에는 접혀 있다");
  assert.match(fold, /aria-expanded=\{open\}/); assert.match(fold, /\{open \? children : null\}/, "접힌 동안은 그리지 않는다");
  assert.match(inbox, /say\(todo \? "channel\.inbox\.count" : "channel\.inbox\.count\.none", \{ n: todo \}\)/, "맨 위 한 줄은 답할 문의 수");
  assert.match(inbox, /const todo = shown\.filter\(\(row\) => row\.open\)\.length;/, "그 수는 지금 보이는 줄 가운데 답할 차례인 것");
  // 거르는 칩 · 고른 곳 줄은 한 줄(옆으로 넘긴다) — 접혀 여러 줄이 되지 않는다
  assert.match(css, /\.chipsLine \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/); assert.match(inbox, /className=\{`\$\{styles\.chips\} \$\{styles\.chipsLine\}`\}/);
  assert.match(css, /\.pickedLine \{[^}]*overflow-x: auto;/);
  // 주 단추는 화면에 하나 — 글 화면은 [지금 올리기], 올리기가 없을 때만 [사진 저장]. 사진 화면은 [다음](사진이 없으면 [사진 고르기])
  const screen = read("app/plan/my/channel/Channel.tsx"), send = read("app/plan/my/channel/Instagram.tsx"), edit = read("app/plan/my/channel/PhotoEdit.tsx");
  assert.match(screen, /variant=\{canSend \? "secondary" : "primary"\}[^\n]*data-channel-save=""/, "올리기 단추가 있으면 사진 저장은 주 단추가 아니다");
  assert.match(screen, /const canSend = igCanSendHere\(ig\)/);
  assert.equal((send.match(/variant="primary"/g) ?? []).length, 1, "인스타그램 칸의 주 단추는 [지금 올리기] 하나");
  assert.match(send, /variant="primary"[^\n]*data-ig-now=""/);
  assert.match(send, /<Fold name="later"/, "예약은 접힌 줄 안 — 날짜 칸과 [이 날에 예약]");
  assert.doesNotMatch(edit, /variant="primary"[^\n]*>\{say\("channel\.auto"\)\}/, "알아서 맞추기는 주 단추가 아니다");
  assert.match(edit, /\{post\.photos\.length \? <>/, "사진이 없으면 고치는 칸들을 그리지 않는다 — 사진 고르기 하나만");
  assert.match(edit, /variant="primary"[^\n]*data-channel-pick=""/);
  // 새 글 · 글 목록이 인스타그램 연결 칸보다 먼저(로그인은 올릴 때 묻는다)
  // 지금 연결할 수 없으면 목록 화면에 연결 칸이 없다 — [연결하기] · 권하는 말은 ready 일 때만, ready 는 앱 · 서비스 연결 화면과 같은 답(listConnections)에서
  assert.match(send, /const offer = !ig\.account && ig\.ready;\s*if \(!ig\.account && !offer && !ig\.posts\.length && !said\) return null;/); assert.match(send, /: offer \? <div className=\{styles\.igHead\}>/); assert.match(send, /\{offer \? <p className=\{styles\.note\}>/);
  assert.match(read("lib/instagram/browser-server.ts"), /if \(preview === "ready" \|\| preview === "connected"\) return[^;]*;\s*const listed = await listConnections\([\s\S]*?canConnect: listed\.body\.canConnect \}/);
  assert.ok(screen.indexOf("data-channel-new") < screen.indexOf("<InstagramBox") && screen.indexOf("data-channel-rows") < screen.indexOf("<InstagramBox"), "목록 화면: 글 · 새 글 만들기 → 인스타그램 칸");
  const fresh = ["channel.places.change", "channel.places.sheet", "channel.places.done", "channel.sum.ok", "channel.sum.look", "channel.hand.line", "channel.caption.show", "channel.ig.later.open", "channel.inbox.count", "channel.inbox.count.none", "channel.inbox.places.sum", "channel.photo.pick"] as const;
  for (const locale of Object.keys(CATALOGS) as Array<keyof typeof CATALOGS>) {
    for (const key of fresh) assert.ok(t(locale, key).trim().length > 0 && t(locale, key) !== key, `${locale} ${key}`);
    for (const key of ["channel.places.done", "channel.sum.ok", "channel.sum.look", "channel.hand.line", "channel.inbox.count"] as const) assert.ok(t(locale, key).includes("{n}") && t(locale, key, { n: 3 }).includes("3"), `${locale} ${key}: 수가 글에 들어간다`);
    assert.ok(t(locale, "channel.inbox.places.sum", { on: 1, soon: 20 }).includes("1") && t(locale, "channel.inbox.places.sum", { on: 1, soon: 20 }).includes("20"), `${locale} channel.inbox.places.sum`);
    // 요약 글도 하지 않는 일을 했다고 말하지 않는다 · '맞아요'라고 잘라 말하지 않는다
    for (const key of ["channel.sum.ok", "channel.sum.look", "channel.hand.line"] as const) assert.doesNotMatch(t(locale, key), /올렸어요|보냈어요|그대로 맞아요|Fits as is|そのまま合っています|符合规格|Vừa đúng quy định/, `${locale} ${key}`);
  }
}

console.log("rule-channel-places: ok");
