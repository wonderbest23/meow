// 안전 미리보기 전용 가짜 Anthropic — api.anthropic.com 으로 가는 요청만 가로채 스키마에 맞는 합성 답을 돌려준다(실제 호출 0)
/* 화면 점검(scripts/eye/preview.sh)만 EYE_CLOCK 을 준다 — 늘 같은 날의 화면을 견준다. next 가 NODE_OPTIONS 의 --import 둘을 하나로 붙여 읽어 여기서 부른다 */
if (process.env.EYE_CLOCK) await import("../eye/clock.mjs");
const real = globalThis.fetch;
const KO = ["동네 직장인", "작은 규모로 시작", "첫 달 시범 운영", "단골 고객", "주 2회 제공", "직접 확인 필요"];
let n = 0;
function str(key = "", schema = {}) {
  n++;
  const k = key.toLowerCase();
  if (k === "day") return ["월요일", "수요일", "금요일"][n % 3];
  if (k === "format") return ["사진", "짧은 영상", "글"][n % 3];
  if (k === "channel") return "인스타그램";
  let s = /name|title|headline|reply/.test(k) ? `테스트 ${KO[n % KO.length]}` : /url|href|link/.test(k) ? "https://example.com" : /date|at$/.test(k) ? "2026-10-03" : `${KO[n % KO.length]} 기준의 합성 설명입니다.`;
  if (schema.enum) return schema.enum[0];
  if (schema.const !== undefined) return schema.const;
  /* 한도에서 자를 때도 낱말 경계에서 — 진짜 AI 는 낱말 중간에서 끊긴 이름을 주지 않는다(예전엔 '…합성 설'처럼 잘린 이름이 화면 점검을 흐렸다) */
  if (schema.maxLength && s.length > schema.maxLength) { const head = s.slice(0, schema.maxLength + 1); const cut = head.lastIndexOf(" "); s = cut > 0 ? head.slice(0, cut) : s.slice(0, schema.maxLength); }
  if (schema.minLength && s.length < schema.minLength) s = s.padEnd(schema.minLength, "가");
  return s;
}
function gen(schema, key = "", depth = 0) {
  if (!schema || depth > 12) return null;
  if (schema.anyOf || schema.oneOf) return gen((schema.anyOf || schema.oneOf).find(x => x.type !== "null") || (schema.anyOf || schema.oneOf)[0], key, depth + 1);
  const type = Array.isArray(schema.type) ? schema.type.find(t => t !== "null") : schema.type;
  if (schema.enum) return schema.enum[0];
  if (schema.const !== undefined) return schema.const;
  if (type === "object" || schema.properties) {
    const o = {};
    for (const [k, v] of Object.entries(schema.properties || {})) o[k] = gen(v, k, depth + 1);
    return o;
  }
  /* 검수·수정 목록은 비워 보낸다(합성 문서에 지적할 실제 문장이 없다) */
  if (type === "array" && /issue|problem|edit|finding|violation|correction|fix|warning/i.test(key)) return [];
  /* 사업 방향의 다른 시작 방법 — 결과 화면에서 골라 바꾸는 카드(2026-11-30)가 미리보기에서도 보이게 정해진 합성 대안 셋 */
  if (type === "array" && key === "alternatives" && schema.items?.properties?.action) return [
    { name: "시식 행사부터(합성)", scope: "가까운 곳에서 무료 시식을 두 번 열고 반응을 보며 시작해요(합성).", tradeoff: "돈이 거의 안 들지만 바로 매출이 생기지는 않아요(합성).", action: "이번 주에 시식 날짜를 정하고 안내 글을 올려 보세요(합성).", doneWhen: "시식에 온 사람 10명의 의견을 적으면 끝이에요(합성)." },
    { name: "온라인 예약만(합성)", scope: "가게 없이 온라인 예약을 받아 정해진 날에만 만들어 보내요(합성).", tradeoff: "고정비가 적지만 손님을 모으는 데 시간이 걸려요(합성).", action: "예약 받을 글 한 편을 만들어 지인 20명에게 보내 보세요(합성).", doneWhen: "날짜와 수량을 남긴 예약 5건을 받으면 끝이에요(합성)." },
    { name: "가까운 가게와 함께(합성)", scope: "근처 가게 한 곳에 상품을 맡겨 같이 팔아 봐요(합성).", tradeoff: "손님은 빨리 만나지만 수수료를 나눠야 해요(합성).", action: "근처 가게 3곳에 함께 팔 수 있는지 물어보세요(합성).", doneWhen: "한 곳에서 해 보겠다는 답을 받으면 끝이에요(합성)." },
  ];
  /* 홍보 키트의 4주 운영표처럼 개수가 정해진 목록 */
  if (type === "array" && key === "calendar") return [1, 2, 3, 4].map(week => ({ ...gen(schema.items, "week", depth + 1), week }));
  if (type === "array") { const count = Math.max(schema.minItems ?? 1, Math.min(schema.maxItems ?? 3, 3)); return Array.from({ length: count }, (_, i) => gen(schema.items, key + i, depth + 1)); }
  if (type === "integer" || type === "number") { const lo = schema.minimum ?? schema.exclusiveMinimum ?? 1; const hi = schema.maximum ?? lo + 10; return Math.max(lo, Math.min(hi, type === "integer" ? Math.ceil(lo) + 1 : lo + 1)); }
  if (type === "boolean") return false;
  return str(key, schema);
}
const TOPICS = ["고객", "상품", "가격", "판매 채널", "운영 시간", "비용", "첫 달 목표", "홍보", "위험", "다음 단계", "공간", "재료", "인력", "예약", "후기"];
// 12주 장에는 실제 계획서와 같은 열의 표를 붙인다 — 쉽게 보기 '첫걸음'이 이 표에서 나온다
const ROADMAP = "\n\n## 12주 할 일\n\n| 주차 | 할 일 | 걸리는 시간 | 끝났다고 볼 기준 |\n|---|---|---|---|\n| 1주 | 관심 조사 글을 올리고 지인에게 보냅니다(합성). 구청에 신고 업종을 묻습니다 | 약 4시간 | 조사 글을 올림. 구청 답변을 적음 |\n| 2주 | 시험 삼아 만들어 보고 한 개 비용을 적습니다(합성) | 약 8시간 | 한 개 비용을 판정함 |\n| 3주 | 근처 가게 3곳의 가격과 영업시간을 적습니다(합성) | 약 4시간 | 가게 3곳을 적음 |\n| 4주 | 자리 앞에서 지나는 사람을 셉니다(합성) | 약 3시간 | 기록을 남김 |\n";
function markdown(text = "") {
  n++;
  const a = TOPICS[n % TOPICS.length], b = TOPICS[(n * 7 + 3) % TOPICS.length], c = TOPICS[(n * 11 + 5) % TOPICS.length];
  return `## ${a} 중심으로 정리한 합성 문단 ${n}\n\n이 장은 ${a}을(를) 기준으로 ${b}와(과) ${c}의 관계를 짧게 정리합니다(합성 ${n}). 실제 사업 정보가 아니므로 확인 필요로 남깁니다.\n\n| 항목 | 내용 |\n| --- | --- |\n| ${a} | 합성 값 ${n}-A (확인 필요) |\n| ${b} | 합성 값 ${n}-B (확인 필요) |\n\n- ${c}은(는) 첫 달에 작게 시험합니다(합성 ${n}).\n- 결과를 기록해 ${b} 기준을 조정합니다.\n` + (/12주 할 일/.test(text) ? ROADMAP : "");
}
/* 계획서 전체를 한 번에 쓰는 요청(lib/plan-builder/whole-plan.ts) — 부탁받은 장마다 '@@@ 장키' 아래 합성 글 */
const wholePlan = text => [...new Set((text.split("<chapters>")[1] ?? "").split("</chapters>")[0].match(/\b(?:overview|market|strategy|financials|summary)\/[a-z]+/g) ?? [])]
  .map(key => `@@@ ${key}\n${markdown(key === "summary/roadmap" ? "12주 할 일" : "")}`).join("\n\n");
// user 내용이 캐시 경계로 나뉜 블록 배열이면 이어 붙인다(장 검토·편집, 2026-10-27)
const userText = content => (Array.isArray(content) ? content.map(block => block?.text ?? "").join("") : content);
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  // 링크 미리보기(lib/talk/link-preview.ts) — 미리보기에서는 바깥에 나가지 않는다: 시험 이름 두 개의 공개 DNS 물음(공개 주소 · 사설 주소)과 시험 페이지만 가짜로 답한다
  if (url.startsWith("https://cloudflare-dns.com/dns-query")) {
    const ask = new URL(url), name = ask.searchParams.get("name"), type = ask.searchParams.get("type");
    const address = { "link.preview.example": "93.184.215.14", "inside.preview.example": "10.0.0.8" }[name ?? ""];
    if (address) return new Response(JSON.stringify({ Answer: type === "A" ? [{ type: 1, data: address }] : [] }), { headers: { "content-type": "application/dns-json" } });
  }
  if (url.startsWith("https://link.preview.example/")) {
    const picture = url.includes("/with-image") ? `<meta property="og:image" content="https://link.preview.example/og.png">` : "";
    return new Response(`<!doctype html><html><head><title>시험 페이지</title><meta property="og:title" content="링크 미리보기 시험 페이지(합성)">${picture}</head><body></body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  // 국세청 사업자 상태조회(lib/business-check/odcloud.ts) — 미리보기에서는 바깥에 나가지 않는다: 합성 답(끝자리가 짝수면 계속 사업자, 홀수면 폐업)
  if (url.startsWith("https://api.odcloud.kr/api/nts-businessman/v1/status")) {
    let ask = {}; try { ask = JSON.parse(init?.body ?? "{}"); } catch {}
    const data = (ask.b_no ?? []).map(no => Number(String(no).at(-1)) % 2 === 0
      ? { b_no: no, b_stt: "계속사업자", b_stt_cd: "01", tax_type: "부가가치세 일반과세자", tax_type_cd: "01", end_dt: "" }
      : { b_no: no, b_stt: "폐업자", b_stt_cd: "03", tax_type: "부가가치세 간이과세자", tax_type_cd: "02", end_dt: "20240301" });
    return new Response(JSON.stringify({ status_code: "OK", request_cnt: data.length, match_cnt: data.length, data }), { headers: { "content-type": "application/json" } });
  }
  // 네이버 톡톡 보내기(lib/cs-talktalk/send.ts) — 미리보기에서는 바깥에 나가지 않는다: 키가 ct_bad 로 시작하면 '키가 틀림'(01), 그 밖에는 보냄(00)
  if (url.startsWith("https://gw.talk.naver.com/")) {
    const ok = !(new Headers(init?.headers).get("authorization") ?? "").startsWith("ct_bad");
    return new Response(JSON.stringify(ok ? { success: true, resultCode: "00" } : { success: false, resultCode: "01", resultMessage: "invalid authorization" }), { headers: { "content-type": "application/json" } });
  }
  // 카카오 Event API(lib/cs-kakao/send.ts) — 미리보기에서는 바깥에 나가지 않는다: 키가 bad 로 시작하면 FAIL(Invalid appKey), 그 밖에는 SUCCESS
  if (url.startsWith("https://bot-api.kakao.com/")) {
    const ok = !(new Headers(init?.headers).get("authorization") ?? "").startsWith("KakaoAK bad");
    return new Response(JSON.stringify(ok ? { taskId: crypto.randomUUID(), status: "SUCCESS", message: "", timestamp: Date.now() } : { taskId: crypto.randomUUID(), status: "FAIL", message: "Invalid appKey", timestamp: Date.now() }), { headers: { "content-type": "application/json" } });
  }
  if (!url.startsWith("https://api.anthropic.com/")) return real(input, init);
  let body = {}; try { body = JSON.parse(init?.body ?? "{}"); } catch {}
  let schema = body.output_config?.format?.schema;
  const system = Array.isArray(body.system) ? body.system.map(b => b.text).join("\n") : String(body.system ?? "");
  if (!schema) { const m = system.match(/출력 스키마: (\{[\s\S]*\})\s*$/); if (m) { try { schema = JSON.parse(m[1]); } catch {} } }
  const wantsJson = !!schema || /유효한 JSON 객체 하나만/.test(system);
  // 곳마다 맞춰 쓰기(lib/channel/adapt.ts) — 원문을 곳의 모양 · 길이에 맞춰 나눈 합성 글. 원문에 없는 사실을 보태지 않는다(스스로 검사 · 코드가 지키는 길 · 곳별 카드 화면을 0원으로 본다)
  if (system.startsWith("[곳마다 맞춰 쓰기]")) {
    const ask = (() => { try { return JSON.parse(userText(body.messages?.[0]?.content)); } catch { return {}; } })();
    const source = String(ask.post?.body || ask.post?.title || ""), cut = text => text.split(/(?<=[.!?…])\s+/).filter(Boolean), short = /짧/.test(ask.note ?? "");
    const versions = (ask.places ?? []).map(place => {
      const base = ask.note && ask.current?.[place.id]?.text ? ask.current[place.id].text : source, parts = cut(base);
      let text = place.form === "짧은 글" || short ? parts.slice(0, short ? 1 : 2).join(" ")
        : place.form === "긴 글" ? `${parts[0] ?? base}\n\n${ask.post?.title || "소식"} 한눈에\n${parts.slice(1).join(" ") || base}`
        : place.form === "소식" ? parts.join(" ") : parts.length > 1 ? `${parts[0]}\n\n${parts.slice(1).join(" ")}` : base;
      while (text.length > place.bodyMax && text.includes(" ")) text = text.slice(0, text.lastIndexOf(" "));
      return { place: place.id, title: place.titleMax > 0 ? String(ask.post?.title || parts[0] || "").slice(0, Math.min(place.titleMax, 30)).padEnd(place.titleMin, " 소식") : "", text, tags: (ask.post?.tags ?? []).slice(0, place.tagsMax) };
    });
    console.log(`[fake-anthropic] channel-adapt ${versions.length}`);
    const wait = Number(process.env.SYNTHETIC_AI_DELAY_MS) || 0;
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ versions }) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  // 다음 말 채우기(lib/talk/next-say-fill.ts — 가장 싼 모델 · suggest_next 강제): 글 없이 제안 도구 하나만 부른다
  if (body.stream === true && body.tool_choice?.type === "tool" && body.tool_choice?.name === "suggest_next") {
    const at = (fillSays++ * 3) % FILL_SAYS.length;
    return talkStream({ text: "", calls: [{ name: "suggest_next", input: { says: [0, 1, 2].map(n => FILL_SAYS[(at + n) % FILL_SAYS.length]) } }] }, body);
  }
  // 운영에서 본 빠뜨림 대본(2026-12-12): 운영 고민('… 어떻게 하면 좋을까')에 대책 셋 + '어느 것부터 할까요?'로 끝나는 긴 답 — 첫 호출이 suggest_next 를 빠뜨린다(엔진이 채우기 호출로 받는다)
  if (body.stream === true && Array.isArray(body.tools) && body.tools.some(tool => tool?.name === "save_facts") && MISS_NEXT.test(lastSaid(body))) {
    return talkStream({ text: WORRY_REPLY, calls: [], skipNext: true }, body);
  }
  // 자율 채팅 + 서버 웹 검색(웹 검색이 붙은 차례에만 tools 에 web_search_20260209 와 지침 [웹 검색] 줄이 온다 — lib/talk/web-search-server.ts · lib/talk/web-sources.ts):
  // 읽기만 하면 되는 물음이면 서버 검색 한 번 + 인용 붙은 답(start_work 없음). 사이트에서 해야 하는 일 · 도구 결과 걸음은 아래 대본(start_work 등) 그대로
  if (body.stream === true && Array.isArray(body.tools) && body.tools.some(tool => tool?.name === "save_facts") && body.tools.some(tool => tool?.type === "web_search_20260209") && system.includes("[웹 검색]")) {
    const script = webSearchScript(body);
    if (script) return webSearchStream(script);
  }
  // 자율 채팅(/api/talk — 도구를 쥔 대화): 도구 목록에 save_facts 가 있으면 대본대로 글 · 도구 부름을 흘려보낸다(아래 talkScript)
  if (body.stream === true && Array.isArray(body.tools) && body.tools.some(tool => tool?.name === "save_facts")) return talkStream(talkScript(body, system), body);
  // 자율 채팅의 결과 차례 + 표 카드 도구(lib/talk/result-cards.ts): 번호 붙은 결과 줄 가운데 '이름 값원' 줄이 둘 이상이면 그 번호로 표 — 말은 맺음 한 줄
  if (body.stream === true && Array.isArray(body.tools) && body.tools.some(tool => tool?.name === "show_table")) {
    const script = resultCardsScript(body);
    if (script) return talkStream(script, body);
  }
  // 자율 채팅의 결과 차례(lib/talk/report.ts — 도구 없음): 작업 서버가 준 '요약' 줄만 써서 한두 문장으로 전한다(지어내지 않는다)
  if (body.stream === true && system.includes("[자율 채팅 규칙]") && JSON.stringify(body.messages?.at(-1) ?? "").includes("[맡긴 일의 결과")) {
    const block = JSON.stringify(body.messages.at(-1)).split("[맡긴 일의 결과")[1] ?? "";
    const pick = name => (block.match(new RegExp(`\\\\n${name}: ([^\\\\\\\\]*)`)) ?? [])[1] ?? "";
    const summary = pick("요약"), why = pick("까닭"), finished = /상태: 끝남/.test(block);
    // 요약 다음 줄이 '이름: 값'이면(접수 번호 · 영업시간 같은 결과 값) 함께 전한다
    const rows = block.split("\\n").slice(1), at = rows.findIndex(row => row.startsWith("요약: ")), extra = at >= 0 && rows[at + 1] && !/^(This|까닭|Tell)/.test(rows[at + 1]) ? ` ${rows[at + 1].replace(/\\.*$/, "")}.` : "";
    return talkStream({ text: finished ? `${summary || "맡기신 일을 끝냈어요"}.${extra}(미리보기 가짜 AI)` : `끝까지 하지 못했어요. ${why} 다시 하려면 말씀해 주세요(미리보기 가짜 AI).`, calls: [] }, body);
  }
  // 예약 실행(lib/schedule/turn.ts — 손님이 화면에 없는 차례): 짧은 결과 한 줄 — 다음 말 제안(suggest_next)은 talkStream 이 함께 부른다(사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩)
  if (body.stream === true && Array.isArray(body.tools) && body.tools.some(tool => tool?.name === "start_work") && JSON.stringify(body.messages ?? "").includes("[예약한 일")) {
    return talkStream({ text: "예약하신 일을 했어요. 오늘 할 일은 세 가지로 정리했어요(미리보기 가짜 AI).", calls: [] }, body);
  }
  /*
   * 흘려보내는 답(stream: true) — 첫 말의 AI 한마디(live-comment.ts)가 이 길로 온다. 예전엔 JSON 한 덩이를 돌려줘 스트림 읽기가 글을 못 찾았고,
   * 그래서 가짜 AI 미리보기에서는 한마디가 아예 나오지 않아 순서 버그(2026-11-30 '메이플')를 볼 수 없었다.
   * 정해진 문장을 몇 글자씩 나눠 SSE 로 흘린다. SYNTHETIC_STREAM_DELAY_MS(기본 80)만큼 조각 사이를 띄운다.
   */
  if (body.stream === true) {
    // AI 한마디(보조 의견)는 정해진 두 문장, 그 밖의 흘려보내는 글(계획서 장 등)은 평소 가짜 글 그대로
    const sentence = /보조 의견을 씁니다/.test(system) ? "좋은 출발이에요. 처음에는 한 가지로 작게 시험해 보고, 첫 손님 반응을 보며 넓혀 가면 돼요(미리보기 가짜 AI)." : schema ? JSON.stringify(gen(schema)) : system.includes("'@@@ 장키'") ? wholePlan(userText(body.messages?.[0]?.content)) : markdown(userText(body.messages?.[0]?.content));
    const pieces = sentence.match(/.{1,6}/gsu) ?? [sentence];
    const gapFor = /보조 의견을 씁니다/.test(system);
    const gap = Number(process.env.SYNTHETIC_STREAM_DELAY_MS ?? 80) || 0;
    const encoder = new TextEncoder();
    const sse = payload => encoder.encode(`event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`);
    console.log(`[fake-anthropic] stream ${sentence.length}b`);
    return new Response(new ReadableStream({
      async start(controller) {
        controller.enqueue(sse({ type: "message_start", message: { id: "msg_synthetic", type: "message", role: "assistant", content: [], usage: { input_tokens: 0, output_tokens: 0 } } }));
        controller.enqueue(sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }));
        for (const piece of pieces) {
          if (gap > 0 && gapFor) await new Promise(resolve => setTimeout(resolve, gap));
          controller.enqueue(sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: piece } }));
        }
        controller.enqueue(sse({ type: "content_block_stop", index: 0 }));
        controller.enqueue(sse({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 0 } }));
        controller.enqueue(sse({ type: "message_stop" }));
        controller.close();
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  }
  // 일반 모드의 '문장 읽기'(idea-understanding.ts)는 원문에 있는 구절만 받는다 — 가짜 답도 원문에서 뽑아 화면에 '이렇게 알아들었어요'가 보이게 한다
  // 첫 문장 읽기 두 호출(말한 것 · 짐작)도 SYNTHETIC_AI_DELAY_MS 만큼 늦춘다 — 느린 읽기가 저장 시한 안팎에서 어떻게 되는지 0원으로 본다
  const readDelay = () => { const ms = Number(process.env.SYNTHETIC_AI_DELAY_MS) || 0; return ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : null; };
  const said = body.output_config?.format?.name === "understood_idea" || /countPeriod/.test(JSON.stringify(schema ?? {}));
  if (said) {
    const source = (() => { try { return JSON.parse(userText(body.messages?.[0]?.content)).text ?? ""; } catch { return ""; } })();
    const pick = re => source.match(re)?.[0] ?? "";
    const fake = { price: pick(/\d+[만천]\s?원/), unitCost: "", monthlyCost: "", budget: "", hoursPerWeek: "", channel: pick(/스마트스토어|인스타|플리마켓|아이디어스/), channel2: source.match(/스마트스토어|인스타|플리마켓|아이디어스/g)?.[1] ?? "", channel3: source.match(/스마트스토어|인스타|플리마켓|아이디어스/g)?.[2] ?? "", customer: "", offer: "", goal: "",
      staff: /혼자/.test(source) ? "solo" : "none", staffQuote: pick(/혼자[^.,]*/), days: /평일만/.test(source) ? "weekdays" : "none", daysQuote: pick(/평일만/), place: /상가|매장|점포/.test(source) ? "shop" : /집에서/.test(source) ? "home" : "none", placeQuote: pick(/[가-힣]*\s?(?:상가|매장|점포)(?:\s?\d+층)?|집에서/), countPeriod: "none", countNumber: 0, countUnit: "", countQuote: "" };
    await readDelay();
    return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(fake) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  // 손님 문의 답 초안(lib/cs-reply/prompt.ts — 가장 싼 모델 · 틀 inquiry_reply): 가게 이름 한 줄 + 묻는 말에 맞춘 확인 까닭 · 확인할 것. 숫자 · 연락처 · 홍보 말은 넣지 않는다(코드 검사를 지나는 답)
  if (system.startsWith("[문의 답 초안]")) {
    const said = userText(body.messages?.[0]?.content);
    const facts = (said.split("<가게_정보>")[1] ?? "").split("</가게_정보>")[0], ask = (said.split("<손님_문의>")[1] ?? "").split("</손님_문의>")[0];
    const shop = facts.match(/가게 이름: ([^\n]+)/)?.[1]?.trim() ?? "";
    const reasons = [/얼마|가격|비용/.test(ask) && !/가격: /.test(facts) ? "price" : "", /예약/.test(ask) ? "booking" : "", /환불|취소/.test(ask) ? "refund" : ""].filter(Boolean);
    const fake = {
      draft: `안녕하세요, ${shop ? `${shop}입니다` : "문의 주셔서 고맙습니다"}. 남겨 주신 문의 잘 받았어요. ${reasons.includes("booking") ? "원하시는 날짜와 시간을 알려 주시면 확인해서 바로 안내해 드릴게요." : "확인해서 자세히 안내해 드릴게요."}(미리보기 가짜 AI)`,
      need: reasons.length ? "owner" : "none", reasons, unknown: reasons.includes("booking") ? ["원하시는 날짜와 시간"] : [],
    };
    await readDelay();
    return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(fake) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  // 기억 정리(lib/talk/memory-archive.ts — 대화 한 덩어리 → 기억 하나): 대화 글의 손님 말만으로 제목 · 문단 셋(한 일 · 다음 · 열린 일)을 만든다. 없는 사실을 보태지 않는다
  if (system.startsWith("[기억 정리]")) {
    const transcript = (userText(body.messages?.[0]?.content).split("<transcript>")[1] ?? "").split("</transcript>")[0].trim().split("\n").filter(Boolean);
    const said = transcript.filter(line => / 손님: /.test(line)), first = said[0] ?? "", time = first.slice(0, 5), words = first.replace(/^\d\d:\d\d 손님: /, "");
    const fake = { title: `${words.slice(0, 24)}${words.length > 24 ? "…" : ""}`, content: `${time}에 손님이 "${words.slice(0, 80)}"라고 말했고, 오늘창업이 답했다(미리보기 가짜 AI · 손님 말 ${said.length}개).\n\n다음 단계는 대화에서 이어 간다.\n\n열린 일: 없음` };
    return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(fake) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  // 질문 답 읽기(intake-reader)는 '읽은 것 없음'으로 답한다 — 예전엔 틀에 맞춘 합성 답이 '사업 설명 모름' 같은 엉뚱한 값을 넣었다. 못 읽은 답의 화면 흐름(다시 묻기 → 넘어가기)을 0원으로 본다
  if (schema?.properties?.intent && schema?.properties?.updates) {
    return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ intent: "none", updates: [], unknown: [], ask: [], asks: false }) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  // 질문 답(helpIntake) — 지침의 '대신 해 드리는 일' 표에 있는 열린 일을 물으면 표대로 답한다(아니면 아래 틀 답 그대로)
  if (schema?.properties?.message && Object.keys(schema.properties).length === 1) {
    const input = (() => { try { return JSON.parse(userText(body.messages?.[0]?.content)); } catch { return {}; } })();
    const served = servedTask(system, String(input.question ?? ""));
    if (served) return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ message: served }) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  /*
   * 사업 방향을 본 뒤의 대화(intake-extraction chatIntake) — 묻는 말에는 긴 답만(접기 없이 다 보이는지 보려고 220자를 넘긴다),
   * '가격 … 원'처럼 값을 바꾸는 말이면 그 칸을 바꾸자고 한다. 예전 틀 답은 늘 답만 해서 '바꾸기 · 그대로 두기' 흐름을 0원으로 못 봤다(2026-12-01).
   */
  if (schema?.properties?.answer && schema?.properties?.changes && schema?.properties?.rethink) {
    const input = (() => { try { return JSON.parse(userText(body.messages?.[0]?.content)); } catch { return {}; } })();
    const message = String(input.message ?? ""), ids = new Set((input.facts ?? []).map(fact => fact.questionId));
    const served = servedTask(system, message);
    const amount = message.match(/(\d[\d,]*)\s*(만\s?원|원)/);
    const change = /가격|판매가|값/.test(message) && amount && ids.has("price") ? { questionId: "price", value: `${amount[1]}${amount[2].replace(/\s/g, "")}` } : null;
    const fake = served ? { answer: served, changes: [], rethink: false } : change ? { answer: "좋아요, 가격을 바꾸면 남는 돈과 첫 목표도 함께 달라져요(미리보기 가짜 AI).", changes: [change], rethink: false }
      : { answer: "지금 카드는 주 5시간, 예산 100만원 미만이라는 조건 안에서 가장 작게 시작할 수 있는 길을 골랐어요. 더 넓게 시작하는 방법도 있지만, 처음에는 손님 반응을 먼저 보고 넓히는 쪽이 돈과 시간을 덜 써요. 위 카드의 '다른 시작 방법'과 비교해 보시고, 조건이 바뀌면 말씀해 주세요. 예를 들어 쓸 수 있는 시간이 늘거나 예산이 달라지면 그 기준으로 다시 정리해 드릴게요. 기존 사업에서 바꿔 보고 싶은 부분이 있으면 편하게 적어 주세요(미리보기 가짜 AI).", changes: [], rethink: false };
    // 답을 기다리는 동안의 화면을 보려면 SYNTHETIC_CHAT_DELAY_MS 만큼 늦춘다
    const chatDelay = Number(process.env.SYNTHETIC_CHAT_DELAY_MS) || 0;
    if (chatDelay > 0) await new Promise(resolve => setTimeout(resolve, chatDelay));
    return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(fake) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  // 사업이 아닌 말('돈 벌고 싶다')을 사업으로 잡는 짐작(idea-understanding guessBusiness) — 팔 것이 안 보이는 글에만 정해진 한 줄을 돌려줘 0원 미리보기에서 그 흐름을 본다
  if (schema?.properties?.guessShaped) {
    const input = (() => { try { return JSON.parse(userText(body.messages?.[0]?.content)); } catch { return {}; } })(), source = input.text ?? "";
    const shaped = !/팔|판매|가게|카페|식당|학원|공방|샵|숍|매장|서비스|대행|수업|과외|세차|미용|배달/.test(source);
    const fake = { ...gen(schema), guessShaped: shaped, guessBusiness: shaped ? input.fallback ?? "집에서 만드는 수제 간식 온라인 판매(합성)" : "", ...(shaped ? { guessSector: "retail_commerce", guessOffer: "수제 간식 1봉지(합성)", guessPrice: 6000, guessUnitCost: 2000, guessMonthlyCost: 100000, guessCountPeriod: "일주일", guessCountNumber: 20, guessCountUnit: "봉지" } : {}) };
    await readDelay();
    return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(fake) }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  // 홈페이지 글 채우기(landing/ai-fill) — 틀 없이 JSON 을 바라는 호출이라 예전엔 '{}'가 나가 늘 '계획서 답 그대로' 화면만 보였다. 칸이 모두 열린 모습(카드 · 이용 순서 · 숫자 · 메뉴 · 자주 묻는 질문)을 0원으로 본다
  const homepageCopy = /홈페이지의 카피라이터/.test(system) ? JSON.stringify({
    tagline: "집에서 쉬는 시간을 채우는 작은 가게(합성)", cardsTitle: "이렇게 준비했어요", cardsIntro: "처음 오신 분도 고르기 쉽게 정리했어요(합성).",
    cards: [{ title: "대표 상품", body: "가장 많이 찾는 구성을 먼저 보여 드려요(합성)." }, { title: "손님이 얻는 것", body: "고르는 시간을 줄이고 바로 쓸 수 있어요(합성)." }, { title: "약속", body: "받으신 뒤 문제가 있으면 바로 도와 드려요(합성)." }, { title: "가격", body: "1개 22,000원(합성)" }],
    process: { title: "이용 순서", steps: ["① 고르기 — 마음에 드는 상품을 골라요", "② 주문하기 — 스토어에서 결제해요", "③ 받기 — 포장해서 보내 드려요"] },
    closing: "오늘 하나 골라 보세요(합성)", closingSub: "궁금한 점은 편하게 물어봐 주세요.", cta: "스토어에서 주문하기",
    facts: [{ value: "22,000원", label: "1개 가격" }, { value: "3종", label: "고를 수 있는 구성" }],
    menu: { title: "상품 안내", intro: "지금 준비된 상품이에요(합성).", items: [{ name: "기본 구성", price: "22,000원" }, { name: "선물 포장 구성", price: "문의" }] },
    faq: [{ question: "주문은 어디서 하나요?", answer: "스토어에서 주문하실 수 있어요(합성)." }, { question: "선물 포장도 되나요?", answer: "문의 주시면 안내해 드려요(합성)." }],
    // 사진 지시문 — 합성 미리보기는 가짜 그림 엔진이 있어(lib/landing/ai-photos-config.ts) 글 채우기 뒤에 사진 만들기 흐름이 0원으로 돈다. 프롬프트가 photos 를 부탁했을 때만 싣는다(운영 꺼짐과 같은 모양을 볼 때는 빠진다)
    ...(/photos\.hero/.test(system) ? { photos: {
      hero: "나무 탁자 위에 놓인 선물 상자와 리본",
      menu: ["흰 천 위에 놓인 작은 상자", "리본으로 묶은 포장 상자"],
      cards: ["선반에 가지런히 놓인 상자들", "포장지와 가위가 놓인 작업대", "상자를 건네는 손만", "창가에 놓인 종이 가방"],
      mood: "밝은 낮 햇살이 드는 깔끔한 분위기",
      logo: { symbol: "둥근 상자 모양 도형", color: "초록색" },
    } } : {}),
  }) : null;
  const text = homepageCopy ?? workIntakeJson(system, body) ?? (schema ? JSON.stringify(gen(schema)) : wantsJson ? "{}" : markdown(userText(body.messages?.[0]?.content)));
  console.log(`[fake-anthropic] ${schema ? "json" : wantsJson ? "json-noschema" : "text"} ${text.length}b`);
  // Optional pause so waiting screens (typing bubble, "정리 중") stay visible long enough to check.
  const delay = Number(process.env.SYNTHETIC_AI_DELAY_MS) || 0;
  if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
  return new Response(JSON.stringify({ id: "msg_synthetic", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 0, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
};

/*
 * 대화 AI 지침에 '[오늘창업이 대신 해 드리는 일]' 표(lib/agent/service-brief.ts)와 '부탁 먼저'(Request first) 지시가 왔고 손님 말에 표의 열린 일 이름이 있으면,
 * 표대로 답한다 — 0원 미리보기에서 표와 지시가 대화 AI 까지 가는지 본다. 표 · 지시가 없거나 표에 없는 일이면 null(예전 틀 답).
 */
function servedTask(system, message) {
  if (!system.includes("[오늘창업이 대신 해 드리는 일]") || !system.includes("Request first:")) return null;
  const rows = (system.split("[지금 해 드리는 일]")[1] ?? "").split("[준비 중")[0].split("\n").filter(row => row.startsWith("- ")).map(row => row.slice(2).split(" | "));
  const squash = text => String(text).replace(/\s+/g, "");
  // 묻거나 부탁하는 말에만 — 손님 답('…은 이미 했어요')에는 예전 틀 답
  const row = /[?？]|줘|주세요|있어|있나|가능|되나|돼/.test(message) ? rows.find(([title]) => title && squash(message).includes(squash(title))) : null;
  if (!row) return null;
  return `네, 대신 준비해 드려요. ${row[0]}에 넣을 내용은 오늘창업이 준비하고, ${(row[2] ?? "").replace("손님이 직접: ", "")}만 직접 하시면 돼요(미리보기 가짜 AI).`;
}

/** 가짜 AI 가 짓는 일 이름 · 이모지(start_work 의 title · emoji — 짧은 명사구, 손님 문장이 아니다) */
const workName = packed => /예약문의|문의보내/.test(packed) ? { title: "예약 문의 보내기", emoji: "📅" } : /회원가격/.test(packed) ? { title: "회원 가격 확인", emoji: "🔎" } : /주문내역/.test(packed) ? { title: "주문 내역 확인", emoji: "🧾" } : /영업시간/.test(packed) ? { title: "영업시간 확인", emoji: "🕘" } : { title: "사이트 확인", emoji: "🔎" };

/*
 * 자율 채팅 대본(lib/talk) — 실제 AI 없이 "첫 말 → save_facts + make_plan(바로 계획서 확인 카드) → … → '사업자등록 해 줘' → start_work(바로 시작) → 승인 요청에 말로 답하기(answer_request)"를 0원으로 본다.
 * 접수 질문표는 없다(2026-12-04): 금액 · 시간 같은 값을 묻지 않고 보기 칩도 내지 않는다 — 말하지 않은 칸은 서비스의 짐작으로 두고 바로 일로 간다(scripts/talk-no-questionnaire.test.ts).
 * 대화를 기억하지 않는다: 받은 요청(지침의 '대신 해 드리는 일' 표 · 손님 말 앞의 사업 상태 · 방금 받은 도구 결과)만 보고 다음 걸음을 정한다.
 *   도구 결과를 받았으면   그 결과로 한두 문장을 말한다(질문 · 보기 없음)
 *   손님 말을 받았으면     가려진 개인 식별 번호 → 받지 않는다고 말한다 · '매주 월요일 9시에 … 해 줘'(예약 도구가 열렸을 때) → draft_schedule(초안만) · 일 이름 + 부탁 → start_work(hint_recipe) · https 주소 + 부탁 → start_work(start_url, 설명서 없는 자유 과제) · 대기 중인 승인 요청에 맞는 말 → answer_request · 일 이름 + 물음 → 답만 ·
 *                        계획서 만들기 → make_plan · 할 수 있는 일 → list_tasks · 사업이 없으면 그 말로 save_facts.business + make_plan · 칸 이름표의 낱말이 든 사실(예산은 3천만 원) → 그 말만 save_facts.facts
 */
function talkScript(body, system, plainOnly = false) {
  const mark = "(미리보기 가짜 AI)";
  // 계획서 옵션 모드(운영자 + TALK_PLAN_OPTIONAL=1) — 도구 목록에 make_homepage 가 있을 때
  const optional = (body.tools ?? []).some(tool => tool?.name === "make_homepage");
  const squash = text => String(text).replace(/\s+/g, "");
  const blocksOf = message => Array.isArray(message?.content) ? message.content : [{ type: "text", text: String(message?.content ?? "") }];
  const rows = (system.split("[지금 해 드리는 일]")[1] ?? "").split("[준비 중")[0].split("\n").filter(row => row.startsWith("- ")).map(row => row.slice(2).split(" | "));
  const soon = (system.split("[준비 중 — 아직 열지 않은 일]")[1] ?? "").split("[지침]")[0].split("\n").filter(row => row.startsWith("- ")).map(row => row.slice(2).trim());
  const last = blocksOf(body.messages?.at(-1));
  const results = last.filter(block => block?.type === "tool_result");
  // 사업 상태 블록은 이번 손님 말 앞에 붙어 온다 — 도구 결과를 받은 걸음에서는 그 앞의 손님 말에서 찾는다
  // 상태 머리: 사업 상태(사업이 있거나 계획서가 켜졌을 때) 또는 머리 한 줄(lib/talk/business.ts talkStateHead — 범용 비서)
  const isState = text => String(text).startsWith("[지금 사업 상태") || String(text).startsWith("[지금 상태");
  const asked = [...(body.messages ?? [])].reverse().find(message => message.role === "user" && blocksOf(message).some(block => block?.type === "text" && isState(block.text)));
  // 사진 · 파일 블록(lib/talk/attach.ts)이 사업 상태 앞에 올 수 있다 — 상태는 그 글 블록, 손님 말은 그 뒤 글 블록(첨부만 보낸 말이면 없다)
  const askedBlocks = blocksOf(asked), stateAt = askedBlocks.findIndex(block => block?.type === "text" && isState(block.text));
  const state = String(askedBlocks[stateAt]?.text ?? askedBlocks[0]?.text ?? ""), said = String(askedBlocks.slice(stateAt + 1).filter(block => block?.type === "text").at(-1)?.text ?? "").trim();
  const sentFiles = askedBlocks.slice(0, Math.max(0, stateAt)).filter(block => block?.type === "image" || block?.type === "document" || block?.type === "text");
  // 칸 이름표(읽어 넣는 자리) — 손님 말에 그 칸 이름의 낱말이 가장 많이 든 칸에 그 말의 값만 넣는다. 묻는 목록이 아니다
  const keysFrom = text => ((text.split("[save_facts 칸 이름]\n")[1] ?? "").split("\n")[0]).split(", ").map(pair => pair.split("=")).filter(([key, label]) => key && label).map(([key, label]) => ({ key, words: label.split(/\s+/).filter(word => word.length >= 2) }));
  const factOf = (text, keys) => {
    const best = keys.map(item => ({ ...item, score: item.words.filter(word => text.includes(word)).length })).sort((a, b) => b.score - a.score)[0];
    if (!best?.score || /[?？]\s*$/.test(text)) return null;
    const amount = text.match(/\d[\d,.]*\s*(?:억|천만|백만|만|천)?\s*(?:원|시간|명|개)(?:\s*[~∼]\s*\d[\d,.]*\s*(?:억|천만|백만|만|천)?\s*(?:원|시간|명|개))?/)?.[0];
    return { key: best.key, value: amount ?? text, quote: amount ?? text };
  };
  if (results.length) {
    const uses = blocksOf(body.messages.at(-2)).filter(block => block?.type === "tool_use");
    const read = result => { try { return JSON.parse(typeof result.content === "string" ? result.content : result.content?.[0]?.text ?? "{}"); } catch { return {}; } };
    const done = results.map(result => ({ name: uses.find(use => use.id === result.tool_use_id)?.name ?? "", input: uses.find(use => use.id === result.tool_use_id)?.input ?? {}, out: read(result) }));
    // 가격을 공개한 업체 찾기(lib/providers/tools.ts): 찾기 도구가 스스로 답을 냈으면(shown — 비교 카드, 또는 지역 물음 + 지역 고르기 카드) 엔진이 차례를 닫는다.
    // 검색을 시키면(search_now 등) 이 가짜는 찾은 줄 없이 보여 주기를 부른다(그 도구가 이 차례에 있을 때만 — 검색 길이 없는 차례에는 없다) — 못 찾은 답 글은 코드가 쓴다(지어낸 업체 · 가격을 화면에 내지 않는다)
    const priced = done.find(item => item.name === "find_priced_providers");
    if (priced) return priced.out.status === "shown" || !(body.tools ?? []).some(tool => tool?.name === "show_price_compare") ? { text: "", calls: [] } : { text: "", calls: [{ name: "show_price_compare", input: { service: String(priced.input.service ?? ""), rows: [] } }] };
    if (done.some(item => item.name === "show_price_compare")) return { text: "", calls: [] };
    // 연결 카드를 내지 않은 need_connection(연결 표에서 미리 연결할 수 없는 서비스 · 이미 연결됨 — lib/talk/connect-need.ts) → 그 일을 바로 시작한다(로그인은 대화 안 로그인 카드)
    const needed = done.find(item => item.name === "need_connection" && /^(not_connectable|already_connected)$/.test(String(item.out.status ?? "")));
    if (needed) return { text: "", calls: [{ name: "start_work", input: { goal: said, plan: "사이트를 열어 볼게요. 로그인이 필요하면 대화에서 여쭤볼게요.", ...workName(squash(said)) } }] };
    const saved = done.find(item => item.name === "save_facts");
    if (saved) {
      const refused = (saved.out.rejected ?? []).find(item => /never stored/.test(item.why));
      if (refused) return { text: `그 번호는 받지 않아요. 저장하지 않았고, 필요할 때 공식 사이트에서 직접 넣으시면 돼요${mark}.`, calls: [] };
      if (saved.out.error) return { text: `지금은 적어 두지 못했어요. 어떤 사업을 하고 싶은지 한 문장으로 다시 말씀해 주세요${mark}.`, calls: [] };
      // 첫 말 — 같은 걸음에 부른 make_plan 의 결과로 다음 단계(계획서 확인 카드)를 말한다. 금액 · 시간은 묻지 않는다(짐작으로 둔다)
      const plan = done.find(item => item.name === "make_plan");
      // 이 사업의 첫마디 차례(도구가 정한다 — lib/talk/biz-opening.ts) — 되짚기 + 가벼운 질문 둘만(저장 · 짐작 알림 · 할 일 권유 없음 · 2026-12-11 점검 19차 2)
      if (saved.out.opening === true) return { text: `말씀하신 일을 시작하려고 하시는군요${mark}.\n1. 손님은 누가 될까요? (동네 주민 · 직장인 · 온라인 손님)\n2. 어떻게 시작해 볼까요? (혼자 작게 · 온라인부터 · 가게부터)`, calls: [] };
      if (saved.input.business) {
        const name = saved.out.business?.name ?? "새 사업";
        // 계획서 옵션 모드(lib/talk/plan-optional.ts) — 첫 말 뒤에는 계획서를 권하지 않고 지금 할 수 있는 일을 말한다(손님이 원했으면 옵션 카드 한 줄)
        if (optional) {
          // 저장된 이름이 손님 문장 그대로(…요 · …다)면 이름을 되풀이하지 않는다 — '향초 팔고 싶어요, 좋아요' 같은 말이 되지 않게
          const nameLead = /(?:요|다|죠|까)[.!?]?$/.test(name) ? "좋아요" : `${name}, 좋아요`;
          if (plan?.out.shown === "option card") return { text: `${nameLead}. 말씀하신 내용은 적어 두고, 나머지는 업종 기준으로 짐작해 뒀어요. 원하시면 이 내용으로 사업계획서를 만들어 드려요. 필요 없으면 그냥 이어서 말씀하셔도 돼요${mark}.`, calls: [] };
          const home = done.find(item => item.name === "make_homepage");
          if (home && !home.out.error) return { text: `${nameLead}. 말씀하신 내용은 적어 두고, 나머지는 업종 기준으로 짐작해 뒀어요. 홈페이지 초안을 열어 볼 수 있어요${mark}.`, calls: [] };
          return { text: `${nameLead}. 말씀하신 내용은 적어 두고, 나머지는 업종 기준으로 짐작해 뒀어요. 언제든 바꿀 수 있어요.\n\n지금 바로 홈페이지 초안을 만들거나 사업자등록을 준비해 드릴 수 있어요. 무엇부터 할까요?${mark}`, calls: [] };
        }
        if (plan && !plan.out.error) return { text: `${name}, 좋아요. 말씀하신 내용은 적어 두고, 나머지는 업종 기준으로 짐작해 뒀어요. 언제든 바꿀 수 있어요. 이대로 사업계획서를 만들 수 있어요${mark}.`, calls: [] };
        return { text: `${name}, 적어 뒀어요. 무엇을 누구에게 팔지 한 줄만 더 알려 주시면 바로 계획서를 만들 수 있어요${mark}.`, calls: [] };
      }
      return { text: (saved.input.unknown ?? []).length ? `그럼 그 부분은 제가 정해 둘게요${mark}.` : (saved.out.saved ?? []).length ? `네, ${saved.out.saved.join(", ")}(으)로 적어 둘게요${mark}.` : `네, 그 부분은 제가 정해 둘게요${mark}.`, calls: [] };
    }
    const work = done.find(item => item.name === "start_work");
    if (work) {
      const out = work.out, plan = String(work.input.plan ?? "");
      if (out.status === "started") return { text: `네, 맡을게요. ${plan} 지금 시작했어요${mark}.`, calls: [] };
      if (out.status === "waiting_for_identity_form") return { text: `네, 맡을게요. ${plan} 본인 정보는 아래 카드에서 한 번만 적어 주세요${mark}.`, calls: [] };
      if (out.status === "values_shown") return { text: `${out.name}: 대신 해 드리는 건 아직 준비하고 있어요. 넣을 내용은 정리해 뒀어요${mark}.`, calls: [] };
      if (out.status === "being_prepared") return { text: `${out.say} 준비되면 바로 해 드릴게요${mark}.`, calls: [] };
      return { text: `${out.say ?? "지금은 시작하지 못했어요."} 어느 사이트에서 할지 알려 주시면 다시 해 볼게요${mark}.`, calls: [] };
    }
    // 서류 표 체크리스트 · 사업자 확인(lib/documents/tool.ts) — 카드 · 한 줄이 답이라 짧게
    const checklist = done.find(item => item.name === "document_checklist");
    if (checklist) return { text: checklist.out.found ? `필요한 서류를 카드에 모았어요. 가진 건 [있어요]를 눌러 주세요${mark}.` : `그 일은 아직 서류 표에 없어요. 지어내서 알려 드리지 않을게요${mark}.`, calls: [] };
    const checked = done.find(item => item.name === "check_business_number");
    if (checked) return { text: checked.out.line ? `${checked.out.line}${mark}.` : `지금은 확인하지 못했어요${mark}.`, calls: [] };
    const docs = done.find(item => item.name === "prepare_documents" || item.name === "bundle_documents");
    if (docs) {
      if (docs.out.error) return { text: `${/nothing is ready/.test(docs.out.error) ? "아직 준비된 서류가 없어요." : "올려 주신 글에서 준비할 서류를 찾지 못했어요. 세무사님 글을 그대로 붙여 넣어 주세요."}${mark}`, calls: [] };
      if (docs.name === "bundle_documents") return { text: `준비된 ${docs.out.ready}개를 묶었어요. 카드에서 받아 세무사님께 직접 보내 주세요${mark}.`, calls: [] };
      const need = docs.out.needs_content_from_founder ?? [];
      if (docs.input.board) return { text: (docs.out.made_now ?? []).length ? `${docs.out.made_now.join(", ")}, 알려 주신 값으로 만들었어요. 카드에서 묶음을 받을 수 있어요${mark}.` : `아직 바뀐 것이 없어요${mark}.`, calls: [] };
      return { text: `요청 글에서 서류 ${(docs.out.documents ?? []).length}개를 찾았어요.${need.length ? ` ${need.join(", ")}은(는) 내용을 알려 주시면 만들어 드릴게요.` : ""}${mark}`, calls: [] };
    }
    // 말로 멈추기 — 멈췄으면 엔진이 차례를 끝낸다(여기 오지 않는다). 멈추지 못했으면 멈췄다고 말하지 않는다
    const stopped = done.find(item => item.name === "stop_work");
    if (stopped) return { text: `이미 끝난 일이라 멈출 것이 없어요${mark}.`, calls: [] };
    const texted = done.find(item => item.name === "send_text" || item.name === "request_signature");
    if (texted) return { text: texted.out.status === "waiting_for_approval" ? `카드를 보고 누르면 보낼게요${mark}.` : texted.out.status === "needs_connection" ? `먼저 업체를 연결해 주세요. 카드에서 연결 화면으로 갈 수 있어요${mark}.` : `${texted.out.error ?? "보낼 수 없어요."}${mark}`, calls: [] };
    const placed = done.find(item => item.name === "contact_counterpart");
    if (placed) return { text: placed.out.error ? `연락할 번호나 계정을 대화에 한 번 더 적어 주세요${mark}.` : `카드에서 연락할 방법을 골라 주세요${mark}.`, calls: [] };
    const answered = done.find(item => item.name === "answer_request");
    if (answered) return { text: answered.out.passed ? (/decline|dismiss/.test(String(answered.input.answer)) ? `알겠어요. 그건 하지 않을게요${mark}.` : `알겠어요. 이어서 할게요${mark}.`) : `지금은 기다리고 있는 요청이 없어요${mark}.`, calls: [] };
    const home = done.find(item => item.name === "make_homepage");
    if (home) return { text: home.out.error ? `홈페이지에 실을 ${(home.out.missing ?? ["내용"]).join(", ")}을(를) 한 줄로 알려 주세요${mark}.` : `홈페이지 초안을 열어 볼 수 있어요. 디자인과 글은 그 화면에서 바꿀 수 있어요${mark}.`, calls: [] };
    const plan = done.find(item => item.name === "make_plan");
    if (plan && optional) return { text: plan.out.refused ? `네, 그 이야기도 계속 도와 드릴게요. 필요한 서류나 할 일을 말씀해 주시면 바로 할게요${mark}.` : plan.out.shown === "option card" ? (/계획서/.test(said) ? `네, 지금까지 이야기한 내용으로 사업계획서를 만들어 드릴 수 있어요${mark}.` : `그런 자리에는 사업계획서가 있으면 도움이 돼요. 원하시면 만들어 드리고, 필요 없으면 그냥 이어서 말씀하셔도 돼요${mark}.`) : `만들어 둔 계획서가 있어요${mark}.`, calls: [] };
    if (plan) return { text: plan.out.error ? `먼저 어떤 사업인지 한 문장으로 알려 주세요${mark}.` : `지금까지 정한 내용으로 사업계획서를 만들 수 있어요${mark}.`, calls: [] };
    const tasks = done.find(item => item.name === "list_tasks");
    if (tasks) return { text: `말씀만 하시면 웬만한 일은 맡아요. 특히 ${(tasks.out.open_now ?? []).map(item => item.name).join(", ")}은(는) 잘 알아요. ${(tasks.out.being_prepared ?? []).slice(0, 3).map(item => item.name).join(", ")} 같은 일은 준비하고 있어요${mark}.`, calls: [] };
    const forgot = done.find(item => item.name === "forget_identity");
    if (forgot) return { text: forgot.out.removed ? `맡겨 두신 본인 정보를 지웠어요. 다음에 필요하면 다시 여쭤볼게요${mark}.` : `맡겨 두신 본인 정보가 없어요${mark}.`, calls: [] };
    // 기억(lib/talk/memory.ts — 기억이 켜진 운영자 차례에만 도구가 있다)
    const memo = done.find(item => ["memory_archive_now", "edit_episode", "delete_episode"].includes(item.name));
    if (memo) return { text: memo.out.error ? `지금은 기억에 적지 못했어요${mark}.` : memo.name === "delete_episode" ? (memo.out.removed ? `기억에서 지웠어요${mark}.` : `그 기억은 없어요${mark}.`) : memo.name === "edit_episode" ? `기억을 고쳤어요${mark}.` : `기억해 둘게요${mark}.`, calls: [] };
    const shown = done.find(item => item.name === "show_card");
    if (shown?.out.error) return { text: `아직 만들어 둔 것이 없어요. 먼저 만들어 드릴까요${mark}?`, calls: [] };
    return { text: `여기에서 열어 볼 수 있어요${mark}.`, calls: [] };
  }
  const hasBusiness = !state.includes("아직 만든 사업이 없어요") && !state.startsWith("[지금 상태"), keys = keysFrom(state), packed = squash(said);
  // 가격을 공개한 업체 찾기 — '○○ 찾아 줘 · 비교해 줘 · 얼마' 꼴의 서비스 말이면 찾기 도구를 곧바로(글 없이 · 서비스는 손님 말 그대로 — 무엇인지는 도구가 표에서 가린다).
  // 지역을 물은 바로 다음 차례(지역 고르기 카드가 보낸 말 '서울 마포구' · 직접 친 짧은 답)는 앞 손님 말의 서비스로 다시 찾는다(lib/providers/region-card.ts · 묻는 줄은 data/providers/services.json askRegion 과 같은 글 — scripts/rule-region-pick.test.ts 8)
  if ((body.tools ?? []).some(tool => tool?.name === "find_priced_providers")) {
    const PRICED_ASK = /(세무사|기장|사무실|오피스|간판|로고|상표|단말기|법인설립|정책자금).*(찾아|비교|얼마|가격|싼곳)/;
    const serviceOf = text => String(text).replace(/\s*(?:가격|값|비용)?\s*(?:싼\s*곳)?\s*(?:좀\s*)?(?:찾아|비교|알려|보여|추천|얼마).*$/, "").trim();
    if (PRICED_ASK.test(packed)) return { text: "", calls: [{ name: "find_priced_providers", input: { service: serviceOf(said) || said } }] };
    const saidBefore = (body.messages ?? []).filter(message => message.role === "user").map(message => String(blocksOf(message).filter(block => block?.type === "text" && !isState(block.text)).at(-1)?.text ?? "").trim());
    const aiBefore = blocksOf([...(body.messages ?? [])].reverse().find(message => message.role === "assistant")).map(block => block?.text ?? "").join("\n");
    const earlier = saidBefore.slice(0, -1).reverse().find(text => PRICED_ASK.test(squash(text)));
    if (earlier && aiBefore.includes("어느 동네에서 찾을까요?") && said.length <= 20) return { text: "", calls: [{ name: "find_priced_providers", input: { service: serviceOf(earlier) || earlier } }] };
  }
  // 범용 비서(옵션 모드 기본): 사업 상태가 붙지 않은 차례에는 손님이 자기 사업을 말할 때만 사업을 만든다(지침 business 줄) — 날씨 · 번역 · 예약 같은 말에는 save_facts 를 부르지 않는다
  // 사업을 '말하는' 문장만 — 일을 맡기는 부탁('가게 포스터 그림 만들어 줘')은 사업 설명이 아니다(홈페이지 부탁은 아래 wantHome 이 사업과 함께 받는다)
  const asksWork = /해줘|해주세요|만들어줘|만들어주세요|찾아줘|알려줘|보여줘|열어줘|그려줘/.test(packed);
  const businessTalk = /싶|하려|려고|준비\s*중|생각이|차리|창업|팔\s*거|가게|사업/.test(said) && !/[?？]\s*$/.test(said) && (!asksWork || /홈페이지|웹사이트|디자인|계획서/.test(packed));
  const planNeed = /지원사업|대출|투자|동업|정책자금/.test(packed);
  // 갈림길 보기 칩(offer_choices) — '어느 쪽부터 할지 물어봐' 말에만 글 한 줄 + 보기 둘. 화면 규칙 scripts/ui-rules.d/talk-bottom-visible.mjs 가 대화 맨 아래 칩이 입력창에 가리지 않는지 본다
  if (/어느쪽.{0,6}(물어|골라)/.test(packed)) return { text: `남은 일이 두 가지예요${mark}.`, calls: [{ name: "offer_choices", input: { question: "어느 쪽을 이어서 할까요?", options: ["홈페이지 초안 이어서 만들기", "사업자등록 신청 준비 이어서 하기"] } }] };
  // 신청 카드(apply_request — APPLY_REQUEST_ENABLED 일 때만 도구가 있다). 세무사 상담 · 사무실 계약 신청 말에만, 대화에서 들은 값만 채운다(이름 · 전화는 싣지 않는다)
  if (Array.isArray(body.tools) && body.tools.some(tool => tool?.name === "apply_request")) {
    const kind = /세무사/.test(packed) && /연결|상담|신청/.test(packed) ? "tax" : /사무실/.test(packed) && /계약|신청/.test(packed) ? "office" : null;
    if (kind) {
      const input = { kind };
      const region = said.match(/(서울|부산|인천|대구|대전|광주|경기)\s*[가-힣]+(구|시)/);
      if (region) input.region = region[0];
      const industry = said.match(/([가-힣]{2,10})(을|를)?\s*(하려|할\s*거|운영|창업)/);
      const job = industry?.[1].replace(/(을|를)$/, "");
      if (job && !/사무실|세무사/.test(job)) input.industry = job;
      if (/법인/.test(packed)) input.bizType = "corp"; else if (/개인사업/.test(packed)) input.bizType = "personal";
      if (kind === "tax") { if (/기장|장부/.test(packed)) input.want = "bookkeeping"; else if (/신고/.test(packed)) input.want = "filing"; else if (/설립/.test(packed)) input.want = "incorporation"; }
      if (kind === "office" && /작심/.test(packed)) input.officePick = "zaksimspace";
      return { text: `신청 카드를 띄울게요${mark}.`, calls: [{ name: "apply_request", input }] };
    }
  }
  // 계획서 옵션 모드 — 거절 · 홈페이지(디자인) · 보관함 · 계획서가 도움이 될 이야기(지원사업 · 대출 · 투자 · 동업)
  if (optional) {
    const lastAi = blocksOf([...(body.messages ?? [])].reverse().find(message => message.role === "assistant")).map(block => block?.text ?? "").join("\n");
    const refuse = /괜찮|됐어|필요없|안만들|말고|싫|아니|패스/.test(packed) && (/계획서/.test(packed) || lastAi.includes("만들기 확인"));
    if (refuse) return { text: `알겠어요, 계획서는 빼고 할게요. 홈페이지 초안이나 사업자등록 중에 무엇부터 할까요?${mark}`, calls: [] };
    // 사업 특화 대본은 맨 뒤 차례다 — 손님이 도구로 할 일을 맡긴 말(미니앱 · 문서 · 그림 · 예약 · 사이트 일 …)은 낱말('매출 장부 미니앱 만들어 줘'의 '매출')이 겹쳐도 가로채지 않는다.
    // 특화 대본 없이 같은 말을 한 번 더 읽어, 저장 · 계획서(특화 대본의 받아들임이 스스로 하는 일) 말고 다른 도구를 부르면 그쪽이 이긴다. 규칙 시험: scripts/talk-business-special.test.ts 8)
    const special = plainOnly ? null : bizSpecial({ said, packed, lastAi, body, blocksOf, hasBusiness, mark });
    if (special && !talkScript(body, system, true).calls.some(call => !BIZ_OWN_CALLS.includes(call.name))) return special;
    // 홈페이지 · 디자인을 해 달라는 부탁일 때만("로고 디자인을 해 주고 싶어요" 같은 사업 설명은 아니다)
    const wantHome = /홈페이지|웹사이트|디자인/.test(packed) && /해줘|해주세요|만들어줘|만들어주세요|부탁|보여줘|열어줘/.test(packed);
    if (!hasBusiness && (state.includes("아직 만든 사업이 없어요") || businessTalk)) return { text: "", calls: [{ name: "save_facts", input: { business: said } }, ...(/계획서/.test(said) || planNeed ? [{ name: "make_plan", input: {} }] : []), ...(wantHome ? [{ name: "make_homepage", input: {} }] : [])] };
    if (wantHome) return { text: "", calls: [{ name: "make_homepage", input: {} }] };
    if (/보관함/.test(packed)) return { text: "", calls: [{ name: "show_card", input: { what: "files" } }] };
    if (hasBusiness && planNeed && !/계획서/.test(packed)) return { text: "", calls: [{ name: "make_plan", input: {} }] };
  }
  const named = rows.find(([title]) => title && packed.includes(squash(title))), namedSoon = soon.find(title => packed.includes(squash(title).slice(0, 5)));
  const request = /해줘|해줄|해주|부탁|도와|대신|맡/.test(packed);
  // 개인 식별 번호는 서버가 가려서 보낸다([가린 번호]) — 받지 않는다고 한 번 말한다. 가려지지 않은 번호가 오면 save_facts 로 넘겨 도구가 거절하는지 본다
  if (said.includes("[가린 번호]") || said.includes("[가림]")) return { text: `그 번호는 받지 않아요. 저장하지 않았고, 필요할 때 공식 사이트에서 직접 넣으시면 돼요${mark}.`, calls: [] };
  if (/\d{6}-?[1-8]\d{6}/.test(said)) return { text: "", calls: [{ name: "save_facts", input: { facts: [{ key: "customer", value: said, quote: said }] } }] };
  // 기억 — '기억해'는 그 말을 바로 기억에(근거 = 손님 말 그대로), '잊어'는 상태 블록 [기억] 칸에서 낱말이 겹치는 기억을 바로 지운다(근거 = 이번 손님 말)
  if ((body.tools ?? []).some(tool => tool?.name === "memory_archive_now")) {
    const forget = packed.match(/잊어/)?.[0] ?? (/기억/.test(packed) ? packed.match(/지워|삭제/)?.[0] : null);
    const kept = [...state.matchAll(/^- path=(\S+) · \S+ · ([^:\n]*): ([^\n]*)$/gm)].map(hit => ({ path: hit[1], words: `${hit[2]} ${hit[3]}`.split(/\s+/).filter(word => word.length >= 2) }));
    if (forget && kept.length) {
      // 손님 말의 낱말(2자 이상, '잊어' · '얘기' 같은 말 빼고)이 기억 낱말 안에 있으면 그 기억 — 없으면 아무것도 지우지 않고 되묻는다
      const asked = said.split(/[\s.,!?]+/).filter(word => word.length >= 2 && !/잊어|지워|삭제|기억|얘기|이야기/.test(word));
      const hit = kept.find(item => item.words.some(word => asked.some(token => word.includes(token))));
      if (!hit) return { text: `어떤 기억을 지울지 한 번만 더 알려 주세요${mark}.`, calls: [] };
      return { text: "", calls: [{ name: "delete_episode", input: { path: hit.path, quote: forget } }] };
    }
    if (/기억해/.test(packed)) { const content = said.replace(/[.,!?\s]*기억해\s*(?:줘|둬|주세요|줄래)?[.!?\s]*$/, "").trim(); if (content) return { text: "", calls: [{ name: "memory_archive_now", input: { title: content.slice(0, 20), content, quotes: [content] } }] }; }
  }
  // 본인확인 정보 — 값은 대화에 오지 않는다. 맡겼다는 말이면 서버가 일하는 동안 남은 질문을 잇고, 지워 달라면 지운다
  if (/^본인정보를맡겼어요/.test(packed)) return { text: `네, 받았어요. 서버에서 진행할게요. 카카오톡 알림이 오면 승인만 해 주세요${mark}.`, calls: [] };
  if (/본인정보/.test(packed) && /지워|삭제/.test(packed)) return { text: "", calls: [{ name: "forget_identity", input: {} }] };
  // 말로 멈추기 — 돌고 있는 일이 있고 멈춰 달라는 말이면 한 줄(앞으로 할 일) 뒤 stop_work. 멈춘 것 · 닫은 것 · 안 할 것은 서비스가 붙인다
  if (state.includes("[돌고 있는 일]") && /멈춰|그만|중단|취소해/.test(packed)) return { text: `네, 바로 멈출게요${mark}.`, calls: [{ name: "stop_work", input: {} }] };
  // 도는 중 조건 바꾸기 — 돌고 있는 일이 있고 '○○ 말고 △△(으)로' 꼴이면 앞 부탁의 ○○ 를 △△ 로 바꿔 change_work(앞 일은 조용히 거두고 하나만 다시 — lib/talk/change-work.ts). 진짜 AI 는 꼴이 아니라 뜻으로 가른다
  const swap = state.includes("[돌고 있는 일]") ? said.match(/(\S+?)\s*말고\s*(\S+?)(?:으로|로)(?:\s|$)/) : null;
  if (swap) {
    const before = [...(body.messages ?? [])].reverse().filter(message => message.role === "user" && typeof message.content === "string").map(message => message.content).find(text => text.includes(swap[1])) ?? said;
    const goal = before.split(swap[1]).join(swap[2]);
    return { text: "", calls: [{ name: "change_work", input: { goal, plan: `${swap[2]} 기준으로 바로 다시 알아볼게요${mark}.`, ...workName(goal.replace(/\s/g, "")) } }] };
  }
  // 사진 · 파일을 받았다 — 무엇을 받았는지만 말한다(가짜 AI 는 그림을 읽지 못한다)
  if (sentFiles.length) { const images = sentFiles.filter(block => block.type === "image").length, files = sentFiles.length - images; return { text: `${[images ? `사진 ${images}장` : "", files ? `파일 ${files}개` : ""].filter(Boolean).join(", ")}을 받았어요${mark}.`, calls: [] }; }
  // 대기 중인 승인 요청 — 손님 말이 그 요청의 답이면 넘긴다(요청이 없으면 넘기지 않는다)
  const waiting = (state.match(/\[대기 중인 승인 요청\] (login|otp|browser|approve|choice) · "([^"]*)"/) ?? []).slice(1);
  if (waiting.length) {
    const [kind] = waiting, options = [...(state.split("[대기 중인 승인 요청]")[1] ?? "").matchAll(/choose with that option \(([^)]*)\)/g)].flatMap(hit => [...hit[1].matchAll(/"([^"]+)"/g)].map(item => item[1]));
    if (kind === "approve" && /하지마|하지말|아니|싫|안돼|취소/.test(packed)) return { text: "", calls: [{ name: "answer_request", input: { answer: "decline" } }] };
    if (kind === "approve" && /^(응|네|예|좋아|그래)|해줘|해주세요|승인|눌러/.test(packed)) return { text: "", calls: [{ name: "answer_request", input: { answer: "approve" } }] };
    if (kind === "choice") { const picked = options.find(option => packed.includes(squash(option))); if (picked) return { text: "", calls: [{ name: "answer_request", input: { answer: "choose", option: picked } }] }; }
    if (kind !== "approve" && kind !== "choice" && /인증했|했어|다했|끝냈|완료|넣었/.test(packed)) return { text: "", calls: [{ name: "answer_request", input: { answer: "done" } }] };
  }
  // 연락하기 — 도구가 있고 말에 번호 · 인스타 계정 · 메일 가운데 하나 + '전화 · 연락 · 물어'가 있으면 contact_counterpart(어떤 방법을 보일지는 코드가 정한다 · AI 대신 걸기는 가짜 전화 업체)
  const phoneNo = said.match(/0\d{1,3}[-\s]?\d{3,4}[-\s]?\d{4}/), instaId = said.match(/@([A-Za-z0-9._]{2,30})/), mailTo = said.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/);
  if ((body.tools ?? []).some(tool => tool?.name === "contact_counterpart") && (phoneNo || instaId || mailTo) && /전화|연락|물어/.test(said)) return { text: "", calls: [{ name: "contact_counterpart", input: { purpose: "가격 문의", counterpart: said.trim().split(/\s+/)[0] || "가게", questions: ["가격이 얼마인지", "언제 받을 수 있는지"], ...(phoneNo ? { number: phoneNo[0] } : {}), ...(instaId && !mailTo?.[0].includes(instaId[0]) ? { instagram: instaId[0] } : {}), ...(mailTo ? { email: mailTo[0] } : {}) } }] };
  // 문자 · 서명 요청 — 도구가 있고 말에 휴대폰 번호 + '문자' / '서명'이 있으면 카드만 낸다(가짜 업체 · lib/integrations/tools.ts)
  const mobileNo = said.match(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/);
  if ((body.tools ?? []).some(tool => tool?.name === "send_text") && mobileNo && /문자/.test(said)) return { text: "", calls: [{ name: "send_text", input: { to: [mobileNo[0]], text: (said.match(/[“"']([^“”"']{2,300})[”"']/) ?? [])[1] ?? "안녕하세요. 내일 오후 2시 예약 확인드려요. 변경이 필요하면 이 번호로 답장 주세요." } }] };
  // 자체 서명 링크(SIGN_LINK_ENABLED) — 도구 입력에 받을 곳이 없으면(번호 없이도) 이름만으로 부른다
  const signTool = (body.tools ?? []).find(tool => tool?.name === "request_signature");
  if (signTool && !(signTool.input_schema?.required ?? []).includes("signer_contact") && /서명/.test(said) && /([가-힣]{2,4})\s*(?:님|씨)/.test(said)) return { text: "", calls: [{ name: "request_signature", input: { document: "latest", signer_name: (said.match(/([가-힣]{2,4})\s*(?:님|씨)/) ?? [])[1] } }] };
  if ((body.tools ?? []).some(tool => tool?.name === "request_signature") && mobileNo && /서명/.test(said)) return { text: "", calls: [{ name: "request_signature", input: { document: "latest", signer_name: (said.match(/([가-힣]{2,4})\s*(?:님|씨)/) ?? [])[1] ?? "김민수", signer_contact: mobileNo[0] } }] };
  // 서류 준비 — 세무사 글을 붙여 넣으면 목록을 만들고, 지난 대화의 서류 목록에 빈칸이 있고 이번 말에 날짜 · 금액 줄이 있으면 그 표를 넘긴다
  // 서류 표 — '…하려면 뭐가 필요해?'면 표의 일 이름 · 부르는 말(도구 설명의 목록)에서 고르고, 없으면 other(표에 없는 일)
  const checklistTool = (body.tools ?? []).find(tool => tool?.name === "document_checklist");
  if (checklistTool && /필요해|필요한 서류|뭐가 필요|무슨 서류/.test(said)) {
    const menu = [...String(checklistTool.description).matchAll(/([a-z0-9.-]+) = ([^(;]+)\(([^)]*)\)/g)].map(hit => ({ id: hit[1], words: [hit[2].trim(), ...hit[3].split(", ")] }));
    const hit = menu.find(item => item.words.some(word => squash(said).includes(squash(word))));
    return { text: "", calls: [{ name: "document_checklist", input: hit ? { task: hit.id } : { task: "other", asked: said.trim() } }] };
  }
  const bizNo = said.match(/\d{3}-?\d{2}-?\d{5}/);
  if ((body.tools ?? []).some(tool => tool?.name === "check_business_number") && bizNo && /사업자/.test(said)) return { text: "", calls: [{ name: "check_business_number", input: { number: bizNo[0] } }] };
  const docTools = (body.tools ?? []).some(tool => tool?.name === "prepare_documents");
  if (docTools && /세무/.test(said) && said.split("\n").length >= 3) return { text: "", calls: [{ name: "prepare_documents", input: {} }] };
  const history = (body.messages ?? []).map(message => blocksOf(message).map(block => block?.text ?? "").join("\n")).join("\n");
  const boardLine = [...history.matchAll(/서류 목록 board (\S+): [^\n]*?알려 주실 것: ([^\n]*)\)/g)].at(-1);
  const tableItem = boardLine?.[2].split(" / ").find(entry => /빈칸: [^)]*표 내용/.test(entry))?.split(" ")[0];
  const boardHit = boardLine && tableItem ? [null, boardLine[1], tableItem] : null;
  const amounts = [...said.matchAll(/(\d+월 \d+일) (\S+) ([\d,]+원)/g)].map(hit => [hit[1], hit[2], hit[3]]);
  if (docTools && boardHit && amounts.length) return { text: "", calls: [{ name: "prepare_documents", input: { board: boardHit[1], tables: [{ item: boardHit[2], columns: ["날짜", "쓴 곳", "금액"], rows: amounts }] } }] };
  const boardAny = [...history.matchAll(/서류 목록 board (\S+):/g)].at(-1);
  if (docTools && boardAny && /묶어/.test(packed)) return { text: "", calls: [{ name: "bundle_documents", input: { board: boardAny[1] } }] };
  // 예약 — '매주 월요일 9시에 … 해 줘' 같은 말이고 예약 초안 도구가 열려 있으면(운영자 + TALK_SCHEDULE_ENABLED) 초안만 쓴다. 확정은 손님의 [예약하기] 단추
  const scheduleTool = (body.tools ?? []).some(tool => tool?.name === "draft_schedule");
  const when = packed.match(/(매일|매주|매달)(?:([월화수목금토일])요일)?(?:(\d{1,2})일)?(오전|오후)?(\d{1,2})시/);
  if (scheduleTool && when && request) {
    const [, every, day, monthday, half, hourText] = when;
    const hour = (Number(hourText) % 12) + (half === "오후" ? 12 : 0) || (half === "오전" ? 0 : Number(hourText));
    const at = `${String(hour).padStart(2, "0")}:00`;
    const rule = every === "매일" ? { freq: "daily", at } : every === "매달" ? { freq: "monthly", monthday: Number(monthday ?? 1), at } : { freq: "weekly", days: [1 + "월화수목금토일".indexOf(day ?? "월")], at };
    const task = said.replace(/^.*?\d{1,2}시(?:에|마다)?\s*/, "").trim() || said;
    // 프로필 ⋮ → 고치기로 온 대화(앞 AI 말 '지금 ‘이름’은 … 하도록 되어 있어요' — lib/talk/profile-view.ts)면 그 예약을 바꾸는 초안(replaces · 같은 이름 · 할 일은 그대로)
    const editing = [...history.matchAll(/지금 ‘([^’]+)’[은는] [^\n]*?에 ‘([^’]+)’ 하도록 되어 있어요/g)].at(-1);
    if (editing) return { text: "", calls: [{ name: "draft_schedule", input: { name: editing[1], task: editing[2], rule, replaces: editing[1], emoji: "📝" } }] };
    return { text: "", calls: [{ name: "draft_schedule", input: { name: task.replace(/\s*(해\s*줘|해\s*주세요|부탁해)\s*$/, "").slice(0, 20) || "예약한 일", task, rule, emoji: "📝" } }] };
  }
  // 결과물 만들기(lib/artifacts/talk.ts — 결과물 스위치를 켠 운영자에게만 도구가 온다): 미니앱 · 문서 · 그림 부탁이면 그 도구를 부른다(만들면 차례가 끝난다 — 결과 걸음이 없다)
  const offered = name => (body.tools ?? []).some(tool => tool?.name === name);
  // 연결이 필요한 일(lib/talk/connect-need.ts — 대화 카드 스위치를 켠 운영자에게만 도구가 온다): 손님 계정이 있어야 하는 메일 · 일정 부탁 → 사이트를 열지 않고 연결 카드 + 연결하면 바로 할 일(손님이 말한 날짜 · 시각 그대로 — 푸는 것은 코드)
  if (offered("need_connection") && /메일|일정|캘린더/.test(packed) && /줘|주세요|해주|알려|만들어|넣어/.test(packed) && !/연결/.test(packed)) {
    const calendar = /일정|캘린더/.test(packed);
    const services = calendar ? ["구글 캘린더", "네이버 캘린더", "Microsoft 365"] : [/지메일|구글/.test(packed) ? "지메일" : "네이버 메일"];
    const when = said.match(/(?:다다음|다음|이번)\s*주\s*[월화수목금토일]요일(?:\s*(?:오전|오후)?\s*\d{1,2}\s*시(?:\s*반)?)?|(?:오늘|내일|모레)(?:\s*(?:오전|오후)?\s*\d{1,2}\s*시(?:\s*반)?)?/)?.[0];
    const what = said.match(/([가-힣]+)\s*일정/)?.[1];
    const then = calendar ? `${when ? `${when.replace(/에$/, "")} ` : ""}${what ? `${what} ` : ""}일정을 바로 넣어 둘게요` : "안 읽은 메일 수부터 바로 확인해 드릴게요";
    return { text: `${calendar ? "일정을 넣을 캘린더" : services[0]}부터 연결해야 해요${mark}.`, calls: [{ name: "need_connection", input: { services, then } }] };
  }
  // 주제 없이 '미니앱 만들어 줘'만 — 보관함 만들기 시트 '미니앱' 줄이 저절로 보내는 말(참고 앱 실측 12-8): 만들지 않고 말풍선 셋(소개 · '예를 들면' + 번호 3 · 주제를 물음)
  if (offered("make_document") && packed === "문서만들어줘") return { text: `PDF · PPT · 워드 · 엑셀 문서를 바로 받을 수 있게 만들어 드릴 수 있어요.\n\n예를 들면\n\n1. 가게 메뉴판 PDF\n2. 개업 행사 안내 PPT\n3. 한 달 매출 정리 엑셀\n\n어떤 내용의 문서가 필요하신지 말씀해 주세요${mark}.`, calls: [] };
  if (offered("make_image") && packed === "이미지만들어줘") return { text: `가게에 쓸 그림을 만들어 드릴 수 있어요.\n\n예를 들면\n\n1. 개업 알림 포스터\n2. SNS 올릴 신메뉴 이미지\n3. 가게 앞 안내판 그림\n\n어떤 그림이 필요하신지 말씀해 주세요${mark}.`, calls: [] };
  if (offered("make_miniapp") && packed === "미니앱만들어줘") return { text: `오늘창업 안에서 바로 열리고 기록도 남는 작은 앱을 만들어 드릴 수 있어요.\n\n예를 들면\n\n1. 하루 매출을 적는 매출 장부\n2. 손님 예약을 모아 보는 예약표\n3. 재료가 떨어질 때를 알려 주는 재고 관리\n\n어떤 주제로, 어떤 기능이 있으면 좋을지 말씀해 주세요${mark}.`, calls: [] };
  if (offered("make_miniapp") && /미니앱|장부|대시보드|예약표/.test(packed)) return { text: "", calls: [{ name: "make_miniapp", input: { title: /장부/.test(packed) ? "매출 장부" : "할 일 목록", request: said, emoji: /장부/.test(packed) ? "📒" : "✅" } }] };
  if (offered("make_document") && /문서|PPT|ppt|워드|엑셀|PDF|pdf/.test(packed)) return { text: "", calls: [{ name: "make_document", input: { title: "행사 안내", format: /PPT|ppt/.test(packed) ? "pptx" : /워드/.test(packed) ? "docx" : /엑셀/.test(packed) ? "xlsx" : "pdf", request: said } }] };
  if (offered("make_image") && /이미지|그림|포스터/.test(packed)) return { text: "", calls: [{ name: "make_image", input: { title: "가게 포스터", request: said, shape: "portrait" } }] };
  if ((named || namedSoon) && request) return { text: "", calls: [{ name: "start_work", input: { goal: said, plan: named ? "신청서를 채우고 제출 앞에서 멈출게요." : "", title: `${named ? named[0] : namedSoon} 신청`, emoji: "📝", hint_recipe: named ? named[0] : namedSoon } }] };
  // 설명서 없는 자유 과제 — 말에 https 주소가 있고 부탁이면 그 주소에서 바로 시작한다
  const link = said.match(/https:\/\/[^\s]+/);
  if (link && /줘|주세요|해주|확인|찾아|알려|읽어|부탁/.test(packed)) return { text: "", calls: [{ name: "start_work", input: { goal: said.replace(link[0], "").replace(/^\s*(에서|에)\s+/, "").trim() || said, plan: "읽기만 하고, 누르기 전에는 먼저 여쭤볼게요.", ...workName(packed), start_url: link[0] } }] };
  // 범용 비서 — 표에 없는 일도 목표만으로 시작한다(시작 주소 · 설명서 없이)
  if (optional && /찾아|알아봐|확인|비교|조회|예약|신청/.test(packed) && /줘|주세요|해주|부탁/.test(packed)) return { text: "", calls: [{ name: "start_work", input: { goal: said, plan: "찾아보기만 하고, 누르기 전에는 먼저 여쭤볼게요.", ...workName(packed) } }] };
  if (named) return { text: `${named[0]}은 문을 열기 전에 해 두면 돼요. 준비되면 제가 대신 준비해 드리고, ${(named[2] ?? "").replace("손님이 직접: ", "")}만 직접 하시면 돼요${mark}.`, calls: [] };
  if (/계획서/.test(said) && /만들|짜|써/.test(said)) return { text: "", calls: [{ name: "make_plan", input: {} }] };
  if (/(뭘|무엇을|어떤일을?)해줄|할수있는일|해줄수있는일/.test(packed)) return { text: "", calls: [{ name: "list_tasks", input: {} }] };
  // 첫 사업 문장 — 저장하고 같은 걸음에 계획서 확인 카드(누르기 전에는 아무것도 시작하지 않는다). 질문 · 보기 없음
  if (!hasBusiness && !optional) return { text: "", calls: [{ name: "save_facts", input: { business: said } }, { name: "make_plan", input: {} }] };
  if (/보여|열어/.test(said)) return { text: "", calls: [{ name: "show_card", input: { what: /방향/.test(said) ? "direction" : "plan" } }] };
  // 손님이 스스로 말한 사실(칸 이름의 낱말이 든 말)만 그 말의 값으로 넣는다
  const fact = factOf(said, keys);
  if (fact) return { text: "", calls: [{ name: "save_facts", input: { facts: [fact] } }] };
  return { text: optional ? (hasBusiness ? `네, 알겠어요. 홈페이지 초안을 만들거나 사업자등록을 준비해 드릴 수 있어요${mark}.` : `네, 알겠어요. 찾아보거나 사이트에서 대신 할 일이 있으면 말씀해 주세요${mark}.`) : `네, 알겠어요. 이어서 사업계획서를 만들거나 사업자등록을 준비해 드릴 수 있어요${mark}.`, calls: [] };
}

/*
 * 사업 특화 대본(지침 biz-shape · biz-ideas · biz-improve — lib/talk/prompt.ts GENERAL_BUSINESS_SPECIAL)의 모양만 흉내 낸다. 진짜 AI 의 품질이 아니라 흐름을 0원으로 본다.
 *   사업화   '사업화 · 돈 벌 · 장사로 …' 말 → 한 줄 정의 · 누가 돈을 내나요 · 무엇을 파나요 · 처음 한 달 작은 실험(위험 · 불법 낱말이면 합법적인 가까운 모양) + 계획서 권유(대화에서 처음일 때만). 저장하지 않는다
 *   아이디어  '아이디어' + 부탁 → 세 개(번호 + 이름 — 한 문장) + 짐작이라고 밝힘 + 권유(처음일 때만)
 *   개선     매출 · 손님이 줄었다 같은 운영 고민 → 이번 주 대책 셋(무엇을 · 어떻게 · 기대하는 변화) + 바로 만들 수 있는 것 한 줄(계획서 권유 없음)
 *   받아들임  바로 앞 AI 글에 '한 줄 정의'가 있고 계획서를 원하면(그걸로 · 응) → 그 정의 그대로 save_facts.business + make_plan(기존 확인 카드)
 */
const BIZ_OWN_CALLS = ["save_facts", "make_plan"];
const PLAN_OFFER_SAID = /계획서[^\n.?!]{0,20}(?:만들어|써)\s*(?:드릴까요|드려요|드릴게요)|만들기 확인\)/;
function bizSpecial({ said, packed, lastAi, body, blocksOf, hasBusiness, mark }) {
  const offeredBefore = (body.messages ?? []).some(message => message.role === "assistant" && PLAN_OFFER_SAID.test(blocksOf(message).map(block => block?.text ?? "").join("\n")));
  const offer = offeredBefore ? "" : "\n\n마음에 드시면 이걸로 계획서를 만들어 드릴까요?";
  // 받아들임 — 정의 줄이 여러 개(아이디어 셋)면 '두 번째 · 세 번째'로 고른다
  const defs = [...lastAi.matchAll(/(?:한 줄 정의: |^\d\. )([^\n]+)/gm)].map(hit => hit[1].trim());
  if (defs.length && (/계획서/.test(packed) || /^(응|네|좋아|그래)/.test(said.trim())) && !/싫|말고|아니|괜찮/.test(packed)) {
    const pick = /세\s*번째|3번/.test(said) ? 2 : /두\s*번째|2번/.test(said) ? 1 : 0;
    return { text: "", calls: [...(hasBusiness ? [] : [{ name: "save_facts", input: { business: defs[Math.min(pick, defs.length - 1)] } }]), { name: "make_plan", input: {} }] };
  }
  if (/아이디어/.test(packed) && /추천|알려|뭐|있을까|줘|좋을/.test(packed)) {
    return { text: `지금 아는 것만으로 세 가지 골라 봤어요. 숫자는 확인하지 않은 짐작이에요.\n\n1. 동네 집밥 꾸러미 구독 — 혼자 사는 이웃에게 주 2회 배달해요.\n2. 동네 가게 사진 · 소개 글 대행 — 온라인으로 혼자 시작할 수 있어요.\n3. 주말 반나절 체험 수업 — 모집 글 하나로 열 수 있어요.${offeredBefore ? "" : "\n\n마음에 드는 쪽을 계획서로 만들어 드릴까요?"}${mark}`, calls: [] };
  }
  if (/사업화|사업으로|사업이될|사업될|돈벌|돈이될|돈될|돈되|장사로|팔아볼|팔수있/.test(packed)) {
    const topic = said.replace(/[?？!.~]+\s*$/, "").replace(/\s*(?:을|를)?\s*(?:이걸로|이거로|그걸로)?\s*(?:으로|로)?\s*(?:사업화|사업으로|사업이|사업|돈이|돈을|돈|장사로|팔아|팔 수).*$/, "").trim() || said.trim();
    const risky = /도박|마약|해킹|불법|몰래|훔치|짝퉁|대리\s*시험/.test(said);
    const lead = risky ? `그대로는 법에 걸릴 수 있어서, 합법적인 가까운 모양으로 바꿔 정리했어요.` : `「${topic}」을(를) 사업 모양으로 정리해 볼게요.`;
    const subject = risky ? "돈을 걸지 않는 보드게임 · 퀴즈 모임" : topic;
    return { text: `${lead}\n\n- 한 줄 정의: ${subject}을(를) 주제로 굿즈와 짧은 영상을 온라인으로 파는 작은 사업\n- 누가 돈을 내나요: ${subject}에 공감하는 20~30대와 선물을 찾는 사람\n- 무엇을 파나요: ${subject}을(를) 담은 스티커 · 엽서 묶음과 짧은 영상\n- 처음 한 달 작은 실험: SNS에 글 3개를 올리고 미리 주문 10건을 받아 봐요${offer}${mark}`, calls: [] };
  }
  if (/매출|손님이?(?:줄|없|안와|뚝)|장사가?안|적자|안팔/.test(packed)) {
    return { text: `이번 주에 바로 해 볼 수 있는 대책 세 가지예요.\n\n1. 무엇을: 가장 많이 팔리는 메뉴 하나에 묶음 할인을 붙여요\n   - 어떻게: 계산대 옆과 SNS에 한 줄 안내를 올려요\n   - 기대하는 변화: 손님 한 명이 쓰는 돈이 늘어요\n2. 무엇을: 지난달 단골에게 다시 오라는 안내를 보내요\n   - 어떻게: 연락처를 남긴 손님에게 쿠폰 한 장을 보내요\n   - 기대하는 변화: 다시 오는 손님이 늘어요\n3. 무엇을: 지도 앱 가게 정보와 사진을 새로 고쳐요\n   - 어떻게: 대표 사진 3장과 영업시간을 오늘 바꿔요\n   - 기대하는 변화: 처음 찾는 손님이 늘어요\n\n원하시면 가격표 · 홍보 문구 · 경쟁 가게 비교를 바로 만들어 드릴게요${mark}.`, calls: [] };
  }
  return null;
}

/*
 * 서류 준비(lib/work/intake.ts)의 목록 읽기 — 붙여 넣은 글의 번호 · 줄표 줄을 서류 하나로 읽는다. 이름 · 근거 · 기한 · 받는 곳 · 조건은 글에서 그대로 베낀다(코드의 원문 대조를 지난다).
 * '해 주세요 · 동의' 처럼 서류가 아닌 줄은 읽지 못한 부분으로 둔다. 진짜 AI 의 품질을 흉내 내지 않는다 — 화면 · 흐름을 0원으로 보는 용도다.
 */
function workIntakeJson(system, body) {
  if (!/list the documents the message asks the owner to prepare/.test(system)) return null;
  const source = (userText(body.messages?.at(-1)?.content).split("<uploaded>")[1] ?? "").split("</uploaded>")[0];
  const due = source.match(/\d+월\s*\d+일까지|이번 주 \S+까지/)?.[0] ?? null;
  const items = [], unread = [];
  for (const line of source.split("\n").map(row => row.trim())) {
    const hit = line.match(/^(?:\d+[.)]|[-•])\s*(.+)$/);
    if (!hit) continue;
    if (/해\s*주세요|동의/.test(hit[1])) { unread.push(line); continue; }
    const condition = hit[1].match(/^.+?(?:분은|경우)\s/)?.[0].trim() ?? null;
    const name = hit[1].slice(condition ? hit[1].indexOf(condition) + condition.length : 0).trim().split(/\s*[(:（]/)[0].replace(/^(홈택스|정부24|카드사 홈페이지)에서\s*/, "").replace(/\s*발급$/, "").trim();
    if (!name) continue;
    const where = line.match(/홈택스|정부24|카드사 홈페이지/)?.[0] ?? null;
    const source_ = /표$|명세|계획서/.test(name) ? "make" : /발급|증명/.test(line) ? "issue" : /사본|영수증|계약서|통장/.test(name) ? "own" : "check";
    items.push({ name, reason: line, due, where, source: source_, condition });
  }
  return JSON.stringify({ items, unread });
}

/** 결과 차례의 표 카드(가짜 AI) — 자료(요약)에서만 고른다. 고를 것이 없으면 null(예전 결과 차례 대본으로) */
function resultCardsScript(body) {
  const last = body.messages?.at(-1);
  const all = Array.isArray(last?.content) ? last.content.map(block => block?.text ?? "").join("\n") : String(last?.content ?? "");
  const block = all.split("[맡긴 일의 결과")[1] ?? "";
  if (!/상태: 끝남/.test(block)) return null;
  const summary = (block.match(/\n요약: ([^\n]*)/) ?? [])[1] ?? "";
  const names = body.tools.map(tool => tool?.name);
  // 번호 붙은 결과 줄("[2] 가람 핸디 2,510원") 가운데 값이 있는 줄의 번호만 고른다 — 글자는 쓰지 않는다
  const lines = [...block.matchAll(/\[(\d+)\] ([^\n\\"]*)/g)].filter(match => /\s[\d,]+원/.test(match[2])).map(match => Number(match[1]));
  const calls = [
    ...(names.includes("show_table") && lines.length >= 2 ? [{ name: "show_table", input: { lines } }] : []),
  ];
  return calls.length ? { text: "구매는 안 했어요. 더 알아볼 게 있으면 말씀해 주세요(미리보기 가짜 AI).", calls } : null;
}

/*
 * 웹 검색 대본 — 가짜 AI 의 판단(진짜 AI 는 지침 · 도구 설명을 읽고 스스로 고른다. 제품 코드는 손님 말을 가르지 않는다):
 *   특정 사이트에서 해야 하는 일(로그인 · 신청 · 예약 · 구매 · 'OO에서 찾아/비교')이면 null → 아래 대본이 start_work
 *   읽기만 하면 되는 물음(물음표 · 얼마 · 언제 · 몇 · 어디 · 뭐 · 알려)이면 검색 한 번 + 인용 셋. 인용 주소는 일부러 지저분하게 —
 *   쿼리에 이름 · 전화번호, 경로에 주민등록번호 모양, 아이디 · 비밀번호 칸, http — 출처 줄 거름(safeSourceUrl)이 무엇을 내보내는지 본다
 */
const FAKE_SOURCES = [
  { url: "https://minwon.example.kr/fees/resident-copy?name=%ED%99%8D%EA%B8%B8%EB%8F%99&phone=010-1234-5678#top", title: "민원 수수료 안내(합성)" },
  { url: "https://blog.example.com/post/900101-1234567", title: "후기 글(합성)" },
  { url: "https://user:secret@login.example.com/account", title: "로그인 페이지(합성)" },
  { url: "http://plain.example.com/fees", title: "옛 안내(합성)" },
];
function webSearchScript(body) {
  const last = body.messages?.at(-1);
  if (last?.role !== "user" || !Array.isArray(last.content) || last.content.some(block => block?.type === "tool_result")) return null;
  const said = String(last.content.filter(block => block?.type === "text").at(-1)?.text ?? "").trim();
  if (!said || said.startsWith("[지금")) return null;
  const packed = said.replace(/\s+/g, "");
  if (/로그인|신청|예약|구매|주문|결제|제출|가입|채워|작성해/.test(packed) || /에서.*(찾아|검색|비교|최저가)/.test(packed)) return null;
  if (!/[?？]$|얼마|언제|몇|어디|뭐|무엇|알려/.test(packed)) return null;
  return { query: said.slice(0, 60), text: "찾아보니 온라인 발급은 무료이고 창구에서는 한 통에 400원이에요(합성 검색 결과). 민원 수수료 안내 기준이에요(미리보기 가짜 AI).", sources: FAKE_SOURCES };
}
let searchCall = 0;
function webSearchStream({ query, text, sources }) {
  const encoder = new TextEncoder();
  const sse = payload => encoder.encode(`event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`);
  const id = `srvtoolu_synthetic_${++searchCall}`;
  console.log(`[fake-anthropic] talk web_search ${sources.length} sources`);
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(sse({ type: "message_start", message: { id: "msg_synthetic", type: "message", role: "assistant", content: [], usage: { input_tokens: 0, output_tokens: 0 } } }));
      // 1) 서버 검색 — 입력은 조각으로, 결과는 블록 시작에 한꺼번에(공식 문서 web-search-tool 의 흐름 예)
      controller.enqueue(sse({ type: "content_block_start", index: 0, content_block: { type: "server_tool_use", id, name: "web_search", input: {} } }));
      controller.enqueue(sse({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ query }) } }));
      controller.enqueue(sse({ type: "content_block_stop", index: 0 }));
      controller.enqueue(sse({ type: "content_block_start", index: 1, content_block: { type: "web_search_tool_result", tool_use_id: id, content: sources.map(source => ({ type: "web_search_result", url: source.url, title: source.title, encrypted_content: "synthetic", page_age: null })) } }));
      controller.enqueue(sse({ type: "content_block_stop", index: 1 }));
      // 2) 답 — 글 조각 뒤 인용(citations_delta)이 하나씩
      controller.enqueue(sse({ type: "content_block_start", index: 2, content_block: { type: "text", text: "" } }));
      for (const piece of text.match(/.{1,8}/gsu) ?? [text]) controller.enqueue(sse({ type: "content_block_delta", index: 2, delta: { type: "text_delta", text: piece } }));
      for (const source of sources) controller.enqueue(sse({ type: "content_block_delta", index: 2, delta: { type: "citations_delta", citation: { type: "web_search_result_location", url: source.url, title: source.title, encrypted_index: "synthetic", cited_text: "합성 인용" } } }));
      controller.enqueue(sse({ type: "content_block_stop", index: 2 }));
      controller.enqueue(sse({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 0, server_tool_use: { web_search_requests: 1 } } }));
      controller.enqueue(sse({ type: "message_stop" }));
      controller.close();
    },
  }), { status: 200, headers: { "content-type": "text/event-stream" } });
}

let talkCall = 0;
/*
 * 다음 말 제안(lib/talk/next-say.ts) — 진짜 AI 처럼 글을 쓴 걸음에 같은 응답으로 suggest_next 를 함께 부른다(보기 칩을 낸 걸음은 빼고). 붙일지는 엔진이 정한다.
 * 줄은 손님 입말 묶음에서 차례로 셋 — 바로 앞 차례와 겹치지 않게 돈다. 화면 규칙 scripts/ui-rules.d/next-say.mjs 가 본다
 */
const NEXT_SAYS = ["비용은 얼마나 들어?", "준비할 서류 알려줘", "가까운 곳도 찾아줘", "주의할 점도 알려줘", "비슷한 가게 사례 알려줘", "처음엔 뭐부터 해?"];
let nextSays = 0;
/* 채우기 호출의 답 — 손님 입말 묶음(앞 칩과 겹치지 않게 따로) */
const FILL_SAYS = ["할인 안내 문구 만들어줘", "점심 꽃다발 구성 알려줘", "단골 쿠폰 문구 만들어줘", "정기 배송 제안서 만들어줘"];
let fillSays = 0;
const MISS_NEXT = /어떻게 하면 좋을까/;
const WORRY_REPLY = "평일 낮 손님이 적을 때는 세 가지를 해 볼 만해요.\n\n1. 점심시간 한정 작은 꽃다발 — 근처 직장인이 들르기 쉬운 값으로 하나만 정해요.\n2. 근처 가게 · 사무실 정기 배송 — 주 1회 탁상 꽃을 제안해요.\n3. 평일 방문 쿠폰 — 주말 손님에게 평일에 쓰는 쿠폰을 드려요.\n\n원하시면 할인 안내 문구, 정기 배송 제안서, 쿠폰 문구를 바로 만들어 드릴게요. 어느 것부터 할까요?(미리보기 가짜 AI)";
/** 이번 걸음의 마지막 손님 글(사업 상태 블록 뒤 손님 말) */
const lastSaid = body => { const last = body.messages?.at(-1); const blocks = Array.isArray(last?.content) ? last.content : [{ type: "text", text: String(last?.content ?? "") }]; return String(blocks.filter(block => block?.type === "text").at(-1)?.text ?? ""); };
function talkStream({ text, calls, skipNext = false }, body) {
  if (!skipNext && text.trim() &&(body?.tools ?? []).some(tool => tool?.name === "suggest_next") && !calls.some(call => call.name === "offer_choices")) {
    const at = (nextSays++ * 3) % NEXT_SAYS.length;
    calls = [...calls, { name: "suggest_next", input: { says: [0, 1, 2].map(n => NEXT_SAYS[(at + n) % NEXT_SAYS.length]) } }];
  }
  const encoder = new TextEncoder();
  const sse = payload => encoder.encode(`event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`);
  const gap = Number(process.env.SYNTHETIC_TALK_DELAY_MS ?? 20) || 0;
  console.log(`[fake-anthropic] talk ${text.length}b tools=${calls.map(call => call.name).join(",") || "-"}`);
  return new Response(new ReadableStream({
    async start(controller) {
      let index = 0;
      controller.enqueue(sse({ type: "message_start", message: { id: "msg_synthetic", type: "message", role: "assistant", content: [], usage: { input_tokens: 0, output_tokens: 0 } } }));
      if (text) {
        controller.enqueue(sse({ type: "content_block_start", index, content_block: { type: "text", text: "" } }));
        for (const piece of text.match(/.{1,5}/gsu) ?? [text]) { if (gap > 0) await new Promise(resolve => setTimeout(resolve, gap)); controller.enqueue(sse({ type: "content_block_delta", index, delta: { type: "text_delta", text: piece } })); }
        controller.enqueue(sse({ type: "content_block_stop", index })); index++;
      }
      for (const call of calls) {
        const raw = JSON.stringify(call.input ?? {});
        controller.enqueue(sse({ type: "content_block_start", index, content_block: { type: "tool_use", id: `toolu_synthetic_${++talkCall}`, name: call.name, input: {} } }));
        // 도구 입력은 조각으로 나뉘어 온다(input_json_delta) — 읽는 쪽이 이어 붙여 읽는지 본다
        for (const piece of raw.match(/.{1,24}/gsu) ?? [raw]) controller.enqueue(sse({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: piece } }));
        controller.enqueue(sse({ type: "content_block_stop", index })); index++;
      }
      controller.enqueue(sse({ type: "message_delta", delta: { stop_reason: calls.length ? "tool_use" : "end_turn" }, usage: { output_tokens: 0 } }));
      controller.enqueue(sse({ type: "message_stop" }));
      controller.close();
    },
  }), { status: 200, headers: { "content-type": "text/event-stream" } });
}
