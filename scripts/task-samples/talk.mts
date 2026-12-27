import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { AI_CONSENT_VERSION } from "../../lib/consent/ai-routes";
import { EXPLORE_TASKS } from "../../lib/explore/tasks";
import { attachTypeOf } from "../../lib/talk/attach";
import { talkHistory } from "../../lib/talk/storage";
import type { TalkCard, TalkEvent, TalkMessage } from "../../lib/talk/protocol";

/*
 * 찾아보기 일감 예시 만들기 ① 손님처럼 맡기기 — 가상의 가게 사장(scripts/task-samples/shop.json)이 되어 일감마다 새 대화를 열고, 화면이 보내는 것과 같은 요청을 /api/talk 에 보낸다.
 * 답을 읽고 다음 말을 정하는 것은 사람(또는 이 도구를 돌리는 쪽)이다 — 한 번에 한 마디씩 돌린다. 받은 것은 --state 폴더에 일감마다 한 파일(대화 · 카드 · 문서 내용)로 남는다.
 * 미리보기 서버(scripts/preview — 메모리 DB)에만 보낸다. 가짜 AI 서버면 0원, start-real.sh 서버면 **돈이 든다(사장님 허락 뒤)** — 상한은 서버의 LLM_MAX_KRW.
 *   node --import tsx scripts/task-samples/talk.mts --base=http://127.0.0.1:8135 --state=<폴더> --first            일감의 첫 문장(tasks.ts say)
 *   … --say=<파일.json>   { "<일감>": { "text": "…", "files": ["영수증.png"] } } — 이어서 할 말
 *   … --only=a,b · --conc=4 · --redo(그 일감의 대화를 처음부터)
 */
const arg = (name: string) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name: string) => process.argv.includes(`--${name}`);
const BASE = arg("base") ?? "http://127.0.0.1:8135", STATE = arg("state")!, HERE = import.meta.dirname;
if (!STATE) throw new Error("--state=<폴더> 가 필요하다");
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(BASE)) throw new Error("내 컴퓨터의 미리보기 서버에만 보낸다");
mkdirSync(STATE, { recursive: true });

type Say = { text: string; files?: string[] };
export type SampleState = { id: string; uid: string; planId: string | null; messages: TalkMessage[]; docs: Record<string, unknown>; errors: string[] };
const shop = JSON.parse(readFileSync(join(HERE, "shop.json"), "utf8")) as { opening: string };
const ready = EXPLORE_TASKS.filter((task) => task.status === "ready");
/** 아직 사업이 없는 손님이 맡기는 일감 — 저장된 사업 없이 빈 계정에서 시작한다(첫 문장이 '아직 정한 사업이 없어요') */
const NEW = new Set(["idea-shape"]);
/** 계정 — 단계(분류)마다 하나. 하루 한도 · 사업별 상한에 몰리지 않게 */
const uidOf = (id: string) => `syn-shop-${NEW.has(id) ? id : ready.find((task) => task.id === id)!.category}`;
const fileOf = (id: string) => join(STATE, `${id}.json`);
const load = (id: string): SampleState => (!flag("redo") && existsSync(fileOf(id)) ? JSON.parse(readFileSync(fileOf(id), "utf8")) : { id, uid: uidOf(id), planId: null, messages: [], docs: {}, errors: [] });

/** 가상 계정의 쿠키 — 처음 한 번 미리보기에서 AI 이용 동의를 눌러(화면이 부르는 그 주소) 받은 쿠키를 같이 보낸다 */
const jars = new Map<string, Promise<string>>();
const cookieOf = (uid: string) => {
  if (!jars.has(uid)) jars.set(uid, fetch(`${BASE}/api/consent/ai`, { method: "POST", headers: { "content-type": "application/json", origin: BASE, cookie: `syn_uid=${uid}` }, body: JSON.stringify({ version: AI_CONSENT_VERSION }) }).then(async (res) => {
    if (!res.ok) throw new Error(`동의 ${res.status} ${(await res.text()).slice(0, 160)}`);
    return [`syn_uid=${uid}`, ...res.headers.getSetCookie().map((line) => line.split(";")[0])].join("; ");
  }));
  return jars.get(uid)!;
};
/** 대화 길의 빠르기 상한(1분 20번 — app/api/talk/route.ts) 아래로 — 3.5초에 하나씩 보낸다 */
let next = 0;
const pace = async () => { const wait = Math.max(0, next - Date.now()); next = Date.now() + wait + 3500; if (wait) await new Promise((done) => setTimeout(done, wait)); };
const headers = async (uid: string) => ({ "content-type": "application/json", origin: BASE, cookie: await cookieOf(uid) });
async function turn(uid: string, planId: string | null, messages: TalkMessage[], say: Say) {
  const attachments = (say.files ?? []).map((name) => {
    const bytes = readFileSync(join(HERE, "files", name)), type = attachTypeOf(name, "");
    if (!type) throw new Error(`붙일 수 없는 파일: ${name}`);
    return { kind: type.kind, name: basename(name), mediaType: type.mediaType, data: bytes.toString("base64") };
  });
  await pace();
  const id = crypto.randomUUID();
  const said: TalkMessage = { id, role: "user", text: say.text, at: Date.now(), ...(attachments.length ? { files: attachments.map((item) => ({ kind: item.kind, name: item.name, size: Math.floor(item.data.length * 3 / 4) })) } : {}) } as TalkMessage;
  const res = await fetch(`${BASE}/api/talk`, { method: "POST", headers: await headers(uid), body: JSON.stringify({ ...(planId ? { planId } : {}), clientMsgId: id, message: say.text, history: talkHistory(messages), ...(attachments.length ? { attachments } : {}) }) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  const events = (await res.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line) as TalkEvent);
  const cards = new Map<string, TalkCard>();
  let text = "", parts: string[] | undefined, choices: string[] | undefined, plan = planId;
  const errors: string[] = [];
  for (const event of events) {
    if (event.type === "assistant") { text = event.text; parts = (event as { parts?: string[] }).parts; }
    if (event.type === "card") cards.set(event.card.id, event.card);
    if (event.type === "choices") choices = event.options;
    if (event.type === "plan") plan = event.planId;
    if (event.type === "error") errors.push(`${event.code}: ${event.message}`);
    if (event.type === "done" && event.reason === "failed") errors.push("AI 호출 실패");
  }
  const reply = { id: `${id}-a`, role: "assistant", text, at: Date.now(), ...(parts ? { parts } : {}), ...(cards.size ? { cards: [...cards.values()] } : {}), ...(choices?.length ? { choices } : {}) } as TalkMessage;
  return { said, reply, plan, errors };
}

/** 계정마다 사업 하나 — 손님이 처음 한 말로 만든다(그 뒤 일감은 이 사업에서 새 대화로) */
const plans = new Map<string, Promise<string>>();
const planFile = join(STATE, "_plans.json");
const kept: Record<string, string> = existsSync(planFile) ? JSON.parse(readFileSync(planFile, "utf8")) : {};
const planOf = (uid: string) => {
  if (!plans.has(uid)) plans.set(uid, kept[uid] ? Promise.resolve(kept[uid]) : turn(uid, null, [], { text: shop.opening }).then(({ plan, errors }) => {
    if (!plan) throw new Error(`${uid}: 사업이 만들어지지 않았다 ${errors.join(" ")}`);
    kept[uid] = plan; writeFileSync(planFile, JSON.stringify(kept, null, 1)); return plan;
  }));
  return plans.get(uid)!;
};

async function run(id: string, say: Say) {
  const state = load(id);
  if (!NEW.has(id)) state.planId ??= await planOf(state.uid);
  const { said, reply, plan, errors } = await turn(state.uid, state.planId, state.messages, say);
  state.planId = plan; state.messages.push(said, reply); state.errors.push(...errors);
  for (const card of reply.cards ?? []) if (card.kind === "artifact") {
    const got = await fetch(`${BASE}/api/artifacts/${card.artifactId}?v=${card.version}`, { headers: await headers(state.uid) }).then((res) => (res.ok ? res.json() : null)) as { version?: { content?: unknown } } | null;
    state.docs[`${card.artifactId}@${card.version}`] = got?.version?.content ?? null;
  }
  writeFileSync(fileOf(id), JSON.stringify(state, null, 1));
  const cards = (reply.cards ?? []).map((card) => `[${card.kind}] ${card.title}`).join(" · ");
  return `── ${id}\n손님: ${say.text}${say.files?.length ? ` (+${say.files.join(", ")})` : ""}\n답: ${reply.text || "(글 없음)"}${cards ? `\n카드: ${cards}` : ""}${(reply as { choices?: string[] }).choices?.length ? `\n보기: ${(reply as { choices?: string[] }).choices!.join(" / ")}` : ""}${errors.length ? `\n!! ${errors.join(" | ")}` : ""}`;
}

const only = new Set((arg("only") ?? "").split(",").filter(Boolean));
const say: Record<string, Say> = arg("say") ? JSON.parse(readFileSync(arg("say")!, "utf8")) : {};
const jobs: Array<[string, Say]> = (flag("first") ? ready.map((task): [string, Say] => [task.id, { text: task.say }]) : Object.entries(say)).filter(([id]) => !only.size || only.has(id));
for (const [id] of jobs) if (!ready.some((task) => task.id === id)) throw new Error(`지금 되는 일감이 아니다: ${id}`);
const queue = [...jobs], lines = new Map<string, string>();
await Promise.all(Array.from({ length: Math.max(1, Math.min(Number(arg("conc")) || 4, 6)) }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) { const [id, text] = job; lines.set(id, await run(id, text).catch((error) => `── ${id}\n!! ${error instanceof Error ? error.message : error}`)); }
}));
for (const [id] of jobs) console.log(`${lines.get(id)}\n`);
