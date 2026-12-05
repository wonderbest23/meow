/*
 * 일이 도는 동안 상태 한 줄은 항상 읽을 수 있다(2026-12-06 운영: 머리줄 가운데에 바탕 없는 옅은 글로 떠서, 밑으로 지나가는 말풍선 글과 겹쳐 읽을 수 없었다).
 *   머리줄은 대화 위에 떠 있다 — 그래서 상태 한 줄은
 *     ① 안 비치는 바탕의 알약 안에 있다(참고 앱 다시 잼 2026-12-06: 이름 알약 안 이름 밑 — 대화는 알약 밑으로 지나가며 가려진다) ② 그 알약은 눌린다(링크 · 단추)
 *     ③ 그 자리의 맨 위에 있다(다른 것이 덮지 않는다) ④ 글이 잘리지 않는다 ⑤ ☰ 원과 겹치지 않고 화면 안에 있다
 *   대화를 맨 위 · 가운데 · 맨 아래로 밀어 놓고 세 번 본다(말풍선 · 카드가 그 밑을 지나가는 모든 자리).
 * 장면: /dev/talk-cards?status=1(합성 미리보기 전용 — 진짜 대화 화면과 같은 틀 · 같은 상태 줄 모양 frame.status, 카드가 길게 쌓인 대화).
 * 머리줄 단추 모양 검사(scripts/ui-rules-head-look.mjs)에서 빼는 것은 없다 — 이 알약은 그 검사를 그대로 통과하고, 눌리지 않는 가짜 알약을 심으면 걸리는지도 여기서 확인한다.
 */
import { HEAD_LOOK } from "../ui-rules-head-look.mjs";

/** 화면 안에서 돈다 — 위반 글 목록 */
export const STATUS_READABLE = () => {
  const out = [];
  const line = document.querySelector("[data-talk-head] [data-talk-activity]");
  if (!line) return ["상태 한 줄이 머리줄에 없어요"];
  // 글을 담은 알약 — 상태 한 줄에서 머리줄까지 올라가며 처음 만나는, 바탕이 안 비치는 상자
  let pill = null;
  for (let el = line; el && !el.hasAttribute("data-talk-head"); el = el.parentElement) {
    const s = getComputedStyle(el), parts = (s.backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    const alpha = s.backgroundColor === "transparent" ? 0 : parts.length >= 4 ? parts[3] : 1;
    if (alpha >= 0.95 && Number(s.opacity) >= 0.95) { pill = el; break; }
  }
  if (!pill) return ["상태 한 줄에 바탕이 없어요 — 밑으로 지나가는 말풍선 글이 비쳐 겹쳐요"];
  if (!pill.closest("a[href], button")) out.push("상태 한 줄을 담은 알약이 눌리지 않아요(링크 · 단추가 아니에요)");
  const box = pill.getBoundingClientRect(), inner = line.getBoundingClientRect();
  if (inner.left < box.left - 0.5 || inner.right > box.right + 0.5 || inner.top < box.top - 0.5 || inner.bottom > box.bottom + 0.5) out.push("상태 한 줄이 알약 밖으로 나가요");
  if (box.width < 8 || box.height < 12) out.push(`상태 한 줄이 보이지 않아요(${Math.round(box.width)}×${Math.round(box.height)})`);
  const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  if (!top || !pill.contains(top)) out.push(`상태 한 줄 위를 다른 것이 덮어요(<${top?.tagName.toLowerCase() ?? "없음"}>)`);
  if (line.scrollWidth > line.clientWidth + 1) out.push(`상태 한 줄 글이 잘려요(${line.scrollWidth} > ${line.clientWidth})`);
  const frame = (line.closest("[data-talk-frame]") ?? document.documentElement).getBoundingClientRect();
  if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5 || box.top < frame.top - 0.5) out.push("상태 한 줄이 화면 밖으로 나가요");
  for (const other of document.querySelectorAll("[data-talk-head] button, [data-talk-head] a[href]")) {
    if (other.contains(pill) || pill.contains(other)) continue;
    const b = other.getBoundingClientRect();
    if (b.width > 0 && b.right > box.left + 0.5 && b.left < box.right - 0.5 && b.bottom > box.top + 0.5 && b.top < box.bottom - 0.5) out.push("상태 한 줄이 머리줄 단추와 겹쳐요");
  }
  return out;
};

export default async function statusLineReadable({ page, BASE, width, violations, sleep }) {
  // 진짜 브라우저 창에서만(폴더 시험의 가짜 창은 goto · $ · evaluate 뿐)
  if (typeof page.waitForSelector !== "function") return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards?status=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-head] [data-talk-activity]", { timeout: 20000 }).catch(() => {});
  const scrollable = await page.evaluate(`(() => { const t = document.querySelector("[data-talk-thread]"); return t ? t.scrollHeight - t.clientHeight : -1; })()`).catch(() => -1);
  if (!(scrollable > 200)) { violations.push(`${width}px · 상태 한 줄 · 검사 못 함: 대화가 머리줄 밑으로 지나갈 만큼 길지 않아요(${scrollable})`); return; }
  for (const [label, at] of [["맨 위", 0], ["가운데", 0.5], ["맨 아래", 1]]) {
    await page.evaluate(`(() => { const t = document.querySelector("[data-talk-thread]"); t.scrollTop = (t.scrollHeight - t.clientHeight) * ${at}; })()`).catch(() => {});
    await sleep(200);
    const found = await page.evaluate(STATUS_READABLE).catch((error) => [`검사 실패 ${String(error).slice(0, 100)}`]);
    for (const text of found ?? []) violations.push(`${width}px · 상태 한 줄(대화 ${label}) · ${text}`);
  }
  // 머리줄 단추 모양 검사 — 이 알약은 눌리는 링크라 안 걸리고, 옆에 심은 눌리지 않는 알약은 걸려야 한다
  const before = await page.evaluate(HEAD_LOOK, "[data-talk-head]").catch(() => ["검사 실패"]);
  if (before.length) violations.push(`${width}px · 상태 한 줄 · 머리줄 단추 모양 검사에 걸려요: ${before[0]}`);
  await page.evaluate(`(() => { const fake = document.createElement("span"); fake.setAttribute("data-fake-pill", ""); fake.textContent = "가짜 알약"; fake.style.cssText = "border-radius:50%;background:red"; document.querySelector("[data-talk-head]").appendChild(fake); })()`).catch(() => {});
  const planted = await page.evaluate(HEAD_LOOK, "[data-talk-head]").catch(() => []);
  await page.evaluate(`document.querySelector("[data-fake-pill]")?.remove()`).catch(() => {});
  if (!planted.some((text) => text.includes("가짜 알약"))) violations.push(`${width}px · 상태 한 줄 · 머리줄 단추 모양 검사가 눌리지 않는 다른 알약을 놓쳐요`);
}
