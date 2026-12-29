/*
 * AI 점검자의 판정을 모아 '이 모습은 점검을 지났다'를 적는다(lib/look/eye-seen.json).
 *   node scripts/eye/done.mjs <capture 폴더>
 * 폴더의 verdict*.json 가운데 이 찍기의 번호(list.json 의 shot)를 적은 것만 읽는다 — 다시 찍으면 옛 판정은 안 통한다.
 * 다시 볼 화면마다 판정이 있고, 그 화면의 그림을 모두 열어 봤고, '막음'이 없어야 적는다. 적는 것은 지금 코드가 아니라 찍은 때의 모습이다 — 찍은 뒤 고친 파일은 시험이 다시 막는다.
 * 지난 화면과 읽고 지난 글은 하나씩 적어 두므로 고친 뒤에는 안 지난 것만 다시 본다. 파일의 값은 모두 지났을 때만 적는다.
 * 바뀐 글은 장(texts-1.txt …)마다 화면 하나처럼 판정한다. 그 장에 적힌 그림 · 자료 파일(reads 의 open)도 열어야 지난다.
 * 일부러 남기는 흠은 eye.json 의 accepted 에 { screen, rule, where, why } 로 까닭과 함께 적는다. where 에 ' … ' 를 넣으면 그 앞뒤 글을 모두 짚은 흠에만 통한다.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SEEN, seal, seen, table } from "./look.mjs";

/** 순수 판정 — 시험(scripts/rule-screen-eye.test.ts)이 같은 함수를 쓴다 */
export function settle(list, verdicts, accepted = []) {
  const problems = [], passed = [], small = [];
  const mine = verdicts.filter((one) => one.shot === list.shot), judged = new Map();
  // 같은 화면을 둘이 봤으면 흠을 합친다 — 나중 판정이 앞의 막음을 지우지 못한다
  for (const [name, one] of mine.flatMap((verdict) => Object.entries(verdict.screens ?? {}))) judged.set(name, { looked: [...(judged.get(name)?.looked ?? []), ...(one.looked ?? [])], findings: [...(judged.get(name)?.findings ?? []), ...(one.findings ?? [])] });
  for (const path of list.opened ?? []) problems.push(`${path}: 꺼 둔 화면이 열림 — eye.json 의 shut 에서 screens 로 옮긴다`);
  const need = [...list.screens.filter((one) => one.changed).map((one) => ({ name: one.name, look: one.look, pictures: one.pictures })), ...(list.texts ?? []).map((name) => ({ name, pictures: [name, ...Object.entries(list.reads ?? {}).filter(([, one]) => one.open && one.in.includes(name)).map(([path]) => path)] }))], sheets = new Set();
  for (const one of list.screens) if (one.error) problems.push(`${one.name}: 찍지 못함 — ${one.error}`);
  for (const { name, look, pictures } of need) {
    const got = judged.get(name);
    if (!got) { problems.push(`${name}: 판정이 없음`); continue; }
    const unseen = pictures.filter((file) => !(got.looked ?? []).some((had) => had.normalize("NFC") === file.normalize("NFC")));
    if (unseen.length) { problems.push(`${name}: 안 열어 본 파일 ${unseen.join(" · ")}`); continue; }
    const stop = (got.findings ?? []).filter((one) => one.weight !== "작음" && !accepted.some((ok) => (ok.screen === name || (ok.screen === "바뀐 글" && list.texts?.includes(name))) && ok.rule === one.rule && ok.where.split(" … ").every((part) => one.where.includes(part))));
    small.push(...(got.findings ?? []).filter((one) => one.weight === "작음").map((one) => ({ screen: name, ...one })));
    if (stop.length) problems.push(...stop.map((one) => `${name}: [${one.rule}] ‘${one.where}’ — ${one.why} → ${one.fix}`));
    else if (look) passed.push([name, look]); else sheets.add(name);
  }
  const fine = new Set(passed.map(([name]) => name)); // 같은 그림인 화면은 그 그림이 지났을 때 같이 지난다
  for (const one of list.screens) if (one.same && (fine.has(one.same) || list.screens.some((twin) => twin.name === one.same && !twin.changed && !twin.error))) passed.push([one.name, one.look]);
  const read = Object.entries(list.reads ?? {}).filter(([, one]) => one.in.every((name) => sheets.has(name))).map(([path, one]) => [path, one.sum]);
  return { problems, passed, read, small };
}

/** 적을 것 — 파일의 값은 화면을 모두 찍었고 모두 지났을 때만. 일부만 지나면 지난 화면과 읽은 글(read)만 더한다. 적는 것은 지금 코드가 아니라 찍은 때의 값(list.files)이다 */
export function record(list, before, { problems, passed, read = [] }, names) {
  const whole = !problems.length && !list.partial;
  const screens = Object.fromEntries(Object.entries({ ...before.screens, ...Object.fromEntries(passed) }).filter(([name]) => names.has(name)).sort(([a], [b]) => a.localeCompare(b, "ko")));
  return { whole, screens, files: whole ? list.files : before.files, ...(whole ? {} : { read: { ...before.read, ...Object.fromEntries(read) } }) };
}

if (process.argv[1]?.endsWith("done.mjs")) {
  const dir = process.argv[2];
  if (!dir) { console.error("쓰는 법: node scripts/eye/done.mjs <capture 폴더>"); process.exit(2); }
  const json = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  const list = json("list.json"), verdicts = readdirSync(dir).filter((name) => /^verdict.*\.json$/.test(name)).map(json);
  const T = table(), result = settle(list, verdicts, T.accepted), { problems, passed, small } = result;
  const { whole, ...rest } = record(list, seen(), result, new Set(T.screens.map((one) => one.name)));
  writeFileSync(join(ROOT, SEEN), `${JSON.stringify({ _: "AI 점검(scripts/eye)을 지난 화면과 파일의 모습. 손으로 고치지 않는다 — scripts/eye/done.mjs 가 적는다", all: seal(rest), ...rest }, null, 1)}\n`);
  const others = verdicts.filter((one) => one.shot !== list.shot).length;
  if (others) console.log(`다른 찍기의 판정 ${others}개는 읽지 않았다(이 찍기의 번호 ${list.shot})`);
  console.log(`지난 화면 ${passed.length} · 작은 흠 ${small.length} · 남은 문제 ${problems.length}`);
  for (const one of problems) console.log(`  ${one}`);
  if (process.argv.includes("--small")) for (const one of small) console.log(`  (작음) ${one.screen}: [${one.rule}] ‘${one.where}’ → ${one.fix}`);
  if (!whole) process.exit(1);
}
