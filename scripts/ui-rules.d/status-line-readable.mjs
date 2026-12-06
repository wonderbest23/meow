/*
 * 일이 도는 동안 진행 글은 항상 읽을 수 있다(2026-12-06 운영: 머리줄 가운데에 바탕 없는 옅은 글로 떠서, 밑으로 지나가는 말풍선 글과 겹쳐 읽을 수 없었다).
 * 바꾼 까닭(2026-12-06 사장님 결정 "우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼"): 진행 글은 머리줄이 아니라 대화 안 '생각하는 중' 덩어리에 있다.
 *   그래서 이 규칙은 두 곳을 본다 —
 *   머리줄  ① 진행 글이 없다 ② 일하는 중의 이름 알약은 안 비치는 바탕 · 눌림(링크 · 단추) · 맨 위(덮이지 않음) · 이름이 잘리지 않음 · ☰ 원과 겹치지 않고 화면 안
 *   덩어리  ③ 머리 글(단추)이 잘리지 않고 손가락 자리(우리 것 표 --think-head-hit) 이상 ④ 단계 줄이 옆으로 넘치지 않음 ⑤ 대화 칸 밖으로 나가지 않음
 *           ⑥ 대화 가운데로 밀었을 때 머리 글 위를 다른 것이 덮지 않음 — 다섯 상태(끝 · 멈춤 · 끝내지 못함 · 확인 기다림 · 도는 중) 모두
 *   대화를 맨 위 · 가운데 · 맨 아래로 밀어 놓고 머리줄을 세 번 본다(말풍선 · 카드 · 덩어리가 그 밑을 지나가는 모든 자리).
 * 장면: /dev/talk-cards?status=1&thinking=1(합성 미리보기 전용 — 진짜 대화 화면과 같은 틀 · 같은 덩어리 부품, 카드가 길게 쌓인 대화).
 * 머리줄 단추 모양 검사(scripts/ui-rules-head-look.mjs)에서 빼는 것은 없다 — 이 알약은 그 검사를 그대로 통과하고, 눌리지 않는 가짜 알약을 심으면 걸리는지도 여기서 확인한다.
 */
import { readFileSync } from "node:fs";
import { HEAD_LOOK } from "../ui-rules-head-look.mjs";

const OURS = JSON.parse(readFileSync(new URL("../../lib/look/ours.json", import.meta.url), "utf8"));
const HIT = Number.parseFloat(OURS.thinking.vars["--think-head-hit"]);

/** 화면 안에서 돈다 — 머리줄(진행 글 없음 · 이름 알약 읽힘) 위반 글 목록 */
export const HEAD_READABLE = () => {
  const out = [];
  if (document.querySelector("[data-talk-head] [data-talk-activity]")) out.push("머리줄에 진행 글이 있어요(대화 안 덩어리에만)");
  const pill = document.querySelector("[data-talk-head] [data-talk-work-pill]");
  if (!pill) return [...out, "일하는 중인데 머리줄에 이름 알약이 없어요"];
  const s = getComputedStyle(pill), parts = (s.backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
  const alpha = s.backgroundColor === "transparent" ? 0 : parts.length >= 4 ? parts[3] : 1;
  if (alpha < 0.95 || Number(s.opacity) < 0.95) out.push("이름 알약에 바탕이 없어요 — 밑으로 지나가는 말풍선 글이 비쳐 겹쳐요");
  if (!pill.closest("a[href], button")) out.push("이름 알약이 눌리지 않아요(링크 · 단추가 아니에요)");
  const box = pill.getBoundingClientRect(), name = pill.querySelector("b");
  if (box.width < 8 || box.height < 12) out.push(`이름 알약이 보이지 않아요(${Math.round(box.width)}×${Math.round(box.height)})`);
  const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  if (!top || !pill.contains(top)) out.push(`이름 알약 위를 다른 것이 덮어요(<${top?.tagName.toLowerCase() ?? "없음"}>)`);
  if (name && name.scrollWidth > name.clientWidth + 1) out.push(`이름 알약 글이 잘려요(${name.scrollWidth} > ${name.clientWidth})`);
  const frame = (pill.closest("[data-talk-frame]") ?? document.documentElement).getBoundingClientRect();
  if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5 || box.top < frame.top - 0.5) out.push("이름 알약이 화면 밖으로 나가요");
  for (const other of document.querySelectorAll("[data-talk-head] button, [data-talk-head] a[href]")) {
    if (other.contains(pill) || pill.contains(other)) continue;
    const b = other.getBoundingClientRect();
    if (b.width > 0 && b.right > box.left + 0.5 && b.left < box.right - 0.5 && b.bottom > box.top + 0.5 && b.top < box.bottom - 0.5) out.push("이름 알약이 머리줄 단추와 겹쳐요");
  }
  return out;
};

/** 화면 안에서 돈다 — 덩어리 하나(가운데로 밀어 놓은 뒤) 위반 글 목록. hit: 머리 글 단추 최소 높이 */
export const BLOCK_READABLE = (selector, hit) => {
  const block = document.querySelector(selector);
  if (!block) return ["덩어리가 없어요"];
  const out = [], head = block.querySelector("[data-thinking-head]"), thread = block.closest("[data-talk-thread]");
  if (!head) return ["머리 글(펼침 단추)이 없어요"];
  const hb = head.getBoundingClientRect(), text = head.querySelector("span");
  if (hb.height < hit - 0.5) out.push(`머리 글 단추가 손가락 자리보다 작아요(${Math.round(hb.height)} < ${hit})`);
  if (text && text.scrollWidth > text.clientWidth + 1) out.push(`머리 글이 잘려요(${text.scrollWidth} > ${text.clientWidth})`);
  const covered = document.elementFromPoint(hb.left + Math.min(hb.width / 2, 20), hb.top + hb.height / 2);
  if (!covered || !head.contains(covered)) out.push(`머리 글 위를 다른 것이 덮어요(<${covered?.tagName.toLowerCase() ?? "없음"}>)`);
  const area = (thread ?? document.documentElement).getBoundingClientRect(), bb = block.getBoundingClientRect();
  if (bb.left < area.left - 0.5 || bb.right > area.right + 0.5) out.push(`덩어리가 대화 칸 밖으로 나가요(${Math.round(bb.left)}~${Math.round(bb.right)})`);
  for (const line of block.querySelectorAll("[data-thinking-line]")) {
    if (line.scrollWidth > line.clientWidth + 1) out.push(`단계 줄이 옆으로 넘쳐요(${(line.textContent ?? "").slice(0, 20)})`);
    const lb = line.getBoundingClientRect();
    if (lb.right > area.right + 0.5) out.push(`단계 줄이 대화 칸 밖으로 나가요(${(line.textContent ?? "").slice(0, 20)})`);
  }
  return out;
};

export default async function statusLineReadable({ page, BASE, width, violations, sleep }) {
  // 진짜 브라우저 창에서만(폴더 시험의 가짜 창은 goto · $ · evaluate 뿐)
  if (typeof page.waitForSelector !== "function") return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards?status=1&thinking=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-head] [data-talk-work-pill]", { timeout: 20000 }).catch(() => {});
  await page.waitForSelector("[data-thinking-fixture] [data-talk-thinking]", { timeout: 20000 }).catch(() => {});
  const scrollable = await page.evaluate(`(() => { const t = document.querySelector("[data-talk-thread]"); return t ? t.scrollHeight - t.clientHeight : -1; })()`).catch(() => -1);
  if (!(scrollable > 200)) { violations.push(`${width}px · 진행 글 · 검사 못 함: 대화가 머리줄 밑으로 지나갈 만큼 길지 않아요(${scrollable})`); return; }
  for (const [label, at] of [["맨 위", 0], ["가운데", 0.5], ["맨 아래", 1]]) {
    await page.evaluate(`(() => { const t = document.querySelector("[data-talk-thread]"); t.scrollTop = (t.scrollHeight - t.clientHeight) * ${at}; })()`).catch(() => {});
    await sleep(200);
    const found = await page.evaluate(HEAD_READABLE).catch((error) => [`검사 실패 ${String(error).slice(0, 100)}`]);
    for (const text of found ?? []) violations.push(`${width}px · 진행 글(머리줄 · 대화 ${label}) · ${text}`);
  }
  // 덩어리 다섯 상태 — 하나씩 대화 가운데로 밀어 놓고 본다
  const scenes = JSON.parse(readFileSync(new URL("../../lib/talk/thinking-samples.json", import.meta.url), "utf8")).scenes.map((scene) => scene.fixture);
  for (const fixture of scenes) {
    const selector = `[data-thinking-fixture="${fixture}"] [data-talk-thinking]`;
    await page.evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: "center" })`).catch(() => {});
    await sleep(200);
    const found = await page.evaluate(BLOCK_READABLE, selector, HIT).catch((error) => [`검사 실패 ${String(error).slice(0, 100)}`]);
    for (const text of found ?? []) violations.push(`${width}px · 진행 글(덩어리 ${fixture}) · ${text}`);
  }
  // 머리줄 단추 모양 검사 — 이 알약은 눌리는 링크라 안 걸리고, 옆에 심은 눌리지 않는 알약은 걸려야 한다
  const before = await page.evaluate(HEAD_LOOK, "[data-talk-head]").catch(() => ["검사 실패"]);
  if (before.length) violations.push(`${width}px · 진행 글 · 머리줄 단추 모양 검사에 걸려요: ${before[0]}`);
  await page.evaluate(`(() => { const fake = document.createElement("span"); fake.setAttribute("data-fake-pill", ""); fake.textContent = "가짜 알약"; fake.style.cssText = "border-radius:50%;background:red"; document.querySelector("[data-talk-head]").appendChild(fake); })()`).catch(() => {});
  const planted = await page.evaluate(HEAD_LOOK, "[data-talk-head]").catch(() => []);
  await page.evaluate(`document.querySelector("[data-fake-pill]")?.remove()`).catch(() => {});
  if (!planted.some((text) => text.includes("가짜 알약"))) violations.push(`${width}px · 진행 글 · 머리줄 단추 모양 검사가 눌리지 않는 다른 알약을 놓쳐요`);
}
