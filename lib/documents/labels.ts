/* 서류 카드의 '해당할 때만' 글 — 화면 부품(components/work-checklist-card.tsx)도 읽으므로 가벼운 파일에 따로 둔다(서류 표를 화면 묶음에 싣지 않게). 쓰임: lib/documents/card.ts */
export const OPTIONAL_HEAD = "해당할 때만 — 내 경우가 아니면 안 챙겨도 돼요";
export const OPTIONAL_COUNT = "해당할 때만";
export const skippedLine = (names: readonly string[]) => `해당 없어서 뺐어요: ${names.join(" · ")}`;
