/*
 * 서버 브라우저 화면을 팝업 가운데 자리에 맞추는 크기 — 가로 · 세로 어느 쪽도 넘지 않게 같은 비율로 줄인다(조금 키우는 것은 1.5배까지).
 * 비율을 지키므로 누른 자리를 그림 상자 안의 0~1 비율로 보내면 서버 화면의 같은 자리를 가리킨다(넓은 창 — 홈택스 간편인증 — 도 옆으로 넘치지 않는다).
 */
export function fitScreen(frame: { width: number; height: number }, room: { width: number; height: number }, maxWidth = Infinity): { width: number; height: number } {
  if (!(frame.width > 0 && frame.height > 0 && room.width > 0 && room.height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(room.width / frame.width, room.height / frame.height, maxWidth / frame.width, 1.5);
  return { width: Math.floor(frame.width * scale), height: Math.floor(frame.height * scale) };
}

/*
 * 채팅 안 펼침(작업 카드가 대화 흐름 안에 있을 때) — 서버 화면을 높이가 정해진 창(room)으로 들여다본다.
 *   fit    폭 맞춤: 그림 폭을 창 폭에 맞춘다(조금 키우는 것은 1.5배까지). 세로로 넘치는 만큼은 한 손가락으로 밀어 본다
 *   actual 1배: 서버 화면의 점 하나를 화면의 점 하나로. 창보다 넓으면 옆으로도 밀어 본다(넓은 창 — 간편인증 — 의 글자를 읽을 때)
 * 그림을 창 안에서 옮겨도(pan) 누른 자리는 그림 상자 안의 0~1 비율로 보내므로 서버 화면의 같은 자리를 가리킨다(규칙 시험 scripts/talk-screen.test.ts).
 */
export type ScreenZoom = "fit" | "actual";
export type ScreenView = { scale: number; width: number; height: number; maxX: number; maxY: number };
export type ScreenPan = { x: number; y: number };

export function zoomView(frame: { width: number; height: number }, room: { width: number; height: number }, zoom: ScreenZoom): ScreenView {
  if (!(frame.width > 0 && frame.height > 0 && room.width > 0 && room.height > 0)) return { scale: 0, width: 0, height: 0, maxX: 0, maxY: 0 };
  const scale = zoom === "actual" ? 1 : Math.min(room.width / frame.width, 1.5);
  const width = Math.floor(frame.width * scale), height = Math.floor(frame.height * scale);
  return { scale, width, height, maxX: Math.max(0, width - room.width), maxY: Math.max(0, height - room.height) };
}

/** 폭 맞춤이 1배와 눈에 띄게 다를 때만 [확대] 토글을 보인다(서버 화면이 카드보다 넓어 글자가 작아졌을 때) */
export const zoomUseful = (frame: { width: number }, room: { width: number }) => frame.width > 0 && room.width > 0 && room.width / frame.width < 0.9;

export const clampPan = (pan: ScreenPan, view: Pick<ScreenView, "maxX" | "maxY">): ScreenPan => ({ x: Math.min(Math.max(pan.x, 0), view.maxX), y: Math.min(Math.max(pan.y, 0), view.maxY) });

/**
 * 손가락이 (dx, dy)만큼 움직였을 때 — 그림이 손가락을 따라온다(위로 밀면 아래쪽이 보인다). 창 안에서 옮길 수 있는 만큼 옮기고,
 * 끝에 닿아 남은 몫(rest, 화면 점)은 서버 화면을 미는 데 쓴다(부르는 쪽이 scale 로 나눠 서버 화면의 거리로 바꾼다).
 */
export function panBy(pan: ScreenPan, delta: { dx: number; dy: number }, view: Pick<ScreenView, "maxX" | "maxY">): { pan: ScreenPan; rest: { dx: number; dy: number } } {
  const wanted = { x: pan.x - delta.dx, y: pan.y - delta.dy }, next = clampPan(wanted, view);
  // 남은 몫의 방향은 '더 보고 싶은 쪽' — 아래 끝에서 위로 더 밀면 dy 가 양수(서버 화면을 아래로 내린다)
  return { pan: next, rest: { dx: wanted.x - next.x, dy: wanted.y - next.y } };
}

/** 창 안의 한 점(창 왼쪽 위에서 잰 화면 점) → 서버 화면 안의 0~1 비율. 그림 밖이면 가장자리로 */
export function pointInScreen(point: { x: number; y: number }, pan: ScreenPan, view: Pick<ScreenView, "width" | "height">): { x: number; y: number } {
  if (!(view.width > 0 && view.height > 0)) return { x: 0, y: 0 };
  return { x: Math.min(Math.max((point.x + pan.x) / view.width, 0), 1), y: Math.min(Math.max((point.y + pan.y) / view.height, 0), 1) };
}

/**
 * 손가락(또는 커서)이 가리키는 화면 점 → 서버 화면 안의 0~1 비율. <video> 처럼 그림이 상자 안에 비율을 지켜 들어가면(object-fit: contain) 위아래 · 옆에 여백이 생긴다 — 그 여백을 뺀다.
 *   box   그림 상자(getBoundingClientRect)  media  서버 화면의 원래 크기(videoWidth · videoHeight)
 *   fit   contain(여백) · fill(상자에 꽉)   pan · zoom  상자 안에서 그림을 옮긴 거리(화면 점) · 키운 배율(트랙패드 확대 1~4배) — 그림의 왼쪽 위를 기준으로 키우고 pan 만큼 옮긴다
 * inside: 그림 안을 가리켰는가(여백 · 바깥이면 false — 좌표는 가장자리로 붙인다)
 */
export function pointInMedia(client: { x: number; y: number }, box: { left: number; top: number; width: number; height: number }, media: { width: number; height: number }, fit: "contain" | "fill" = "contain", pan: ScreenPan = { x: 0, y: 0 }, zoom = 1): { x: number; y: number; inside: boolean } {
  if (!(box.width > 0 && box.height > 0 && media.width > 0 && media.height > 0 && zoom > 0)) return { x: 0, y: 0, inside: false };
  const scale = fit === "contain" ? Math.min(box.width / media.width, box.height / media.height) : 1;
  const width = fit === "contain" ? media.width * scale : box.width, height = fit === "contain" ? media.height * scale : box.height;
  const left = (box.width - width) / 2, top = (box.height - height) / 2;
  const u = (client.x - box.left - left + pan.x) / (width * zoom), v = (client.y - box.top - top + pan.y) / (height * zoom);
  return { x: Math.min(Math.max(u, 0), 1), y: Math.min(Math.max(v, 0), 1), inside: u >= 0 && u <= 1 && v >= 0 && v <= 1 };
}
