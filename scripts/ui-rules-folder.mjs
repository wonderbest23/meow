/*
 * 화면 규칙 폴더 — scripts/ui-rules.d/*.mjs 를 이름 순으로 모두 불러 폭마다(375 · 1440) 새 창에서 돌린다. scripts/ui-rules.mjs 가 본 고리 뒤에 한 번 부른다.
 * 까닭(2026-12-04 밤): PR 마다 ui-rules.mjs 의 규칙 번호(⑭ ⑮)와 부르는 줄이 겹쳐 충돌 → 다시 맞춤 → 검사 9분이 되풀이됐다.
 *
 * 새 화면 규칙 넣는 법 — ui-rules.mjs 는 고치지 않는다:
 *   scripts/ui-rules.d/<이름>.mjs 한 파일(번호 아님 — 소문자 · 숫자 · '-', 첫 글자는 영문자. 예: device-screen.mjs)
 *   export default async function 이름({ page, BASE, width, mobile, check, violations, sleep, inPhoneFrame }) { … }
 *     page        폭마다 새 창(휴대폰 폭은 본 고리처럼 아이폰으로 연다 · 1440 은 휴대폰 틀 안을 본다 — inPhoneFrame). 로그인 등 상태는 규칙이 직접 만든다
 *     check       공통 검사(입력칸 대비 · 가로 넘침) — check(page, "화면 이름", 폭). page 는 inPhoneFrame 으로 감싼 창이어야 한다(공통 검사가 page.top 을 본다)
 *     inPhoneFrame 규칙이 직접 연 창(createBrowserContext → newPage)을 공통 검사에 넘길 때 감싸는 함수 — 감싸지 않으면 '검사 못 함'(…reading 'frames')으로 터진다(2026-12-06 #720)
 *     violations  위반 한 줄씩 push(`${폭}px · 화면 · 무엇`)
 *   규칙이 터지면 '검사 못 함' 위반으로 남고 다음 규칙은 돈다. 시험: scripts/ui-rules-folder.test.ts
 *   규칙이 다른 합성 계정으로 끝나면 실행기가 창을 공용 계정(syn-1) · 빈 기기 저장본으로 되돌린다 — 다음 규칙이 계정 바뀜 새로고침을 맞지 않게
 *   (scripts/ui-rules-account.mjs · 시험 scripts/rule-screen-account-handoff.test.ts)
 */
import { readdirSync } from "node:fs";
import { handBackShared } from "./ui-rules-account.mjs";

export const RULES_DIR = new URL("./ui-rules.d/", import.meta.url);
/** 규칙 파일 이름 — 번호가 아니라 이름 */
export const RULE_FILE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*\.mjs$/;
/** 본 고리(ui-rules.mjs)와 같은 두 폭 */
export const FOLDER_WIDTHS = [375, 1440];
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** 폴더의 규칙을 이름 순으로 — 이름이 틀리거나 기본 내보내기가 함수가 아니면 시작하지 않는다 */
export async function loadFolderRules(dir = RULES_DIR) {
  const files = readdirSync(dir).filter((name) => name.endsWith(".mjs")).sort();
  const rules = [];
  for (const file of files) {
    if (!RULE_FILE.test(file)) throw new Error(`화면 규칙 파일 이름은 번호가 아니라 이름으로(소문자 · 숫자 · '-'): scripts/ui-rules.d/${file}`);
    const mod = await import(new URL(file, dir).href);
    if (typeof mod.default !== "function") throw new Error(`화면 규칙 파일은 기본 내보내기가 함수여야 해요: scripts/ui-rules.d/${file}`);
    rules.push({ name: file.slice(0, -".mjs".length), run: mod.default });
  }
  return rules;
}

/** 폭마다 새 창에서 규칙을 모두 돌린다 — 돈 규칙 이름을 돌려준다 */
export async function runFolderRules({ browser, BASE, check, violations, sleep, inPhoneFrame, rules }) {
  const list = rules ?? await loadFolderRules();
  for (const width of FOLDER_WIDTHS) {
    const mobile = width < 800;
    const context = await browser.createBrowserContext();
    try {
      const page = inPhoneFrame(await context.newPage());
      if (mobile) await page.setUserAgent(IPHONE);
      await page.setViewport({ width, height: mobile ? 812 : 900, isMobile: mobile, hasTouch: mobile });
      // 본 고리와 다른 주소로 — 요청 한도를 나눠 쓴다
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.98.${width % 250}.1` });
      for (const rule of list) {
        try { await rule.run({ page, BASE, width, mobile, check, violations, sleep, inPhoneFrame }); }
        catch (error) { violations.push(`${width}px · ${rule.name} · 검사 못 함: ${String(error?.message ?? error).slice(0, 160)}`); }
        // 다음 규칙은 같은 폭에서 시작한다(규칙이 412 등으로 바꿔 놓아도)
        await page.setViewport({ width, height: mobile ? 812 : 900, isMobile: mobile, hasTouch: mobile }).catch(() => {});
        // 다음 규칙은 공용 계정 · 그 계정 저장본에서 시작한다 — 규칙이 다른 계정으로 끝났으면 손님 로그아웃처럼 되돌린다(scripts/ui-rules-account.mjs)
        await handBackShared(page, BASE).catch((error) => violations.push(`${width}px · ${rule.name} 뒤 · 다음 규칙에 공용 계정을 넘기지 못했어요: ${String(error?.message ?? error).slice(0, 120)}`));
      }
    } finally { await context.close(); }
  }
  const names = list.map((rule) => rule.name);
  console.log(`폴더 규칙(scripts/ui-rules.d): ${names.join(", ") || "없음"}`);
  return names;
}
