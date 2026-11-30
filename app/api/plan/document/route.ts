import { renderPdf, renderDocx, type BusinessDocument, type DocumentProjectMeta } from "../../../../lib/delivery/document-renderer";
import { resolvePlanAccess } from "../../../../lib/plan-builder/access";
import { requireGuestIdentity } from "../../../../lib/api-auth";
import { loadPlanState } from "../../../../lib/plan-builder/plan-server-store";
import { coachDocumentSnapshot } from "../../../../lib/plan-builder/coach-document";
import { documentBusiness, overviewFields } from "../../../../lib/plan-builder/document-context";
import { buildExecutiveSummary, hasExecutiveSummaryContent, type ExecutiveSummary } from "../../../../lib/plan-builder/executive-summary";

export const runtime = "nodejs";

// 플랜 문서 내보내기 — 생성된 섹션들을 표지·목차와 함께 하나의 문서로 조립해 PDF/DOCX로 렌더.
// 기존 lib/delivery 렌더러(한글 폰트 서브셋 임베드)를 그대로 재사용.

import { withoutRepeatedSectionHeading } from "../../../../lib/delivery/document-section";

type SectionInput = { chapterTitle?: string; sectionTitle?: string; markdown?: string };

/**
 * 섹션 본문의 헤딩을 두 단계 낮춘다.
 * 문서 구조를 챕터(##) > 섹션(###) > 본문 소제목(####~)으로 맞추기 위함.
 */
function demoteHeadings(markdown: string): string {
  return markdown.replace(/^(#{1,4})\s+/gm, (_m, hashes: string) => `${"#".repeat(Math.min(hashes.length + 2, 6))} `);
}

/** 챕터 순서를 유지하며 그룹화 */
function groupByChapter(sections: SectionInput[]) {
  const order: string[] = [];
  const map = new Map<string, SectionInput[]>();
  for (const s of sections) {
    const chapter = s.chapterTitle || "본문";
    if (!map.has(chapter)) {
      map.set(chapter, []);
      order.push(chapter);
    }
    map.get(chapter)!.push(s);
  }
  return order.map((chapter) => ({ chapter, items: map.get(chapter)! }));
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    title?: string;
    format?: "pdf" | "docx";
    sections?: SectionInput[];
    planType?: string;
    planId?: string;
    view?: "summary" | "detailed";
    sourceVersion?: string;
    business?: { name?: string; description?: string; industry?: string; region?: string; stage?: string };
  };

  /*
   * 내보내기는 유료 구간이다 — 무료 초입은 '답변 작성 + 앞 2개 섹션 생성'까지.
   * 화면만 가리면 API 직접 호출로 뚫리므로 여기서 막는다.
   */
  const access = await resolvePlanAccess(body.planType, typeof body.planId === "string" ? body.planId : undefined);
  if (!access.authenticated) {
    return new Response(JSON.stringify({ error: "login_required", message: "로그인 후 이용할 수 있어요." }), { status: 401, headers: { "Content-Type": "application/json" } });
  }
  if (!access.paid) {
    return new Response(JSON.stringify({ error: "payment_required", message: "PDF·Word 내려받기는 결제 후 이용할 수 있어요." }), { status: 402, headers: { "Content-Type": "application/json" } });
  }

  let manualReview: string[] = [];
  let summary: ExecutiveSummary | undefined;
  if (body.view === "summary" && !body.planId) return Response.json({ message: "요약할 사업을 선택해 주세요." }, { status: 400 });
  if (body.planId) {
    const identity = await requireGuestIdentity();
    const state = await loadPlanState(identity.hash);
    const plan = state.plans.find(p => p.id === body.planId);
    if (!plan) return Response.json({ message: "문서를 찾을 수 없어요." }, { status: 404 });
    if (body.view === "summary") {
      try { summary = buildExecutiveSummary(plan, state.business); }
      catch { return Response.json({ message: "저장된 실적 기록을 읽지 못했어요. 원본은 변경하지 않았어요." }, { status: 409 }); }
      if (!hasExecutiveSummaryContent(summary)) return Response.json({ message: "사업 내용이나 고객을 먼저 정리한 뒤 요약을 받아 주세요." }, { status: 422 });
      if (body.sourceVersion && body.sourceVersion !== summary.sourceVersion) return Response.json({ message: "사업 정보가 바뀌었어요. 문서를 다시 열어 최신 요약을 확인해 주세요." }, { status: 409 });
      body.title = plan.title; body.planType = plan.planType; body.business = state.business;
    }
    const snapshot = coachDocumentSnapshot(plan);
    if (snapshot) {
      /*
       * 아직 안 쓴 항목이 있을 때만 막는다. 예전엔 바꾼 답이 안 들어간 항목(stale)도 막았는데, 결제한 계획서는 AI로 다시 쓰지 않으므로(2026-11-30)
       * 그 항목을 맞출 길이 없다 — 막으면 예전 계획서를 영영 못 받는다. 쓴 글 그대로 내려준다.
       */
      if (!summary && snapshot.missing.length) return Response.json({ message: "아직 쓰지 않은 항목이 있어요. 사업계획서를 다 쓴 뒤 내려받아 주세요." }, { status: 409 });
      // 표지의 업종은 확정한 분류·업종 가이드 이름을 넓은 업종 이름보다 먼저 쓴다
      body.title = plan.title; body.planType = plan.planType; body.business = documentBusiness(plan, snapshot.business); body.sections = snapshot.sections;
      manualReview = snapshot.manualReview;
    }
  }
  const title = (body.title || "사업계획서").slice(0, 80);
  const format = body.format === "docx" ? "docx" : "pdf";
  const sections = Array.isArray(body.sections) ? body.sections.filter((s) => s?.markdown) : [];

  if (!summary && sections.length === 0) {
    return new Response(JSON.stringify({ error: "no sections" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }

  const grouped = groupByChapter(sections);

  // ── 목차 ──
  const tocLines: string[] = ["## 목차", ""];
  grouped.forEach(({ chapter, items }, ci) => {
    tocLines.push(`**${ci + 1}. ${chapter}**`, "");
    items.forEach((s, si) => {
      tocLines.push(`- ${ci + 1}.${si + 1} ${s.sectionTitle || "섹션"}`);
    });
    tocLines.push("");
  });

  // ── 본문: 챕터(##) > 섹션(###) > 내용(####~) ──
  const bodyLines: string[] = [];
  grouped.forEach(({ chapter, items }, ci) => {
    bodyLines.push(`## ${ci + 1}. ${chapter}`, "");
    items.forEach((s, si) => {
      bodyLines.push(`### ${ci + 1}.${si + 1} ${s.sectionTitle || "섹션"}`, "");
      bodyLines.push(demoteHeadings(withoutRepeatedSectionHeading((s.markdown || "").trim(), s.sectionTitle || "섹션")), "");
    });
  });

  // 첫 h1은 PDF 렌더러가 표지 중복으로 건너뛰므로 문서 제목을 배치한다(DOCX에서는 제목으로 표시).
  const assembled = [`# ${title}`, "", ...tocLines, ...bodyLines, ...(manualReview.length ? ["", "## 참고 사항", `직접 수정한 항목은 보존되어 있습니다. 최근 사업 정보와의 일치 여부를 확인해주세요: ${manualReview.join(", ")}`] : [])].join("\n");

  const document: BusinessDocument = {
    id: "plan",
    title,
    type: body.planType || "사업계획서",
    versionLabel: "초안",
    markdown: assembled,
    ...(summary ? { executiveSummary: summary } : {}),
  };

  const biz = body.business ?? {};
  const coverFields = [
    { label: "사업명", value: biz.name || title },
    biz.industry ? { label: "업종", value: biz.industry } : null,
    biz.region ? { label: "지역", value: biz.region } : null,
    biz.stage ? { label: "진행 단계", value: biz.stage } : null,
    { label: "구성", value: `${grouped.length}개 장 · ${sections.length}개 항목` },
  ].filter((f): f is { label: string; value: string } => f !== null);

  const project: DocumentProjectMeta = {
    title: biz.name || title,
    sector: biz.industry || "사업계획",
    model: body.planType || "오늘창업 플랜 빌더",
    customer: biz.description || "-",
    generatedAt: new Date().toISOString(),
    sample: false,
    coverFields,
    overviewFields: overviewFields({ ...biz, name: biz.name || title }, body.planType, new Date()),
  };

  /*
   * 폰트는 정적 자산에서 HTTP로 가져와 넘긴다.
   * 렌더러의 기본 경로는 readFileSync인데 Cloudflare Workers에는 파일시스템이
   * 없어서, 이 인자를 빼먹으면 로컬에서는 되고 운영에서만 500이 난다.
   * (기존 delivery 라우트와 같은 방식)
   */
  const fontResponse = await fetch(new URL("/fonts/NanumGothic-Regular.ttf", req.url));
  if (!fontResponse.ok) {
    return new Response(JSON.stringify({ error: "font unavailable" }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
  const fontData = new Uint8Array(await fontResponse.arrayBuffer());
  let buffer: Buffer;
  try {
    buffer = format === "docx"
      ? await renderDocx([document], project, fontData)
      : await renderPdf([document], project, fontData);
  } catch (error) {
    // 큰 문서에서만 재현되는 렌더 실패를 추적하려고 원인은 서버 로그에 남긴다 — 응답에는 내부 오류 원문을 싣지 않는다
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error("plan document render failed", { format, sections: sections.length, chars: assembled.length, detail });
    return new Response(JSON.stringify({ error: "render_failed", message: "문서 파일을 만들지 못했어요. 잠시 후 다시 시도해 주세요." }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
  const safe = `${title}${summary ? " 한 장 요약" : ""}`.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "-").slice(0, 60);
  // 헤더는 Latin-1만 허용 → ASCII 폴백 + RFC 5987(UTF-8)로 한글 파일명 전달
  const ascii = safe.replace(/[^\x20-\x7E]/g, "") || "plan";
  const disposition = `attachment; filename="${ascii}.${format}"; filename*=UTF-8''${encodeURIComponent(safe)}.${format}`;

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf",
      "Content-Disposition": disposition,
      "Cache-Control": "no-store",
    },
  });
}
