import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { aiConsentTo, tieDots } from "../lib/consent/ai-consent-text";
import { en } from "../lib/i18n/messages/en";
import { ja } from "../lib/i18n/messages/ja";
import { ko } from "../lib/i18n/messages/ko";
import { vi } from "../lib/i18n/messages/vi";
import { zh } from "../lib/i18n/messages/zh";
import { aiTransferNotice, defaultPlatformLegalSettings } from "../lib/platform-legal/domain";

/*
 * 규칙: 동의할 것이 하나면 단추 한 번으로 끝난다 — 단추 이름이 '동의하고 …'인 화면에 체크 칸을 또 두지 않는다. 설명은 한 줄.
 * 까닭: 2026-12-30 사장님 "동의하고시작누르면 체크박스 자동으로눌리는거맞니?" · "바꾸고, 디자인도 한줄 깔끔하게딱 나오게해 … GPT그대로카피해버려".
 *   동의 단계는 칸을 먼저 눌러야 단추가 들었다 — 같은 동의를 두 번 하게 했고, 칸 · 받는 곳 표 · 긴 밑줄 글이 겹쳐 무엇을 누를지 흐렸다.
 *   ① 칸 없음(어느 화면이든)  ② 묻는 부분은 부품 하나  ③ 설명은 한 줄 — 무엇을 · 어디에 · 어느 나라  ④ 나머지는 '자세히' 한 번에 전부
 *   ⑤ 거절은 동의와 같은 크기의 단추  ⑥ 모양 = 잰 값 표(lib/look/consent-ask.json)
 * 동의가 여럿인 화면(가입 · 결제)은 줄마다 따로 받는다 — scripts/rule-consent-list.test.ts.
 */
const LOCALE_MESSAGES: Record<string, Record<string, string>> = { ko, en, ja, zh, vi };
const root = new URL("..", import.meta.url).pathname;
const read = (file: string) => readFileSync(`${root}/${file}`, "utf8");
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const walk = (dir: string): string[] => readdirSync(`${root}/${dir}`).flatMap((name) => { const path = `${dir}/${name}`; return statSync(`${root}/${path}`).isDirectory() ? walk(path) : path.endsWith(".tsx") ? [path] : []; });

const ASK = "components/ai-consent/AiConsentAsk.tsx", USERS = ["components/ai-consent/AiConsentStep.tsx", "components/ai-consent/AiConsentHost.tsx"];
const ask = bare(read(ASK)), notice = aiTransferNotice(defaultPlatformLegalSettings);

// ① '동의하고 …' 단추(글 그대로든 번역 표 열쇠든)가 있는 파일에는 체크 칸이 없다 — 그 단추를 그리는 부품을 쓰는 화면까지
{
  const keys = Object.entries(LOCALE_MESSAGES.ko).filter(([, text]) => /^동의하고 /.test(text)).map(([key]) => key);
  assert.ok(keys.includes("aiStep.agree"), "동의 단추의 글을 번역 표에서 찾았다");
  const names = (code: string) => />\s*동의하고 |"동의하고 /.test(code) || keys.some((key) => code.includes(`"${key}"`)) || /<AiConsentButtons\b/.test(code);
  const files = ["app", "components"].flatMap(walk).filter((file) => names(bare(read(file))));
  for (const file of [ASK, ...USERS]) assert.ok(files.includes(file), `${file}: 동의 단추가 있는 화면으로 세지 못했다`);
  // 자료를 고르는 체크('고객 반응 포함')는 동의가 아니다 — 동의를 받는 칸(공용 목록 · 줄 글이나 값 이름이 동의)만 센다
  const consentBox = (code: string) => /<ConsentList\b/.test(code) || (code.match(/<label\b(?:(?!<\/label>)[\s\S])*?type="checkbox"(?:(?!<\/label>)[\s\S])*<\/label>/g) ?? []).some((label) => /동의|checked=\{(?:agree|consent)/i.test(label));
  assert.ok(consentBox('<label><input type="checkbox" checked={ok} />보내는 데 동의해요</label>') && !consentBox('<label><input type="checkbox" />메모 포함</label><p>동의</p>'), "동의 칸을 가려내지 못한다");
  for (const file of files) assert.ok(!consentBox(bare(read(file))), `${file}: 단추가 이미 '동의하고 …'인데 체크 칸이 또 있다`);
  for (const file of [ASK, ...USERS]) assert.doesNotMatch(bare(read(file)), /type="checkbox"/, `${file}: 묻는 화면에 체크 칸이 있다`);
}

// ② 화면과 시트가 같은 부품을 쓴다 — 단추 · 한 줄 · 자세히를 따로 그리지 않는다
for (const file of USERS) {
  const code = bare(read(file));
  for (const part of ["AiConsentLine", "AiConsentButtons", "AiConsentMore", "AiConsentDone"]) assert.match(code, new RegExp(`<${part} `), `${file}: ${part} 를 쓰지 않는다`);
  assert.doesNotMatch(code, /<button|<AppButton|<AiConsentSummary/, `${file}: 묻는 부분을 따로 그렸다`);
}

// ③ 한 줄 — 받는 회사 전부와 나라가 접히지 않고 보이고, 휴대폰 한 줄에 들어갈 길이
const LOOK = JSON.parse(read("lib/look/consent-ask.json"));
{
  const to = aiConsentTo(notice);
  for (const row of notice.rows) { assert.ok(to.to.includes(row.to.split(",")[0]), `한 줄에 ${row.to} 가 없다`); assert.ok(to.country.includes(row.country), `한 줄에 ${row.country} 가 없다`); }
  assert.deepEqual(aiConsentTo({ rows: [{ to: "가, Inc.", country: "미국" }, { to: "나", country: "미국" }, { to: "다", country: "일본" }] }), { to: "가\u00a0· 나\u00a0· 다", country: "미국\u00a0· 일본" }, "법인 꼬리는 떼고 같은 나라는 한 번");
  for (const [locale, table] of Object.entries(LOCALE_MESSAGES)) for (const slot of ["{to}", "{country}"]) assert.ok(table["aiStep.line"].includes(slot), `${locale}: 한 줄에 ${slot} 자리가 없다`);
  const line = LOCALE_MESSAGES.ko["aiStep.line"].replace("{to}", to.to).replace("{country}", to.country);
  // 한글 한 글자를 1, 로마자 · 숫자 · 빈칸 · 문장부호를 0.55 로 센 폭
  const width = [...line].reduce((sum, letter) => sum + (/[가-힣]/.test(letter) ? 1 : 0.55), 0);
  assert.ok(width <= LOOK.line.most, `한 줄이 길다(${width.toFixed(1)}자 폭 > ${LOOK.line.most}): ${line}`);
  assert.ok(LOCALE_MESSAGES.ko["aiStep.title"].length <= 12, "제목도 한 줄");
  assert.doesNotMatch(ask, /hidden[^>]*data-ai-consent-line|Anthropic|OpenAI|미국/, "받는 곳은 접지 않고, 코드에 적지 않고 서버 자료에서");
}

// ④ 자세히 — 항목 · 목적 · 보유 기간 · 처리방침이 한 번에
assert.match(ask, /<div id=\{id\} className=\{ask\.details\} hidden=\{!open\}><AiConsentSummary [^>]*whole \/><\/div>/, "'자세히'가 요약을 통째로 편다");
assert.match(ask, /aria-expanded=\{open\} aria-controls=\{id\}/);
assert.match(ask, /<DocLink [^>]*href=\{notice\.policyHref\}/, "처리방침 링크");

// 동의하지 않으면 무엇이 안 되는지는 고르기 전('자세히')에 읽는다. 거절한 뒤에는 한 줄만 · 가운뎃점은 줄 앞에 떨어지지 않는다
assert.match(bare(read("components/ai-consent/AiConsentSummary.tsx")), /data-ai-consent-refusal="">\{notice\.refusal\}</, "거부하면 생기는 일이 '자세히'에 없다");
for (const file of USERS) assert.doesNotMatch(bare(read(file)), /notice\.refusal/, `${file}: 거절한 뒤에 긴 글을 또 읽게 한다`);
assert.match(bare(read("components/ai-consent/AiConsentSummary.tsx")), /notice = tieDots\(given\)/);
assert.deepEqual(tieDots({ a: "가 · 나", b: ["다 · 라"], c: 1 }), { a: "가\u00a0· 나", b: ["다\u00a0· 라"], c: 1 });

// ⑤⑥ 모양 = 표
{
  const css = bare(read("components/ai-consent/ai-consent-ask.module.css")), page = bare(read("components/ai-consent/ai-consent-step.module.css"));
  const rule = (text: string, selector: string) => { const at = text.indexOf(`${selector} {`); assert.ok(at >= 0, `${selector} 가 없다`); return text.slice(at, text.indexOf("}", at)); };
  const has = (body: string, ...lines: string[]) => { for (const line of lines) assert.ok(body.includes(line), `${line} 가 아니다 — ${body}`); };
  const pill = rule(css, ".buttons.buttons.buttons .pill"), B = LOOK.button;
  has(pill, `min-height: ${B.height};`, `border-radius: ${B.radius} !important;`, `font-size: ${B.size};`, `font-weight: ${B.weight} !important;`, "width: 100%;");
  has(rule(css, ".buttons"), `gap: ${B.gap};`);
  // 색 — 동의는 채운 단추, 거절은 테두리와 읽히는 글(흐리게 숨기지 않는다)
  has(rule(css, ".buttons.buttons.buttons .yes"), "background: var(--ui-fill);", "color: var(--ui-on-fill);");
  has(rule(css, ".buttons.buttons.buttons .no"), "border-color: var(--ui-hair);", "color: var(--app-text);");
  for (const name of [".no", ".yes"]) assert.doesNotMatch(rule(css, `.buttons.buttons.buttons ${name}`), /height|width|font|padding/, `${name}: 거절도 동의도 크기 · 글이 같다(색만 다르다)`);
  has(rule(css, ".line"), `font-size: ${LOOK.line.size};`, `line-height: ${LOOK.line.line};`);
  has(rule(css, ".links.links.links .link"), `font-size: ${LOOK.link.size};`, "min-height: 44px;");
  has(rule(page, ".title"), `font-size: ${LOOK.title.size};`, `line-height: ${LOOK.title.line};`, `font-weight: ${LOOK.title.weight};`);
  has(rule(page, ".head"), `margin: ${LOOK.title.gap} 0`);
  assert.match(rule(page, ".step"), new RegExp(`\\) ${LOOK.side} calc\\(`), "좌우 여백");
  assert.equal((ask.match(/className=\{`\$\{ask\.pill\} \$\{ask\.(?:no|yes)\}`\}/g) ?? []).length, 3, "단추는 모두 같은 모양(거절 · 동의 · 확인)");
}
console.log("rule-consent-one-tap ok");
