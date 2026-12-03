import { createServer, type IncomingMessage, type Server } from "node:http";
import { findRecipe } from "../../lib/agent/recipes";

/*
 * 가짜 신청 사이트(시연 · 통합 시험용) — 로그인(아무 아이디 · 비밀번호나 통과) → 신청서 → [제출] → 접수 번호.
 * 진짜 사이트처럼 로그인 상태를 쿠키로 기억한다: 로그인하지 않고 신청서를 열면 로그인 화면으로 보낸다.
 * 신청서 칸 이름은 사업자등록 작업 설명서(lib/agent/recipes.ts)에서 가져온다.
 */
export const FAKE_SITE_PORT = 60312;
export const FAKE_SITE = `127.0.0.1:${FAKE_SITE_PORT}`;
export type FakeSubmission = { receipt: string; values: Record<string, string> };

const esc = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const page = (title: string, body: string) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.5 -apple-system,"Apple SD Gothic Neo",sans-serif;background:#f3f5f9;color:#1c2430}
header{padding:14px 16px;background:#1f4fa8;color:#fff;font-weight:700}main{padding:16px;max-width:480px;margin:0 auto}
form{display:grid;gap:12px;padding:16px;border-radius:12px;background:#fff;border:1px solid #dfe5ee}label{display:grid;gap:4px;font-size:14px;font-weight:600}
input,select{width:100%;height:44px;padding:0 12px;border:1px solid #b9c3d3;border-radius:8px;font:inherit;font-weight:400;background:#fff;color:#1c2430}
button{height:48px;border:0;border-radius:8px;background:#1f4fa8;color:#fff;font:inherit;font-weight:700}h1{font-size:20px;margin:0 0 12px}.no{font-size:22px;font-weight:800;color:#1f4fa8}small{color:#5b6677;font-weight:400}
</style></head><body><header>가짜 민원 신청(시험용)</header><main>${body}</main></body></html>`;

async function formBody(req: IncomingMessage): Promise<Record<string, string>> {
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 100_000) break; }
  return Object.fromEntries(new URLSearchParams(raw));
}

export function startFakeSite(port = FAKE_SITE_PORT): Promise<{ server: Server; submissions: FakeSubmission[]; logins: { count: number }; close(): Promise<void> }> {
  const recipe = findRecipe("biz-registration")!;
  const sessions = new Set<string>();
  const submissions: FakeSubmission[] = [];
  const logins = { count: 0 };
  let counter = 100;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${FAKE_SITE}`);
    const sid = /(?:^|;\s*)sid=([a-z0-9]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
    const html = (status: number, body: string) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); res.end(body); };
    const go = (to: string, cookie?: string) => { res.writeHead(303, { location: to, ...(cookie ? { "set-cookie": cookie } : {}) }); res.end(); };
    if (url.pathname === "/login" && req.method === "POST") {
      await formBody(req); // 아무 값이나 통과 — 받은 값은 쓰지도 남기지도 않는다
      const next = Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessions.add(next); logins.count++;
      return go("/apply", `sid=${next}; Path=/; HttpOnly; Max-Age=3600; SameSite=Lax`);
    }
    if (url.pathname === "/login") return html(200, page("로그인", `<h1>로그인</h1><form method="post" action="/login"><label>아이디<input name="userId" autocomplete="username" required></label><label>비밀번호<input name="userPw" type="password" autocomplete="current-password" required></label><button type="submit">로그인</button></form>`));
    if (!sessions.has(sid)) return go("/login");
    if (url.pathname === "/apply" && req.method === "POST") {
      const values = await formBody(req);
      const receipt = `OS-2026-${String(++counter).padStart(6, "0")}`;
      submissions.push({ receipt, values });
      return go(`/done?no=${receipt}`);
    }
    if (url.pathname === "/done") {
      const found = submissions.find((item) => item.receipt === url.searchParams.get("no"));
      return html(found ? 200 : 404, page("접수 완료", found ? `<h1>신청이 접수되었습니다</h1><p>접수 번호: <span class="no">${esc(found.receipt)}</span></p><p><small>처리 결과는 며칠 안에 안내됩니다.</small></p>` : "<h1>접수 내역이 없습니다</h1>"));
    }
    if (url.pathname === "/apply" || url.pathname === "/") {
      const rows = recipe.fields.map((field, index) => {
        const name = `f${index}`;
        if (field.vaultKey === "taxType") return `<label>${esc(field.label)}<select name="${name}"><option value="">선택</option><option>간이과세</option><option>일반과세</option><option>면세</option></select></label>`;
        return `<label>${esc(field.label)}<input name="${name}" autocomplete="off"${field.customerOnly ? ' placeholder="본인이 직접 입력"' : ""}></label>`;
      }).join("");
      return html(200, page("사업자등록 신청", `<h1>사업자등록 신청</h1><form method="post" action="/apply">${rows}<button type="submit">제출</button></form>`));
    }
    html(404, page("없는 화면", "<h1>없는 화면</h1>"));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ server, submissions, logins, close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }) }));
  });
}
