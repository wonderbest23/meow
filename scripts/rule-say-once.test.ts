import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_CONNECTIONS } from "../lib/agent/connections";
import { appItems, appLine } from "../lib/connect/apps";
import { sampleHomepageDraft } from "../lib/landing/sample-homepage";
import { leadLine, planLead } from "../lib/plan-builder/plan-lead";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { sampleLaunchAnswers } from "../lib/plan-builder/sample-launch";
import { prepareFields } from "../lib/agent/fill";
import { findRecipe } from "../lib/agent/recipes";

/*
 * 2026-12-29 첫 화면 점검이 찾은 큰 흠의 뒤에 있던 규칙 — 한 화면을 고치는 대신, 어긴 규칙을 여기 적어 다른 화면에서도 다시 생기지 않게 한다.
 *   ① 동의할 내용은 자르지 않는다            ② 아직 안 되는 일을 되는 것처럼 쓰지 않는다
 *   ③ 바로 아래 같은 글이 있으면 다시 옮기지 않는다  ④ 손님 화면에 우리끼리 쓰는 말이 서지 않는다
 *   ⑤ 빈 칸은 문장이 아니라 표로 말한다        ⑥ 마지막 줄에 낱말 하나만 남기지 않는다(전체 한 곳)
 */
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");

// ① 동의 요약 — 접거나 다 보이거나
{
  const css = bare(read("components/ai-consent/ai-consent.module.css")), view = bare(read("components/ai-consent/AiConsentSummary.tsx"));
  const cut = [...css.matchAll(/([^{}]+)\{([^}]*(?:line-clamp|text-overflow)[^}]*)\}/g)].map((hit) => hit[1].trim());
  assert.deepEqual(cut.filter((selector) => selector !== ".actions button"), [], "동의할 내용을 줄임표로 자르지 않는다(단추 이름만 예외 — 짧은 말 둘)");
  for (const name of ["items", "purpose", "retention"]) assert.match(view, new RegExp(`<div hidden=\\{!open\\}><dt>\\{AI_CONSENT_ROW_NAMES\\.${name}\\}`), `${name}: 접힌 동안은 통째로 접는다`);
  assert.ok(!/<div hidden[^>]*><dt>\{AI_CONSENT_ROW_NAMES\.to\}/.test(view), "받는 곳은 접혀 있어도 보인다");
  assert.match(view, /AI_CONSENT_ROW_NAMES\.items\} · \$\{AI_CONSENT_ROW_NAMES\.purpose\} · \$\{AI_CONSENT_ROW_NAMES\.retention\} 자세히/, "펴는 단추가 안에 든 것을 말한다");
  assert.match(read("components/ai-consent/AiConsentSetting.tsx"), /<AiConsentSummary notice=\{state\.notice\} look="list" \/>/, "켜고 끄는 화면에서도 무엇에 동의했는지 보인다");
}

// ② 연결 앱 — 준비 중 · 막힌 곳
{
  const items = appItems({ rows: AGENT_CONNECTIONS.map((item) => ({ ...item, connected: false })) as unknown as Parameters<typeof appItems>[0]["rows"], canConnect: false });
  assert.ok(items.length > 0 && items.length === AGENT_CONNECTIONS.length, `서비스 표를 읽었다(${items.length})`);
  for (const item of items) for (const state of ["soon", "blocked"] as const) {
    const line = appLine({ ...item, state });
    assert.ok(line.trim() && !/이어서 해요|로그인 없이/.test(line), `${item.key}: ${state} 인데 되는 것처럼 말한다 — ${line}`);
  }
  for (const file of ["app/plan/my/apps/AppsScreen.tsx", "app/plan/my/apps/[id]/AppDetail.tsx"]) {
    const page = bare(read(file));
    assert.ok(/appLine\(/.test(page) && !/\{item\.summary\}|: item\.summary|appDoLine\(/.test(page), `${file}: 설명 줄은 appLine 하나로만`);
  }
}

// ③ 계획서 맨 위 카드 — 결론과 오늘 할 일만. 바로 아래 장이 말하는 것을 옮겨 적지 않는다
{
  const sections = SAMPLE_DOCS.find((doc) => doc.id === "sample_banchan_easy")!.sections;
  const lead = planLead(sections["overview/summary"]?.markdown, sections["summary/executive"]?.markdown)!;
  assert.ok(lead.first, "오늘 할 일이 있다");
  assert.ok(sections["overview/summary"]!.markdown.replace(/\*\*/g, "").includes(lead.detail.slice(0, 30)), "되는 길은 바로 아래 장이 말한다");
  assert.equal(leadLine(lead), "", "카드에 옮겨 적지 않는다");
  const go = { title: "해 볼 만합니다", detail: "조건은 월세 80만 원입니다. 처음 어림한 크기(30평)로 하기에는 예산이 모자라, 15평으로 줄여 잡았습니다.", first: null };
  assert.equal(leadLine(go), go.detail, "크기를 줄였다는 말은 카드에서도 한다");
  assert.match(read("app/plan/document/MoneyStrip.tsx"), /line = leadLine\(lead\);[\s\S]*\{line && <p>\{line\}<\/p>\}/);
}

// ④ 예시 홈페이지 — 손님이 보는 글에 계획서 말이 없다
{
  const doc = SAMPLE_DOCS.find((item) => item.id === "sample_banchan_easy")!;
  const draft = sampleHomepageDraft({ planId: doc.id, planTitle: doc.title, industry: doc.industry, answers: sampleLaunchAnswers(doc.id, doc.answers) });
  const bw = draft.pageData!.brainwave!, shown = Object.entries(bw.texts).filter(([id, text]) => text && !bw.hidden.includes(id)).map(([, text]) => text);
  assert.ok(shown.includes("15,000원") && shown.some((text) => text.startsWith("월~토")), "값 · 여는 시간이 보인다");
  assert.ok(!/제안 가격|이용 대상|제공 내용|타깃|가설|시나리오/.test([...shown, draft.priceLabel].join("\n")), "우리끼리 쓰는 말이 없다");
  const said = JSON.stringify(doc.sections);
  for (const fact of ["고기나 생선 주반찬", "볶음·조림 2가지", "나물·무침 1가지", "2주 안에 다시 내지", "월~토요일에 열고", "17:30~20:00", "15,000원"]) assert.ok(said.includes(fact), `예시 홈페이지의 사실은 예시 계획서에 있다 — ${fact}`);
}

// ⑤ 신청서 빈 칸 — 필수 · 선택 표와 '미입력'
{
  const screen = bare(read("app/plan/agent/AgentTask.tsx"));
  assert.match(screen, /field\.optional && field\.state !== "site" \? \{ tone: "neutral", text: "선택" \} : \{ tone: "warning", text: "필수" \}/);
  assert.match(screen, /field\.bySite \? \{ tone: "neutral", text: `\$\{siteName\} 자동 입력` \}/, "사이트가 채우는 칸을 '직접 입력'이라 부르지 않는다");
  assert.ok(!/직접 고르셔야|아직 없어요"|없으면 비워/.test(screen), "빈 칸을 문장으로 타이르지 않는다");
  const fields = prepareFields(findRecipe("biz-registration")!, {}), who = fields.find((field) => field.label.includes("주민등록번호"))!;
  assert.ok(who.bySite && who.state === "customer" && !/홈택스/.test(who.note ?? ""), "홈택스가 채우는 칸 표시가 화면까지 온다");
}

// ⑥ 줄 나누기 — 한 곳에서. 화면마다 고치지 않는다
{
  const css = bare(read("app/globals.css"));
  assert.match(css, /\bbody \{[^}]*text-wrap-style: pretty/); assert.match(css, /h1, h2, h3[^{]*\{ text-wrap-style: balance; \}/);
  assert.match(css, /textarea, input, \[contenteditable\][^{]*\{ text-wrap-style: auto; \}/, "글을 쓰는 칸은 뺀다");
  assert.ok(!/^(?:body|h[1-6]|button|p|dt)(?:, [a-z0-9, ]+)? \{[^}]*text-wrap:/m.test(css), "전체 규칙은 -style 로만(물려받은 nowrap 을 풀지 않게)");
}

// ⑦ 예시 화면의 할 일은 하나 — 내 사업으로 만들기
assert.match(read("app/plan/studio/Studio.tsx"), /\{isSamplePlan\(planId\)\s*(?:\/\*[\s\S]*?\*\/)?\s*\? <Link className=\{styles\.primary44\} href="\/plan\/chat\?new=1" data-sample-start="">/);

console.log("rule-say-once: ok");
