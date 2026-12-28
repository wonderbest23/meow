import raw from "../../data/talk/business-line.json";
import services from "../../data/providers/services.json";
import work from "../../data/talk/work-names.json";
import { EXPLORE_TASKS } from "../explore/tasks";
import { BUSINESS_KINDS } from "../plan-builder/business-kinds";
import { jobInPlay, type JobRead } from "./common-base";
import { isIntentLine } from "./light-questions";
import { editSentences } from "./sentences";

/*
 * 사업과 상관없는 말에 답한 뒤 붙이는 '사업으로 잇는 한 줄' — 문장은 표(data/talk/business-line.json) 한 곳에서 코드가 만든다.
 * 2026-12-10 손님 대화 점검 12차 22: "주말에 볼 만한 영화 추천해 주세요" 답 끝에 AI 가 지은 "카페 운영에 도움이 필요하시면 가게 홍보용 메뉴판 이미지나 PDF를 바로 만들어 드릴 수 있어요."
 *   — 지침이 '저장된 사업에 지금 해 줄 일 하나를 말하라'고 해 묻지 않은 만들 것 목록이 나왔다.
 *   ① 문장: 저장된 사업 이름(짧을 때만) + 정해진 한 문장 — 상태 덩어리(/api/talk)에 머리 BUSINESS_LINE_HEAD 와 함께 싣는다
 *   ② 지침(lib/talk/prompt.ts GENERAL_STEER): 그 문장을 글자 그대로 제 문단으로 — 지침에는 한국어 문장이 없다
 *   ③ 확정 답(lib/talk/engine.ts): 그 문장이 답에 있으면 맨 끝 문단에 그 한 문장만(같은 문단 · 뒤의 다른 권유 문장은 뺀다). 손님 말이 벗어났는지는 코드가 가르지 않는다(AI 가 판단)
 *   ④ 사업 이름은 손님이 지금 하는 사업이 분명할 때만(2026-12-11 점검 18차 22: 꽃집 · 중고 명품 가방 · 네일숍 · 쿠키 · 카페를 차례로 말한 대화 끝에
 *      "중고 명품 가방 일로 …" — 저장된 사업만 보고 대화를 보지 않았다). 손님이 한 말에서 세부 업종 사전(lib/plan-builder/business-kinds.ts)으로 사업 종류를 찾아,
 *      말한 종류가 없거나 · 하나뿐이고 저장된 사업과 같을 때만 이름을 단다. 아니면 표의 사업 이름 없는 문장(noBusiness)
 *   ⑤ 확정 답: AI 가 표의 꼴(withBusiness · noBusiness)로 다른 문장을 쓰면 상태 덩어리가 준 문장으로 바꾼다
 * 규칙 시험: scripts/rule-off-topic-tail.test.ts · scripts/rule-steer-line-current-business.test.ts
 */
const TABLE = raw as { head: string; withBusiness: string; noName: string; noBusiness: string; businessMax: number; businessTurn: string[]; stage: { running: string[]; preparing: string[]; runningWeak: string[] } };
export const BUSINESS_LINE_HEAD = TABLE.head;

/*
 * 손님이 문을 열기 전인지 · 이미 가게를 하는지 — 판단은 이 한 곳(표 data/talk/business-line.json stage).
 * 2026-12-11 손님 대화 점검 24차 17: "울산에서 카페를 준비 중인데 … 정책자금이나 대출을 찾아 주세요"의 답에 사업자등록 뒤에야 신청한다는 말이 없었다(lib/facts/policy-funds.ts preOpeningState).
 * 손님이 한 말(said — 지난 말 + 이번 말)을 가장 최근 말부터 보고, 처음 걸린 말이 정한다. 한 말 안에서는 분명한 운영 말 → 준비 말 → 약한 운영 말('…을 하고 있어요') 차례.
 * 규칙 시험: scripts/rule-pre-opening-funds.test.ts
 */
export type FoundingStage = "preparing" | "running" | "";
const stageTest = (patterns: readonly string[]) => patterns.map((pattern) => new RegExp(pattern));
const STAGE = { running: stageTest(TABLE.stage.running), preparing: stageTest(TABLE.stage.preparing), runningWeak: stageTest(TABLE.stage.runningWeak) };
const stageOf = (message: string): FoundingStage => {
  const said = message.replace(/\s+/g, " ");
  if (STAGE.running.some((test) => test.test(said))) return "running";
  if (STAGE.preparing.some((test) => test.test(said))) return "preparing";
  return STAGE.runningWeak.some((test) => test.test(said)) ? "running" : "";
};
export function foundingStage(said: readonly string[]): FoundingStage {
  for (let index = said.length - 1; index >= 0; index--) {
    const stage = stageOf(said[index] ?? "");
    if (stage) return stage;
  }
  return "";
}

/*
 * 손님이 맡기려고 찾는 서비스의 이름(서비스 표 data/providers/services.json 의 label · names — 세무사 · 법무사 · 사무실 · 간판 …)은 손님의 사업이 아니다.
 * 2026-12-11 점검 20차: "춘천에서 세무사 상담을 신청하고 싶어요" — 사전의 '세무 · 회계 대행' 줄에 걸려, 도시락 가게 손님의 업종 칸이 비었다. 업종을 찾기 전에 그 이름들을 지운다(긴 이름부터)
 */
const SERVICE_NAMES = (services as { services: Array<{ label: string; names?: string[] }> }).services
  .flatMap((service) => [service.label, ...(service.names ?? [])])
  .filter((name) => name && !/[{}]/.test(name))
  .sort((a, b) => b.length - a.length);
const escapeName = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SERVICE_WORDS = new RegExp(SERVICE_NAMES.map(escapeName).join("|"), "gi");
/*
 * 맡기는 일의 이름(홈페이지 · 블로그 글 · 안내 문구 · 인테리어 업체 찾기 — 표 data/talk/work-names.json)도 손님의 사업이 아니다.
 * 2026-12-28 운영: 치킨집 손님의 '홈페이지 초안부터 만들어 줘' 다음 말에서 홈페이지 제작을 다른 사업으로 읽어, 저장된 치킨집에 '지금 이야기하는 사업 아님'이 붙고 구인 글의 가게 위치가 비었다.
 *   일감 버튼의 말은 우리가 쓴 말이라 통째로 뺀다. 직접 친 말은 '이름 + 사이 말 + 해 달라'로 끝까지 이어진 자리만 뺀다 — 표에 없는 말이 끼면 모르는 것이라 예전 그대로 센다.
 *   앞뒤 낱말이 모두 아는 말(표 own · 업종 사전)일 때만 뺀다 — 모르는 낱말이 하나라도 있으면 누구 일인지 모르는 것이다('세무사인데 홈페이지 만들어 줘' · '병원 앱 만들어 줘' · '친구 홈페이지 만들어 줘'를 저장된 가게로 넘겨짚지 않는다).
 * 규칙 시험: scripts/rule-task-is-not-business.test.ts
 */
const TASK_SAYS = new Set(EXPLORE_TASKS.map((task) => task.say.replace(/\s+/g, "")));
const anyOf = (...lists: string[][]) => `(?:${lists.flat().join("|")})`;
const asked = (names: string, fill: string, act: string) => `${names}${work.particle}(?:\\s*${fill}${work.particle}){0,6}\\s*(?:${act}${work.give}|${work.please})`;
const WORK_ASKED = new RegExp([
  asked(anyOf(work.hire, work.make), anyOf(work.hireFill), anyOf(work.hireDo)),
  asked(anyOf(work.make), anyOf(work.makeFill, work.make), anyOf(work.makeDo)),
  `${anyOf(work.hire, work.make)}${work.mail}${anyOf(work.makeDo)}${work.give}`,
].join("|"), "gi");
const wordOf = (list: string[]) => new RegExp(`^${anyOf(list)}${work.particle}$`, "i"), OWN_WORD = wordOf([...work.own, ...work.mine]), MINE_WORD = wordOf(work.mine), SHOP_WORD = wordOf(work.shop);
/** 아는 낱말 — 표 own · 우리(내) 가게 · 업종 사전이 아는 종류(맡기려는 서비스 이름은 kindsIn 이 지우므로 종류로 치지 않는다) */
const knownWord = (word: string, at: number, words: string[]) => OWN_WORD.test(word) || (SHOP_WORD.test(word) && (at === 0 || MINE_WORD.test(words[at - 1]!))) || BUSINESS_KINDS.some(([test]) => word.replace(SERVICE_WORDS, " ").search(test) >= 0);
const withoutWork = (text: string) => text.split("\n").map((raw) => {
  // 빈칸이 길게 이어진 글에서 찾기가 느려지지 않게 하나로 줄인다
  const line = raw.replace(/\s+/g, " ");
  if (TASK_SAYS.has(line.replace(/\s+/g, ""))) return " ";
  const rest = line.replace(WORK_ASKED, " ");
  return rest !== line && (rest.match(/[^\s,.!?~…·ㅎㅋㅠ^]+/g) ?? []).every(knownWord) ? rest : line;
}).join("\n");
/** 글에서 찾은 세부 업종(사전의 줄 번호) — 앞선 줄이 이긴다(스터디카페가 카페보다 먼저: 찾은 낱말은 지우고 다음 줄을 본다). 맡기려는 서비스 이름 · 맡기는 일의 이름은 먼저 지운다 */
function kindsIn(text: string): Set<number> {
  const found = new Set<number>();
  let rest = withoutWork(text).replace(SERVICE_WORDS, " ");
  BUSINESS_KINDS.forEach(([test], index) => {
    if (rest.search(test) < 0) return;
    found.add(index);
    rest = rest.replace(new RegExp(test.source, test.flags.includes("g") ? test.flags : `${test.flags}g`), " ");
  });
  return found;
}
/**
 * 그 사업(이름 · 업종 글)이 손님이 지금 하는 사업으로 분명한가 — 손님이 한 말(said)에 사업 종류가 없거나, 하나뿐이고 그 사업의 종류와 같을 때만.
 * 여러 사업을 말했거나 다른 사업을 말했거나 그 사업의 종류를 모르면(말한 종류가 있을 때) 분명하지 않다.
 * 판단은 이 한 곳 — 사업으로 잇는 한 줄과 신청서의 업종 칸(lib/apply/tool.ts applyPrefill · savedApplyFacts — 2026-12-11 점검 20차 10 · 12)이 같이 쓴다
 */
export function businessIsCurrent(title: string, said: readonly string[]): boolean {
  const talked = kindsIn(said.join("\n"));
  if (talked.size === 0) return true;
  const own = kindsIn(title);
  return own.size === 1 && talked.size === 1 && talked.has([...own][0]!);
}

/*
 * 저장된 사업이 지금 이야기하는 사업이 아닐 때의 표시 — 2026-12-11 손님 대화 점검 22차 20: 여러 사업을 말한 긴 대화 끝 지식 질문(간이과세자 세금계산서)의 답에
 *   "중고 명품 가방을 온라인으로 파실 때 …" — 계정에 저장된 사업(상태 덩어리 lib/talk/business.ts businessState)을 지금 사업처럼 끌어왔다.
 *   ① 상태 덩어리에 이 줄(머리 SAVED_ASIDE_HEAD + 저장된 이름 · 첫 사업 문장 + 꺼내지 말라는 배경 줄) — 기억은 배경(#841)과 같은 모양
 *   ② 손님 글이 되는 한 곳(lib/talk/engine.ts close → lib/talk/customer-words.ts dropSavedBusinessTie)이 이 줄을 읽어 그 사업을 말하는 문장을 뺀다
 *   판단: 사업 이름 · 첫 사업 문장 가운데 하나가 businessIsCurrent 이거나, 손님이 이번 말(said 의 마지막)에 그 사업을 말했으면 지금 사업(표시 없음).
 * 규칙 시험: scripts/rule-saved-business-not-current.test.ts
 */
export const SAVED_ASIDE_HEAD = "[지금 이야기하는 사업 아님]";
const SAVED_ASIDE_NOTE = "The founder has talked about other kinds of business in this conversation and did not bring up this saved business in their latest message, so it is not the current topic. It is background only: do not tie your answer to it - do not name it, its products or its kind, and do not give advice for it - unless the founder brings it up.";
const ASIDE_JOIN = " / ";
const savedNames = (business: { title: string; about?: string }) => [business.title, business.about ?? ""].map((name) => name.replace(/\s+/g, " ").trim()).filter(Boolean);
/** 글이 그 사업(이름 · 첫 사업 문장)을 이름 그대로 말하는가 */
const namesByName = (text: string, names: readonly string[]) => {
  const plain = squash(text);
  return names.some((name) => squash(name).length >= 2 && plain.includes(squash(name)));
};
/** 글이 그 사업(이름 · 첫 사업 문장)을 말하는가 — 이름이 그대로 들었거나, 세부 업종 사전의 종류가 그 사업의 종류와 겹칠 때(맡기려는 서비스 이름은 먼저 지운다 — kindsIn) */
export function namesBusiness(text: string, names: readonly string[]): boolean {
  if (namesByName(text, names)) return true;
  const own = kindsIn(names.join("\n"));
  if (!own.size) return false;
  return [...kindsIn(text)].some((kind) => own.has(kind));
}

/*
 * 이번 말이 말한 사업 — 사업 생각을 밝힌 말에는 그 사업으로 답한다(2026-12-11 손님 대화 점검 23차 2: 저장된 '중고 명품 가방'과 같은 말을 다시 한 차례가
 *   '이미 있는 사업'으로 다뤄져 첫마디가 없었고, 답은 앞 차례 꽃집 질문을 가리켰다). 아래 셋이 이 한 곳의 판단을 쓴다:
 *   ① 첫마디 문(lib/talk/biz-opening.ts businessOpening) — '이미 물었다'는 바로 앞 답이 같은 사업 종류의 첫마디일 때만(sameBusiness). 저장된 사업은 보지 않는다
 *   ② '사업 아님' 표시(savedBusinessInPlay) — 이번 말이 사업을 말하면(statesBusiness) 그 사업과 저장된 사업이 다른 종류라고 코드가 보일 때만(provablyOther) 붙인다
 *   ③ 저장된 사업 거르기(lib/talk/customer-words.ts dropSavedBusinessTie) — 이번 말이 사업을 말한 차례에는 저장된 사업을 이름으로만 찾는다(namesSavedBusiness)
 * 규칙 시험: scripts/rule-reply-about-this-business.test.ts
 */
/** 이번 말이 사업을 말하는가 — 세부 업종 사전의 종류가 있거나, 뜻을 밝힌 말('~려고요' · '~싶어요' · '~준비 중이에요')일 때 */
export function statesBusiness(message: string): boolean {
  return kindsIn(message).size > 0 || isIntentLine(message);
}
/** 두 글이 같은 사업을 말하는가 — 한쪽이 다른 쪽을 그대로 품거나, 둘 다 사업 종류가 있고 겹칠 때. 종류를 모르면 같다고 보지 않는다 */
export function sameBusiness(a: string, b: string): boolean {
  if (namesByName(a, [b]) || namesByName(b, [a])) return true;
  const left = kindsIn(a), right = kindsIn(b);
  return [...left].some((kind) => right.has(kind));
}
/** 이번 말이 그 사업과 다른 사업을 말한다고 코드가 보일 수 있는가 — 둘 다 사업 종류가 있고 겹치지 않을 때만 */
function provablyOther(message: string, names: readonly string[]): boolean {
  const mine = kindsIn(message), own = kindsIn(names.join("\n"));
  return mine.size > 0 && own.size > 0 && ![...mine].some((kind) => own.has(kind));
}
/**
 * 두 글이 다른 사업을 말한다고 코드가 보일 수 있는가 — 둘 다 세부 업종 사전의 종류가 있고 겹치지 않을 때만(종류를 모르면 다르다고 보지 않는다).
 * 바로 앞 답의 가벼운 질문(다른 사업) 뒤 이번 말이 새 사업인지 — lib/talk/engine.ts talkMessages(2026-12-11 점검 31차). 규칙 시험: scripts/rule-reply-answers-latest.test.ts
 */
export function otherBusiness(a: string, b: string): boolean {
  return provablyOther(a, [b]);
}
/**
 * 글이 저장된 사업을 말하는가(거르기용) — 이번 말이 사업을 말한 차례에는 이름(이름 · 첫 사업 문장)으로만: 그 차례의 답은 이번 말의 사업 이야기라,
 * 종류 낱말(예: 쿠키 첫마디 보기의 '선물 가방 세트')로 저장된 사업(가방)의 문장으로 보지 않는다. 사업을 말하지 않은 차례(지식 질문)는 종류 낱말까지(#868)
 */
export function namesSavedBusiness(text: string, names: readonly string[], message: string): boolean {
  return statesBusiness(message) ? namesByName(text, names) : namesBusiness(text, names);
}
/** 내 가게를 가리키는 말 · 그 바로 뒤의 말(우리 꽃집 · 저희 카페 — 그 가게의 업종) */
const OUR_SHOP = /(?:우리|저희|제|내)\s*(?:가게|매장|업장|사업장)/, OUR_WORDS = /(?:^|[\s,.])(?:우리|저희|제|내)\s*([가-힣]{1,8})/g;
/** 다른 가게를 새로 여는 이야기 — 맡긴 일(할 일 순서 · 허가)이라도 저장된 가게의 일이 아니다 */
const STARTING = /창업|개업|차리/;
/** 업종 바로 뒤에 '그 장사를 하겠다'는 말이 이어지나 — '치킨집 해보려고요' · '카페로 바꾸려고요'. '치킨 먹으려고요' · '네일 받으려고요' · '카페 새로 생겼던데 가보려고요'는 손님으로 가는 이야기다 */
const RUNS = /^[가-힣]{0,2}\s*(?:을|를|도|이나|으로|로)?\s*(?:새로|하나|직접|따로|한번|작게)?\s*(?:창업|개업|오픈|차리|차려|차릴|열|운영|시작|하(?=려|고|면|기|는|게|자)|해|할(?=까|래|거|게)|바꾸|바꿔|옮기)[가-힣\s]{0,5}?(?:려|싶|까|거|준비|예정|생각|계획)/;
const meansToRun = (line: string, isNew: boolean) => { const rest = line.replace(SERVICE_WORDS, " "); return (isNew || isIntentLine(line)) && BUSINESS_KINDS.some(([test]) => { const hit = rest.match(new RegExp(test.source, test.flags.replace("g", ""))); return Boolean(hit && RUNS.test(rest.slice(hit.index! + hit[0].length))); }); };
/** 앞서 하겠다고 밝힌 마지막 사업이 저장된 사업과 다른 업종인가 — 2026-12-27 독립 대조: '점심에 치킨 먹으려고요' 한 줄 뒤에 맡긴 우리 가게 리뷰 답글이 다른 가게 일이 됐다 */
const statedOther = (said: readonly string[], names: readonly string[], read?: JobRead) => { const stated = [...said].reverse().find((line) => meansToRun(line, read?.shop === "new")); return Boolean(stated && provablyOther(stated, names)); };
/**
 * 저장된 사업이 이 차례에 이야기할 사업인가 — said 는 이 대화에서 손님이 한 말(지난 말 + 이번 말).
 * 누구 가게 일인지는 읽는 AI 가 뜻으로 읽는다(lib/talk/read-job.ts shop). 2026-12-27 독립 대조: 맡긴 일이면 다 내 가게로 봤더니 저장된 꽃집에 '친구 카페 리뷰 답글' · '치킨집 해보려고 하는데 원가 계산'이 묶였다.
 *   내 가게 일(mine)  글에 섞인 다른 업종 낱말(옆 카페 · 네일숍 들렀다)은 내 사업이 아니다 — 그것 때문에 '지금 사업 아님'이 붙어 '(광고)퇴근길 반찬가게' 줄이 통째로 지워졌었다
 *   남의 가게 일(other)  저장된 가게가 아니다
 *   새로 열 가게(new) · 못 읽음  다른 업종 낱말이 있으면 다른 사업으로 본다
 */
export function savedBusinessInPlay(business: { title: string; about?: string }, said: readonly string[], read?: JobRead): boolean {
  const names = savedNames(business), latest = said.at(-1) ?? "";
  // 업종이 같아도 남의 가게다('꽃집'을 저장한 손님의 '친구 꽃집 리뷰 답글')
  if (read?.shop === "other") return false;
  if (names.some((name) => businessIsCurrent(name, said))) return true;
  if (!latest) return false;
  if (namesBusiness(latest, names)) return true;
  const mine = read?.shop ? read.shop === "mine" : OUR_SHOP.test(latest) && !STARTING.test(latest);
  if (!mine && provablyOther(latest, names)) return false;
  if (mine || read?.shop === "new" || jobInPlay(said, read)) return !provablyOther([...latest.matchAll(OUR_WORDS)].map((hit) => hit[1]).join("\n"), names) && !statedOther(said, names, read);
  // 이번 말이 사업을 말했는데 다른 사업이라고 보일 수 없으면(종류를 모름) 그 사업일 수 있다 — 표시를 붙이지 않는다
  return statesBusiness(latest);
}
/** 이 차례가 저장된 사업이 아닌 다른 가게의 일이라고 보일 수 있는가 — 그 일에 저장된 가게의 값(메뉴 · 시간 · 이름)을 섞지 않는다. 그냥 분명하지 않은 차례는 아니다 */
export function aboutOtherShop(business: { title: string; about?: string } | null, said: readonly string[], read?: JobRead): boolean {
  // 가게 이야기가 아닌 말('치킨 먹고 싶다')은 다른 가게의 일도 아니다
  if (!business || read?.shop === "none" || savedBusinessInPlay(business, said, read)) return false;
  const names = savedNames(business), latest = said.at(-1) ?? "";
  return read?.shop === "other" || provablyOther(latest, names) || statedOther(said, names, read);
}
/** 상태 덩어리에 싣는 표시 줄 — 저장된 사업이 지금 사업이 아닐 때만(아니면 빈 글) */
export function savedAsideState(business: { title: string; about?: string } | null, said: readonly string[], read?: JobRead): string {
  if (!business || savedBusinessInPlay(business, said, read)) return "";
  const names = savedNames(business);
  return names.length ? `${SAVED_ASIDE_HEAD} ${names.join(ASIDE_JOIN)}\n${SAVED_ASIDE_NOTE}` : "";
}
/** 상태 덩어리에서 표시 줄의 이름들을 다시 읽는다(없으면 빈 목록) */
export function savedAsideIn(state: string): string[] {
  const at = state.indexOf(SAVED_ASIDE_HEAD);
  return at < 0 ? [] : state.slice(at + SAVED_ASIDE_HEAD.length).split("\n")[0]!.split(ASIDE_JOIN).map((name) => name.trim()).filter(Boolean);
}

/** 그 한 문장 — 저장된 사업이 지금 하는 사업으로 분명하면 그 이름(길면 '사업'), 아니면(저장된 사업 없음 · 여러 사업 · 다른 사업) 사업 이름 없는 문장 */
export function businessLine(business: { title: string } | null, said: readonly string[] = []): string {
  if (!business) return TABLE.noBusiness;
  const title = business.title.replace(/\s+/g, " ").trim();
  if (!businessIsCurrent(title, said)) return TABLE.noBusiness;
  const name = title && title.length <= TABLE.businessMax && !/[A-Za-z]/.test(title) ? title : TABLE.noName;
  return TABLE.withBusiness.replace("{business}", name);
}
/** 상태 덩어리에 싣는 줄 — said 는 이 대화에서 손님이 한 말(지난 말 + 이번 말) */
export const businessLineState = (business: { title: string } | null, said: readonly string[] = []) => `${TABLE.head} ${businessLine(business, said)}`;
/** 상태 덩어리에서 그 문장을 다시 읽는다(없으면 빈 글) */
export function businessLineIn(state: string): string {
  const at = state.indexOf(TABLE.head);
  return at < 0 ? "" : state.slice(at + TABLE.head.length).split("\n")[0]!.trim();
}

const squash = (text: string) => text.replace(/\s+/g, "");
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 표의 꼴로 쓴 잇는 줄 — '{아무 사업} 일로 도울 것이 있으면 말씀해 주세요.' · 사업 이름 없는 문장. AI 가 상태가 준 문장 대신 다른 이름을 달아도 이 꼴이면 그 문장으로 바꾼다 */
const [withHead = "", withTail = ""] = TABLE.withBusiness.split("{business}");
const SHAPED_BODY = `${escape(withHead)}[가-힣0-9][가-힣0-9 ]{0,${TABLE.businessMax * 2}}?${escape(withTail)}|${escape(TABLE.noBusiness)}`;
const SHAPED = new RegExp(`(?<=^|[\\s.!?])(?:${SHAPED_BODY})`, "g");
/** 권유 문장 — 그 줄과 같은 문단에 덧붙은 '…하시면 … 드릴 수 있어요 / 드릴게요 / 말씀해 주세요' */
const OFFER = /(?:시면|면)\s[^.!?]*(?:드릴\s?수\s?있어요|드릴게요|드려요|말씀해\s?주세요)[.!]?$/;

/*
 * 이번 말이 사업 질문인가 — 판단은 이 한 곳(표 data/talk/business-line.json businessTurn + 맡길 서비스 이름 data/providers/services.json).
 * 2026-12-11 손님 대화 점검 26차 D: "부가세 간이과세자는 세금계산서를 발행할 수 있어요?"의 답 끝에 '사업 준비로 도울 것이 있으면 말씀해 주세요.' —
 *   그 줄은 사업과 상관없는 말에 답한 차례에만 쓴다. 코드가 붙이는 줄이 아니라(AI 가 상태 덩어리의 문장을 옮긴다) 확정 답(businessLineTail)이 사업 질문 차례에서 뺀다.
 *   걸리지 않는 말(영화 · 요리 · 여행 …)은 예전 그대로 AI 가 판단한다. 규칙 시험: scripts/rule-steer-line-off-business-only.test.ts
 */
const BUSINESS_TURN = TABLE.businessTurn.map((pattern) => new RegExp(pattern));
const SERVICE_TEST = new RegExp(SERVICE_NAMES.map(escapeName).join("|"), "i");
export function businessTurn(message: string): boolean {
  const said = message.replace(/\s+/g, " ");
  return BUSINESS_TURN.some((test) => test.test(said)) || SERVICE_TEST.test(said);
}

/**
 * 확정 답의 끝 — 사업 질문 차례(message — businessTurn)면 그 문장과 표의 꼴로 쓴 잇는 줄을 모두 뺀다(26차 D). 아니면 그 문장(line)이 답에 있으면 다른 곳의 그 문장은 빼고 맨 끝 문단에 그 한 문장만 둔다. 그 문장이 든 문단의 다른 권유 문장도 뺀다.
 * 그 문장이 없으면 그대로(사업 이야기 답 · 인사 — 손님 말을 코드가 가르지 않는다)
 */
export function businessLineTail(text: string, line: string, message = ""): string {
  if (message && businessTurn(message)) return dropSteerLine(text, line);
  if (line) text = text.replace(SHAPED, () => line);
  if (!line || !squash(text).includes(squash(line))) return text;
  text = unwrapSteer(text, loose(line));
  // 그 문장이 든 줄의 다른 권유 문장을 먼저 던다(같은 뜻 두 줄 · 만들 것 목록) — 덜기라 목록 항목은 머리 문장이 기준(lib/talk/sentences.ts)
  const hit = new RegExp(loose(line));
  const withoutOffers = editSentences(text, (sentences) => {
    if (!hit.test(sentences.join(" "))) return sentences;
    return sentences.map((sentence) => (!hit.test(sentence) && OFFER.test(sentence) ? "" : sentence));
  });
  // 그 문장은 옮긴다 — 항목의 다른 문장은 남고, 그 문장뿐인 항목만 빠지고 뒤 번호가 이어진다(items: "move")
  const rest = withoutSteer(withoutOffers, new RegExp(loose(line), "g"));
  return [rest, line].filter((part) => part.trim()).join("\n\n");
}
/** 글자 사이 빈칸은 있어도 없어도 — 그 문장 · 표의 꼴을 찾는 꼴 */
const loose = (sentence: string) => sentence.replace(/\s+/g, "").split("").map((char) => escape(char)).join("\\s*");
/**
 * 잇는 줄 빼기 — 문장 안의 그 줄(pattern)을 지우고, 다 지워진 문장은 뺀다. 목록 항목은 그 줄을 덜어도 다른 문장이 남으면 항목이 남고,
 * 그 줄뿐인 항목만 빠지며 같은 목록의 뒤 번호가 이어진다(lib/talk/sentences.ts editSentences — 그 줄은 내용이 아니라 덧붙은 말이라 items: "move"). 다른 글은 그대로
 */
/**
 * 잇는 줄을 싼 꾸밈표를 벗긴다 — 짝 꾸밈(** · * · __ · _ · ~~) · 괄호 · 따옴표 · 줄 앞 인용표 '>' · 곁의 그림 글자. 그 줄은 덧붙은 말이라 꾸밈도 그 줄의 것이다.
 * 벗긴 뒤에야 문장 끝(마침표 뒤 빈칸)이 보여 한 줄에 붙은 번호 항목도 제대로 갈린다(2026-12-20 PR #961 3차 깨 보기: '2. ** **' · '- 😊' · '2. ( )' · '1. 2.')
 */
const PICTO = "[\\p{Extended_Pictographic}\\uFE0F\\u200D]+";
function unwrapSteer(text: string, source: string): string {
  const line = `(${source})`;
  const wrapped = new RegExp([`(?:\\*{1,3}|_{1,3}|~~)[ \\t]*${line}[ \\t]*(?:\\*{1,3}|_{1,3}|~~)`, `[(（\\[][ \\t]*${line}[ \\t]*[)）\\]]`, `(?:"|'|“|‘|「|『)[ \\t]*${line}[ \\t]*(?:"|'|”|’|」|』)`, `(?<=^|\\n)[ \\t]*>[ \\t]*${line}`, `${PICTO}[ \\t]*${line}`, `${line}[ \\t]*${PICTO}`].join("|"), "gu");
  for (let before = ""; before !== text;) { before = text; text = text.replace(wrapped, (...match) => (match.slice(1, 7).find((group) => typeof group === "string") as string | undefined) ?? match[0]); }
  return text;
}
function withoutSteer(text: string, pattern: RegExp): string {
  return editSentences(text, (sentences) => sentences.map((sentence) => {
    pattern.lastIndex = 0;
    if (!pattern.test(sentence)) return sentence;
    pattern.lastIndex = 0;
    // 글자 · 숫자가 남지 않은 문장은 문장째(꾸밈표는 unwrapSteer 가 먼저 벗긴다 — 남은 꾸밈 조각도 항목에 남지 않게)
    const left = sentence.replace(pattern, " ").replace(/\s+/g, " ").trim();
    return /[\p{L}\p{N}]/u.test(left) ? left : "";
  }), { items: "move" });
}
/** 잇는 줄 빼기(사업 질문 차례) — 그 문장 · 표의 꼴로 쓴 줄을 뺀다. 다른 글은 그대로 */
function dropSteerLine(text: string, line: string): string {
  const source = `(?:${[...(line ? [loose(line)] : []), SHAPED_BODY].join("|")})`, pattern = new RegExp(source, "g");
  if (!pattern.test(text)) return text;
  return withoutSteer(unwrapSteer(text, source), pattern);
}
