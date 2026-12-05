/*
 * 화면 규칙 — 머리줄에서 단추처럼 보이는 것은 누를 수 있어야 한다(2026-12-05 사장님: "중앙에 오늘창업 같은버튼이 필요한게맞아? 필요한일이없을것같은데").
 *   단추 모양 = 테두리나 바탕색이 있고 모서리가 둥근(8px 이상 · 알약 · 원) 상자에 글자나 아이콘(svg)이 든 것.
 *   그런 상자는 링크(a[href])나 단추(button)여야 한다 — 눌러도 아무 일 없는 '단추 모양 글자'를 두지 않는다.
 *   그림만 든 둥근 판(대화 상대 캐릭터 · 로고 자리)은 단추 모양으로 보지 않는다.
 * 폴더 규칙 scripts/ui-rules.d/head-button-look.mjs 가 기억 꺼짐(/dev/talk-cards — 기억 스위치 없이 그린 대화 틀) · 기억 켜짐(/plan/talk, 운영자) · 소개 화면 휴대폰 속 화면에서 부른다.
 */

/** 화면 안에서 돈다 — selector 의 머리줄마다 위반 글 목록 */
export const HEAD_LOOK = (selector) => {
  const out = [];
  const heads = [...document.querySelectorAll(selector)];
  if (!heads.length) return [`머리줄(${selector})이 없어요`];
  for (const head of heads) {
    for (const el of head.querySelectorAll("*")) {
      if (el.closest("a[href], button")) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      const s = getComputedStyle(el);
      const filled = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) || s.backgroundImage !== "none";
      const lined = ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== "none");
      const round = s.borderTopLeftRadius.includes("%") || parseFloat(s.borderTopLeftRadius) >= 8;
      if (!(filled || lined) || !round) continue;
      const text = (el.innerText || "").trim(), icon = el.querySelector("svg");
      if (!text && !icon) continue;
      out.push(`머리줄의 '${text || "아이콘"}' 이(가) 단추처럼 생겼는데(${filled ? "바탕" : ""}${filled && lined ? " · " : ""}${lined ? "테두리" : ""} · 둥근 ${s.borderTopLeftRadius}) 링크도 단추도 아니에요(<${el.tagName.toLowerCase()}>)`);
    }
  }
  return out;
};
