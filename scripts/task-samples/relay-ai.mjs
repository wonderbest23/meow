// 찾아보기 일감 예시 만들기 — 'AI 자리에 앉기'. 미리보기 서버가 api.anthropic.com 으로 보내는 요청을 바깥으로 내보내지 않고 파일로 적어 두고,
// 답 파일이 생길 때까지 기다렸다가 진짜 답과 같은 모양(흐름)으로 돌려준다. 답은 step.mjs 로 사람 또는 작업 중인 AI 가 쓴다. 실제 API 호출 0원.
// 지시문 · 도구 · 계산 · 문서 만들기는 서비스 코드 그대로 돈다. 곁가지 호출(다음 말 채우기 등)은 가짜 AI(scripts/synthetic-e2e/fake-anthropic.mjs)가 받는다.
//   RELAY_DIR=<폴더> NODE_OPTIONS="--import ./scripts/task-samples/relay-ai.mjs" (scripts/task-samples/serve.sh)
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import "../synthetic-e2e/fake-anthropic.mjs";

const fake = globalThis.fetch, DIR = process.env.RELAY_DIR;
if (!DIR) throw new Error("RELAY_DIR 가 필요하다");
mkdirSync(DIR, { recursive: true });
// 답을 쓰는 동안 끊기지 않게 — AI 호출의 시간 제한(45초 이상)만 늘린다
const timeout = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = (ms) => timeout(ms >= 45_000 ? 6 * 3_600_000 : ms);

const systemOf = (body) => (Array.isArray(body.system) ? body.system.map((block) => block.text).join("\n") : String(body.system ?? ""));
/** 예시에 보이는 글을 쓰는 호출만 넘긴다 */
const relayed = (body) => {
  if (body.tool_choice?.type === "tool") return false;
  const system = systemOf(body);
  return (body.stream === true && ((body.tools ?? []).some((tool) => tool?.name === "save_facts") || system.includes("[자율 채팅 규칙]") || JSON.stringify(body.messages ?? "").includes("Copy the text exactly."))) || system.startsWith("[오늘창업 결과물 만들기]") || process.env.RELAY_ALL === "1";
};
/** 이번 말이 어느 일인지 읽는 호출(lib/talk/read-job.ts) — 2.5초 안에 답해야 해서 미리 적어 둔 표({ 손님 말: 일감 | none, 남의 가게 일이면 { task, shop } })에서 답한다. 표에 없으면 못 읽은 것으로(서비스는 낱말로 본다) */
const readJob = (body) => {
  if (!systemOf(body).startsWith("작은 가게를 하는(또는 하려는) 한국 손님이")) return null;
  const file = join(DIR, "jobs.json"), content = body.messages?.at(-1)?.content, asked = typeof content === "string" ? content : (content ?? []).map((block) => block.text ?? "").join("");
  const task = existsSync(file) ? JSON.parse(readFileSync(file, "utf8"))[asked.split("[방금 한 말]\n").at(-1)] : undefined;
  console.log(`[relay] 일 읽기: ${task ?? "표에 없음"}`);
  return reply({ text: task ? JSON.stringify(typeof task === "string" ? { task, shop: "mine" } : task) : "표에 없음" }, body, "job");
};
let turn = Date.now();
const save = (file, value) => { writeFileSync(`${file}.part`, value); renameSync(`${file}.part`, file); };

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  if (!url.startsWith("https://api.anthropic.com/")) return fake(input, init);
  let body = {}; try { body = JSON.parse(init?.body ?? "{}"); } catch {}
  const read = readJob(body); if (read) return read;
  if (!relayed(body)) { console.log(`[relay] 가짜 AI 로: ${systemOf(body).slice(0, 60).replace(/\n/g, " ")}`); return fake(input, init); }
  const id = String(++turn), answer = join(DIR, `${id}.answer.json`);
  save(join(DIR, `${id}.ask.json`), JSON.stringify(body));
  while (!existsSync(answer)) { if (init?.signal?.aborted) throw init.signal.reason; await new Promise((done) => setTimeout(done, 250)); }
  return reply(JSON.parse(readFileSync(answer, "utf8")), body, id);
};

/** 답 파일 { text, search: [{ query, results: [{ url, title }] }], calls: [{ name, input }] } → Messages API 모양 */
function reply({ text = "", search = [], calls = [] }, body, id) {
  const blocks = [];
  search.forEach((item, at) => {
    const use = `srvtoolu_${id}_${at}`;
    blocks.push({ type: "server_tool_use", id: use, name: "web_search", input: { query: item.query } });
    blocks.push({ type: "web_search_tool_result", tool_use_id: use, content: item.results.map((result) => ({ type: "web_search_result", url: result.url, title: result.title, encrypted_content: "relay", page_age: null })) });
  });
  if (text) blocks.push({ type: "text", text });
  calls.forEach((call, at) => blocks.push({ type: "tool_use", id: `toolu_${id}_${at}`, name: call.name, input: call.input ?? {} }));
  const stop = calls.length ? "tool_use" : "end_turn", usage = { input_tokens: 0, output_tokens: 0 };
  const cited = search.flatMap((item) => item.results.filter((result) => result.cited)).map((result) => ({ type: "web_search_result_location", url: result.url, title: result.title, encrypted_index: "relay", cited_text: result.cited }));
  if (body.stream !== true) return new Response(JSON.stringify({ id: `msg_${id}`, type: "message", role: "assistant", stop_reason: stop, content: blocks, usage }), { status: 200, headers: { "content-type": "application/json" } });
  const events = [{ type: "message_start", message: { id: `msg_${id}`, type: "message", role: "assistant", content: [], usage } }];
  blocks.forEach((block, index) => {
    const raw = block.input ? JSON.stringify(block.input) : null;
    events.push({ type: "content_block_start", index, content_block: block.type === "text" ? { type: "text", text: "" } : raw !== null ? { ...block, input: {} } : block });
    if (block.type === "text") { events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } }); for (const citation of cited) events.push({ type: "content_block_delta", index, delta: { type: "citations_delta", citation } }); }
    if (raw !== null) events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: raw } });
    events.push({ type: "content_block_stop", index });
  });
  events.push({ type: "message_delta", delta: { stop_reason: stop }, usage: { ...usage, ...(search.length ? { server_tool_use: { web_search_requests: search.length } } : {}) } }, { type: "message_stop" });
  return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
}
