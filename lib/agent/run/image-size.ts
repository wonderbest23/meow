/*
 * 화면 그림의 종류와 크기 — 머리 바이트만 읽는다. 서버 브라우저는 PNG, 손님 휴대폰 안 브라우저(앱 부품의 shot)는 JPEG 를 보낸다.
 * 두뇌(claude-brain.ts)는 이 함수로 읽은 그림만 Claude 에게 보낸다 — 종류를 못 읽으면 그림 없이 요소 목록만 간다.
 * 2026-12-07 운영: PNG 만 읽던 탓에 기기 안 브라우저의 JPEG 가 한 번도 두뇌에 가지 않았다(두뇌가 끝말에 '화면을 직접 볼 수 없어서'라고 적었다).
 * 규칙 시험: scripts/run-finish-words.test.ts '드라이버가 주는 그림은 모두 두뇌에 간다'
 * 이 파일은 다른 파일을 가져오지 않는다.
 */
export type ImageKind = "image/png" | "image/jpeg";
export type ImageInfo = { width: number; height: number; mediaType: ImageKind };

export function imageInfo(bytes: Uint8Array | null | undefined): ImageInfo | null {
  if (!bytes || bytes.length < 24) return null;
  // PNG: 89 50 4E 47 · IHDR 의 너비 · 높이(16~23)
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const at = (i: number) => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    const width = at(16), height = at(20);
    return width > 0 && height > 0 ? { width, height, mediaType: "image/png" } : null;
  }
  // JPEG: FF D8 · 토막(FF xx 길이)을 따라가다 SOF(C0~CF, C4 · C8 · CC 제외)에서 높이 · 너비
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const length = (bytes[i + 2] << 8) | bytes[i + 3];
      if (length < 2) return null;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = (bytes[i + 5] << 8) | bytes[i + 6], width = (bytes[i + 7] << 8) | bytes[i + 8];
        return width > 0 && height > 0 ? { width, height, mediaType: "image/jpeg" } : null;
      }
      i += 2 + length;
    }
  }
  return null;
}
