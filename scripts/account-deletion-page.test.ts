import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/*
 * 규칙: 계정 삭제 안내는 로그인 없이 열리는 공개 페이지이고, 스토어가 요구하는 네 가지(앱 이름 · 요청 방법 · 지우는 것 · 남기는 것과 기간)가 다 보인다.
 * 안내가 가리키는 앱 안 탈퇴 화면 · 처리방침 주소는 실제로 있는 화면이다(안내만 있고 길이 없는 일이 없게).
 */
const page = readFileSync("app/account-deletion/page.tsx", "utf8");
const text = readFileSync("lib/platform-legal/account-deletion.ts", "utf8");
for (const [word, why] of [["오늘창업", "앱 이름"], ["회원 탈퇴", "앱 안 삭제 방법"], ["mailto:", "로그인 못 할 때 요청 방법"], ["삭제되는 정보", "지우는 데이터"], ["법에 따라 보관하는 정보", "남기는 데이터"], ["3년 또는 5년", "보관 기간"]] as const) assert.ok(text.includes(word), `계정 삭제 안내에 ${why}(${word})가 있다`);
assert.ok(!/getAuthenticatedUser|redirect\(/.test(page), "로그인 없이 열린다(로그인 확인 · 돌려보내기 없음)");
for (const href of text.matchAll(/href: "(\/[^"]*)"/g)) {
  const path = href[1] === "/" ? "app/page.tsx" : `app${href[1]}/page.tsx`;
  assert.ok(existsSync(path), `안내가 가리키는 화면이 있다: ${href[1]}`);
}
// 보관 기간 말은 처리방침의 법정 보존 기간(3년 · 5년)과 맞는다
const legal = readFileSync("lib/platform-legal/domain.ts", "utf8");
assert.ok(/: 5년 \(/.test(legal) && /: 3년 \(/.test(legal), "처리방침의 법정 보존 기간이 3년 · 5년이다");
assert.ok(readFileSync("lib/landing/app-download.ts", "utf8").includes('"/account-deletion"'), "웹에서도 열리는 화면 표에 있다(웹은 앱으로만이어도 스토어 심사가 연다)");
console.log("account-deletion-page: ok");
