// 가짜 오늘창업 금고 API(검증 전용 · 이 Mac 에서만) — 작업 서버 컨테이너가 AGENT_VAULT_API_URL 로 부를 대역.
// 규칙은 진짜와 같은 코드(lib/agent/vault-api.ts)가 지킨다: 열쇠(x-agent-key) · 암호문만 · 로그인 상태만 · 256KB · 보관 기간. 저장소만 메모리다.
//   FAKE_VAULT_KEY=<작업 서버 열쇠> node --import tsx ops/agent-runner/fake-vault.mjs [포트=60282]
// GET /api/agent/vault/__dump (열쇠 필요) 는 저장된 줄을 그대로 준다 — 검증이 '평문이 없다'를 볼 때만 쓴다. 운영에 배포되지 않는다.
import { createServer } from "node:http";
import { AGENT_KEY_HEADER, runnerKeyMatches } from "../../lib/agent/remote/token.ts";
import { VAULT_BODY_MAX_BYTES, vaultApi } from "../../lib/agent/vault-api.ts";
import { MemorySealedStore } from "../../lib/agent/vault-sealed/store.ts";

const PORT = Number(process.argv[2] || 60282);
const KEY = process.env.FAKE_VAULT_KEY ?? "";
if (KEY.length < 32) { console.error("FAKE_VAULT_KEY(작업 서버 열쇠, 32자 이상)를 주세요"); process.exit(2); }
const store = new MemorySealedStore();
let calls = 0;

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://vault");
  const send = (status, body) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
  const key = req.headers[AGENT_KEY_HEADER] ?? null;
  if (url.pathname === "/api/agent/vault/__dump") return runnerKeyMatches(KEY, key) ? send(200, { calls, rows: store.dump() }) : send(401, { error: "unauthorized" });
  if (url.pathname !== "/api/agent/vault/items") return send(404, { error: "not_found" });
  let raw = "", tooLarge = false;
  for await (const chunk of req) { raw += chunk; if (raw.length > VAULT_BODY_MAX_BYTES) { tooLarge = true; break; } }
  let body = null;
  try { body = raw && !tooLarge ? JSON.parse(raw) : null; } catch { body = null; }
  calls++;
  const result = await vaultApi({ method: req.method ?? "GET", key: typeof key === "string" ? key : null, query: url.searchParams, body, tooLarge }, { env: { AGENT_RUNNER_KEY: KEY }, store });
  send(result.status, result.body);
}).listen(PORT, "127.0.0.1", () => console.log(`가짜 금고 API: http://127.0.0.1:${PORT}/api/agent/vault`));
