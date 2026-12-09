import type { Fetch } from "../sms/port";

/*
 * 전자서명 업체를 끼우는 자리 — 흐름(lib/integrations/sign.ts)은 업체를 몰라도 된다. 열쇠는 부를 때마다 받는다.
 *   check     열쇠가 맞는지 — 돈 안 드는 조회(모두싸인: 내 정보)
 *   create    PDF 한 개 + 서명자 한 명(이름 · 카카오톡 휴대폰 또는 메일) + 기한(일) → 업체 문서 번호
 *   status    기다림 / 끝남 / 거절(취소 포함) / 처리 중
 *   download  끝난 서명본 PDF 바이트(업체가 준 내려받기 주소로 — 열쇠를 싣지 않는다)
 */
export type { Fetch };
export type SignKeys = Readonly<Record<string, string>>;
/** via "link" — 자체 서명 링크(lib/sign-link): 받을 곳이 없다(손님이 링크를 직접 건넨다 · contact 는 빈 글). 업체로는 가지 않는다 */
export type Signer = { name: string; via: "kakao" | "email" | "link"; contact: string };
export type SignState = "waiting" | "done" | "declined" | "processing";
export interface SignPort {
  id: string;
  check(keys: SignKeys): Promise<void>;
  create(keys: SignKeys, input: { title: string; pdf: Uint8Array; pages: number; signer: Signer; days: number }): Promise<{ documentId: string }>;
  status(keys: SignKeys, documentId: string): Promise<{ state: SignState }>;
  download(keys: SignKeys, documentId: string): Promise<Uint8Array>;
}
