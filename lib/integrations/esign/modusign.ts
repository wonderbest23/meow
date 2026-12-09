import { toBase64 } from "../../agent/vault-sealed/crypto";
import { IntegrationError, vendorJson, type Fetch } from "../sms/port";
import type { SignPort, SignState } from "./port";

/*
 * 모두싸인 — 공식 문서(developers.modusign.co.kr, 2026-12-08 읽음 · 문서의 OpenAPI 정의)에서 확인한 끝점만 쓴다.
 *   인증      docs/api-key로-요청하기: "Authorization: Basic base64(가입 메일:API KEY)"
 *   확인      reference/usercontroller_getuser: GET /user → { id, name, email }
 *   요청      reference/documentcontroller_create: POST /documents { title, file: { base64, extension: "pdf" }, participants: [{ name, signingOrder: 1,
 *             signingMethod: { type: KAKAO | EMAIL, value }, signingDuration(분), fields: [SIGNATURE 하나] }] } → 문서 정보(id)
 *             서명 자리는 마지막 쪽 오른쪽 아래 한 칸(좌표 0~1 비율 — 문서의 CoordinatePosition · Size 범위). 파일 업로드 API 대신 base64 를 쓴다(문서는 업로드를 권장 — 작은 PDF 라 한 번에)
 *   상태      reference/documentcontroller_getdocument: GET /documents/{id} → status(ON_GOING · COMPLETED · ABORTED · ON_PROCESSING · …)
 *   서명본    같은 답의 file.downloadUrl(유효 10분) — 이 주소에는 열쇠를 싣지 않는다(업체 저장소 주소)
 */
export const MODUSIGN_BASE = "https://api.modusign.co.kr";
const encoder = new TextEncoder();
export const modusignAuthorization = (email: string, apiKey: string) => `Basic ${toBase64(encoder.encode(`${email}:${apiKey}`))}`;
const STATE: Record<string, SignState> = { COMPLETED: "done", ABORTED: "declined", ON_GOING: "waiting", MODIFYING: "waiting", APPROVAL_PENDING: "waiting", SCHEDULED: "waiting", DRAFT: "waiting", ON_PROCESSING: "processing", PROCESSING_FAILED: "declined" };
const DOC_ID = /^[A-Za-z0-9_-]{6,80}$/;

export function modusignPort(fetcher: Fetch): SignPort {
  const call = async (keys: Readonly<Record<string, string>>, method: "GET" | "POST", path: string, body?: unknown) => {
    if (!keys.email || !keys.apiKey) throw new IntegrationError("bad_key", "열쇠가 없어요.");
    let response: Response;
    try {
      response = await fetcher(`${MODUSIGN_BASE}${path}`, { method, headers: { Authorization: modusignAuthorization(keys.email, keys.apiKey), Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch { throw new IntegrationError("vendor_down", "업체에 닿지 못했어요. 잠시 뒤 다시 해 주세요."); }
    return vendorJson(response);
  };
  return {
    id: "modusign",
    async check(keys) { await call(keys, "GET", "/user"); },
    async create(keys, input) {
      const out = await call(keys, "POST", "/documents", {
        title: input.title,
        file: { base64: toBase64(input.pdf), extension: "pdf" },
        participants: [{
          type: "SIGNER", name: input.signer.name, signingOrder: 1, locale: "ko", signingDuration: input.days * 24 * 60,
          signingMethod: { type: input.signer.via === "kakao" ? "KAKAO" : "EMAIL", value: input.signer.contact },
          fields: [{ type: "SIGNATURE", required: true, signatureTypes: ["SIGN", "STAMP"], position: { x: 0.62, y: 0.84, page: Math.max(1, input.pages) }, size: { width: 0.26, height: 0.08 } }],
        }],
      }) as { id?: unknown };
      const documentId = typeof out?.id === "string" ? out.id : "";
      if (!DOC_ID.test(documentId)) throw new IntegrationError("vendor_down", "업체 답을 읽지 못했어요.");
      return { documentId };
    },
    async status(keys, documentId) {
      if (!DOC_ID.test(documentId)) throw new IntegrationError("vendor_refused", "문서 번호가 맞지 않아요.");
      const out = await call(keys, "GET", `/documents/${encodeURIComponent(documentId)}`) as { status?: unknown };
      return { state: STATE[typeof out?.status === "string" ? out.status : ""] ?? "processing" };
    },
    async download(keys, documentId) {
      if (!DOC_ID.test(documentId)) throw new IntegrationError("vendor_refused", "문서 번호가 맞지 않아요.");
      const out = await call(keys, "GET", `/documents/${encodeURIComponent(documentId)}`) as { status?: unknown; file?: { downloadUrl?: unknown } };
      const url = typeof out?.file?.downloadUrl === "string" ? out.file.downloadUrl : "";
      if (out?.status !== "COMPLETED" || !/^https:\/\//.test(url)) throw new IntegrationError("vendor_refused", "아직 서명이 끝나지 않았어요.");
      let response: Response;
      try { response = await fetcher(url, { method: "GET" }); } catch { throw new IntegrationError("vendor_down", "서명본을 받지 못했어요."); }
      if (!response.ok) throw new IntegrationError("vendor_down", "서명본을 받지 못했어요.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-" || bytes.length > 20 * 1024 * 1024) throw new IntegrationError("vendor_down", "서명본 모양이 맞지 않아요.");
      return bytes;
    },
  };
}
