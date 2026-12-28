import { appendFileSync } from "node:fs";
import { endingSoon, kstDay } from "../lib/facts/benefits";
import { FACTS_AGENT, checkFacts, officialReader } from "../lib/facts/fresh";
import { LAST_PROMULGATED, NO_AMEND, dailyFails, dailyKind, type DailyKind } from "../lib/facts/watch";

/*
 * 날마다 도는 확인 — 혜택 표(data/facts/benefits.json · place-zones.json)에 적어 둔 값이 지금도 공식 글과 같은지 다시 읽어 본다(.github/workflows/facts-watch.yml · 손으로: node --import tsx scripts/facts-watch.mts).
 * 2026-12-22 사장님: "최신화된 정보를 매번 업데이트해서" — 같은 날 창업 감면 조문이 개정 공포됐다(2027-01-01 시행). 이 확인이 있었으면 공포된 날 알았다.
 *   바뀜(빨강 · 끝값 1)  적어 둔 구절이 공식 글에 없다 → 그 줄은 운영에서 숨겨진다(lib/facts/fresh.ts). 조문을 다시 읽고 표를 고친다
 *   못 읽음(빨강 · 끝값 1) 세 번 읽어도 못 읽은 주소(robots.txt 가 막은 주소 포함) — 확인이 안 된 줄을 초록으로 두지 않는다(운영에서는 숨기지 않는다 — 못 읽은 것과 바뀐 것은 다르다)
 *   나옴(빨강 · 끝값 1)  기다리던 글이 나왔다(새 시행령) — 그 글을 읽고 표의 값을 정해야 끝난다. 그때까지 손님은 '아직 정해지지 않았다'는 말을 듣는다.
 *                       공포만 되고 아직 시행 전이어도(앞으로 시행될 판에 먼저 나옴) 그날 빨강이다 — 시행일 전에 표를 고칠 수 있게
 *   다시 읽기(빨강 · 끝값 1) 바탕 글의 판이 바뀌었다(구역 표의 시행령 · 조례) — 줄은 그대로 보이고, 본문(별표)을 다시 읽어 표와 견준 뒤 구절을 새 판으로 고친다
 *                       조문이 개정됐다(표가 아는 것보다 늦은 개정 표시 — 구절은 그대로) — 줄은 그대로 보이고, 조문을 다시 읽어 표와 견준 뒤 개정 지문(amended)을 고친다. 공포만 되고 시행 전이어도 그날
 *   알림(노랑)          곧 바뀜(앞으로 시행될 판에서 구절이 없어짐 — 그날 그 줄은 저절로 숨겨진다) · 곧 끝나는 줄(through 30일 안 — 그날 저절로 안 보인다)
 * 실제 AI 0 — 공식 페이지를 읽기만 한다. FACTS_WATCH_AGENT 로 읽는 이름을 바꿀 수 있다.
 */
const today = kstDay(new Date());
// 앞으로 시행될 판 — 공포는 됐지만 아직 시행 전인 개정을 미리 읽는다(먼 앞날로 물으면 공포된 가장 뒤 판이 온다 — 시행이 몇 해 미뤄진 개정도 공포된 날 보인다)
const ahead = LAST_PROMULGATED;
const read = officialReader(process.env.FACTS_WATCH_AGENT || FACTS_AGENT);
// 못 읽은 줄이 있으면 잠깐 쉬었다가 다시 — 세 번까지(잠깐 끊긴 것과 늘 막힌 것을 가른다). 줄마다 읽힌 판정을 남긴다
const TRIES = 3, REST_MS = 20_000;
let checked = await checkFacts(today, read, { ahead, standards: true });
// 지금 글을 못 읽은 줄도, 지금 글은 읽혔는데 앞으로 시행될 판만 못 읽은 줄(aheadUnread)도 다시 읽는다 — 둘 다 '확인이 안 된 줄'이다
for (let attempt = 1; attempt < TRIES && checked.some((entry) => (entry.verdict.state === "unread" || entry.aheadUnread) && !entry.blocked.length); attempt++) {
  await new Promise((done) => setTimeout(done, REST_MS));
  const again = await checkFacts(today, read, { ahead, standards: true });
  checked = checked.map((entry, at) => {
    const next = again[at];
    if (!next || next.verdict.state === "unread") return entry;
    return entry.verdict.state === "unread" || (entry.aheadUnread && !next.aheadUnread) ? next : entry;
  });
}

const lines: string[] = [];
// 줄 판정은 한 곳(lib/facts/watch.ts dailyKind) — 무엇이 빨강인지는 거기서만 정한다
const counts: Record<DailyKind, number> = { same: 0, changed: 0, unread: 0, arrived: 0, stale: 0, notice: 0 };
let soonCount = 0;
const quote = (phrases: readonly string[]) => phrases.map((phrase) => `「${phrase}」`).join(" ");
for (const { item, urls, verdict, ahead: soon, early, amendedAhead, aheadUnread, blocked } of checked) {
  const where = urls.map((url) => decodeURIComponent(url)).join(" , ");
  const kind = dailyKind(item, verdict, early, amendedAhead, aheadUnread);
  counts[kind]++;
  if (kind === "changed") lines.push(`바뀜  ${item.label}\n      없어진 구절: ${quote(verdict.missing)}\n      ${where}`);
  else if (kind === "unread") lines.push(`못읽음 ${item.label}${blocked.length ? " — robots.txt 가 막은 주소라 열지 않았어요" : aheadUnread ? " — 지금 글은 읽었지만 앞으로 시행될 판(공포된 마지막 판)을 못 읽었어요. 공포됐지만 시행 전인 개정을 오늘 확인하지 못했어요" : ""}\n      ${where}`);
  else if (kind === "arrived") lines.push(`나옴  ${item.label} — ${verdict.arrived.length ? `기다리던 구절이 나왔어요: ${quote(verdict.arrived)}` : early.length ? `기다리던 글이 공포됐어요(아직 시행 전): ${quote(early)}` : `기다리는 글의 모양이 바뀌었어요(없어진 구절: ${quote(verdict.missing)})`} — 그 글을 읽고 표의 값을 정해야 해요\n      ${where}`);
  else if (kind === "stale") lines.push(verdict.missing.length
    ? `다시읽기 ${item.label} — 바탕 글의 판이 바뀌었어요(없어진 구절: ${quote(verdict.missing)}) — 본문을 다시 읽어 표와 견주고 이 구절을 새 판으로 고쳐요\n      ${where}`
    : `다시읽기 ${item.label} — 조문이 개정됐어요(새 개정 표시: ${[...verdict.amended, ...amendedAhead].join(" · ")}${verdict.amended.length ? "" : " — 공포됐고 아직 시행 전"} · 표가 아는 날: ${item.watch.amended === NO_AMEND ? "없음(개정 표시가 없던 조문)" : item.watch.amended}) — 구절은 그대로예요. 조문을 다시 읽어 표와 견주고 개정 지문(amended)을 고쳐요\n      ${where}`);
  else if (kind === "notice") lines.push(`알림  ${item.label} — 아직 없어야 할 구절이 보여요: ${quote(verdict.arrived)}\n      ${where}`);
  else lines.push(`같음  ${item.label}`);
  if (soon.length) { soonCount++; lines.push(`알림  ${item.label} — 앞으로 시행될 판에서 없어지는 구절: ${quote(soon)}`); }
}
for (const row of endingSoon(today, 30)) { soonCount++; lines.push(`알림  ${row.label} — ${row.through} 에 끝나요(다시 확인해 날짜를 고쳐야 계속 보여요)`); }

const notices = counts.notice + soonCount;
const head = `혜택 표 다시 읽기 ${today} — 견준 줄 ${checked.length} · 바뀜 ${counts.changed} · 나옴 ${counts.arrived} · 다시 읽기 ${counts.stale} · 알림 ${notices} · 못 읽음 ${counts.unread}`;
console.log([head, ...lines].join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${head}\n\n\`\`\`\n${lines.filter((line) => !line.startsWith("같음")).join("\n") || "모두 같음"}\n\`\`\`\n`);
if (process.env.GITHUB_ACTIONS) {
  if (notices) console.log(`::warning::혜택 표 알림 ${notices}건 — 요약을 보세요`);
  if (counts.unread) console.log(`::error::공식 글 ${counts.unread}줄을 읽지 못했어요 — 확인이 안 된 줄이 있어요`);
  if (counts.changed) console.log(`::error::혜택 표 ${counts.changed}줄이 공식 글과 달라졌어요 — 조문을 다시 읽고 표를 고쳐야 해요`);
  if (counts.arrived) console.log(`::error::기다리던 공식 글 ${counts.arrived}건이 나왔어요 — 그 글을 읽고 표의 값을 정해야 해요(그때까지 손님은 '아직 정해지지 않았다'는 말을 들어요)`);
  if (counts.stale) console.log(`::error::공식 글 ${counts.stale}건이 개정됐어요(바탕 글의 판 · 조문의 개정 표시) — 본문을 다시 읽어 표와 견줘야 해요`);
}
// 같음 · 알림만 초록 — 못 읽은 줄은 확인이 안 된 것이고, 나온 글 · 바뀐 판은 사람이 표를 고쳐야 끝난다
process.exit((Object.keys(counts) as DailyKind[]).some((kind) => counts[kind] > 0 && dailyFails(kind)) ? 1 : 0);
