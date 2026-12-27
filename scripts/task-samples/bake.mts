import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanDocSpec } from "../../lib/artifacts/document";
import type { DocSpec } from "../../lib/artifacts/types";
import { EXPLORE_TASKS } from "../../lib/explore/tasks";
import { readTaskSample, taskSampleUrl, type TaskSample } from "../../lib/explore/task-sample";
import type { TalkCard, TalkMessage } from "../../lib/talk/protocol";
import cardText from "../../data/talk/card-text.json";

/*
 * 찾아보기 일감 예시 만들기 ② 굽기 — talk.mts 가 남긴 대화를 public/samples/tasks/<일감>.json 으로.
 * AI 가 쓴 글은 고치지 않는다. 하는 일은 넷뿐이다: 비교 카드를 표로 옮기기(줄 · 값 그대로), 실제 업체 이름 가리기, 서비스가 답 끝에 붙인 '출처' 줄에서 긴 주소를 떼고 제목만 두기(대화 화면에서는 제목이 링크다),
 * 코드가 카드 앞에 붙인 한 줄(data/talk/card-text.json lead — '직접 보내기 전에는 …') 빼기: 예시에는 그 카드가 없어 무엇을 말하는지 알 수 없다.
 *   비교 카드에 나온 업체는 저절로 'A 업체' · 'B 업체' …가 된다(괄호 속 사람 이름까지). 글에만 나온 이름은 --mask 표로 더한다(저장소 밖에 둔다).
 *   node --import tsx scripts/task-samples/bake.mts --state=<폴더>[,<폴더>] --mask=<파일.json> --model=<모델 이름>[,<일감>:<모델 이름>…] --made=2026-12-27 [--only=a,b]
 */
const arg = (name: string) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3);
const STATE = (arg("state") ?? "").split(",").filter(Boolean), [MODEL, ...OTHERS] = (arg("model") ?? "").split(","), MADE = arg("made")!, OUT = join(import.meta.dirname, "../../public/samples/tasks");
if (!STATE.length || !MODEL || !MADE) throw new Error("--state · --model · --made 가 필요하다");
/** 답을 쓴 모델이 다른 일감 — 사실대로 적는다 */
const modelOf = Object.fromEntries(OTHERS.map((item) => item.split(":") as [string, string]));
const mask = Object.entries(arg("mask") ? JSON.parse(readFileSync(arg("mask")!, "utf8")) as Record<string, string> : {}).sort((a, b) => b[0].length - a[0].length);
const hideWith = (table: Array<[string, string]>) => { const hide = <T,>(value: T): T => (typeof value === "string" ? table.reduce((text: string, [real, shown]) => text.replaceAll(real, shown), value) as T
  : Array.isArray(value) ? value.map(hide) as T : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hide(item)])) as T : value); return hide; };

type Compare = { title: string; line: string; columns: [string, string]; rows: Array<{ name: string; value: string }>; items: Array<{ name: string; sub: string; source?: string }> };
const compareOf = (card: TalkCard) => (card as { compare?: Compare }).compare;
/** 비교 카드에 나온 업체 → 'A 업체'. 이름 전체 · 괄호 앞 이름 · 괄호 속 사람 이름을 모두 가린다 */
function shops(cards: TalkCard[]): Array<[string, string]> {
  const names = [...new Set(cards.flatMap((card) => compareOf(card)?.items ?? []).map((item) => item.name))];
  return names.flatMap((name, index): Array<[string, string]> => {
    const shown = `${String.fromCharCode(65 + index)} 업체`, [, base = name, inside = ""] = name.match(/^(.+?)\s*\((.+)\)$/) ?? [];
    // 괄호 속이 사람(○○ 세무사)이면 함께 가리고, 상품 · 값의 때(1인실 · 2024년 5월 답글)면 남긴다 — 값의 뜻이 거기 있다
    const person = /(세무사|회계사|노무사|변호사|법무사|대표|원장|실장)$/.test(inside);
    return [[name, inside && !person ? `${shown} (${inside})` : shown], [base.trim(), shown], ...(person ? [[inside, shown] as [string, string]] : [])];
  }).filter(([name]) => name.length >= 2).sort((a, b) => b[0].length - a[0].length);
}
/** 비교 카드 → 표. 줄의 이름 · 값 · 찾은 곳(사이트 이름)을 그대로 옮긴다(업체 쪽 주소는 싣지 않는다). 찾은 곳은 값과 한 칸에 — 따로 세우면 휴대폰에서 오른쪽이 잘린다 */
const [, MONTH, DAY] = MADE.split("-").map(Number);
function cardDoc(card: TalkCard): DocSpec | null {
  const compare = compareOf(card);
  if (!compare) return null;
  const table = compare.rows.length ? { columns: compare.columns.map((name, at) => name || ["항목", "값"][at]), rows: compare.rows.map((row) => [row.name, row.value]) } : { columns: ["업체", `값 · 찾은 곳(${MONTH}월 ${DAY}일)`], rows: compare.items.map((item) => [item.name, `${item.sub} · ${item.source || "찾은 곳 확인 필요"}`]) };
  return table.rows.length ? { title: compare.title, sections: [{ title: compare.line || compare.title, blocks: [{ type: "table", ...table }] }] } as DocSpec : null;
}
/** 문서 결과물의 내용(판 하나 { kind, format, spec })에서 글만 */
const specOf = (content: unknown) => { const made = cleanDocSpec((content as { spec?: unknown } | null)?.spec); return made.ok ? made.spec : null; };

const LEADS = new Set(Object.values(cardText.lead).map((lead) => lead.text).filter(Boolean));
const sourceTitles = (text: string) => text.replace(/^(- .+?) https?:\/\/\S+$/gm, "$1").split("\n\n").filter((part) => !LEADS.has(part.trim())).join("\n\n");

mkdirSync(OUT, { recursive: true });
const only = new Set((arg("only") ?? "").split(",").filter(Boolean));
for (const task of EXPLORE_TASKS) {
  if (!taskSampleUrl(task) || (only.size && !only.has(task.id))) continue;
  let state: { messages: TalkMessage[]; docs: Record<string, unknown> };
  const found = STATE.map((dir) => join(dir, `${task.id}.json`)).find((file) => existsSync(file));
  if (!found) { console.log(`-- ${task.id}: 대화 없음`); continue; }
  state = JSON.parse(readFileSync(found, "utf8"));
  const cards = state.messages.flatMap((message) => message.cards ?? []);
  const doc = Object.values(state.docs).map(specOf).findLast(Boolean) ?? cards.map(cardDoc).findLast(Boolean) ?? undefined;
  const plain: TaskSample = { id: task.id, made: MADE, model: modelOf[task.id] ?? MODEL, turns: state.messages.map((message) => ({ who: message.role === "user" ? "me" as const : "ai" as const, text: sourceTitles(message.text), ...(message.files?.length ? { files: message.files.map((file) => file.name) } : {}) })).filter((turn) => turn.text || turn.files), ...(doc ? { doc } : {}) };
  const names = [...mask.filter(([real]) => !/^[\d-]+$/.test(real)), ...shops(cards)], hidden = hideWith([...mask, ...shops(cards)])(plain);
  // 업체 이름을 가렸으면 화면이 제목 옆에 알린다(전화번호만 가린 것은 아니다)
  const sample: TaskSample = { ...hidden, ...(names.some(([real]) => JSON.stringify(plain).includes(real)) ? { masked: true as const } : {}) };
  const read = readTaskSample(sample);
  if (!read) { console.log(`!! ${task.id}: 화면이 읽지 못하는 모양`); continue; }
  writeFileSync(join(OUT, `${task.id}.json`), `${JSON.stringify(read)}\n`);
  console.log(`ok ${task.id} · 말 ${read.turns.length} · ${read.doc ? `문서 '${read.doc.title}'` : "글"}`);
}
