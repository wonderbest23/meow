/*
 * 단추 · 칸 이름 정규화 — 안전 판정(guard.ts 의 되돌리기 어려운 단추 표 · 비밀 칸 낱말) 전에 이름을 한 곳에서 같은 모양으로 만든다.
 *   1) NFKC(전각 'Ｃｈｅｃｋｏｕｔ' → 'Checkout') · 2) 보이지 않는 글자(폭 없는 빈칸 · 소프트 하이픈) 빼기 · 3) 모든 빈칸(줄 바꿈 안 되는 빈칸 · 전각 빈칸 …)을 빈칸 하나로 ·
 *   4) 소문자 · 5) 글자 하나짜리 토막이 둘 이상 이어지면 붙인다('결 제 하 기' → '결제하기', 'C h e c k o u t' → 'checkout')
 * 서버(guard.ts)는 normalizeLabel, 손님 휴대폰 안 브라우저의 화면 스크립트(lib/agent/device/page-agent.ts)는 NORMALIZE_JS(같은 규칙의 옛 문법 글)를 쓴다.
 * 두 쪽이 같은 답을 내는지는 규칙 시험(scripts/agent-guard-attack-table.test.ts '정규화 두 쪽')이 본다.
 */
const INVISIBLE = /[​-‍⁠﻿­]/g;
const SINGLE = /^[a-z가-힣ㄱ-ㆎ]$/;

export function normalizeLabel(text: string | null | undefined): string {
  let s = String(text ?? "");
  s = s.normalize("NFKC").replace(INVISIBLE, "").replace(/\s+/g, " ").trim().toLowerCase();
  const tokens = s.split(" "), out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (SINGLE.test(tokens[i]) && i + 1 < tokens.length && SINGLE.test(tokens[i + 1])) {
      let run = tokens[i];
      while (i + 1 < tokens.length && SINGLE.test(tokens[i + 1])) run += tokens[++i];
      out.push(run);
    } else out.push(tokens[i]);
  }
  return out.join(" ");
}

/** 같은 규칙의 옛 문법 글(function 식) — 화면 스크립트 안에 그대로 들어간다 */
export const NORMALIZE_JS = String.raw`function (text) {
    var s = String(text == null ? "" : text);
    if (typeof s.normalize === "function") s = s.normalize("NFKC");
    s = s.replace(/[​-‍⁠﻿­]/g, "").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").toLowerCase();
    var one = /^[a-z가-힣ㄱ-ㆎ]$/, tokens = s.split(" "), out = [];
    for (var i = 0; i < tokens.length; i++) {
      if (one.test(tokens[i]) && i + 1 < tokens.length && one.test(tokens[i + 1])) {
        var run = tokens[i];
        while (i + 1 < tokens.length && one.test(tokens[i + 1])) run += tokens[++i];
        out.push(run);
      } else out.push(tokens[i]);
    }
    return out.join(" ");
  }`;
