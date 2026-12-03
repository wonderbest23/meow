import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { AGENT_RECIPES } from "../../lib/agent/recipes";
import { urlAllowed } from "../../lib/agent/run/guard";
import { LocalChromeDriver } from "./local-chrome-driver";
import { chromeArgs } from "./remote/main";
import { targetOf } from "./remote/core";
import { createWorkspace } from "./workspace";

/*
 * 첫 화면 열어 보기(확인용) — 작업 설명서에 있는 사이트의 첫 화면만 열어 캡처 한 장을 남긴다. 아무것도 누르거나 입력하지 않는다.
 *   node probe.mjs <주소> <캡처 파일>      컨테이너 안 크롬에서 한글 글꼴이 깨지지 않는지 볼 때 쓴다(ops/agent-runner/README.md)
 */
async function main(): Promise<number> {
  const [url, out] = process.argv.slice(2);
  const allow = AGENT_RECIPES.flatMap((recipe) => targetOf(recipe)?.allow ?? []);
  if (!url || !out || !urlAllowed(url, allow)) { console.error("작업 설명서(ready)에 있는 사이트의 주소와 캡처 파일 자리를 주세요"); return 2; }
  const workspace = await createWorkspace("probe", `p${Date.now().toString(36)}`);
  const driver = new LocalChromeDriver({ profileDir: workspace.profileDir, extraArgs: chromeArgs(process.env) });
  try {
    await driver.open();
    await driver.goto(url);
    await new Promise((resolve) => setTimeout(resolve, 6000));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, await driver.screenshot());
    console.log(`열림: ${await driver.title()} — 캡처 ${out}`);
    return 0;
  } catch { console.error("첫 화면을 열지 못했어요"); return 1; }
  finally { await driver.close(); await workspace.dispose().catch(() => {}); }
}

main().then((code) => process.exit(code));
