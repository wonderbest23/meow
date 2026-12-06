import JSZip from "jszip";
import type { DocFormat } from "./types";

/*
 * 문서 파일의 쪽 수 — 서버 전용(파일 정보 길 GET /api/artifacts/[id]/file?meta=1). 받을 파일을 그대로 그린 바이트에서 읽는다:
 *   PDF  파일 속 쪽 묶음의 수(/Type /Pages … /Count n — lib/delivery/lightweight-pdf.ts 가 적는다)
 *   PPT  파일 속 장(ppt/slides/slideN.xml) 수
 *   워드 · 엑셀  쪽을 알 수 없다(워드는 여는 프로그램이 쪽을 나눈다 · 엑셀은 쪽이 없다) — null, 지어내지 않는다
 * 읽지 못하면 null. 규칙 시험: scripts/talk-doc-card.test.ts
 */
export async function docPages(bytes: Uint8Array, format: DocFormat): Promise<number | null> {
  try {
    if (format === "pdf") {
      const count = Number(Buffer.from(bytes).toString("latin1").match(/\/Type \/Pages [^>]*\/Count (\d+)/)?.[1]);
      return Number.isSafeInteger(count) && count > 0 ? count : null;
    }
    if (format === "pptx") {
      const slides = Object.keys((await JSZip.loadAsync(bytes)).files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length;
      return slides > 0 ? slides : null;
    }
    return null;
  } catch {
    return null;
  }
}
