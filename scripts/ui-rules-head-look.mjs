/*
 * 화면 규칙 — 머리줄에서 단추처럼 보이는 것은 누를 수 있어야 한다(2026-12-05 사장님: "중앙에 오늘창업 같은버튼이 필요한게맞아? 필요한일이없을것같은데").
 *   단추 모양 = 테두리 · 바탕색 · 그림자 가운데 하나가 있고, 네 모서리 가운데 하나라도 둥근(8px 이상 · %) 상자에 글자나 아이콘(svg)이 든 것.
 *   그런 상자는 링크(a[href])나 단추(button)여야 한다 — 눌러도 아무 일 없는 '단추 모양 글자'를 두지 않는다.
 *   빼는 것: 그림만 든 둥근 판(대화 상대 캐릭터 · 로고 자리), 링크 · 단추를 품은 둥근 묶음(누를 것은 그 안의 단추다).
 * 폴더 규칙 scripts/ui-rules.d/head-button-look.mjs 가 대화 틀을 쓰는 화면 전부(대화 · 둘러보기 · 사람 · 보관함 · 나 · 미니앱 · 로그인 안내)와
 * 상태 한 줄이 뜬 고정 화면, 소개 화면 휴대폰 속 화면에서 부른다.
 */

/** 화면 안에서 돈다 — selector 의 머리줄마다 위반 글 목록 */
export const HEAD_LOOK = (selector) => {
  const out = [];
  const heads = [...document.querySelectorAll(selector)];
  if (!heads.length) return [`머리줄(${selector})이 없어요`];
  for (const head of heads) {
    for (const el of head.querySelectorAll("*")) {
      if (el.closest("a[href], button") || el.querySelector("a[href], button")) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      const s = getComputedStyle(el);
      const filled = !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) || s.backgroundImage !== "none";
      const lined = ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== "none");
      const shadow = s.boxShadow !== "none";
      const corners = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius];
      const round = corners.some((r) => r.includes("%") || parseFloat(r) >= 8);
      if (!(filled || lined || shadow) || !round) continue;
      const text = (el.innerText || "").trim(), icon = el.querySelector("svg");
      if (!text && !icon) continue;
      const look = [filled && "바탕", lined && "테두리", shadow && "그림자"].filter(Boolean).join(" · ");
      out.push(`머리줄의 '${text || "아이콘"}' 이(가) 단추처럼 생겼는데(${look} · 둥근 ${corners.join(" ")}) 링크도 단추도 아니에요(<${el.tagName.toLowerCase()}>)`);
    }
  }
  return out;
};
