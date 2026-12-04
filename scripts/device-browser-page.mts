import { writeFileSync } from "node:fs";
import { PAGE_AGENT_SOURCE } from "../lib/agent/device/page-agent";

/*
 * 기기 안 브라우저 화면 스크립트를 앱 부품(mobile/plugins/device-browser) 안에 쓴다 — iOS · 안드로이드가 같은 글 하나.
 * lib/agent/device/page-agent.ts 를 고치면 이것을 다시 돌린다: node --import tsx scripts/device-browser-page.mts
 * 규칙 시험(scripts/device-browser.test.ts)이 두 파일이 원본과 한 글자도 다르지 않은지 본다.
 */
const root = new URL("../mobile/plugins/device-browser/", import.meta.url);
for (const path of ["ios/Sources/DeviceBrowserPlugin/page-agent.js", "android/src/main/assets/page-agent.js"]) {
  writeFileSync(new URL(path, root), `${PAGE_AGENT_SOURCE}\n`);
  console.log(`썼어요: mobile/plugins/device-browser/${path}`);
}
