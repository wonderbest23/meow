/*
 * 일감 예시 만들기 — AI 자리에 앉은 쪽의 손(relay-ai.mjs 와 짝). 한 번 부를 때마다 '다음에 답할 것'이나 '손님 화면에 나온 결과'를 보여 주고 끝난다.
 *   node scripts/task-samples/step.mjs --port=60211 --dir=<폴더> say <일감> [손님 말 파일.json]     손님 말 보내기(파일이 없으면 단추가 보내는 첫 문장)
 *   node scripts/task-samples/step.mjs --port=60211 --dir=<폴더> answer < 답.json                  답하기 { "text": "…", "calls": [{ "name", "input" }], "search": [{ "query", "results": [{ "url", "title", "cited" }] }] }
 * <폴더>/ai 에 요청 · 답, <폴더>/state 에 대화가 남는다. 지시문은 <폴더>/prompt-*.md 로 한 번만 적는다.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2), opt = (name) => args.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3);
const [what, id, file] = args.filter((item) => !item.startsWith("--")), DIR = opt("dir"), PORT = opt("port"), HERE = import.meta.dirname;
const AI = join(DIR, "ai"), STATE = join(DIR, "state"), NOW = join(DIR, "now.json"), OPENING = join(HERE, "opening-answers.json");
mkdirSync(AI, { recursive: true }); mkdirSync(STATE, { recursive: true });
const read = (path) => JSON.parse(readFileSync(path, "utf8")), save = (path, value) => { writeFileSync(`${path}.part`, value); renameSync(`${path}.part`, path); };
const opening = read(join(HERE, "shop.json")).opening;
const waiting = () => readdirSync(AI).filter((name) => name.endsWith(".ask.json") && !existsSync(join(AI, name.replace(".ask.", ".answer.")))).sort();
const blocksOf = (message) => (typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content);
const show = (block) => block.type === "text" ? block.text : block.type === "tool_result" ? `[도구 결과] ${typeof block.content === "string" ? block.content : (block.content ?? []).map((item) => item.text ?? `(${item.type})`).join("\n")}` : block.type === "tool_use" ? `[내가 부른 도구] ${block.name} ${JSON.stringify(block.input)}` : `(${block.type})`;

/** 요청 하나를 읽기 좋게 — 지시문 · 도구는 처음 보는 것만 파일로 */
function tell(name) {
  const body = read(join(AI, name)), system = Array.isArray(body.system) ? body.system.map((block) => block.text).join("\n") : String(body.system ?? "");
  const tools = (body.tools ?? []).map((tool) => `## ${tool.name ?? tool.type}\n${tool.description ?? ""}\n입력: ${JSON.stringify(tool.input_schema ?? tool)}`).join("\n\n");
  const mark = createHash("sha1").update(system + tools).digest("hex").slice(0, 8), page = join(DIR, `prompt-${mark}.md`), fresh = !existsSync(page);
  if (fresh) writeFileSync(page, `${system}\n\n# 쓸 수 있는 도구\n${tools || "(없음 — 글만 돌려준다)"}\n`);
  const from = body.messages.findLastIndex((message) => message.role === "assistant");
  console.log(`=== 답할 차례 (${name})\n지시문: ${page}${fresh ? "  ← 처음 보는 지시문. 먼저 읽는다" : ""}${body.output_config?.format ? `\n돌려줄 모양: ${JSON.stringify(body.output_config.format)}` : ""}\n--- 받은 것\n${body.messages.slice(from < 0 ? 0 : from + 1).flatMap(blocksOf).map(show).join("\n\n")}`);
}
/** 처음 한 말(사업 만들기)의 답은 정해 둔 것을 그대로 — 계정마다 같은 사업에서 시작한다 */
function openingAnswer(name) {
  if (!existsSync(OPENING)) return false;
  const body = read(join(AI, name)), said = body.messages.filter((message) => message.role === "user").flatMap(blocksOf).filter((block) => block.type === "text").map((block) => block.text);
  if (!said.includes(opening) || body.messages[0].role !== "user" || body.messages.filter((message) => blocksOf(message).some((block) => block.type === "text" && message.role === "user")).length > 1) return false;
  const done = body.messages.filter((message) => message.role === "assistant").length, answer = read(OPENING)[done];
  if (!answer) return false;
  save(join(AI, name.replace(".ask.", ".answer.")), JSON.stringify(answer));
  return true;
}
async function wait() {
  for (let left = 1200; left > 0; left--) {
    const [name] = waiting();
    if (name) { if (!openingAnswer(name)) return tell(name); }
    else if (existsSync(NOW)) {
      const now = read(NOW), out = existsSync(now.out) ? readFileSync(now.out, "utf8") : "";
      if (out.includes("=== 끝")) return console.log(`=== 손님 화면에 나온 것\n${out}`);
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  console.log("5분 동안 아무 일도 없었다 — 서버 기록을 본다");
}

if (what === "say") {
  const out = join(DIR, `out-${id}-${Date.now()}.txt`), log = openSync(out, "w");
  save(NOW, JSON.stringify({ id, out }));
  spawn("/bin/sh", ["-c", `node --import tsx "${join(HERE, "talk.mts")}" --base=http://127.0.0.1:${PORT} --state="${STATE}" --only=${id} ${file ? `--say="${file}"` : "--first --redo"} < /dev/null 2>&1; echo "=== 끝"`], { detached: true, stdio: ["ignore", log, log] }).unref();
  await wait();
} else if (what === "answer") {
  const [name] = waiting();
  if (!name) throw new Error("답할 것이 없다");
  const answer = JSON.parse(readFileSync(0, "utf8"));
  if (typeof answer.text !== "string" && !answer.calls?.length) throw new Error("text 나 calls 가 있어야 한다");
  save(join(AI, name.replace(".ask.", ".answer.")), JSON.stringify(answer));
  await new Promise((done) => setTimeout(done, 400));
  await wait();
} else if (what === "wait") await wait();
else throw new Error("say · answer · wait 가운데 하나");
