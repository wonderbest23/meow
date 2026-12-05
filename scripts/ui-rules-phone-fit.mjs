/*
 * 화면 규칙 — 소개 화면 휴대폰 판 속 화면은 '진짜 휴대폰 화면 한 장'이다(2026-12-05 사장님: "목업데이터가 짤린상태로보여서 … 화면을 억지로 넣은것같잖아").
 *   ① 판 안 장면은 실측 표의 화면 논리 크기(intro/intro.phone.screen.width · height — 짐작 375 × 812)로 그린 진짜 화면 하나를 통째로 줄인 것 — 그림을 판에 맞춰 잘라(object-fit: cover) 넣지 않는다
 *   ② 장면 안 모든 요소가 판 안쪽 화면 상자(테두리 안) 안에 있다 — 넘침 · 잘림 없음
 *   ③ 내용(꽉 찬 바탕 띠가 아닌 것 — 단추 · 말풍선 · 입력칸 · 글자 · 아이콘)은 판의 둥근 모서리에 먹히지 않는다
 *   ④ 글이 제 상자를 넘쳐 잘리지 않는다(넘침 숨김 · 말줄임) · 대화 칸이 넘쳐 위가 가려지지 않는다
 * 폴더 규칙 scripts/ui-rules.d/intro-phone-fit.mjs 가 375(휴대폰) · 1440(넓은 화면)에서 알약 넷을 하나씩 골라 답까지 뜬 장면마다 부른다.
 */

/** 화면 안에서 돈다 — 위반 글 목록. size = 실측 표의 화면 논리 크기 { width, height }(intro/intro.phone.screen.* — 부르는 쪽이 mv 로 읽어 넘긴다) */
export const PHONE_FIT = (size) => {
  const out = [], cs = (el) => getComputedStyle(el);
  const name = (el) => {
    const data = [...el.attributes].filter((a) => a.name.startsWith("data-") && a.name !== "data-on").map((a) => a.name.slice(5)).slice(0, 2).join(",");
    const text = (el.innerText || el.getAttribute?.("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 14);
    return `${el.tagName.toLowerCase()}${data ? `[${data}]` : ""}${text ? `'${text}'` : ""}`;
  };
  const phones = [...document.querySelectorAll("[data-intro-phone]")];
  if (!phones.length) return ["휴대폰 판([data-intro-phone])이 없어요"];
  for (const phone of phones) {
    const r = phone.getBoundingClientRect(), s = cs(phone);
    const bl = parseFloat(s.borderLeftWidth), bt = parseFloat(s.borderTopWidth), br = parseFloat(s.borderRightWidth), bb = parseFloat(s.borderBottomWidth);
    const inner = { left: r.left + bl, top: r.top + bt, right: r.right - br, bottom: r.bottom - bb };
    const W = inner.right - inner.left;
    const radius = Math.max(0, parseFloat(s.borderTopLeftRadius) - Math.max(bl, bt));
    /* 둥근 안쪽 상자 안의 점인가(모서리 원 밖이면 먹힌다) */
    const inside = (x, y) => {
      const cx = Math.min(Math.max(x, inner.left + radius), inner.right - radius), cy = Math.min(Math.max(y, inner.top + radius), inner.bottom - radius);
      return Math.hypot(x - cx, y - cy) <= radius + 0.75;
    };
    const screens = [...phone.querySelectorAll(":scope > [data-on]")];
    if (screens.length !== 1) out.push(`보이는 장면이 ${screens.length}개(하나여야)`);
    for (const screen of screens) {
      if (screen.tagName === "IMG") {
        const box = screen.getBoundingClientRect(), natural = screen.naturalWidth / Math.max(1, screen.naturalHeight), shown = box.width / Math.max(1, box.height);
        if (cs(screen).objectFit === "cover" && Math.abs(natural / shown - 1) > 0.005) out.push(`장면 그림을 판 비율에 맞춰 잘라 넣었어요(그림 ${natural.toFixed(3)} · 판 ${shown.toFixed(3)} — 좌우 ${Math.round((1 - shown / natural) * box.height * natural / 2)}px씩 잘림)`);
        out.push("판 안이 진짜 화면(375 폭 휴대폰 화면 한 장)이 아니라 찍은 그림이에요");
        continue;
      }
      // 바깥 구간의 글 모양이 스며들면 진짜 화면이 아니다 — 말풍선 · 카드 글은 앱처럼 왼쪽 정렬
      for (const el of screen.querySelectorAll("[data-talk-bubble], [data-artifact-card] b")) if (!/^(start|left)$/.test(cs(el).textAlign)) out.push(`${name(el)} 글이 ${cs(el).textAlign} 정렬이에요(앱은 왼쪽 — 소개 구간 글 모양이 스며들었어요)`);
      // 논리 크기 = 실측 표(size)와 화면 부품이 밝힌 값(data-screen-size "너비x높이")과 실제 그려진 크기 — 셋이 너비 · 높이 모두 같아야 한다
      const [sw, sh] = (screen.dataset.screenSize || "").split("x").map(Number);
      if (!size || sw !== size.width || sh !== size.height || screen.offsetWidth !== size.width || screen.offsetHeight !== size.height) out.push(`장면 논리 크기 ${screen.offsetWidth} × ${screen.offsetHeight}(밝힌 값 ${screen.dataset.screenSize || "없음"}) ≠ 실측 표 ${size?.width} × ${size?.height} — 진짜 휴대폰 화면 한 장이 아니에요`);
      for (const el of [screen, ...screen.querySelectorAll("*")]) {
        const b = el.getBoundingClientRect();
        if (b.width < 0.5 || b.height < 0.5 || cs(el).visibility === "hidden" || Number(cs(el).opacity) === 0) continue;
        if (b.left < inner.left - 0.75 || b.top < inner.top - 0.75 || b.right > inner.right + 0.75 || b.bottom > inner.bottom + 0.75) {
          out.push(`${name(el)} 이(가) 판 안쪽 화면 밖으로 나가요(${Math.round(b.left - inner.left)},${Math.round(b.top - inner.top)} ~ ${Math.round(b.right - inner.left)},${Math.round(b.bottom - inner.top)} · 화면 ${Math.round(W)} × ${Math.round(inner.bottom - inner.top)})`);
          continue;
        }
        // 꽉 찬 바탕 띠(화면 · 탭 줄 바탕 · 위 흐림)는 모서리까지 가는 것이 맞다 — 내용만 본다
        if (b.width < W * 0.99) {
          const corners = [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]];
          if (!corners.every(([x, y]) => inside(x, y))) out.push(`${name(el)} 이(가) 판의 둥근 모서리에 먹혀요`);
        }
        if (el instanceof HTMLElement && el.clientWidth > 0) {
          const st = cs(el), clipX = /hidden|clip|auto|scroll/.test(st.overflowX), clipY = /auto|scroll/.test(st.overflowY); // 세로는 스크롤 칸(대화 칸)만 — 숨김 칸의 ::before 누르는 자리 넓힘이 scrollHeight 를 키운다
          if (clipX && el.scrollWidth > el.clientWidth + 1) out.push(`${name(el)} 의 글이 옆으로 넘쳐 잘려요(${el.scrollWidth} > ${el.clientWidth})`);
          if (clipY && el.tagName !== "TEXTAREA" && el.scrollHeight > el.clientHeight + 1) out.push(`${name(el)} 의 내용이 넘쳐 가려져요(${el.scrollHeight} > ${el.clientHeight})`);
        }
      }
    }
  }
  return [...new Set(out)];
};
