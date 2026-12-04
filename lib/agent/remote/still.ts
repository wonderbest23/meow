/*
 * 화면 그림 한 장을 대화 기록에 남길 그림(data 주소)으로 옮긴다.
 * 넘겨받기 화면 그림은 blob 주소이고 그림 두 장 뒤 · 통로가 닫히면 지워진다(lib/agent/remote/live.ts FRAME_WIRE.keepUrls) — 그 주소를 그대로 남기면 답한 승인 카드 · 만료된 브라우저 카드의 썸네일이 빈 그림이 된다.
 * 가져오기(fetch)는 부르는 그 순간에 시작한다(await 앞) — 주소가 곧바로 지워져도 이미 읽기 시작한 그림은 받는다. 실패하면 "" (썸네일 없이 남는다).
 * 그림은 이 기기 메모리에만 둔다(저장하지 않는다 — app/plan/talk/TalkCards.tsx). 규칙 시험: scripts/talk-cards.test.ts
 */
export function stillFrame(src: string, get: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<string> {
  if (!src || src.startsWith("data:")) return Promise.resolve(src);
  let reading: Promise<Response>;
  try { reading = get(src); } catch { return Promise.resolve(""); }
  return reading.then(async (res) => {
    if (!res.ok) return "";
    const blob = await res.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return `data:${blob.type || "image/jpeg"};base64,${btoa(text)}`;
  }).catch(() => "");
}
