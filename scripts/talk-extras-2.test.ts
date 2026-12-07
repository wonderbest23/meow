import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attachmentBlocks, filesLine, frameName, frameOf, parseTalkAttachments, TALK_ATTACH, TALK_VIDEO, TALK_VIDEO_REFUSED } from "../lib/talk/attach";
import type { TalkMessage } from "../lib/talk/protocol";
import { cleanReactions, isReactionEmoji, react, TALK_EMOJI_GROUPS, TALK_MORE_EMOJIS, TALK_REACTIONS, unreact } from "../lib/talk/reactions";
import { cleanTalkMessages } from "../lib/talk/storage";
import { TALK_TOOLS } from "../lib/talk/tools";
import { pickedMeta, tilesOf, type PickedAttachment } from "../app/plan/talk/talk-attach";
import { mv, px } from "../lib/measured/index.mjs";
import { ko } from "../lib/i18n/messages/ko";

/*
 * 자율 채팅 둘째 묶음 — 사장님 규칙(2026-12-05 01:10): '실측 대기'로 비우지 않고 실측 → 앱 코드 → 가까운 실측 부품 대입으로 전부 구현.
 *   a) 보내기 전 첨부 줄   고르면 입력창이 자라 한 상자 맨 위에 썸네일(실측 12-21 — 지우기 · 읽는 중 취소) · 첨부 상자 앞 세 줄이 켜진다(운영자 · 스위치 뒤는 그대로)
 *   b) 말풍선 안 첨부      사진 · 동영상 185 × 150(실측 12-11) · 파일은 링크 카드 모양(대입) · 그림 보기 화면(실측 12-11-b) · 작은 그림은 이 기기에만
 *   c) 동영상              구현(다른 길): 기기에서 장면 6장을 시간 순서로 뽑아 사진으로 · AI 에게 '이 동영상에서 뽑은 장면' 줄 · 기록에는 동영상 한 줄
 *   d) 반응                단 뒤 알약 · 다시 고르면 떼기 · 이모지 시트(분류 10 · 7칸) · AI 는 반응하지 않음(실측 12-23)
 *   e) 글 선택             '선택' → 들린 말풍선 글 고르기 + [복사 · 전체 선택](대입 — 실측 12-23 은 메뉴만 닫힘, 23 문서 C-4 지목 부품)
 *   f) 남은 말 없음        이 묶음의 화면 · 부품 파일에 '실측 대기'가 없다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 12).join("\n") : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("app/plan/talk/talk-extras.module.css");
const block = (selector: string) => { const hit = css.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`)); assert.ok(hit, `${selector} 규칙`); return hit![2]; };
/** 표 값 → 정규식 조각(색은 CSS 에 적은 소문자 꼴) */
const q = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hex = (id: string) => q(String(mv(id)).toLowerCase());
const P = (id: string) => q(px(id));
const N = (id: string) => Number(mv(id));
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function main() {
  await rule("a) 첨부 상자 앞 세 줄이 켜지고(운영자 · 스위치 뒤) 고른 것은 입력창 위 첨부 줄 — 지우기 · 읽는 중 취소(앱 문구 그대로)", () => {
    const menu = read("app/plan/talk/TalkAttachMenu.tsx"), tray = read("app/plan/talk/TalkAttachTray.tsx"), talk = read("app/plan/talk/Talk.tsx");
    assert.match(menu, /export const ATTACH_READY = true;/); assert.match(menu, /const open = ATTACH_READY && pickable;/);
    assert.match(tray, /aria-label=\{tr\("talk\.attach\.remove"\)\}/); assert.match(tray, /aria-label=\{tr\("talk\.attach\.cancel"\)\}/);
    assert.equal(ko["talk.attach.remove"], "첨부 삭제"); assert.equal(ko["talk.attach.cancel"], "업로드 중, 탭해서 취소");
    assert.match(talk, /data-tray=\{tray\.length \|\| reading \? "" : undefined\}[^\n]*>\n\s*<TalkAttachTray items=\{tray\} reading=\{reading\}/, "입력창 상자 안 맨 위(실측 12-21)");
    assert.match(read("app/plan/talk/talk.module.css"), /\.composer\[data-tray\] \{ grid-template-areas: "tray tray tray tray" "plus text mic send"; \}/);
    const trayHeight = N("doc10/12-21/inputBox.height") - N("doc10/12-21/thumb.size"), trayBottom = trayHeight - N("doc10/12-21/thumb.size") - N("doc10/12-21/thumb.left");
    assert.match(block(".tray"), new RegExp(`grid-area: tray;[^}]*gap: ${P("app23/attach/tray.gap")}; height: ${trayHeight}px; padding: ${P("doc10/12-21/thumb.left")} ${P("doc10/12-21/thumb.left")} ${trayBottom}px;`), "실측: 상자 − 썸네일 = 첨부 줄 높이 · 왼 = 썸네일 왼쪽");
    assert.match(block(".tile"), new RegExp(`width: ${P("doc10/12-21/thumb.size")}; height: ${P("doc10/12-21/thumb.size")}; border-radius: ${P("doc10/12-21/thumb.radius")};`), "실측: 썸네일 · 반지름");
    assert.match(block(".tileRemove"), new RegExp(`width: ${P("doc10/12-21/removeBadge.size")}; height: ${P("doc10/12-21/removeBadge.size")};[^}]*background: ${hex("doc10/12-21/removeBadge.background")};`), "실측: × 원");
    assert.match(block(".tileRemove::after"), new RegExp(`inset: -${Math.floor((N("doc10/12-21/removeBadge.hit") - N("doc10/12-21/removeBadge.size")) / 2)}px;`), "실측: 누름 자리(원 + 둘레 − 겹침)");
    assert.match(block(".tileRemove svg"), new RegExp(`width: ${P("app23/attach/removeBadge.icon")}; height: ${P("app23/attach/removeBadge.icon")};`));
    assert.match(block(".tileTime"), new RegExp(`font-size: ${P("app23/attach/durationBadge.fontSize")}; font-weight: 500; font-variant-numeric: tabular-nums;`));
  });

  await rule("b) 말풍선 안 사진 한 장 185 × 150 · r20 · 반투명 검정 선(실측 12-22) · 여러 장 더미 203 × 220 · 파일 r20 12/9/12/11 · 아이콘 36 · 글 164(앱 코드) · 그림 보기 썸네일 42 × 49(실측 12-11-b)", () => {
    assert.match(block(".shot"), new RegExp(`width: ${P("doc10/12-22/photoBlock.width")}; height: ${P("doc10/12-22/photoBlock.height")};[^}]*border: ${P("doc10/12-22/photoBlock.borderWidth")} solid rgb\\(0 0 0 \\/ \\.1\\); border-radius: ${P("doc10/12-22/photoBlock.radius")};`), "실측 12-22");
    assert.match(block(".stack"), new RegExp(`width: ${P("app23/attach/stack.width")}; height: ${P("app23/attach/stack.height")};`));
    assert.match(block(".file"), new RegExp(`gap: ${P("app23/attach/file.gap")}; padding: ${P("app23/attach/file.padTop")} ${P("app23/attach/file.padX")} ${P("app23/attach/file.padBottom")}; border-radius: ${P("app23/attach/file.radius")}; background: ${hex("app23/attach/file.background")};`));
    assert.match(block(".file svg"), new RegExp(`width: ${P("app23/attach/file.icon")}; height: ${P("app23/attach/file.icon")};`));
    assert.match(block(".file span"), new RegExp(`gap: ${P("app23/attach/file.lineGap")}; width: ${P("app23/attach/file.textWidth")};`));
    assert.match(block(".file small"), new RegExp(`font-size: ${P("app23/attach/file.descFontSize")};`));
    assert.match(read("app/plan/talk/talk.module.css"), new RegExp(`\\.linkRow \\{[^}]*padding: 0 ${P("doc10/12-24/textRight.gap")} 0 \\d+px;`), "실측 12-24: 링크 카드 글 오른쪽 여백");
    assert.match(block(".viewerStrip button"), new RegExp(`width: ${P("doc10/12-11/thumbStrip.thumbWidth")}; height: ${P("doc10/12-11/thumbStrip.thumbHeight")};`));
    assert.match(block(".viewer"), new RegExp(`background: ${hex("doc10/12-11/screen.background")};`));
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /<TalkFiles messageId=\{message\.id\} files=\{message\.files\}/);
    assert.match(talk, /saveThumbs\(message\.id, tilesOf\(files\)\.map/, "작은 그림은 이 기기(IndexedDB)에");
    assert.match(read("app/plan/talk/TalkFiles.tsx"), /tr\("talk\.media\.photoMissing"\)/, "다른 기기 — 앱 문구"); assert.equal(ko["talk.media.photoMissing"], "사진을 볼 수 없어요");
  });

  await rule("c) 동영상 — 장면 이름 · AI 에게 앞 줄 · 기록에는 동영상 한 줄(길이) · 대기 줄 한 칸 · 앱 문구 거절", async () => {
    const name = frameName("가게 소개.mp4", 1, 6, 65);
    assert.equal(name, "가게 소개.mp4 · 장면 1 (6장 중) · 1:05");
    assert.deepEqual(frameOf(name), { video: "가게 소개.mp4", index: 1, total: 6, at: "1:05" });
    assert.equal(frameOf("그냥 사진.jpg"), null);
    assert.ok(TALK_VIDEO.frames <= TALK_ATTACH.count);
    const parsed = parseTalkAttachments([1, 2].map((n) => ({ name: frameName("v.mp4", n, 2, n * 3), mediaType: "image/jpeg", data: PNG })));
    assert.ok(parsed.ok);
    const blocks = await attachmentBlocks(parsed.items);
    assert.deepEqual(blocks.map((item) => item.type), ["text", "image", "image"]);
    assert.match(String(blocks[0].text), /^\[첨부 동영상: v\.mp4\] 아래 사진 2장은 이 동영상에서 시간 순서로 뽑은 장면/);
    const group = { id: "g", name: "v.mp4", seconds: 6.4, size: 900_000 };
    const items: PickedAttachment[] = [{ id: "1", kind: "image", name: frameName("v.mp4", 1, 2, 1), mediaType: "image/jpeg", data: PNG, size: 10, group, thumb: "data:image/jpeg;base64,AA" }, { id: "2", kind: "image", name: frameName("v.mp4", 2, 2, 4), mediaType: "image/jpeg", data: PNG, size: 10, group }, { id: "3", kind: "file", name: "a.pdf", mediaType: "application/pdf", data: PNG, size: 20 }];
    assert.deepEqual(tilesOf(items).map((tile) => [tile.kind, tile.ids.length]), [["video", 2], ["file", 1]]);
    const meta = pickedMeta(items);
    assert.deepEqual(meta, [{ kind: "video", name: "v.mp4", size: 900_000, seconds: 6 }, { kind: "file", name: "a.pdf", size: 20 }]);
    assert.equal(filesLine(meta), "(첨부: 동영상 1개, a.pdf)");
    assert.deepEqual(cleanTalkMessages([{ id: "m", role: "user", text: "", at: 1, files: meta }])[0].files, meta, "기록에 동영상 길이까지");
    assert.equal(TALK_VIDEO_REFUSED.long, "이 동영상은 너무 길어서 보낼 수 없어요"); assert.equal(TALK_VIDEO_REFUSED.unreadable, "동영상을 불러오지 못했어요");
    assert.match(read("app/plan/talk/TalkAttachMenu.tsx"), /TALK_VIDEO_ACCEPT/);
  });

  await rule("d) 반응 — 손님 · AI 한 알약 · 내 반응 떼기 · 이모지 판(반응 줄 7개 + 판) · 더보기가 판을 연다", () => {
    const base: TalkMessage = { id: "m", role: "user", text: "드디어 등록했어요", at: 1 };
    const both = react(react(base, 0, "👍", 2), 0, "🎉", 3, "assistant");
    assert.deepEqual(both.reactions?.map((item) => item.actor), ["user", "assistant"]);
    assert.deepEqual(unreact(both, 0).reactions?.map((item) => item.actor), ["assistant"], "떼면 내 것만");
    assert.equal(cleanReactions(both.reactions).length, 2, "AI 반응도 기록에");
    assert.equal(TALK_EMOJI_GROUPS.length + 1, N("doc10/12-23/categoryIcon.count"), "분류 수 = 최근 사용 + 나머지(실측 12-23)");
    assert.ok(TALK_MORE_EMOJIS.every(isReactionEmoji) && new Set(TALK_MORE_EMOJIS).size === TALK_MORE_EMOJIS.length && TALK_REACTIONS.length === (mv("doc10/12-23/reactionRow.emojis") as string[]).length);
    const press = read("app/plan/talk/TalkPress.tsx"), talk = read("app/plan/talk/Talk.tsx");
    assert.match(press, /aria-label="이모지 더 보기" onClick=\{\(\) => \{ onClose\(\); onMore\(target\); \}\}/);
    assert.ok(!/aria-disabled="true" data-talk-react-more/.test(press));
    assert.match(talk, /<EmojiSheet /); assert.match(talk, /<ReactionBadge reactions=\{message\.reactions\}/);
    assert.ok(!/event\.type === "reaction"/.test(talk) && !TALK_TOOLS.some((tool) => tool.name === "react_to_message"), "AI 는 반응하지 않는다(실측 12-23)");
    assert.match(talk, /item\.emoji === emoji\) \? unreact\(message, part\) : react\(message, part, emoji, Date\.now\(\)\)/, "같은 이모지를 다시 고르면 뗀다");
    assert.match(press, /aria-pressed=\{emoji === current\}/); assert.match(read("app/plan/talk/talk.module.css"), new RegExp(`\\.react button\\[aria-pressed="true"\\] \\{ border-radius: 50%; background: ${hex("doc10/12-23/reactionChip.selectedCircle")}; \\}`), "실측: 단 반응 동그라미");
    assert.match(block(".sheet"), new RegExp(`height: 50dvh;[^}]*border-radius: ${P("doc10/12-23/emojiSheet.radius")} ${P("doc10/12-23/emojiSheet.radius")} 0 0; background: ${hex("doc10/12-23/emojiSheet.background")};`), "실측: 이모지 시트");
    assert.match(block(".sheetHandle"), new RegExp(`background: ${hex("doc10/12-23/emojiSheet.handle")};`)); assert.match(block(".emojiTabs button"), new RegExp(`width: ${P("doc10/12-23/categoryIcon.size")}; height: ${P("doc10/12-23/categoryIcon.size")};`));
    assert.match(block(".emojiGrid"), new RegExp(`repeat\\(${N("doc10/12-23/emojiCell.columns")}, minmax\\(0, 1fr\\)\\)`)); assert.match(block(".emojiGrid button"), new RegExp(`height: ${P("doc10/12-23/emojiCell.size")};`));
    assert.match(block(".badge"), new RegExp(`bottom: -${P("app23/reactions/reactionChip.offsetY")};[^}]*min-width: ${P("doc10/12-23/reactionChip.width")}; height: ${P("doc10/12-23/reactionChip.height")};[^}]*border: ${P("doc10/12-23/reactionChip.ringWidth")} solid ${hex("app23/reactions/reactionChip.ring")};[^}]*background: ${hex("doc10/12-23/reactionChip.background")};`), "실측 12-23: 알약 · 흰 고리 · 바탕 / 앱 코드 y 걸침");
    assert.match(block('.badge[data-side="ai"]'), new RegExp(`left: ${P("app23/reactions/reactionChip.offsetX")};`)); assert.match(block('.badge[data-side="me"]'), new RegExp(`right: ${P("app23/reactions/reactionChip.meRight")};`));
  });

  await rule("e) '선택' — 23 문서 C-4 지목대로: 들린 말풍선(1.04 · 어둡게) 그대로 글 고르기 + 같은 메뉴 판 [복사 · 전체 선택], 처음엔 글 전체", () => {
    const press = read("app/plan/talk/TalkPress.tsx"), sheet = read("app/plan/talk/TalkReactions.tsx");
    assert.match(press, /onClick=\{\(\) => \{ onClose\(\); onSelect\(target\); \}\} data-talk-menu-item="select"/);
    assert.match(sheet, /className=\{`\$\{user \? press\.me : press\.ai\} \$\{press\.lifted\} \$\{styles\.selectable\}`\}/);
    assert.match(sheet, /className=\{press\.menu\} role="menu"/);
    assert.match(sheet, /range\.selectNodeContents\(node\); selection\?\.removeAllRanges\(\); selection\?\.addRange\(range\);/);
    assert.match(block(".selectable"), /pointer-events: auto !important; -webkit-user-select: text; user-select: text;/);
  });

  await rule("f) 이 묶음의 화면 · 부품 파일에 '실측 대기'가 없다(구현(실측 · 앱 코드 · 대입 · 다른 길)로만)", () => {
    for (const path of ["app/plan/talk/TalkAttachMenu.tsx", "app/plan/talk/TalkAttachTray.tsx", "app/plan/talk/TalkFiles.tsx", "app/plan/talk/TalkReactions.tsx", "app/plan/talk/TalkPress.tsx", "app/plan/talk/TalkLinkPreview.tsx", "app/plan/talk/talk-attach.ts", "app/plan/talk/talk-extras.module.css", "lib/talk/attach.ts", "lib/talk/reactions.ts"]) {
      assert.ok(!/실측 대기|실측 없는 값/.test(read(path)), path);
    }
  });
}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ntalk-extras-2: all rules passed");
});
