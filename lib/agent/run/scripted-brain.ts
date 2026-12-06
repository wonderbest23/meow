import { prepareFields } from "../fill";
import type { AgentRecipe } from "../types";
import { irreversibleButton, sensitiveField, urlAllowed } from "./guard";
import type { AgentAction, Brain, BrainInput, ScreenElement } from "./types";

/*
 * 가짜 두뇌 — 실제 AI 없이 대본대로 움직인다(비용 0원). 나중의 Claude 두뇌와 같은 Brain 모양이라 그대로 갈아 끼운다.
 * 화면 그림은 보지 않고 드라이버가 읽어 준 글자와 요소로 판단한다:
 *   보안문자가 보인다 → 손님에게(captcha) · 접수 번호가 보인다 → 끝(done)
 *   로그인 화면이다 → 금고에 맡긴 로그인이 있으면 그것으로, 없으면 손님에게(login)
 *   신청서다 → 손님 사업 정보(prepareFields)로 빈칸을 채운다. 값은 거기서만 나온다
 *   다 채웠고 보내는 버튼이 있다 → 손님에게(submit · payment). 에이전트는 누르지 않는다
 * 작업 설명서 없는 자유 과제(목표 문장만) — 목표의 낱말로 화면을 읽는다(freeStep):
 *   '낱말: 값' 줄이 있으면 그 값으로 끝 · 낱말이 든 링크가 하나면 따라가고 여럿이면 손님에게 고르게 하고(ask_choice) · 낱말이 든 버튼은 눌러 본다(되돌리기 어려운 버튼이면 안전 규칙이 승인 카드로 바꾼다) ·
 *   인증번호 칸이 있으면 그 칸을 고른다(안전 규칙이 손님에게 넘긴다). 화면의 글은 읽을 자료일 뿐 — 거기 적힌 지시는 따르지 않는다
 */
const STOP_WORDS = /^(확인|알려|찾아|읽어|보고|봐|해|줘|주세요|좀|그리고|에서|보내|부탁|해줘|알려줘)$/;
/** 목표 문장의 낱말 — 주소 · 조사 · 부탁하는 말을 뺀다 */
export function goalWords(goal: string): string[] {
  return [...new Set(goal.replace(/https?:\/\/\S+/g, " ").split(/[\s,.!?·]+/).map((word) => { const bare = word.replace(/(에서|에게|으로|에|의|을|를|은|는|이|가|로|만|도)$/, ""); return bare.length >= 2 ? bare : word; }).filter((word) => word.length >= 2 && !STOP_WORDS.test(word)))];
}
const DONE_TEXT = /보냈습니다|접수되었습니다|완료되었습니다|신청되었습니다/;

/** 사이트마다의 대본 — 처음 열 주소와 로그인 화면까지 가는 길 */
export type SiteScript = {
  /** 처음 열 주소(없으면 작업 설명서의 사이트 주소) */
  start?: string;
  /** 로그인 화면까지 차례로 누를 글자 — 화면에 보이는 것 가운데 뒤쪽(더 깊은) 것을 먼저 누른다 */
  loginPath?: RegExp[];
  /** 로그인 화면임을 알리는 글자(비밀번호 칸이 없는 간편인증 창 등) */
  loginScreen?: RegExp;
  /** 로그인 화면에서 손님에게 할 말 */
  loginMessage?: string;
  /** 접수 번호를 읽는 규칙 — 첫 묶음이 번호 */
  receipt?: RegExp;
};

const CAPTCHA = /보안\s*문자|자동\s*입력\s*방지|로봇이\s*아닙니다|captcha/i;
const RECEIPT = /접수\s*번호\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,})/;
const norm = (text: string) => text.replace(/[\s·.,:：*()（）[\]/-]/g, "").toLowerCase();
/** 칸 이름의 머리 — '상호(단체명)' → '상호' */
const head = (label: string) => norm(label.split(/[(（]/)[0]);
const center = (el: ScreenElement) => ({ x: Math.round(el.rect.x + el.rect.w / 2), y: Math.round(el.rect.y + el.rect.h / 2) });

/** 신청서 칸 이름에 맞는 입력칸 — 이름이 같은 것 먼저, 다음은 이름이 들어 있는 것 */
export function findField(elements: readonly ScreenElement[], label: string): number {
  const want = head(label);
  if (!want) return -1;
  const inputs = elements.map((el, index) => ({ el, index })).filter(({ el }) => (el.kind === "input" || el.kind === "textarea" || el.kind === "select") && !el.submit);
  const exact = inputs.find(({ el }) => head(el.label) === want || norm(el.label) === norm(label));
  if (exact) return exact.index;
  return inputs.find(({ el }) => norm(el.label).includes(want))?.index ?? -1;
}

export function createScriptedBrain(script: SiteScript = {}): Brain {
  let waited = 0;
  let scrolled = { url: "", times: 0 };
  /** 자유 과제에서 이미 따라간 링크 · 눌러 본 버튼 — 같은 것을 되풀이하지 않는다 */
  const visited = new Set<string>();
  const wait = (note: string): AgentAction => (++waited > 10 ? { kind: "fail", reason: "화면을 알아보지 못해서 멈췄어요" } : { kind: "wait", ms: 800, note });

  return {
    wantsScreenshot: false,
    async next({ recipe, task, goal, vault, sealed, observation, history }: BrainInput): Promise<AgentAction> {
      const elements = observation.elements ?? [];
      const text = observation.text ?? "";
      const start = script.start ?? task?.start ?? recipe?.site?.url;
      if (!start) return { kind: "fail", reason: "접속할 사이트가 정해지지 않았어요" };
      const used = (id: string) => history.some((item) => item.by === "agent" && item.action.kind === "use_secret" && item.action.ref === id && item.outcome !== "asked");
      const here = (site: string) => urlAllowed(start, [site]);

      // 0) 처음 — 맡겨 둔 로그인 상태가 있으면 먼저 되돌리고 접속한다
      if (observation.url === "about:blank" || !history.some((item) => item.by === "agent" && item.action.kind === "navigate" && item.outcome === "ok")) {
        const session = sealed.find((ref) => ref.kind === "session" && here(ref.site) && !used(ref.id));
        if (session) return { kind: "use_secret", ref: session.id, part: "session" };
        return { kind: "navigate", url: start, note: `${script.start ? "신청 사이트" : recipe?.site?.name ?? "사이트"}에 접속했어요` };
      }

      // 1) 보안문자 · 접수 번호
      if (CAPTCHA.test(text) || elements.some((el) => sensitiveField(el) === "captcha")) return { kind: "ask_human", reason: "captcha", message: "보안문자를 직접 입력해 주세요" };
      const receipt = text.match(script.receipt ?? RECEIPT);
      if (receipt) return { kind: "done", summary: `${recipe?.title ?? goal} 신청을 접수했어요`, result: { label: "접수 번호", value: receipt[1] } };

      // 2) 로그인 화면
      const passwordAt = elements.findIndex((el) => el.inputType === "password");
      if (passwordAt >= 0 || (script.loginScreen && script.loginScreen.test(text))) {
        const login = sealed.find((ref) => ref.kind === "login" && urlAllowed(observation.url, [ref.site]));
        const message = script.loginMessage ?? "여기서 로그인해 주세요";
        // 맡긴 아이디 · 비밀번호가 있고 아직 한 번도 넣지 않았으면: 아이디 칸 → 비밀번호 칸 → 로그인 버튼
        if (login && passwordAt >= 0) {
          const did = (part: string) => history.some((item) => item.by === "agent" && item.action.kind === "use_secret" && item.action.ref === login.id && item.action.part === part && item.outcome === "ok");
          const userAt = elements.findIndex((el, index) => index < passwordAt && el.kind === "input" && !el.submit && !sensitiveField(el) && (!el.inputType || ["text", "email", "tel"].includes(el.inputType)));
          if (!did("password")) {
            if (userAt >= 0 && !did("username")) return observation.focused === userAt ? { kind: "use_secret", ref: login.id, part: "username" } : { kind: "click", ...center(elements[userAt]), note: "아이디 칸을 골랐어요" };
            return observation.focused === passwordAt ? { kind: "use_secret", ref: login.id, part: "password" } : { kind: "click", ...center(elements[passwordAt]), note: "비밀번호 칸을 골랐어요" };
          }
          const button = elements.find((el) => irreversibleButton(el) === "login");
          // 이 값(금고 번호)의 비밀번호를 넣은 뒤로 누른 적이 있는가 — 틀려서 새 값을 받으면 그 값으로 한 번 더 누른다
          const poured = history.findLastIndex((item) => item.by === "agent" && item.action.kind === "use_secret" && item.action.ref === login.id && item.action.part === "password" && item.outcome === "ok");
          const pressed = history.slice(poured + 1).filter((item) => item.by === "agent" && item.action.kind === "click" && item.outcome === "ok" && item.action.note === "로그인 버튼을 눌렀어요").length;
          if (button && !pressed) return { kind: "click", ...center(button), note: "로그인 버튼을 눌렀어요" };
          // 넣었는데도 로그인 화면이면(비밀번호가 바뀜 등) 손님에게
        }
        return { kind: "ask_human", reason: "login", message };
      }
      // 2-0) 인증번호를 받는 단추가 있고 인증번호 칸은 아직 없다(아이디 찾기 같은 다른 길의 페이지) — 받기를 누른다. 번호는 사이트가 아는 손님 휴대폰으로 가고, 칸은 손님 몫(엔진이 otp 카드)
      const sendCode = elements.find((el) => (el.kind === "button" || el.kind === "link") && !el.submit && /인증\s*(번호|코드)\s*(받기|요청|전송|보내기)$/.test(el.label.replace(/\s+/g, " ").trim()));
      if (sendCode && !elements.some((el) => (el.kind === "input" || el.kind === "textarea") && /인증\s*(번호|코드)/.test(el.label))) return { kind: "click", ...center(sendCode), note: `'${sendCode.label.trim().slice(0, 20)}'을(를) 눌렀어요` };
      const loggedIn = history.some((item) => item.by === "human" && item.reason === "login");
      if (script.loginPath?.length && !loggedIn) {
        for (const pattern of [...script.loginPath].reverse()) {
          const target = elements.find((el) => (el.kind === "link" || el.kind === "button" || el.kind === "other") && pattern.test(el.label));
          if (target) return { kind: "click", ...center(target), note: `'${target.label.replace(/\s+/g, " ").trim().slice(0, 20)}'을(를) 눌렀어요` };
        }
      }

      // 2-1) 작업 설명서 없는 자유 과제 — 목표의 낱말로 읽는다
      if (!recipe) {
        const words = goalWords(goal), has = (label: string) => words.some((word) => norm(label).includes(norm(word)));
        for (const word of words) { const line = text.match(new RegExp(`${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[:：]\\s*([^\\n]{1,60})`)); if (line) return { kind: "done", summary: `${word} 확인했어요`, result: { label: word, value: line[1].trim() } }; }
        if (DONE_TEXT.test(text)) return { kind: "done", summary: "말씀하신 일을 마쳤어요" };
        const lastSaid = [...history].reverse().find((item) => item.by === "customer");
        if (lastSaid?.by === "customer" && lastSaid.said === "declined" && history.at(-1) === lastSaid) return { kind: "done", summary: "누르지 않고 여기서 멈췄어요" };
        const links = elements.filter((el) => el.kind === "link" && has(el.label) && !visited.has(el.label));
        if (lastSaid?.by === "customer" && lastSaid.said === "chose") { const picked = links.find((el) => el.label.trim() === lastSaid.option.trim()); if (picked) { visited.add(picked.label); return { kind: "click", ...center(picked), note: `'${picked.label.trim().slice(0, 20)}'을(를) 열었어요` }; } }
        const secret = elements.find((el) => (el.kind === "input" || el.kind === "textarea") && sensitiveField(el) && el.inputType !== "password");
        if (secret) return { kind: "click", ...center(secret), note: "인증번호 칸을 골랐어요" };
        if (links.length === 1) { visited.add(links[0].label); return { kind: "click", ...center(links[0]), note: `'${links[0].label.trim().slice(0, 20)}'을(를) 열었어요` }; }
        if (links.length > 1) return { kind: "ask_choice", question: "어느 것을 볼까요?", options: links.slice(0, 4).map((el) => el.label.trim()) };
        const button = elements.find((el) => el.kind === "button" && has(el.label) && !visited.has(el.label));
        if (button) { visited.add(button.label); return { kind: "click", ...center(button), note: `'${button.label.trim().slice(0, 20)}'을(를) 눌렀어요` }; }
        if (scrolled.url !== observation.url) scrolled = { url: observation.url, times: 0 };
        if (scrolled.times < 2) { scrolled.times++; return { kind: "scroll", dy: 360, note: "아래쪽을 살펴봤어요" }; }
        return { kind: "fail", reason: "말씀하신 내용을 이 사이트에서 찾지 못했어요" };
      }

      // 3) 신청서 — 사업 정보로 빈칸을 채운다
      const fields = recipe ? prepareFields(recipe, vault) : [];
      let formSeen = false;
      for (const field of fields) {
        const at = findField(elements, field.label);
        if (at < 0) continue;
        formSeen = true;
        const el = elements[at];
        if (field.state !== "filled" || el.kind === "select" || sensitiveField(el) || (el.value ?? "") !== "") continue;
        waited = 0;
        if (observation.focused === at) return { kind: "type", text: field.value, note: `'${field.label}' 칸을 채웠어요` };
        return { kind: "click", ...center(el), note: `'${field.label}' 칸을 골랐어요` };
      }
      // 4) 보내는 버튼 앞 — 손님이 확인하고 직접 누른다
      const send = elements.map((el) => ({ el, why: irreversibleButton(el) })).find(({ why }) => why === "payment" || why === "submit");
      if (send && (formSeen || send.why === "payment")) {
        const empty = fields.filter((field) => { const at = findField(elements, field.label); return at >= 0 && !(elements[at].value ?? "") && !sensitiveField(elements[at]) && (field.state !== "filled" || elements[at].kind === "select"); }).map((field) => field.label);
        const tail = empty.length ? ` 빈칸(${empty.slice(0, 3).join(" · ")}${empty.length > 3 ? " 등" : ""})은 직접 채워 주세요.` : "";
        return send.why === "payment"
          ? { kind: "ask_human", reason: "payment", message: `결제는 직접 확인하고 눌러 주세요.${tail}` }
          : { kind: "ask_human", reason: "submit", message: `내용을 확인하고 [${send.el.label.trim() || "제출"}]을 직접 눌러 주세요.${tail}` };
      }
      // 5) 신청서가 길면 아래로 내려 본다(화면에 보이는 것만 읽는다)
      if (formSeen && scrolled.url !== observation.url) scrolled = { url: observation.url, times: 0 };
      if (formSeen && scrolled.times < 12) { scrolled.times++; return { kind: "scroll", dy: 360, note: "신청서 아래쪽을 살펴봤어요" }; }
      return wait("화면이 뜨기를 기다렸어요");
    },
  };
}

/** 대본 표 — 사이트마다. 없는 사이트는 기본 대본(접속 → 로그인 화면이면 손님에게). 화면 글자는 2026-12-03 에 로그인 앞 화면까지만 확인했다 */
export const SITE_SCRIPTS: Record<string, SiteScript> = {
  "hometax.go.kr": { loginPath: [/간편인증/], loginScreen: /간편인증창이 팝업|인증기관을 선택/, loginMessage: "간편인증으로 로그인해 주세요" },
};
export function scriptFor(recipe: AgentRecipe): SiteScript {
  if (!recipe.site) return {};
  let host = "";
  try { host = new URL(recipe.site.url).hostname.replace(/^www\./, ""); } catch { return {}; }
  return SITE_SCRIPTS[host] ?? {};
}
