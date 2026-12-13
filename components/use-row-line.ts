"use client";

import { useCallback, useState } from "react";

/*
 * 줄 단추의 결과 한 줄 — 누른 줄 하나에만 둔다(카드 끝 공용 한 줄로 보내지 않는다). 다른 줄을 누르면 그 줄로 옮겨 가고, 성공하면 지운다.
 * 2026-12-13 운영(iOS 앱 375px): 서류 카드 첫 줄 [있어요]의 실패 한 줄이 카드 맨 아래(화면 밖)에 떠, 손님 눈에는 눌러도 아무 일도 없었다.
 * 이 훅은 자리(어느 줄)만 정한다 — 한 줄의 글자 크기 · 색은 카드마다 원래 쓰던 상태 한 줄 그대로. 카드 전체 단추의 결과는 그 단추 곁(이 훅을 쓰지 않는다).
 * 쓰는 카드: 서류 카드 · 연결 카드 목록(자리는 연결 일의 connectionId) · 선택지 카드 · 로그인 카드 소셜 단추. 규칙 시험 scripts/rule-row-action-feedback.test.ts
 */
export type RowLine = {
  /** 그 줄의 한 줄(없으면 빈 글) */
  at(row: string): string;
  /** 그 줄에 한 줄 — 빈 글이면 지운다. 다른 줄의 한 줄은 지워진다 */
  say(row: string, text: string): void;
  clear(): void;
};

export function useRowLine(): RowLine {
  const [line, setLine] = useState<{ row: string; text: string } | null>(null);
  const say = useCallback((row: string, text: string) => setLine(text ? { row, text } : null), []);
  const clear = useCallback(() => setLine(null), []);
  return { at: (row) => (line && line.row === row ? line.text : ""), say, clear };
}
