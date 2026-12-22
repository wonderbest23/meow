import { appendFileSync } from "node:fs";
import { endingSoon, kstDay } from "../lib/facts/benefits";
import { FACTS_AGENT, checkFacts, officialReader } from "../lib/facts/fresh";

/*
 * 날마다 도는 확인 — 혜택 표(data/facts/benefits.json · place-zones.json)에 적어 둔 값이 지금도 공식 글과 같은지 다시 읽어 본다(.github/workflows/facts-watch.yml · 손으로: node --import tsx scripts/facts-watch.mts).
 * 2026-12-22 사장님: "최신화된 정보를 매번 업데이트해서" — 같은 날 창업 감면 조문이 개정 공포됐다(2027-01-01 시행). 이 확인이 있었으면 공포된 날 알았다.
 *   바뀜(빨강 · 끝값 1)  적어 둔 구절이 공식 글에 없다 → 그 줄은 운영에서 숨겨진다(lib/facts/fresh.ts). 조문을 다시 읽고 표를 고친다
 *   못 읽음(빨강 · 끝값 1) 세 번 읽어도 못 읽은 주소(robots.txt 가 막은 주소 포함) — 확인이 안 된 줄을 초록으로 두지 않는다(운영에서는 숨기지 않는다 — 못 읽은 것과 바뀐 것은 다르다)
 *   알림(노랑)          곧 바뀜(앞으로 시행될 판에서 구절이 없어짐) · 기다리던 글이 나옴(새 시행령) · 곧 끝나는 줄(through 30일 안)
 * 실제 AI 0 — 공식 페이지를 읽기만 한다. FACTS_WATCH_AGENT 로 읽는 이름을 바꿀 수 있다.
 */
const today = kstDay(new Date());
// 앞으로 시행될 판 — 공포는 됐지만 아직 시행 전인 개정을 미리 읽는다(2년 뒤 날짜로 물으면 공포된 가장 뒤 판이 온다)
const ahead = `${Number(today.slice(0, 4)) + 2}${today.slice(4)}`;
const read = officialReader(process.env.FACTS_WATCH_AGENT || FACTS_AGENT);
// 못 읽은 줄이 있으면 잠깐 쉬었다가 다시 — 세 번까지(잠깐 끊긴 것과 늘 막힌 것을 가른다). 줄마다 읽힌 판정을 남긴다
const TRIES = 3, REST_MS = 20_000;
let checked = await checkFacts(today, read, { ahead });
for (let attempt = 1; attempt < TRIES && checked.some((entry) => entry.verdict.state === "unread" && !entry.blocked.length); attempt++) {
  await new Promise((done) => setTimeout(done, REST_MS));
  const again = await checkFacts(today, read, { ahead });
  checked = checked.map((entry, at) => (entry.verdict.state === "unread" && again[at] && again[at].verdict.state !== "unread" ? again[at] : entry));
}

const lines: string[] = [];
let changed = 0, notices = 0, unread = 0;
for (const { item, urls, verdict, ahead: soon, blocked } of checked) {
  const where = urls.map((url) => decodeURIComponent(url)).join(" , ");
  if (verdict.state === "changed" && !item.waiting) { changed++; lines.push(`바뀜  ${item.label}\n      없어진 구절: ${verdict.missing.map((phrase) => `「${phrase}」`).join(" ")}\n      ${where}`); }
  else if (verdict.state === "unread") { unread++; lines.push(`못읽음 ${item.label}${blocked.length ? " — robots.txt 가 막은 주소라 열지 않았어요" : ""}\n      ${where}`); }
  else if (verdict.state === "notice" || (item.waiting && verdict.state === "changed")) { notices++; lines.push(`알림  ${item.label} — ${verdict.arrived.length ? `기다리던 구절이 나왔어요: ${verdict.arrived.map((phrase) => `「${phrase}」`).join(" ")}` : "기다리는 글의 모양이 바뀌었어요"}\n      ${where}`); }
  else lines.push(`같음  ${item.label}`);
  if (soon.length) { notices++; lines.push(`알림  ${item.label} — 앞으로 시행될 판에서 없어지는 구절: ${soon.map((phrase) => `「${phrase}」`).join(" ")}`); }
}
for (const row of endingSoon(today, 30)) { notices++; lines.push(`알림  ${row.label} — ${row.through} 에 끝나요(다시 확인해 날짜를 고쳐야 계속 보여요)`); }

const head = `혜택 표 다시 읽기 ${today} — 견준 줄 ${checked.length} · 바뀜 ${changed} · 알림 ${notices} · 못 읽음 ${unread}`;
console.log([head, ...lines].join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${head}\n\n\`\`\`\n${lines.filter((line) => !line.startsWith("같음")).join("\n") || "모두 같음"}\n\`\`\`\n`);
if (process.env.GITHUB_ACTIONS) {
  if (notices) console.log(`::warning::혜택 표 알림 ${notices}건 — 요약을 보세요`);
  if (unread) console.log(`::error::공식 글 ${unread}줄을 읽지 못했어요 — 확인이 안 된 줄이 있어요`);
  if (changed) console.log(`::error::혜택 표 ${changed}줄이 공식 글과 달라졌어요 — 조문을 다시 읽고 표를 고쳐야 해요`);
}
// 못 읽은 줄은 확인이 안 된 것 — 초록으로 두지 않는다
process.exit(changed || unread ? 1 : 0);
