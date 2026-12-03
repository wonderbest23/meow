/*
 * 서버 브라우저 화면을 팝업 가운데 자리에 맞추는 크기 — 가로 · 세로 어느 쪽도 넘지 않게 같은 비율로 줄인다(조금 키우는 것은 1.5배까지).
 * 비율을 지키므로 누른 자리를 그림 상자 안의 0~1 비율로 보내면 서버 화면의 같은 자리를 가리킨다(넓은 창 — 홈택스 간편인증 — 도 옆으로 넘치지 않는다).
 */
export function fitScreen(frame: { width: number; height: number }, room: { width: number; height: number }, maxWidth = Infinity): { width: number; height: number } {
  if (!(frame.width > 0 && frame.height > 0 && room.width > 0 && room.height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(room.width / frame.width, room.height / frame.height, maxWidth / frame.width, 1.5);
  return { width: Math.floor(frame.width * scale), height: Math.floor(frame.height * scale) };
}
