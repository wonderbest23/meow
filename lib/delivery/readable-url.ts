/** 파일에 찍는 출처 주소 — '%EB%B6…' 로 바뀐 한글을 되돌린다. 바뀐 채로 찍으면 한 칸이 여섯 줄을 차지하고 옆 칸이 눌린다. 되돌린 주소도 주소창에 그대로 옮겨 쓸 수 있다 */
export function readableUrl(href: string): string {
  try { return decodeURI(href).replace(/\s/g, encodeURIComponent); } catch { return href; }
}
