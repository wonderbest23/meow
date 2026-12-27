import { completeJson, completeText, type LLMConfig } from "../llm/complete";
import { SVG_AUTHOR_RULES, type SvgWriter } from "./image";
import type { DocFormat, DocSpec } from "./types";

/*
 * 결과물의 내용을 쓰는 쪽 — 대화 AI 는 '무엇을 만들지'(제목 · 부탁 글)만 넘기고, 내용(미니앱 HTML · 문서 칸)은 여기서 따로 쓴다.
 * 대화 한 걸음의 출력 상한 · 시간(lib/talk/config.ts)으로는 앱 한 벌을 쓸 수 없어서다. 쓴 것은 그대로 믿지 않고 고른다(lib/artifacts/miniapp.ts · document.ts).
 *   aiArtifactAuthor   기존 공통 호출(lib/llm/complete.ts)로 — 사용량은 llm_usage 에 artifact_miniapp · artifact_document 로 남는다.
 *                      부르는 쪽이 문(운영자 · 스위치 · 사업별 AI 비용 상한)을 먼저 지난다. 주의: 실제 AI 로 확인하지 못했다(2026-12-04, 실제 호출 금지)
 *   fakeArtifactAuthor AI 를 부르지 않는 정해진 내용 — 시험과 합성 미리보기용
 * 규칙 시험: scripts/artifacts.test.ts
 */
export const ARTIFACT_AUTHOR_MARK = "[오늘창업 결과물 만들기]";
export const ARTIFACT_USAGE = { miniapp: "artifact_miniapp", document: "artifact_document", image: "artifact_image" } as const;

/** base: 공통 기준의 네 가지와 손님이 이 대화에서 한 말(lib/talk/common-base.ts commonBaseAsk) — 여기서 쓰는 AI 는 대화를 보지 못한다 */
export type MiniappAsk = { title: string; brief: string; previous?: string; business?: string; base?: string };
export type DocumentAsk = { title: string; format: DocFormat; brief: string; previous?: DocSpec; business?: string; base?: string };
export type ArtifactAuthor = {
  /** 미니앱 HTML 한 벌(고르기 전) — 못 쓰면 null */
  miniapp(ask: MiniappAsk): Promise<string | null>;
  /** 문서 내용 JSON(고르기 전) — 못 쓰면 null */
  document(ask: DocumentAsk): Promise<unknown | null>;
};

/** 네 가지를 나란히 놓고 쓴다 — 대화 지침의 공통 기준(lib/talk/common-base.ts)과 같은 뜻, 쓰는 AI 에게 */
const BASE_FOR_AUTHOR = "[공통 기준], when given, lays side by side what this is for (①), this shop in the founder's own words (②), what every shop must do (③) and where values were found (④). Read them together before you write: fit the result to ② down to names, days and amounts, follow what in ③ touches it, and keep the ④ source beside each value it backs. A row marked 짐작 is the service's guess, never a fact. Never print the words 공통 기준 or the numbers ①-④.";

export const MINIAPP_AUTHOR_RULES = [
  ARTIFACT_AUTHOR_MARK,
  "You write one small web app (미니앱) or dashboard for a Korean small-business founder. It runs inside a locked frame on their phone.",
  "Output exactly one complete HTML document and nothing else: no explanation, no Markdown, no code fences.",
  "Everything is inline: CSS in <style>, JavaScript in <script>. The frame has no network: never load or call anything outside the document (no CDN, web fonts, remote images, fetch, XMLHttpRequest, WebSocket, forms that submit). Images are inline SVG or data: URLs only.",
  "Save the founder's data with window.localStorage (getItem/setItem with JSON). It is kept for them automatically; load it when the app starts.",
  "Never use alert, confirm, prompt, window.open or links that leave the page. Show messages inside the page.",
  "Mobile first: it must work at 375px wide with no sideways scrolling, buttons at least 44px tall, inputs with 16px text, and the system font stack.",
  "All words on screen are plain Korean in 해요체. No English labels.",
  "Do not invent facts about the founder's business (prices, sales, names). Use only what the request, the business notes and [공통 기준] say; leave other values empty for the founder to fill in.",
  BASE_FOR_AUTHOR,
  "When the current HTML is given, change only what the request asks for. Keep everything else, including the localStorage keys, so the founder's saved data still works.",
].join("\n");

export const DOCUMENT_AUTHOR_RULES = [
  ARTIFACT_AUTHOR_MARK,
  "You write the content of one document for a Korean small-business founder. It is turned into a PPT, Word, Excel or PDF file by code.",
  "Return one JSON object only: {\"title\": string, \"sections\": [{\"title\": string, \"blocks\": [block]}]} where block is {\"type\":\"paragraph\",\"text\":string} or {\"type\":\"bullets\",\"items\":[string]} or {\"type\":\"table\",\"columns\":[string],\"rows\":[[string]]}.",
  "Plain text only inside strings: no Markdown symbols (#, **, |, backticks).",
  "PPT (pptx): 4-10 sections, each one slide with a short title and at most 6 short bullets or one small table. Excel (xlsx): mostly tables with clear column names. Word (docx) and PDF: sections with paragraphs, bullets and tables.",
  "Write plain Korean. Do not invent numbers, prices, dates, laws or names: use only what the request, the business notes and [공통 기준] give, and write 확인 필요 where a value is unknown.",
  BASE_FOR_AUTHOR,
  "For something the shop keeps for itself (a schedule, a table, a plan), put what every shop must do in its own short section titled 어느 가게나 지킬 것, apart from what was fitted to this shop - unless it will be handed to, posted for or signed by a worker or a customer (a pay slip, a receipt, a notice), because that section speaks to the owner. In a table of looked-up values, give each row its own 찾은 곳 cell. A paper that goes out to a customer or a partner carries neither: only what that reader needs.",
  "When the current content is given, change only what the request asks for and keep the rest.",
].join("\n");

const userOf = (lines: Array<[string, string | undefined]>) => lines.filter(([, value]) => value && value.trim()).map(([label, value]) => `[${label}]\n${value!.trim()}`).join("\n\n");

/** 쓰는 AI 에게 가는 글 — 시험이 같은 함수를 본다 */
export const miniappUser = (ask: MiniappAsk) => userOf([["만들 것", ask.title], ["부탁", ask.brief], ["공통 기준", ask.base], ["사업 메모(손님이 말한 것)", ask.business], ["지금 HTML(고칠 때만)", ask.previous]]);
export const documentUser = (ask: DocumentAsk) => userOf([["만들 것", ask.title], ["파일 형식", ask.format], ["부탁", ask.brief], ["공통 기준", ask.base], ["사업 메모(손님이 말한 것)", ask.business], ["지금 내용(고칠 때만)", ask.previous ? JSON.stringify(ask.previous) : undefined]]);

export function aiArtifactAuthor(config: LLMConfig, options: { signal?: AbortSignal } = {}): ArtifactAuthor {
  return {
    miniapp: (ask) => completeText(config, {
      system: MINIAPP_AUTHOR_RULES,
      user: miniappUser(ask),
      maxOutputTokens: 12_000, kind: ARTIFACT_USAGE.miniapp, timeoutMs: 150_000, allowFallback: false, signal: options.signal,
    }),
    document: (ask) => completeJson(config, {
      system: DOCUMENT_AUTHOR_RULES,
      user: documentUser(ask),
      maxOutputTokens: 6_000, kind: ARTIFACT_USAGE.document, timeoutMs: 90_000, allowFallback: false, signal: options.signal,
    }),
  };
}

/** 합성 미리보기 · 시험용 — 정해진 내용(AI 0원). 미니앱은 저장 칸을 쓰는 작은 목록 앱, 문서는 표가 든 두 장 */
export const FAKE_MINIAPP_HTML = `<!doctype html><html lang="ko"><head><title>미니앱</title><style>
body{margin:0;padding:16px;font-family:system-ui,-apple-system,sans-serif;font-size:16px;color:#111;background:#fff}
h1{font-size:20px;margin:0 0 12px}form{display:flex;gap:8px}input{flex:1;min-width:0;height:44px;padding:0 12px;font-size:16px;border:1px solid #ddd;border-radius:12px}
button{min-height:44px;padding:0 16px;font-size:16px;border:0;border-radius:12px;background:#111;color:#fff}ul{list-style:none;padding:0;margin:16px 0 0}li{display:flex;justify-content:space-between;align-items:center;min-height:44px;border-bottom:1px solid #eee}
li button{background:#f4f4f4;color:#111}p{color:#7a7a7a}</style></head><body>
<h1 id="title">할 일 목록</h1><form id="add"><input id="text" aria-label="새 항목" placeholder="새 항목"><button type="submit">더하기</button></form><ul id="list"></ul><p id="count"></p>
<script>
var KEY="items";function load(){try{return JSON.parse(localStorage.getItem(KEY)||"[]")}catch(e){return[]}}
function save(items){localStorage.setItem(KEY,JSON.stringify(items))}
function draw(){var items=load(),list=document.getElementById("list");list.innerHTML="";items.forEach(function(item,i){var li=document.createElement("li");var span=document.createElement("span");span.textContent=item;var b=document.createElement("button");b.type="button";b.textContent="지우기";b.onclick=function(){items.splice(i,1);save(items);draw()};li.appendChild(span);li.appendChild(b);list.appendChild(li)});document.getElementById("count").textContent=items.length+"개"}
document.getElementById("add").addEventListener("submit",function(e){e.preventDefault();var t=document.getElementById("text");if(!t.value.trim())return;var items=load();items.push(t.value.trim());save(items);t.value="";draw()});draw();
</script></body></html>`;

export const fakeArtifactAuthor: ArtifactAuthor = {
  async miniapp(ask) {
    const plain = (text: string) => text.replace(/[<>&"]/g, "").slice(0, 60), name = plain(ask.title) || "미니앱";
    // 고칠 때는 부탁한 말이 앱에 한 줄로 보인다 — 진짜 작성자처럼 고친 판은 앞 판과 다르다(같은 글이면 새 판이 생기지 않는다 · lib/artifacts/service.ts)
    return FAKE_MINIAPP_HTML.replace("할 일 목록", name).replace("<title>미니앱</title>", `<title>${name}</title>`).replace('<p id="count"></p>', `<p id="count"></p>${ask.previous ? `<p>${plain(ask.brief)}</p>` : ""}`);
  },
  async document(ask) {
    return { title: ask.title, sections: [
      { title: "요약", blocks: [{ type: "paragraph", text: ask.brief.slice(0, 300) || "부탁하신 내용을 정리했어요." }, { type: "bullets", items: ["첫째 항목(미리보기)", "둘째 항목(미리보기)"] }] },
      { title: "표", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["기간", "확인 필요"], ["금액", "확인 필요"]] }] },
      // 서명 칸 셋(구분 · 성명 · 서명 또는 인) — 화면 규칙이 휴대폰 폭에서 표가 옆으로 밀리지 않는지 본다(17차 23 · scripts/ui-rules.d/doc-card.mjs)
      { title: "서명", blocks: [{ type: "table", columns: ["구분", "성명", "서명 또는 인"], rows: [["사업주", "박서연", ""], ["근로자", "김민지", ""]] }] },
    ] };
  },
};

/** 클로드가 그림(SVG)을 쓰는 길 — 그림 업체 열쇠가 없을 때의 그림 엔진(lib/artifacts/image.ts claudeSvgEngine)이 부른다. 사용량은 artifact_image */
export function aiSvgWriter(config: LLMConfig, options: { signal?: AbortSignal; business?: () => Promise<string> } = {}): SvgWriter {
  return async (ask) => completeText(config, {
    system: SVG_AUTHOR_RULES,
    user: userOf([["그릴 것", ask.title], ["부탁", ask.prompt], ["캔버스", `${ask.width} x ${ask.height}`], ["사업 메모(손님이 말한 것)", options.business ? await options.business().catch(() => "") : undefined]]),
    maxOutputTokens: 8_000, kind: ARTIFACT_USAGE.image, timeoutMs: 90_000, allowFallback: false, signal: options.signal,
  });
}
