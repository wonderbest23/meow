import raw from "../../data/talk/ask-kinds.json";
import { AGENT_CONNECTIONS } from "../agent/connections";
import { SITE_ROUTES } from "../agent/site-routes";

/*
 * 손님 말이 '창업 지식 묻기'인가 — 세금 · 신고 날짜 · 허가 · 지원금처럼 손님 대신 어느 사이트에서 할 일이 없는 말.
 * 이런 말은 서버 브라우저 일(start_work)로 가지 않는다 — 검색이 되면 웹 검색, 안 되면 아는 만큼 답하고 한 줄로 '지금은 확인하지 못했다' + 공식 확인처(lib/talk/tools.ts).
 * 2026-12-09 손님 대화 점검 3차 17 · 20: 웹 검색 한도를 다 쓴 차례에 지식 질문이 서버 브라우저 일로 가서 google.com 승인 카드 · 기술 말 · 2~3분 기다림이 나왔다.
 * 좁게 가른다 — 창업 지식 낱말(knowledgeTopics)이 있는 말만 본다. 그 밖의 읽기 부탁(책 가격 · 항공권 · 날씨 …)은 예전처럼 AI 가 고른다(scripts/talk-web-search-first.test.ts · talk-work-line).
 * 가르는 법(낱말은 data/talk/ask-kinds.json 한 곳, 띄어쓰기는 보지 않는다):
 *   창업 지식 낱말이 없으면                                                     아니다
 *   주소 · 도메인이 있으면                                                      아니다(사이트 일)
 *   사이트에서 하는 행동 낱말(신청해 · 예약해 · 로그인 …)이 부탁과 함께 · 또는 묻는 꼴이 아니면  아니다
 *   묻는 꼴(? · 언제 · 어떻게 …)이고 부탁(해 줘 · 해 줄 수 있어)이 아니면              맞다
 *   정보 낱말(알려 · 찾아 · 알아봐 …)이고 사이트 이름 · 사이트 말이 없으면               맞다
 * 규칙 시험: scripts/rule-knowledge-not-browser.test.ts
 */
type AskWords = { siteActions: string[]; infoWords: string[]; requestWords: string[]; questionWords: string[]; siteWords: string[]; siteNames: string[]; knowledgeTopics: string[] };
const WORDS = raw as unknown as AskWords;
const squash = (text: string) => text.replace(/\s+/g, "");
const list = (words: readonly string[]) => [...new Set(words.map(squash).filter(Boolean))];
const SITE_NAMES = list([...WORDS.siteNames, ...AGENT_CONNECTIONS.map((item) => item.name), ...SITE_ROUTES.map((item) => item.name)]);
const TOPICS = list(WORDS.knowledgeTopics), ACTIONS = list(WORDS.siteActions), INFO = list(WORDS.infoWords), REQUEST = list(WORDS.requestWords), QUESTION = list(WORDS.questionWords), SITE_WORDS = list(WORDS.siteWords);
const URL_OR_DOMAIN = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|kr|io|me|shop)\b/i;
const has = (text: string, words: readonly string[]) => words.some((word) => text.includes(word));

export function isKnowledgeAsk(raw: unknown): boolean {
  const original = typeof raw === "string" ? raw.slice(0, 600) : "";
  const text = squash(original);
  if (!text || !has(text, TOPICS) || URL_OR_DOMAIN.test(original)) return false;
  const request = has(text, REQUEST), question = has(text, QUESTION);
  // 정보 낱말 안의 글자(알아'봐줘')가 행동 낱말로 잡히지 않게, 정보 낱말을 지운 글에서 행동 낱말을 찾는다
  const acts = INFO.reduce((rest, word) => rest.split(word).join(" "), text);
  if (has(acts, ACTIONS) && (request || !question)) return false;
  if (question && !request) return true;
  return has(text, INFO) && !has(text, SITE_NAMES) && !has(text, SITE_WORDS);
}
