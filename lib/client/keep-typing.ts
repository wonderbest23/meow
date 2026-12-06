/*
 * 입력칸 규칙 — 글을 쓰던 중(글쇠판이 떠 있을 때) 입력칸 안의 단추를 눌러도 글 칸의 초점을 빼앗지 않는다.
 * 초점이 옮겨 가면 휴대폰에서 글쇠판이 내려가며 입력칸이 아래로 움직이고, 그 순간의 누름이 단추를 빗나가 한 번에 눌리지 않는다
 * (2026-12-06 운영 앱: 보내기 원을 두 번 눌러야 보내짐). 누름의 기본 동작(초점 옮기기)만 막고 click 은 그대로 간다.
 * 폼에 한 번 달면 그 안의 단추 전부(첨부 · 받아쓰기 · 보내기 · 뒤에 생길 단추)에 적용된다. 규칙 시험: scripts/composer-keeps-typing.test.ts
 */
type Press = { target: unknown; preventDefault(): void };

export function keepTyping(event: Press) {
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  if (target?.closest?.("button")) event.preventDefault();
}
