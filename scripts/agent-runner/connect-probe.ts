import { mkdirSync, writeFileSync } from "node:fs";
import { AGENT_CONNECTIONS, blockedScreen } from "../../lib/agent/connections";
import { LocalChromeDriver } from "./local-chrome-driver";
import { startDisplay } from "./remote/display";
import { createWorkspace } from "./workspace";

/*
 * 연결 목록의 로그인 화면 열어 보기(확인용) — lib/agent/connections.ts 의 verified · probe 를 채울 때만 쓴다.
 * 로그인 시작 주소를 한 번 열고 6초 뒤 화면을 읽는다. 아무것도 누르거나 입력하지 않는다. 막는 사이트(blocked)는 열지 않는다.
 * 위장 옵션은 없다 — 엔진과 같은 드라이버 그대로(창 없는 크롬 / 화면 있는 보통 크롬).
 *   node --import tsx scripts/agent-runner/connect-probe.ts --mode=headless|headed [--only=naver,coupang-wing] [--url=이름=https://…] [--out=<저장소 밖 폴더>]
 * 사이트에 부담을 주지 않게 한 사이트를 한 방식으로 한 번만 연다. 결과는 한 줄씩(JSON).
 */
const arg = (name: string) => process.argv.find((item) => item.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const mode = arg("mode") === "headed" ? "headed" : "headless";
  const only = arg("only")?.split(",").filter(Boolean);
  const out = arg("out");
  const extra = process.argv.filter((item) => item.startsWith("--url=")).map((item) => { const [id, ...rest] = item.slice(6).split("="); return { id, url: rest.join("=") }; });
  const targets = extra.length ? extra : AGENT_CONNECTIONS.filter((item) => item.status !== "blocked" && (!only || only.includes(item.id))).map((item) => ({ id: item.id, url: item.loginUrl }));
  if (out) mkdirSync(out, { recursive: true });
  // 서버(컨테이너)에서 화면 있는 크롬으로 볼 때는 가상 화면을 먼저 띄운다
  const display = mode === "headed" ? await startDisplay(process.env) : null;
  if (mode === "headed" && !display) { console.log(JSON.stringify({ mode, error: "가상 화면이 뜨지 않아요" })); return; }
  for (const target of targets) {
    if (!/^https:\/\//.test(target.url)) { console.log(JSON.stringify({ id: target.id, mode, error: "https 주소가 아니에요" })); continue; }
    const workspace = await createWorkspace("probe", `c${Date.now().toString(36)}`);
    const driver = new LocalChromeDriver({ profileDir: workspace.profileDir, headless: mode === "headless", viewport: { width: 412, height: 760 }, extraArgs: ["--lang=ko-KR", ...(process.env.AGENT_CHROME_SANDBOX === "off" ? ["--no-sandbox"] : [])] });
    try {
      await driver.open();
      await driver.goto(target.url);
      await new Promise((resolve) => setTimeout(resolve, 6000));
      const read = await driver.read();
      const text = read.text.replace(/\s+/g, " ").trim();
      const password = read.elements.some((el) => el.inputType === "password");
      const inputs = read.elements.filter((el) => el.kind === "input").length;
      const status = driver.lastStatus;
      const blocked = (status !== null && status >= 400) || blockedScreen({ title: await driver.title(), text });
      if (out) writeFileSync(`${out}/${target.id}-${mode}.png`, await driver.screenshot());
      console.log(JSON.stringify({ id: target.id, mode, status, result: blocked ? "blocked" : "ok", finalUrl: await driver.url(), title: await driver.title(), password, inputs, text: text.slice(0, 160) }));
    } catch { console.log(JSON.stringify({ id: target.id, mode, error: "열지 못했어요" })); }
    finally { await driver.close(); await workspace.dispose().catch(() => {}); }
  }
  await display?.stop();
}

main().then(() => process.exit(0), () => process.exit(1));
