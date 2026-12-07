import { NextResponse } from "next/server";
import { artifactApiGate, NO_STORE, notFound, versionParam } from "../../../../../lib/artifacts/api";
import { docPreviewSpec } from "../../../../../lib/artifacts/doc-card";
import { docPages } from "../../../../../lib/artifacts/doc-meta";
import { isDocFormat } from "../../../../../lib/artifacts/document";
import { renderDocFile } from "../../../../../lib/artifacts/document-render";
import { artifactStore } from "../../../../../lib/artifacts/server";
import { isArtifactId } from "../../../../../lib/artifacts/store";
import { artifactFileName } from "../../../../../lib/artifacts/archive-actions";
import { koreaToday } from "../../../../../lib/agent/vault";

export const runtime = "nodejs";

/*
 * 결과물 파일 받기 — 문서는 저장된 내용(DocSpec)으로 그때 그린다(?format=pptx|docx|xlsx|pdf, 없으면 만든 형식 · ?v=판). 그림 · 화면 캡처 · 서류 묶음(zip)은 저장된 바이트 그대로.
 * 우리 주소에서 스크립트가 돌 수 있는 것은 화면에 띄우지 않는다: SVG 그림은 늘 내려받기(attachment — <img> 로는 그대로 보인다) · 문서도 내려받기 · nosniff.
 *   (응답마다 붙는 공통 정책은 middleware.ts 가 덮어써서 여기서 정책을 따로 걸 수 없다 — 그래서 '띄우지 않기'로 막는다. SVG 는 가짜 엔진만 만든다 — lib/artifacts/service.ts)
 * 그림 · 캡처를 받을 때 파일 이름은 결과물 제목(artifactFileName — 예전엔 image.svg). 보관함의 '열기'는 이 길로 오지 않고 앱 안에서 보인다(문서 보기 시트 · 그림 보기 <img>).
 * ?preview=1 (문서만) — 미리보기 글만, 파일을 그리지 않고. 카드가 먼저 그릴 수 있게.
 * ?meta=1 (문서만) — 파일 대신 그 파일의 정보(이름 · 형식 · 바이트 수 · 쪽 수)와 미리보기 글(앞 몇 덩어리)만 JSON 으로. 대화 안 파일 카드가 쓴다(lib/artifacts/doc-card.ts · 실측 416).
 * 미니앱 HTML 은 이 길로 내보내지 않는다. AI 를 부르지 않는다. 문은 lib/artifacts/api.ts.
 */
const disposition = (kind: "attachment" | "inline", name: string) => `${kind}; filename="file"; filename*=UTF-8''${encodeURIComponent(name)}`;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await artifactApiGate();
  if (!gate.ok) return gate.response;
  const { id } = await context.params;
  if (!isArtifactId(id)) return notFound();
  const url = new URL(request.url);
  const version = await artifactStore().version(gate.ownerHash, id, versionParam(url.searchParams.get("v"))).catch(() => null);
  if (!version || version.content.kind === "miniapp") return notFound();
  const content = version.content;
  // 그림 · 캡처의 받는 이름 — 제목(목록 줄). 못 읽으면 대신 이름
  const titled = async (ext: string, fallback: string) => artifactFileName((await artifactStore().read(gate.ownerHash, id).catch(() => null))?.summary.title, ext, fallback);
  if (content.kind === "image") {
    const bytes = Uint8Array.from(atob(content.base64), (char) => char.charCodeAt(0));
    const ext = content.mime === "image/svg+xml" ? "svg" : content.mime.split("/")[1];
    const inline = content.mime !== "image/svg+xml" && url.searchParams.get("download") !== "1";
    return new Response(new Blob([bytes as BlobPart], { type: content.mime }), { headers: { ...NO_STORE, "Content-Type": content.mime, "Content-Disposition": disposition(inline ? "inline" : "attachment", await titled(ext, "image")) } });
  }
  // 화면 캡처 — png · jpeg · webp 만 저장돼 있다(lib/artifacts/archive.ts 가 바이트 머리로 확인) · 그림처럼 바로 보이거나(download=1 이면) 받기
  if (content.kind === "capture") {
    const bytes = Uint8Array.from(atob(content.base64), (char) => char.charCodeAt(0));
    const inline = url.searchParams.get("download") !== "1";
    return new Response(new Blob([bytes as BlobPart], { type: content.mime }), { headers: { ...NO_STORE, "Content-Type": content.mime, "Content-Disposition": disposition(inline ? "inline" : "attachment", await titled(content.mime.split("/")[1], "capture")) } });
  }
  // 서류 묶음 — zip 은 늘 받기
  if (content.kind === "bundle") {
    const bytes = Uint8Array.from(atob(content.base64), (char) => char.charCodeAt(0));
    return new Response(new Blob([bytes as BlobPart], { type: "application/zip" }), { headers: { ...NO_STORE, "Content-Type": "application/zip", "Content-Disposition": disposition("attachment", content.name.endsWith(".zip") ? content.name : `${content.name}.zip`) } });
  }
  // 미리보기 글만(문서만) — 파일을 그리지 않고 바로. 대화 안 파일 카드가 정보(?meta=1)와 따로 먼저 받는다(앱을 막 띄웠을 때 하얀 칸 — scripts/talk-doc-card.test.ts 7)
  if (url.searchParams.get("preview") === "1") return NextResponse.json({ preview: docPreviewSpec(content.spec) }, { headers: NO_STORE });
  const wanted = url.searchParams.get("format");
  const format = wanted === null ? content.format : isDocFormat(wanted) ? wanted : null;
  if (!format) return notFound();
  const file = await renderDocFile(content.spec, format, { today: koreaToday(), font: async () => { const response = await fetch(new URL("/fonts/NanumGothic-Regular.ttf", request.url)); if (!response.ok) throw new Error("ARTIFACT_FONT_UNAVAILABLE"); return new Uint8Array(await response.arrayBuffer()); } }).catch(() => null);
  if (!file) return new Response(JSON.stringify({ error: { code: "ARTIFACT_RENDER_FAILED", message: "파일을 만들지 못했어요. 다시 시도해 주세요." } }), { status: 503, headers: { ...NO_STORE, "Content-Type": "application/json" } });
  // 파일 정보 — 받을 파일을 그대로 그린 바이트 수 · 쪽 수(모르면 null) + 미리보기 글. 바이트는 싣지 않는다
  if (url.searchParams.get("meta") === "1") return NextResponse.json({ meta: { name: file.name, format, size: file.bytes.length, pages: await docPages(file.bytes, format) }, preview: docPreviewSpec(content.spec) }, { headers: NO_STORE });
  return new Response(new Blob([file.bytes as BlobPart], { type: file.mime }), { headers: { ...NO_STORE, "Content-Type": file.mime, "Content-Disposition": disposition("attachment", file.name) } });
}
