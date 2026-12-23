"use client";

import { useCallback, useEffect, useId, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Maximize2, Minimize2, X, ZoomIn, ZoomOut } from "lucide-react";
import { createDeviceBridge, deviceBrowserPlugin, type DeviceBridge } from "../lib/agent/device/bridge";
import { cardLoginLine, cardLoginOnDevice } from "../lib/agent/device/card-login";
import { HANDOFF_DONE, HANDOFF_PRIVACY, OTP_GUIDE, handoffGuide } from "../lib/agent/guide";
import { IDENTITY_APPROVED_LABEL } from "../lib/agent/identity";
import { HANDOVER_TEXT, HANDOVER_TIMING, realClock, RequestHandover, type Cancel } from "../lib/agent/remote/handover";
import { createRtcClient, type RtcClient, type VideoLike } from "../lib/agent/remote/rtc";
import { keyInput, moveCoalescer, pasteInputs, supports, type LiveCaps } from "../lib/agent/remote/input";
import type { LiveConnect, LiveField, LiveLink } from "../lib/agent/remote/live";
import { clampPan, fitScreen, panBy, zoomUseful, zoomView, type ScreenZoom } from "../lib/agent/remote/screen-fit";
import { APPROVAL_TOO_LATE, approvalCancelSaid, cleanApprovalSite, cleanApprovalVerb, declineCloses, pressedLabel } from "../lib/agent/run/approval";
import { requestFromHandoff, type RequestAnswer } from "../lib/agent/run/requests";
import { freshAnswerMessages } from "../lib/agent/run/request-card";
import { STATUS_WORDS } from "../lib/agent/status-words";
import { WORK_CARD_TEXT, runStatusBadge } from "../lib/notice/table";
import type { RunState } from "../lib/agent/run/types";
import type { AgentRecipe } from "../lib/agent/types";
import { AgentVaultLoginCard, saveVaultLoginFromCard, type VaultLoginSaveResult } from "./agent-vault-login-card";
import { vaultCardTitle } from "../lib/agent/vault-login/card";
import { asScreenLogin, socialLoginLabel } from "../lib/agent/vault-login/other-way";
import { isFailLine } from "../lib/agent/run/fail-kinds";
import { keptBrowserCard, type KeptBrowser } from "../lib/talk/browser-card";
import { AgentApprovalCard, type ApprovalChoice, type ApprovalView } from "./agent-approval-card";
import { AgentBrowserCard } from "./agent-browser-card";
import { AgentChoiceCard, type ChoiceOption } from "./agent-choice-card";
import { AgentDeviceScreen } from "./agent-device-screen";
import { AgentHandoverScreen } from "./agent-handover-screen";
import { shownStill, stillFrame, type ShownStill } from "../lib/agent/remote/still";
import { AgentRequestCard, type AnswerResult } from "./agent-request-card";
import { AppButton } from "./app-button";
import styles from "./agent-run-card.module.css";
import theme from "./workspace-theme.module.css";

/*
 * 에이전트 작업 — 작은 카드 + 화면 전체를 덮는 팝업. 상태마다 한 줄 + 단추 하나.
 *   작은 카드(채팅 · 준비 화면에 남는다)
 *     진행 중    "서버에서 진행하고 있어요" + [화면 보기]
 *     사람 필요  눈에 띄게(테두리 · 바탕색 · 주 단추) "직접 하실 차례예요" + [화면 보기] — 같은 말을 하는 상태 표시는 겹치지 않게 뺀다
 *     끝         한 일 요약 + 결과(접수 번호 등)
 *   팝업(휴대폰은 화면 전체, PC 는 가운데 큰 창 — dialog · 초점 가두기 · Esc / 뒤로 가기 = 닫기. 닫아도 작업은 서버에서 계속된다)
 *     맨 위   일 이름 · 상태 · [닫기]
 *     안내    사람 필요: 까닭별 제목 한 줄 + 번호 붙은 짧은 단계(lib/agent/guide.ts). [다 했어요]를 눌렀는데 아직 끝나지 않았으면(retry) 그 한 줄을 위에 보인다 / 진행 중: "서버에서 진행하고 있어요. 앱을 닫아도 이어져요" + 지금 하는 일
 *     가운데  서버 브라우저 화면 — 자리에 맞춰 줄여 보여 준다(넓은 창도 옆으로 넘치지 않는다). 누른 자리는 그림 안 0~1 비율로 보낸다
 *     맨 아래 고정 주 단추 하나 — 승인 요청 카드의 답([다 했어요] · [승인] …) · [멈추기] · [확인]
 *   채팅 안 펼침(layout="inline" — 자율 채팅 /plan/talk): 팝업(dialog)을 쓰지 않고 카드가 대화 흐름 안에서 펼쳐진다. 입력창과 대화는 그대로 남는다
 *     사람 필요  펼침 — 안내(번호 붙은 단계) · 서버 화면 창(폭 맞춤, 넘치는 만큼 한 손가락으로 밀어 본다 · [확대]로 1배) · [다 했어요]. 대화가 이 카드로 스크롤된다
 *     진행 중    접힘 — 상태 한 줄(지금 하는 일)뿐, 서버 화면은 그리지 않는다. [화면 보기]로 펼친다. [크게 보기]는 선택(화면 전체, dialog 아님)
 *     앱 승인    접힘 — 서버가 본인 정보를 넣고 인증 요청까지 보낸 뒤(handoff.approve): "카카오톡에서 [인증하기]를 눌러 주세요" 한 줄 + [인증했어요]. 화면을 만질 일이 없어 펼치지 않는다
 *     승인        승인 카드 한 장(components/agent-approval-card.tsx — 참고 앱 실측: 이모지 + 일 이름 · 사이트 주소 · 화면 썸네일 + 이름–값 · [취소] [동사]) + 카드 다음 말풍선의 질문.
 *                 상태 알약 · [화면 보기] 글자 · 테두리 틀이 없다. 답이 받아지면 그 카드를 대화 기록으로 넘긴다(onApproved — 회색 + ✓ 로 남고 손님 말풍선이 붙는다)
 *     선택        선택지 카드 한 장(components/agent-choice-card.tsx — 참고 앱 실측 명세 10 §4-2: 회색 묶음 안 질문 + 번호 칸 붙은 흰 줄). 고르면 그 카드를 대화 기록으로 넘긴다(onKept — 고른 줄 ✓ 로 남고 손님 말풍선이 붙는다)
 *     로그인 · 넘겨받기  서버 브라우저 카드(components/agent-browser-card.tsx — 명세 10 §4-3: 썸네일 · 경과 시간 · 검정 [열기]). [열기] = 넘겨받기 전체 화면(components/agent-handover-screen.tsx — 명세 10 §2-9). [← 대화로]면 이 카드로 돌아온다(넘겨받기는 계속).
 *                 넘겨받기가 끝나면(마침 · 일 끝) 그 카드를 '만료' 모양으로 대화 기록에 넘긴다(onKept). 인증번호 · 앱 승인(명세 10 §4-5 실측 없음)은 지금 모양 그대로
 *     끝          그리지 않는다(명세 10 §4-4 — 대화 안 끝 줄 · ✓ 줄이 없다. 결과는 AI 가 말로)
 *   손님에게 넘기는 일(로그인 · 인증번호 · 화면 넘겨받기 · 승인 · 선택)은 모두 승인 요청 카드 한 부품이 그린다(components/agent-request-card.tsx ← lib/agent/run/requests.ts).
 *   진행 중의 한 줄은 작업 상태의 activity(지금 하는 일 — 생각 중… · 웹 둘러보는 중 …, 실측 다섯 가지 표 lib/agent/status-words.ts)다. 쌓이지 않고 바뀐다
 *   넘겨받기의 끝(lib/agent/remote/handover.ts — 참고 앱 실측 수치): 화면을 직접 만지는 요청의 [다 했어요]는 통신 실패면 '다시 보내는 중' + 5초마다 다시(4xx 면 멈춤),
 *   요청이 대기에서 바뀌면 내가 눌렀으면 곧바로 닫고, 아니면 안내 한 줄 뒤 1.4초에 닫는다. 서버 브라우저가 닫히면(4410 browser_gone) 안내 뒤 닫고 다시 붙지 않는다
 *   넘겨받기 입력(lib/agent/remote/input.ts): 손가락은 누르기 · 밀기(누른 자리에서 휠), 마우스는 누름 · 옮김 · 뗌(초당 60번까지 합침) · 휠은 가리킨 자리.
 *   붙인 키보드의 방향키 · Ctrl+A 등은 허용 표대로. 붙여넣기(입력칸에 붙여넣기 · [붙여넣기])는 서버 브라우저의 입력 자리에 그대로 — 비밀 칸이면 128자, 이 화면에는 글자가 남지 않는다.
 *   예전 작업 서버(hello 없음)에는 누르기 · 글자 · 키 · 휠만 보낸다
 *   [크게 보기](채팅 안 펼침의 ⤢)는 넘겨받기 전체 화면을 연다(components/agent-handover-screen.tsx — 참고 앱 화면 실측 2-9: 검정 전체 화면 · 위 ← / 사용법 / 더 보기 · 아래 붙여넣기 / [다 했어요] / 키보드).
 *   전체 화면에서는 손짓이 트랙패드 상태 기계(lib/agent/remote/trackpad.ts)로 간다. 넘겨받기가 끝나면 전체 화면도 닫힌다
 * 기기 안 브라우저 작업(state.where === "device" — lib/agent/device): 서버 화면 · 팝업 대신 앱 안 브라우저 화면(components/agent-device-screen.tsx)을 띄운다.
 *   AI 차례 · 화면을 만지는 손님 차례에 저절로 열리고, 승인 · 선택 카드 차례에는 숨는다. [화면 보기] · 브라우저 카드의 [열기]가 다시 연다. 걸음은 앱 부품이 실행한다(lib/agent/device/bridge.ts)
 * 작업은 서버에서 돈다. 이 부품은 상태를 구독할 뿐이라 화면을 껐다 켜도 지금 상태와 지난 걸음이 다시 보인다.
 * 손님이 넘겨받아 누르고 입력한 것은 서버 브라우저로 바로 보내고, 이 화면 어디에도(상태 · 저장소) 남기지 않는다.
 */
/* 상태 알약 · 카드 한 줄의 글은 알림 자료 표(lib/notice/table.ts) 한 곳에서 — 이 파일에는 적지 않는다(규칙 시험 scripts/notice-table.test.ts ①) */
const RUNNING_LINE = WORK_CARD_TEXT.runningLine;
/** 지우기를 알아채려고 입력칸에 늘 넣어 두는 보이지 않는 글자 */
const SENTINEL = "​";
/** 진행 중에 보여 주는 작은 화면의 폭(px) */
const SMALL_SCREEN = 200;

/**
 * connect 는 어디에 붙을지(lib/agent/remote/live.ts — 운영은 입장권으로 작업 서버에, 시제품 화면은 개발용 서버에). 같은 작업이면 같은 함수를 넘긴다(useMemo).
 * recipe 는 넘겨받는 순간의 안내(사이트 이름 · 단계)를 고르는 데만 쓴다. defaultOpen 이면 처음부터 팝업을 연다(손님이 방금 시작을 눌렀을 때).
 * onStatus 는 상태가 바뀔 때, onGone 은 작업을 찾지 못했을 때 — 부르는 쪽이 이 기기에 적어 둔 작업 번호를 지운다.
 */
export type AgentRunLayout = "popup" | "inline";
/** 진행 중 한 줄 — 부르는 쪽이 대화 머리줄(이름 아래)에 놓는다. open 은 [화면 보기](이 카드를 대화 안에서 펼친다). null 이면 지운다 */
export type AgentRunLine = { text: string; open(): void } | null;
/** (채팅 안) 답이 받아진 승인 카드 — 부르는 쪽이 대화 기록에 남긴다. thumb 은 이 기기 메모리에서만 쓴다(저장하지 않는다) · 빈 그림 판정을 거친 것만(lib/agent/remote/still.ts shownStill) */
export type AgentApproved = Omit<ApprovalView, "thumb"> & { thumb?: ShownStill; chosen: ApprovalChoice; /** 손님 말풍선을 따로 줄 때(승인한 뒤 엔진이 누르기 전에 [멈추기] — approval.ts approvalCancelSaid). 없으면 approvalSaid */ said?: string };
/** (채팅 안) 대화 기록에 남길 카드 — 답한 선택지 카드 · 끝난 서버 브라우저 카드. thumb 은 이 기기 메모리에서만 쓴다(저장하지 않는다) */
export type AgentKept = { kind: "choice"; title: string; question: string; options: ChoiceOption[]; chosen: string } | /** 끝난 서버 브라우저 카드 — 넘기는 순간 일이 끝났으면 ended(lib/talk/browser-card.ts) */ KeptBrowser
  /** 금고형 로그인 카드 — 저장함(saved) · 새 카드에 대체됨(superseded). 값은 없다 */
  | { kind: "vault_login"; title: string; site: string; state: "saved" | "sent" | "superseded" }
  | { /** 답한 뒤 남길 말(answerMessage — 넓힌 카드, 대화에 한 번만) */ kind: "said"; text: string };
export function AgentRunCard({ connect, title, recipe, defaultOpen = false, layout = "popup", onStatus, onGone, onDismiss, onClosed, onLine, emoji, questionClassName, onApproved, onKept, onHold, onSay }: { connect: LiveConnect; title: string; recipe?: Pick<AgentRecipe, "site" | "guide"> | null; defaultOpen?: boolean; layout?: AgentRunLayout; onStatus?: (status: RunState["status"], state: RunState) => void; onGone?: () => void; /** 끝난 작업의 팝업을 손님이 닫았다 — 부르는 쪽이 카드를 치울 수 있다 */ onDismiss?: () => void; /** 손님이 팝업을 닫은 뒤(닫기 · 뒤로 가기 · 넘겨받기가 끝나 닫힘 — 팝업이 만든 기록 한 칸을 되돌린 다음) — 대화 카드에서 연 화면이 그 대화로 돌아갈 때 쓴다 */ onClosed?: () => void; /** (채팅 안) 진행 중 한 줄을 위로 넘긴다 — 주면 진행 중에는 대화 안에 아무것도 그리지 않는다(사람이 필요할 때만 펼친 카드 · 승인 카드) */ onLine?: (line: AgentRunLine) => void; /** (채팅 안) 승인 카드 제목 앞의 이모지(AI 가 고른 것) */ emoji?: string; /** (채팅 안) 승인 카드 다음 말풍선(질문)의 모양 — 대화의 AI 답과 같은 클래스 */ questionClassName?: string; /** (채팅 안) 답이 받아진 승인 카드 */ onApproved?: (card: AgentApproved) => void; /** (채팅 안) 대화 기록에 남길 카드(답한 선택지 · 끝난 브라우저 카드 · 금고형 로그인 알약) */ onKept?: (card: AgentKept) => void; /** (채팅 안) 승인 · 선택을 누른 때(true) · 답이 실패한 때(false) — 부르는 쪽은 그 카드가 기록에 들어갈 때까지(onApproved · onKept) 이 일의 결과 차례를 맡아 둔다(실시간 순서 = 다시 읽은 순서, lib/talk/kept-place.ts) */ onHold?: (on: boolean) => void; /** (채팅 안) 카드가 손님 대신 대화에 보낼 말 — 금고형 로그인 카드의 '기억나지 않나요' 메뉴 */ onSay?: (text: string) => void }) {
  const inline = layout === "inline";
  const [state, setState] = useState<RunState | null>(null);
  const [lost, setLost] = useState<"" | "lost" | "gone">("");
  const [open, setOpen] = useState(defaultOpen);
  const [frame, setFrame] = useState({ width: 412, height: 640 });
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [busy, setBusy] = useState(false);
  /* 채팅 안 펼침 전용 — 폭 맞춤 ↔ 1배, 창 안에서 그림을 옮긴 거리, 진행 중에 손님이 펼쳐 봤는지, 화면 전체로 키웠는지 */
  const [zoom, setZoom] = useState<ScreenZoom>("fit");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [peek, setPeek] = useState(false);
  const [big, setBig] = useState(false);
  /* 승인 카드의 썸네일 — 그 순간의 서버 화면(이미 받는 화면 그림을 작게). 카드를 대화 기록으로 넘긴 요청 번호 */
  const [thumb, setThumb] = useState("");
  const [handed, setHanded] = useState("");
  /* (채팅 안) 서버 브라우저 카드의 [열기]를 눌렀다 — 전체 화면을 띄운다(돌아오면 다시 카드). 지금 떠 있는 넘겨받기(끝나면 대화 기록으로 넘긴다) */
  const [opened, setOpened] = useState(false);
  /* 금고 카드에서 '다른 방법으로 로그인(네이버 · 카카오 등)'을 고른 요청 번호 — 그 요청은 화면 넘겨받기로 본다(lib/agent/vault-login/other-way.ts) */
  const [otherWay, setOtherWay] = useState("");
  const otherWayRef = useRef("");
  const trackRef = useRef<((next: RunState) => void) | null>(null);
  const liveBrowser = useRef<{ title: string; emoji?: string; line: string } | null>(null);
  const wantThumb = useRef(false);
  /*
   * 썸네일 사본 — 승인 · 브라우저 카드가 떠 있는 동안 받은 그림을 data 주소로 옮겨 둔다(한 번에 하나 · 1초에 한 번 · 마지막 그림은 꼭).
   * blob 주소는 그림 두 장 뒤 · 통로가 닫히면 지워져서, 일이 끝나는 순간에 읽으면 늦는다(2026-12-04 flow-shots — 만료 카드 썸네일이 비었다)
   */
  const still = useRef({ src: "", dirty: false, busy: false, timer: 0 });
  const copyStill = useCallback(() => {
    const copy = still.current;
    copy.dirty = true;
    if (copy.busy || copy.timer) return;
    const run = () => {
      copy.timer = 0;
      if (!copy.dirty || !lastFrame.current) return;
      copy.dirty = false; copy.busy = true;
      void stillFrame(lastFrame.current).then((data) => { copy.busy = false; if (data) copy.src = data; if (copy.dirty) copy.timer = window.setTimeout(run, 1000); });
    };
    run();
  }, []);
  useEffect(() => () => { if (still.current.timer) window.clearTimeout(still.current.timer); }, []);
  const panNow = useRef({ x: 0, y: 0 });
  const section = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement | null>(null);
  const image = useRef<HTMLImageElement | null>(null);
  const lastFrame = useRef("");
  const fields = useRef<LiveField[]>([]);
  const proxy = useRef<HTMLInputElement | null>(null);
  const composing = useRef(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const link = useRef<LiveLink | null>(null);
  const pushed = useRef(false);
  const notify = useRef({ onStatus, onGone, onDismiss, onClosed, onLine, onApproved, onKept, onHold, onSay });
  const endedNow = useRef(false);
  /* 지금 일 상태 · 실행 길 — 넘겨받은 카드를 기록에 넘길 때 함께 적는다(끝난 일이면 끝 상태 한 줄로 남는다) */
  const runNow = useRef<{ status: RunState["status"] | null; where: RunState["where"] | null }>({ status: null, where: null });
  useEffect(() => { notify.current = { onStatus, onGone, onDismiss, onClosed, onLine, onApproved, onKept, onHold, onSay }; });
  /* 넘겨받기 상태 기계 — 화면을 직접 만지는 대기 요청 하나에 하나. notice: 닫히기 전 안내 한 줄 · retrying: [다 했어요]를 다시 보내는 중 */
  const handover = useRef<RequestHandover | null>(null);
  const [notice, setNotice] = useState("");
  const [retrying, setRetrying] = useState(false);
  const holding = useRef(false);
  const shut = useRef<() => void>(() => {});
  /* 작업 서버가 받는 입력(hello) — 없으면 예전 작업 서버. 마우스 옮김은 초당 60번까지 합쳐 보낸다 */
  const caps = useRef<LiveCaps | null>(null);
  const mover = useRef<ReturnType<typeof moveCoalescer> | null>(null);
  /* 전체 화면 — 화면을 한 장이라도 받았는지 · 휴대폰 키보드가 열렸는지 · [다 했어요]를 보내는 중인지 · 멈춘 까닭 */
  const [seen, setSeen] = useState(false);
  const seenNow = useRef(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [doneSending, setDoneSending] = useState(false);
  /* 전체 화면 [다 했어요] 옆 '다음부터 자동으로 로그인' — 펼친 카드의 체크와 같은 선택(scripts/same-done-choices.test.ts). 요청이 바뀌면 다시 꺼짐 */
  const [screenSave, setScreenSave] = useState(false);
  const [screenWhy, setScreenWhy] = useState("");
  /* 기기 안 브라우저 — 앱 부품과 잇는 다리(앱 안에서만) · 손님이 ← 로 숨겼는지 */
  const deviceBridge = useRef<DeviceBridge | null>(null);
  // 휴대폰 안 브라우저 화면은 처음부터 숨긴다 — 대화에는 상태 한 줄만. 손님 손이 필요할 때(로그인 · 본인확인 · 화면 승인 — 화면을 만지는 요청)나 [화면 보기]를 누를 때만 올린다
  const [deviceOpen, setDeviceOpen] = useState(false);
  /*
   * 화면 그림 칸이 지금 손님 눈에 보이는가 — 그림 칸이 있고 · 화면 안에 들어와 있고 · 앱이 앞에 있을 때만 켬. 꺼지면 작업 서버가 그림을 0장 보낸다(lib/agent/remote/frame-wire.ts)
   * 같은 순간의 바뀜(펼친 카드 ↔ 전체 화면: 그림 칸이 빠졌다 곧바로 생김)은 한 번으로 합쳐 알린다
   */
  const lookRef = useRef({ node: null as HTMLImageElement | null, inView: false, front: true, observer: null as IntersectionObserver | null, queued: false, card: false });
  /*
   * 실시간 영상(WebRTC) — 작업 서버가 hello 에 rtc 를 실었고 · 사람 차례이고 · 앱이 앞일 때만, 그림 칸 위에 겹친 <video> 가 붙어 있으면 시작한다(lib/agent/remote/rtc.ts).
   * 5초 안에 영상이 서지 않으면 그림(JPEG) 그대로. 영상이 서면 그림 칸 위에 보이고 작업 서버는 이 기기에 JPEG 를 그만 보낸다
   */
  const rtcRef = useRef<RtcClient | null>(null);
  const videoNode = useRef<HTMLVideoElement | null>(null);
  const waitingNow = useRef(false);
  const [videoOn, setVideoOn] = useState(false);
  const syncRtc = useCallback(() => {
    const look = lookRef.current, rtc = rtcRef.current;
    if (!rtc) return;
    // 앱이 뒤로 가면 영상 검사를 쉰다(돌아오면 다시 붙인다)
    rtc.attach(look.front ? (videoNode.current as VideoLike | null) : null);
    // 영상 칸이 없으면(승인 · 서버 브라우저 카드의 썸네일만 보일 때) 영상을 멈춘다 — 작업 서버가 JPEG 를 다시 보내 썸네일이 산다
    if (!videoNode.current) { rtc.end(); return; }
    if (!caps.current?.rtc || !waitingNow.current || !look.front) return;
    rtc.start();
  }, []);
  const tellView = useCallback(() => {
    if (lookRef.current.queued) return;
    lookRef.current.queued = true;
    queueMicrotask(() => {
      const look = lookRef.current;
      look.queued = false;
      // 승인 · 서버 브라우저 카드가 화면에 있으면 그 썸네일이 서버 화면이다(명세 09 §5-1 · 10 §4-3) — 그림 칸이 없어도 받는다
      const on = ((Boolean(look.node) && look.inView) || look.card) && look.front;
      link.current?.view?.(on);
      syncRtc();
    });
  }, [syncRtc]);
  useEffect(() => {
    const onShow = () => { lookRef.current.front = document.visibilityState === "visible"; tellView(); };
    onShow();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [tellView]);

  useEffect(() => {
    let noticeTimer: Cancel | null = null;
    const finish = () => { noticeTimer?.(); noticeTimer = null; holding.current = false; setNotice(""); setRetrying(false); shut.current(); };
    /* 안내 한 줄을 보이고 1.4초 뒤 닫는다(넘겨받는 요청이 없을 때 서버 브라우저가 닫힌 경우) */
    const noticeThenClose = (text: string) => { holding.current = true; setNotice(text); noticeTimer?.(); noticeTimer = realClock.after(finish, HANDOVER_TIMING.closeAfterMs); };
    /* 상태가 올 때마다 — 대기 중인 화면 요청이 새로 생기면 상태 기계를 열고, 지켜보던 요청이 대기에서 바뀌었으면 알린다 */
    const track = (next: RunState) => {
      // 넓힌 카드의 answerMessage — 대화에 한 번만(이 탭 메모리에 붙였다고 적는다 · lib/agent/run/request-card.ts)
      if (next.id && next.requests?.some((item) => item.rich && item.answerMessage)) for (const text of freshAnswerMessages(next.id, next.requests.filter((item) => item.rich))) notify.current.onKept?.({ kind: "said", text });
      const asked = next.request?.status === "pending" ? next.request : null;
      // 금고 카드에서 '다른 방법으로 로그인'을 고른 요청 — 같은 번호를 화면 차례로 본다(아래 chooseOtherWay)
      const pending = asked && asked.id && otherWayRef.current === asked.id ? asScreenLogin(asked) : asked;
      const current = handover.current;
      if (current && pending?.screen && pending.id && pending.id !== current.requestId) { current.dispose(); handover.current = null; }
      else if (current) current.update({ pendingId: pending?.id ?? null, status: next.requests?.find((item) => item.id === current.requestId)?.status ?? null });
      if (pending?.screen && pending.id && !handover.current) {
        const machine = new RequestHandover(pending.id, {
          clock: realClock,
          onView: (view) => { setRetrying(view.phase === "retrying"); if (view.phase === "closing") { holding.current = true; setNotice(view.notice); setPeek(true); } },
          onClose: () => { if (handover.current === machine) handover.current = null; finish(); },
        });
        handover.current = machine;
        machine.open(pending.id);
      }
    };
    trackRef.current = track;
    const rtc = createRtcClient({ send: (message) => link.current?.rtc?.(message), onState: (next) => setVideoOn(next === "playing") });
    rtcRef.current = rtc;
    // 기기 안 브라우저 작업이면 작업 서버가 걸음을 보낸다 — 앱 부품이 있을 때만 다리를 놓는다(웹 · 예전 앱은 없음)
    const plugin = deviceBrowserPlugin();
    // 마지막으로 찍은 기기 화면 — 기기 일에는 실시간 화면이 없어서, 손님 확인을 기다리는 카드의 미리보기 · 기록에 남길 카드가 이 그림을 쓴다(없으면 미리보기 자리가 없다)
    const bridge = plugin ? createDeviceBridge(plugin, (message) => link.current?.device?.(message), { onShot: (src) => { lastFrame.current = src; if (wantThumb.current) { setThumb(lastFrame.current); copyStill(); } } }) : null;
    deviceBridge.current = bridge;
    const live = connect({
      onState: (next) => { endedNow.current = next.status === "done" || next.status === "failed" || next.status === "stopped"; runNow.current = { status: next.status, where: next.where ?? null }; setLost(""); setState(next); setBusy(false); track(next); notify.current.onStatus?.(next.status, next); },
      onFrame: (next) => {
        lastFrame.current = next.src;
        if (image.current) image.current.src = lastFrame.current;
        if (!seenNow.current) { seenNow.current = true; setSeen(true); }
        if (wantThumb.current) { setThumb(lastFrame.current); copyStill(); }
        setFrame((current) => (current.width === next.width && current.height === next.height ? current : { width: next.width, height: next.height }));
      },
      onFields: (next) => { fields.current = next; },
      onHello: (hello) => { caps.current = { inputs: Array.isArray(hello.inputs) ? hello.inputs.filter((item): item is string => typeof item === "string") : [], rtc: hello.rtc === true }; rtc.reset(); syncRtc(); },
      // 영상 신호 — 작업 서버의 제안(offer)에 답하고, 닫혔으면(꺼짐 · 상한 · 세션이 죽음) 그림(JPEG) 그대로
      onRtc: (data) => { const message = (data ?? {}) as { op?: unknown; sdp?: unknown; turn?: unknown }; if (message.op === "offer" && typeof message.sdp === "string") void rtc.offer(message.sdp); else if (message.op === "closed") rtc.closed(message.turn === true); },
      onLost: () => { setLost("lost"); setBusy(false); },
      onGone: () => { setLost("gone"); setBusy(false); notify.current.onGone?.(); },
      // 서버 브라우저가 닫혔다(4410 browser_gone) — 안내 뒤 1.4초에 닫고 다시 붙지 않는다(연결은 live.ts 가 끊는다)
      onBrowserGone: () => { setBusy(false); if (handover.current) handover.current.browserGone(); else noticeThenClose(HANDOVER_TEXT.browserGone); },
      // 감시 고리가 '못 보낸 답이 있으면 지금' — [다 했어요]를 다시 보내는 중이면 기다리지 않고 보낸다
      onFlush: () => handover.current?.flush(),
      onDevice: (data) => bridge?.handle(data),
    });
    link.current = live;
    tellView(); // 새 연결에 지금 보이는지부터
    mover.current = moveCoalescer((input) => live.input(input), realClock);
    return () => { bridge?.dispose(); deviceBridge.current = null; link.current = null; mover.current?.stop(); mover.current = null; caps.current = null; rtc.dispose(); rtcRef.current = null; setVideoOn(false); live.close(); handover.current?.dispose(); handover.current = null; noticeTimer?.(); };
  }, [connect, tellView, syncRtc]);

  const gone = lost === "gone";
  const shown = open && !gone && state?.where !== "device";
  /*
   * 팝업 열고 닫기 — showModal 이 초점을 팝업 안에 가두고 뒤 화면을 막는다. 열 때 뒤로 가기 한 칸을 만들어 두어 휴대폰의 뒤로 가기가 팝업만 닫는다.
   * 닫아도 연결(위의 connect)은 그대로라 작업은 계속되고 작은 카드가 상태를 이어서 보여 준다.
   */
  /* 팝업이 닫힌 뒤 알림(onClosed) — 팝업이 만든 기록 한 칸을 되돌렸으면(back) 그 되돌림이 끝난 다음에 부른다(뒤이은 화면 이동이 되돌림에 묻히지 않게). 한 번 닫힘에 한 번 */
  const closedAfterBack = useCallback((back: boolean) => {
    const call = () => notify.current.onClosed?.();
    if (!back) { call(); return; }
    let done = false;
    const once = () => { if (done) return; done = true; window.removeEventListener("popstate", once); window.clearTimeout(timer); call(); };
    window.addEventListener("popstate", once);
    const timer = window.setTimeout(once, 600);
  }, []);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return; // 채팅 안 펼침에는 dialog 가 없다
    if (!shown) { if (node.open) node.close(); return; }
    if (!node.open) node.showModal();
    if (!pushed.current) { window.history.pushState({ ...(window.history.state as object | null), agentRunOpen: true }, ""); pushed.current = true; }
    const onPop = () => { pushed.current = false; setOpen(false); closedAfterBack(false); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [shown, closedAfterBack]);
  const close = useCallback(() => {
    proxy.current?.blur();
    setOpen(false);
    const back = pushed.current;
    if (back) { pushed.current = false; window.history.back(); }
    closedAfterBack(back);
    if (endedNow.current) notify.current.onDismiss?.();
  }, [closedAfterBack]);
  /* 넘겨받기가 끝나 닫힘 — 채팅 안 펼침은 접고, 팝업은 열려 있을 때만 닫는다(손님이 닫은 카드를 치우지는 않는다) */
  useEffect(() => {
    shut.current = () => {
      setBig(false); setPeek(false);
      if (!inline && dialog.current?.open) { proxy.current?.blur(); setOpen(false); const back = pushed.current; if (back) { pushed.current = false; window.history.back(); } closedAfterBack(back); }
    };
  }, [inline, closedAfterBack]);

  /* 서버 화면이 놓일 자리의 크기 — 바뀔 때마다 다시 잰다(안내 줄 수 · 키보드 · 화면 돌리기) */
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const read = () => setRoom((current) => { const next = { width: node.clientWidth, height: node.clientHeight }; return current.width === next.width && current.height === next.height ? current : next; });
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);

  /* 화면 그림 칸이 붙고 떨어질 때 — 마지막 그림을 넣고, 화면 안에 들어와 있는지 지켜본다(처음엔 보이는 것으로, 지켜보기가 고친다) */
  const attach = useCallback((node: HTMLImageElement | null) => {
    image.current = node;
    if (node && lastFrame.current) node.src = lastFrame.current;
    const look = lookRef.current;
    look.observer?.disconnect(); look.observer = null;
    look.node = node; look.inView = Boolean(node);
    if (node && typeof IntersectionObserver !== "undefined") {
      const observer = new IntersectionObserver((entries) => { if (look.observer !== observer) return; look.inView = entries.some((entry) => entry.isIntersecting); tellView(); });
      look.observer = observer;
      observer.observe(node);
    }
    tellView();
  }, [tellView]);
  /* 영상 칸(<video>, 그림 칸 위에 겹침)이 붙고 떨어질 때 — 같은 영상을 새 칸에 붙인다. 펼친 카드 ↔ 전체 화면처럼 같은 순간 빠졌다 생기면 한 번으로(tellView) */
  const attachVideo = useCallback((node: HTMLVideoElement | null) => { videoNode.current = node; tellView(); }, [tellView]);
  /* 영상이 서 있는 동안은 JPEG 가 오지 않는다 — 1초마다 영상의 지금 화면을 떠서 썸네일 · 대화에 남기는 카드(lastFrame)에 쓴다 */
  useEffect(() => {
    if (!videoOn) return;
    const canvas = document.createElement("canvas");
    const timer = window.setInterval(() => {
      const video = videoNode.current;
      const g = video && video.readyState >= 2 && video.videoWidth ? canvas.getContext("2d") : null;
      if (!video || !g) return;
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      g.drawImage(video, 0, 0);
      lastFrame.current = canvas.toDataURL("image/jpeg", 0.8);
      if (wantThumb.current) { setThumb(lastFrame.current); copyStill(); }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [videoOn, copyStill]);
  const sendInput = (input: unknown) => link.current?.input(input);
  /** 마우스 누름 · 옮김 · 뗌 — 옮김은 합쳐서, 누름 · 뗌은 남은 옮김을 먼저 보낸 뒤 */
  const sendPointer = (input: { type: "down" | "move" | "up" | "context"; x: number; y: number }) => { if (mover.current) mover.current.push(input); else sendInput(input); };
  /** 붙여넣기 — 서버 브라우저의 입력 자리에 그대로. 비밀 칸(입력칸이 password)이면 128자까지. 글은 보내고 버린다(이 화면 · 저장소에 남기지 않는다) */
  const paste = (text: string) => { for (const input of pasteInputs(text, { secret: proxy.current?.type === "password", caps: caps.current })) sendInput(input); };
  /** [붙여넣기] — 휴대폰 클립보드를 읽어 보낸다. 읽을 수 없으면(권한 · 브라우저) 입력칸에 초점을 줘 손님이 길게 눌러 붙여넣게 한다 */
  const pasteFromClipboard = async () => {
    const reader = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (!reader?.readText) { proxy.current?.focus({ preventScroll: true }); return; }
    try { paste(await reader.readText()); } catch { proxy.current?.focus({ preventScroll: true }); }
  };

  const waiting = state?.status === "needs_human";
  /* 영상은 사람 차례일 때만 — 차례가 끝나면 작업 서버의 세션을 닫는다 */
  useEffect(() => { waitingNow.current = waiting; if (waiting) syncRtc(); else rtcRef.current?.end(); }, [waiting, syncRtc]);
  /** 누른 자리 — 그림(테두리 안쪽) 안의 0~1 비율. 그림을 줄여 보여 줘도 서버 화면의 같은 자리를 가리킨다 */
  const where = (event: { clientX: number; clientY: number; currentTarget: Element }) => { const box = (image.current ?? event.currentTarget).getBoundingClientRect(); return { x: Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1), y: Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1), box }; };
  /** 마우스(붙인 마우스 · PC)이고 작업 서버가 누름 · 옮김 · 뗌을 받으면 진짜 마우스처럼 보낸다(끌어서 고르기 · 밀어 맞추기). 손가락은 누르기 · 밀기 */
  const mouse = (event: ReactPointerEvent<HTMLDivElement>) => event.pointerType === "mouse" && supports(caps.current, "down");
  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!waiting) return;
    drag.current = { x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (mouse(event) && event.button === 0) { const { x, y } = where(event); sendPointer({ type: "down", x, y }); }
  };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (waiting && mouse(event)) { const { x, y } = where(event); sendPointer({ type: "move", x, y }); return; }
    const start = drag.current;
    if (!waiting || !start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.moved && Math.abs(dx) + Math.abs(dy) < 10) return;
    // 끌면 서버 화면을 민다(위로 끌면 아래로 내려간다 · 옆으로 끌면 옆으로) — 줄여 보여 준 만큼 서버 화면의 거리로 되돌린다
    const { x, y, box } = where(event);
    const scale = frame.width / box.width;
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
    if (inline) {
      // 채팅 안: 먼저 창 안에서 그림을 옮기고, 끝에 닿아 남은 몫만 서버 화면을 민다
      const moved = panBy(panNow.current, { dx, dy }, view);
      panNow.current = moved.pan; setPan(moved.pan);
      if (Math.abs(moved.rest.dx) + Math.abs(moved.rest.dy) >= 1) void sendInput({ type: "scroll", dy: Math.round(moved.rest.dy * scale), dx: Math.round(moved.rest.dx * scale), x, y });
      return;
    }
    void sendInput({ type: "scroll", dy: Math.round(-dy * scale), dx: Math.round(-dx * scale), x, y });
  };
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current; drag.current = null;
    const pointer = waiting && mouse(event) && start ? where(event) : null;
    if (pointer) sendPointer({ type: "up", x: pointer.x, y: pointer.y });
    if (!waiting || !start || (start.moved && !pointer)) return;
    const { x, y } = where(event);
    // 마우스는 누름 · 뗌이 이미 갔다(그것이 누르기다)
    if (pointer) focusField(x, y); else tapAt(x, y);
  };
  /** 입력칸을 눌렀으면 이 손짓 안에서 바로 키보드를 띄운다(휴대폰은 손짓 밖에서 띄울 수 없다) */
  const focusField = (x: number, y: number) => {
    const hit = fields.current.find((field) => x >= field.x && x <= field.x + field.w && y >= field.y && y <= field.y + field.h);
    const input = proxy.current;
    if (!input) return;
    if (hit) { input.type = hit.secret ? "password" : "text"; input.value = SENTINEL; input.style.top = `${Math.min(hit.y * 100, 92)}%`; input.focus({ preventScroll: true }); }
    else input.blur();
  };
  /** 누르기 — 입력칸이면 키보드부터, 그리고 서버 브라우저로 */
  const tapAt = (x: number, y: number) => { focusField(x, y); void sendInput({ type: "tap", x, y }); };
  /** 키보드 숨기기 · 보기(전체 화면 아래 오른쪽) — 보이지 않는 입력칸에 초점을 주거나 뺀다. 서버 브라우저의 입력 자리는 그대로 */
  const toggleKeyboard = () => {
    const input = proxy.current;
    if (!input) return;
    if (document.activeElement === input) { input.blur(); return; }
    input.value = SENTINEL; input.focus({ preventScroll: true });
  };
  /** 휠 — 가리킨 자리에서 굴린다(화면 가운데가 아니다) */
  const onWheelAt = (event: { deltaX: number; deltaY: number; clientX: number; clientY: number; currentTarget: Element }) => { if (!waiting) return; const { x, y } = where(event); void sendInput({ type: "scroll", dy: Math.round(event.deltaY), dx: Math.round(event.deltaX), x, y }); };
  /** 손을 떼지 못하고 끊긴 손짓(취소) — 마우스를 누른 채였으면 뗀다 */
  const onCancelPointer = (event: ReactPointerEvent<HTMLDivElement>) => { const start = drag.current; drag.current = null; if (start && waiting && mouse(event)) { const { x, y } = where(event); sendPointer({ type: "up", x, y }); } };
  /** 붙인 키보드의 키 — 허용 표(방향키 · Delete · Ctrl+A …)만. Esc 는 팝업 닫기로 남긴다. Backspace 는 지움 알아채기로 간다 */
  const onProxyKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") return;
    const key = keyInput({ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey, isComposing: composing.current || event.nativeEvent.isComposing }, caps.current);
    if (!key) return;
    event.preventDefault();
    void sendInput(key);
  };
  /** 입력칸에 붙여넣기 — 이 칸에는 글자를 넣지 않고(비밀 칸이면 화면에 글자 0) 곧바로 서버 브라우저로 */
  const onProxyPaste = (event: ReactClipboardEvent<HTMLInputElement>) => { event.preventDefault(); paste(event.clipboardData.getData("text/plain")); };
  /** 휴대폰 키보드에서 온 글자 — 서버 브라우저로 보내고 이 칸은 곧바로 비운다 */
  const flush = (input: HTMLInputElement) => {
    const value = input.value;
    if (!value.startsWith(SENTINEL) && value.length < SENTINEL.length) void sendInput({ type: "key", key: "Backspace" });
    else { const text = value.replace(SENTINEL, ""); if (text) void sendInput({ type: "text", text }); }
    input.value = SENTINEL;
  };

  /* 채팅 안 펼침: 사람 차례가 되면 대화가 이 카드로 스크롤된다. 차례가 끝나면 펼쳐 본 것 · 크게 본 것을 접는다 */
  useEffect(() => {
    if (!inline) return;
    if (waiting) { const node = section.current; const timer = window.setTimeout(() => node?.scrollIntoView({ behavior: "smooth", block: "end" }), 60); return () => window.clearTimeout(timer); }
    // 넘겨받기 끝 안내(1.4초)를 보이는 동안은 펼친 채로 둔다 — 닫힘은 상태 기계가 정한다
    if (holding.current) return;
    setPeek(false); setBig(false); setOpened(false);
  }, [inline, waiting]);
  const status = state?.status ?? null;
  const active = status === "running" || status === "needs_human";
  const deviceRun = state?.where === "device";
  const lastStep = state ? [...state.steps].reverse().find((step) => step.by !== "system")?.text ?? state.steps.at(-1)?.text ?? "" : "";
  /* 앱 승인 차례 — 서버가 인증 요청까지 보냈고 손님은 앱에서 승인만 한다. 화면을 만질 일이 없다 */
  const approve = waiting && !gone && state?.handoff?.approve ? state.handoff : null;
  /* 승인 요청 카드 — 대기 중인 요청 하나. 요청 장부를 모르는 예전 작업 서버면 handoff 를 같은 틀로 읽는다(그때는 번호가 없어 [다 했어요]만 된다) */
  const asked = waiting && !gone ? (state?.request?.status === "pending" ? state.request : requestFromHandoff(state?.handoff)) : null;
  /* 금고 카드에서 '다른 방법으로 로그인'을 고른 요청은 같은 번호 그대로 화면 넘겨받기 — 손님이 화면에서 로그인하고 [다 했어요](AI 를 부르지 않는다) */
  const request = asked && asked.id && asked.id === otherWay ? asScreenLogin(asked) : asked;
  /* 화면을 만질 일이 없는 요청(앱 승인 · 버튼 승인 · 선택) — 카드를 펼치지 않는다 */
  const quiet = Boolean(request && !request.screen);
  /* (채팅 안) 승인 카드 차례 — 썸네일은 그 순간의 서버 화면 */
  const approval = inline && request?.kind === "approve" && request.id ? request : null;
  /* (채팅 안) 선택지 카드 차례 · 서버 브라우저 카드 차례(로그인 · 화면 넘겨받기 — 인증번호 · 앱 승인은 빼고) */
  const choice = inline && request?.kind === "choice" && request.id ? request : null;
  const browser = inline && Boolean(onLine) && request && request.screen && !approve && (request.kind === "login" || request.kind === "browser") ? request : null;
  /* (채팅 안) 금고형 로그인 카드 차례(명세 10 §12-10) — 손님이 넣은 값은 카드 → 금고로 가고, 저장되면 [다 했어요]를 보낸다 */
  const vaultLogin = inline && request?.kind === "login" && request.vault && request.id ? request : null;
  /* 답하지 않은 금고형 로그인 카드가 새 카드에 대체되면(명세 10 §12-13) 옛 카드를 흐린 알약으로 대화 기록에 남긴다 */
  const liveVault = useRef<{ id: string; site: string } | null>(null);
  /*
   * 승인한 뒤 엔진이 그 단추를 누르기 전 — 카드를 곧바로 대화 기록으로 넘기지 않고 여기 둔다(답한 모양 그대로). 그동안 카드 아래 [멈추기]가 살아 있다:
   * 누르면 일을 멈춘다(엔진은 누르기 직전에 멈춤을 보고 누르지 않는다 — runner.ts pressApproved). 작업 기록에 새 줄이 적히면(눌렀다 · 못 눌렀다) 그때 대화 기록으로 넘긴다.
   * 이미 눌렀으면 '이미 눌러서 되돌릴 수 없어요' 한 줄. 되돌리기 어려운 단추 카드(declineCloses)만 — 단계 카드 · 전화는 예전 그대로.
   * from: 승인을 누른 순간의 작업 기록 줄 수(그 뒤의 줄만 본다 — 서버 답보다 엔진의 누름이 먼저 와도 놓치지 않는다)
   */
  const [pressing, setPressing] = useState<{ id: string; view: ApprovalView; from: number; cancel: boolean } | null>(null);
  const answeredAt = useRef(0);
  const keepApproved = (view: ApprovalView, choice: ApprovalChoice, said?: string) => { const { thumb: live, ...rest } = view; const copy = still.current.src; void stillFrame(live ?? "").then((exact) => shownStill([exact, copy])).then((thumb) => notify.current.onApproved?.({ ...rest, ...(thumb ? { thumb } : {}), chosen: choice, ...(said ? { said } : {}) })); };
  useEffect(() => {
    if (!pressing || !state) return;
    const fresh = state.steps.slice(pressing.from);
    const pressed = fresh.some((step) => step.by === "agent" && pressedLabel(step.text) !== null);
    const ended = state.status === "done" || state.status === "failed" || state.status === "stopped";
    let next: { choice: ApprovalChoice; said?: string; late?: boolean } | null = null;
    if (pressed) next = { choice: "approve", late: pressing.cancel };
    else if (pressing.cancel) { if (ended) next = { choice: "decline", said: approvalCancelSaid(pressing.view.verb, pressing.view.title) }; }
    else if (fresh.length > 0 || ended || (request?.id && request.id !== pressing.id)) next = { choice: "approve" };
    if (!next) return;
    keepApproved(pressing.view, next.choice, next.said);
    if (next.late) notify.current.onKept?.({ kind: "said", text: APPROVAL_TOO_LATE });
    setPressing(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keepApproved 는 ref 만 읽는다
  }, [state, pressing, request?.id]);
  /* 금고 카드에 방금 넣은 아이디(메모리만) — 틀려서 같은 카드가 다시 뜨면 채워 둔다. 비밀번호는 두지 않는다 */
  const typedUser = useRef<{ site: string; username: string } | null>(null);
  useEffect(() => {
    const before = liveVault.current;
    if (before && before.id !== vaultLogin?.id && handed !== before.id && vaultLogin) notify.current.onKept?.({ kind: "vault_login", title: vaultCardTitle(before.site), site: before.site, state: "superseded" });
    liveVault.current = vaultLogin ? { id: vaultLogin.id, site: vaultLogin.vault! } : null;
  }, [vaultLogin, handed]);
  useEffect(() => { wantThumb.current = Boolean(approval || browser); if ((approval || browser) && lastFrame.current) { setThumb(lastFrame.current); copyStill(); } }, [approval, browser, copyStill]);
  /* 넘겨받기가 끝나면(손님이 마침 · 일이 끝남 · 작업을 못 찾음) 그 카드를 '만료' 모양으로 대화 기록에 넘긴다. 일이 끝나 이 카드가 바로 사라질 때도(아래 정리) 한 번 */
  const keepBrowser = useCallback(() => {
    const ended = liveBrowser.current;
    if (!ended) return;
    liveBrowser.current = null;
    // 썸네일은 그 순간 그림을 data 주소로 옮겨 남긴다(blob 주소는 곧 지워진다 — lib/agent/remote/still.ts). 일이 끝나 통로가 먼저 닫혔으면(주소가 이미 지워짐) 떠 있는 동안 떠 둔 사본. 빈 그림(한 색)은 남기지 않는다 — 그 순간이 비었으면 사본, 그것도 비었으면 그림 없이(shownStill)
    const copy = still.current.src;
    void stillFrame(lastFrame.current).then((exact) => shownStill([exact, copy])).then((thumb) => notify.current.onKept?.(keptBrowserCard(ended, runNow.current, thumb)));
  }, []);
  useEffect(() => {
    if (browser) { liveBrowser.current = { title, ...(emoji ? { emoji } : {}), line: browser.message }; return; }
    keepBrowser();
  }, [browser, title, emoji, keepBrowser]);
  useEffect(() => () => { if (endedNow.current) keepBrowser(); }, [keepBrowser]);
  /* 승인 카드 · 열기 전 브라우저 카드가 화면 안에 있는 동안은 '보이는 중'으로 알린다 — 안 보이면 작업 서버가 그림을 0장 보내 썸네일이 비었다(2026-12-04 flow-shots 가 잡음) */
  const cardLook = approval ? `a:${approval.id}` : browser && !opened ? `b:${browser.id || browser.since}` : "";
  useEffect(() => {
    const look = lookRef.current, node = section.current;
    if (!cardLook || !node) { look.card = false; tellView(); return; }
    look.card = true; tellView();
    if (typeof IntersectionObserver === "undefined") return () => { look.card = false; tellView(); };
    const observer = new IntersectionObserver((entries) => { look.card = entries.some((entry) => entry.isIntersecting); tellView(); });
    observer.observe(node);
    return () => { observer.disconnect(); look.card = false; tellView(); };
  }, [cardLook, tellView]);
  /* 금고 카드의 '다른 방법으로 로그인' — 같은 요청을 화면 차례로 보고 실시간 화면을 바로 연다. AI 도 작업 서버도 부르지 않는다(답은 손님의 [다 했어요]) */
  const chooseOtherWay = (id: string) => {
    otherWayRef.current = id; setOtherWay(id);
    if (state) trackRef.current?.(state);
    setOpened(true); setBig(true);
  };
  const answerRequest = async (reply: RequestAnswer, save = false): Promise<AnswerResult> => {
    proxy.current?.blur();
    if (!request?.id) { link.current?.resume(save); return { ok: true }; }
    // 화면을 직접 만지는 요청의 [다 했어요] — 넘겨받기 상태 기계가 보낸다(통신 실패면 5초마다 다시 · 4xx 면 멈춤 · 성공하면 곧바로 닫힘)
    const machine = handover.current, live = link.current;
    if (request.screen && reply.action === "done" && machine?.requestId === request.id && live?.answerOnce) {
      const id = request.id;
      return machine.done(() => live.answerOnce!(id, reply, save));
    }
    return (await link.current?.answer(request.id, reply, save)) ?? { ok: false, why: "연결이 끊겼어요. 잠시 뒤 다시 눌러 주세요." };
  };
  /*
   * 승인 · 선택 카드의 답 — 누른 그 순간부터 이 카드가 대화 기록에 들어갈 때까지(onApproved · onKept) 부르는 쪽이 이 일의 결과 차례를 맡아 둔다(onHold).
   * 서버가 일을 끝내는 소식이 답의 응답 · 썸네일 옮기기보다 먼저 와도 카드 · 손님 말풍선이 결과 말보다 위에 남는다. 답이 실패하면(카드가 그대로 남는다) 놓는다
   */
  const heldAnswer = async (reply: RequestAnswer): Promise<AnswerResult> => {
    notify.current.onHold?.(true);
    const result = await answerRequest(reply).catch((): AnswerResult => ({ ok: false, why: "연결이 끊겼어요. 잠시 뒤 다시 눌러 주세요." }));
    if (!result.ok) notify.current.onHold?.(false);
    return result;
  };
  const requestCard = (showMessage: boolean) => request && <AgentRequestCard key={request.id || request.since} request={request} runId={state?.id} onAnswer={answerRequest} doneLabel={approve ? IDENTITY_APPROVED_LABEL : HANDOFF_DONE} showMessage={showMessage} />;
  const approveLine = approve ? (approve.retry ? `아직 승인 전이에요. ${approve.message}` : approve.message) : "";
  const guide = approve ? { title: approveLine, steps: [`${approve.approve!.app}에 온 인증 요청을 승인해요`, `여기로 돌아와 [${IDENTITY_APPROVED_LABEL}]를 눌러요`] } : request?.kind === "otp" ? OTP_GUIDE : waiting && state?.handoff ? handoffGuide(recipe, state.handoff.reason) : null;
  const badge = <span className={styles.badge} data-status={lost ? "lost" : status ?? "lost"}>{lost ? WORK_CARD_TEXT.lostBadge : retrying ? HANDOVER_TEXT.retrying : approve ? WORK_CARD_TEXT.approveBadge : quiet ? WORK_CARD_TEXT.answerBadge : status ? runStatusBadge(status) : WORK_CARD_TEXT.loadingBadge}</span>;
  const loadingLine = lost ? WORK_CARD_TEXT.lostLine : WORK_CARD_TEXT.loadingLine;
  const endLine = state ? (status === "done" ? state.result?.summary ?? "" : state.ended ?? "") : "";
  const cardLine = gone ? WORK_CARD_TEXT.goneLine : !state ? loadingLine : status === "running" ? RUNNING_LINE : approve ? approveLine : quiet && request ? request.message : waiting ? WORK_CARD_TEXT.waitingLine : endLine;
  /* 접힌 카드의 한 줄 — 진행 중에는 지금 하는 일(activity) 한 줄이 바뀐다. 예전 작업 서버(activity 없음)면 마지막 걸음 */
  const foldedLine = status === "running" ? (state?.activity?.label || lastStep || cardLine) : cardLine;
  const size = fitScreen(frame, room, waiting ? Infinity : SMALL_SCREEN);
  /* 채팅 안 펼침: 높이가 정해진 창으로 들여다본다 — 그림은 폭 맞춤(또는 1배), 넘치는 만큼은 밀어 본다 */
  const view = zoomView(frame, room, zoom);
  const expanded = inline && active && !gone && ((waiting && !quiet && (!browser || opened)) || peek) && !deviceRun;
  /*
   * 기기 안 브라우저 화면 — AI 차례 · 화면을 만지는 손님 차례에만 보인다(승인 · 선택 카드 차례에는 숨는다).
   * 저절로 띄우지 않는다(규칙 시험 scripts/device-no-app-jump.test.ts): 손님 차례(로그인 · 본인확인)가 오면 대화 흐름 안에 브라우저 카드가 먼저 붙고(아래 browser 카드),
   * 손님이 [열기] · [화면 보기] · 상태 한 줄을 눌렀을 때만 연다 — 참고 앱 실측(대화 안 브라우저 카드 → [브라우저 열기] → 전체 화면)과 같은 순서.
   */
  const deviceTurn = deviceRun && request?.screen ? request.id || String(request.since ?? "") : "";
  // 브라우저 카드 [열기](opened)도 기기 작업이면 기기 화면을 연다 — 넘겨받기 전체 화면은 서버 작업에만(expanded 가 !deviceRun)
  useEffect(() => { if (deviceRun && opened) setDeviceOpen(true); }, [deviceRun, opened]);
  const deviceShown = deviceRun && !gone && deviceOpen && (status === "running" || Boolean(deviceTurn));
  useEffect(() => {
    const next = clampPan(panNow.current, { maxX: view.maxX, maxY: view.maxY });
    if (next.x !== panNow.current.x || next.y !== panNow.current.y) { panNow.current = next; setPan(next); }
  }, [view.maxX, view.maxY]);
  /*
   * 진행 중 한 줄을 위로(onLine) — 참고 앱처럼 진행 중에는 대화 안에 카드가 없고 머리줄 이름 아래 상태 한 줄만 바뀐다(명세 01 §2-3 · 02 §5).
   * 사람이 필요하면(승인 요청) · [화면 보기]를 누르면 · 끝나면 이 한 줄을 지우고 카드가 대화 안에 나온다
   */
  const deviceRunNow = useRef(false);
  useEffect(() => { deviceRunNow.current = deviceRun; }, [deviceRun]);
  const lifted = inline && Boolean(onLine) && !expanded && !gone && (!state || status === "running");
  // 위로 올리는 한 줄 = 실측 다섯 가지 글만(lib/agent/status-words.ts) — 시작 전 · 상태 글이 없는 동안은 '생각 중…'(마지막 걸음 글 · 연결 안내 글은 카드 안에만)
  const liftedText = !state ? STATUS_WORDS.thinking : state.activity?.label ?? STATUS_WORDS.thinking;
  useEffect(() => {
    const send = notify.current.onLine;
    if (!send) return;
    send(lifted ? { text: liftedText, open: () => { if (deviceRunNow.current) { setDeviceOpen(true); return; } setPeek(true); window.setTimeout(() => section.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 60); } } : null);
  }, [lifted, liftedText]);
  useEffect(() => () => notify.current.onLine?.(null), []);
  const resultBlock = state && status === "done" ? <>
    {state.result?.value && <dl className={styles.result}><dt>{state.result.label ?? "결과"}</dt><dd>{state.result.value}</dd></dl>}
    <details className={styles.steps}><summary>한 일 {state.steps.length}가지</summary><ol>{state.steps.map((step) => <li key={step.n}>{step.text}</li>)}</ol></details>
  </> : null;

  /* 보이지 않는 입력칸(휴대폰 키보드) — 채팅 안 펼침과 전체 화면이 같은 것을 쓴다(한 번에 하나만 그린다) */
  const proxyInput = waiting && <input ref={proxy} className={styles.proxy} aria-label="화면에 입력" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" defaultValue={SENTINEL}
    onFocus={() => setKeyboardOpen(true)} onBlur={() => setKeyboardOpen(false)}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={(event) => { composing.current = false; flush(event.currentTarget); }}
    onInput={(event) => { if (!composing.current) flush(event.currentTarget); }}
    onKeyDown={onProxyKey} onPaste={onProxyPaste} />;
  /* 전체 화면의 [다 했어요] — 펼친 카드와 같은 길(넘겨받기 상태 기계) · 같은 선택지: 로그인 요청이 저장을 물으면(offerSave) 화면의 체크 값을 함께 보낸다 */
  const screenOffersSave = request?.kind === "login" && request.offerSave === true;
  useEffect(() => { setScreenSave(false); }, [request?.id]);
  const doneFromScreen = async () => {
    if (!request || doneSending) return;
    setDoneSending(true); setScreenWhy("");
    const result = await answerRequest({ action: "done" }, screenOffersSave && screenSave).catch((): AnswerResult => ({ ok: false, why: "연결이 고르지 않아 답을 전하지 못했어요. 다시 눌러 주세요." }));
    setDoneSending(false);
    if (!result.ok) setScreenWhy(result.why);
  };
  const deviceScreen = deviceShown ? <AgentDeviceScreen bridge={deviceBridge.current} canAct={Boolean(waiting && request?.screen)} line={request?.message ?? ""} notice={notice || screenWhy}
    doneLabel={HANDOFF_DONE} doneBusy={doneSending} onDone={() => void doneFromScreen()} onBack={() => { setDeviceOpen(false); setOpened(false); setBig(false); }} /> : null;
  const fullScreen = expanded && big && <AgentHandoverScreen frame={frame} attachImage={attach} attachVideo={attachVideo} videoOn={videoOn} connecting={!seen || lost !== ""} notice={notice || screenWhy} retrying={retrying}
    canAct={waiting && !quiet && !gone} doneLabel={HANDOFF_DONE} doneBusy={doneSending} onDone={() => void doneFromScreen()} save={screenOffersSave ? { checked: screenSave, onChange: setScreenSave } : null} onBack={() => { proxy.current?.blur(); setBig(false); if (browser) setOpened(false); }}
    caps={() => caps.current} sendPointer={sendPointer} sendScroll={(input) => void sendInput(input)} tapAt={tapAt} focusAt={focusField} paste={() => void pasteFromClipboard()}
    keyboardOpen={keyboardOpen} toggleKeyboard={toggleKeyboard} onRecenter={() => link.current?.check?.()} proxy={proxyInput} />;

  /* 서버 화면 — 팝업과 채팅 안 펼침이 같은 손짓 처리(누르기 · 밀기 · 휴대폰 키보드)를 쓴다. 채팅 안에서는 창(screen) 안에서 그림(img)을 옮겨 본다 */
  const liveScreen = (frameStyle: { width: number; height: number }, imageStyle?: { width: number; height: number; transform: string }) => <div className={styles.screen} style={frameStyle} data-live={waiting ? "" : undefined} data-small={waiting ? undefined : ""} data-zoom={inline ? zoom : undefined}
    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancelPointer}
    /* 누른 뒤 따라오는 마우스 이벤트가 키보드 초점을 빼앗지 않게 */
    onMouseDown={(event) => { if (waiting) event.preventDefault(); }}
    onWheel={onWheelAt}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img ref={attach} alt={waiting ? "서버 브라우저 화면" : ""} draggable={false} style={imageStyle} />
    <video ref={attachVideo} playsInline muted autoPlay aria-hidden="true" data-on={videoOn ? "" : undefined} style={imageStyle} />
    {proxyInput}
  </div>;
  const guideBlock = <div className={styles.guide} data-agent-run-guide={status ?? "loading"}>
    {notice ? <p className={styles.guideTitle} data-agent-run-notice="">{notice}</p>
      : !state ? <p className={styles.guideTitle}>{loadingLine}</p>
      : guide ? <>
          <p className={styles.guideTitle}>{guide.title}</p>
          <ol className={styles.guideSteps}>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        </>
      : status === "running" ? <><p className={styles.guideTitle}>{RUNNING_LINE}. 앱을 닫아도 이어져요</p>{lastStep && <p className={styles.now}>{lastStep}</p>}</>
      : <p className={styles.guideTitle}>{endLine}</p>}
  </div>;
  const peekButton = <button type="button" className={styles.peek} onClick={() => (deviceRun ? setDeviceOpen(true) : setPeek(true))} data-agent-run-open="">화면 보기</button>;
  /* 승인한 단추를 엔진이 누르기 전이면(pressing) 그 멈춤을 '취소'로 적는다 — 손님 말풍선에 무엇을 취소했는지(approvalCancelSaid) */
  const stopButton = status === "running" && <AppButton variant="secondary" className={styles.action} loading={busy} onClick={() => { setBusy(true); setPressing((now) => (now ? { ...now, cancel: true } : now)); link.current?.stop(); }}>멈추기</AppButton>;

  /*
   * 채팅 안 펼침 — dialog(팝업)를 쓰지 않는다. 카드가 대화 흐름 안에서 펼쳐지고 접힌다(입력창 · 대화는 그대로).
   * 펼친 카드: 이름 · 상태 → 안내(번호 붙은 단계) → 서버 화면 창 → 주 단추 하나([다 했어요] · [멈추기]). 접힌 카드: 상태 한 줄(서버 화면은 그리지 않는다) + [화면 보기]. 앱 승인 차례에는 [인증했어요] 하나.
   */
  /*
   * 승인 카드(참고 앱 실측) — 틀(테두리 · 상태 알약 · [화면 보기])없이 카드 한 장 + 다음 말풍선의 질문. 답이 받아지면 대화 기록으로 넘기고 여기서는 그리지 않는다
   */
  // 기기 안 브라우저 화면은 어느 모양 옆에나 함께 그린다(body 로 뜨는 전체 화면)
  const body = (() => {
  /*
   * 승인했고 엔진이 아직 누르기 전 — 답한 카드 그대로(두 단추 모두 못 누름 · scripts/approval-card.test.ts 4) + 아래에 이미 있는 [멈추기] 단추(stopButton) 그대로.
   * 누르면 일을 멈추고, 누르기 전에 멈췄으면 손님 말풍선에 무엇을 취소했는지(approvalCancelSaid), 이미 눌렀으면 되돌릴 수 없다는 한 줄(APPROVAL_TOO_LATE)
   */
  if (pressing) return <section ref={section} className={styles.approval} data-agent-run-card data-layout="inline" data-status={status ?? undefined} data-approval="" data-pressing="">
    <AgentApprovalCard key={`pressing-${pressing.id}`} view={pressing.view} chosen="approve" questionClassName={questionClassName} />
    {stopButton}
  </section>;
  if (approval) {
    const view: ApprovalView = { title, ...(emoji ? { emoji } : {}), ...(cleanApprovalSite(approval.site) ? { site: cleanApprovalSite(approval.site) } : {}), ...(thumb ? { thumb } : {}), pairs: approval.pairs ?? [], /* 오른쪽 단추 글 = 사이트 단추 이름 그대로 또는 표의 동사(approval.ts cleanApprovalVerb 가 거른다 · 예전 작업 서버는 싣지 않는다 — 그때는 '진행') */ verb: cleanApprovalVerb(approval.verb) ?? "진행", question: approval.message };
    return <section ref={section} className={styles.approval} data-agent-run-card data-layout="inline" data-status={status ?? undefined} data-approval="" hidden={handed === approval.id || undefined}>
      {handed !== approval.id && <AgentApprovalCard key={approval.id} view={view} questionClassName={questionClassName}
        onAnswer={(choice) => { answeredAt.current = state?.steps.length ?? 0; return heldAnswer({ action: choice }); }}
        onDone={(choice) => { setHanded(approval.id); if (choice === "approve" && declineCloses(view.verb)) setPressing({ id: approval.id, view, from: answeredAt.current, cancel: false }); else keepApproved(view, choice); }} />}
    </section>;
  }
  if (vaultLogin) return <section ref={section} className={styles.approval} data-agent-run-card data-layout="inline" data-status={status ?? undefined} data-vault-login="" hidden={handed === vaultLogin.id || undefined}>
    {handed !== vaultLogin.id && <AgentVaultLoginCard key={vaultLogin.id} site={vaultLogin.vault!}
      {...(vaultLogin.retry ? { notice: vaultLogin.message, ...(typedUser.current && typedUser.current.site === vaultLogin.vault ? { defaultUsername: typedUser.current.username } : {}) } : {})}
      /* 기기 길(휴대폰 안 브라우저 일)은 값을 휴대폰 안 화면에 바로 넣는다(card-login.ts) — 작업 서버 · 금고로 보내지 않고, 저장 칸도 없다. 넣은 뒤에는 값 없는 [다 했어요]만(onSaved) */
      onSave={(site, username, password, options) => { typedUser.current = { site, username }; return deviceRun ? cardLoginOnDevice(site, username, password).then((result): VaultLoginSaveResult => (result.ok ? { ok: true } : { ok: false, why: cardLoginLine(result.why) })) : saveVaultLoginFromCard(site, username, password, options); }}
      remember={!deviceRun}
      onSay={(text) => notify.current.onSay?.(text)}
      onOtherWay={() => chooseOtherWay(vaultLogin.id)}
      socials={(vaultLogin.options ?? []).filter((option) => socialLoginLabel(option.label))}
      fields={!vaultLogin.socialOnly}
      /* 소셜 단추 — 보기 번호만 같은 답 문으로(엔진이 화면의 그 단추를 누른다 · 전체 화면을 열지 않는다). 전해지면 이 카드는 답한 것(새 카드가 와도 '대체됨'으로 남기지 않는다) */
      onSocial={(optionId) => answerRequest({ action: "choose", optionId }).then((result): VaultLoginSaveResult => { if (result.ok) { setHanded(vaultLogin.id); return { ok: true }; } return { ok: false, why: result.why || "지금은 전하지 못했어요. 다시 눌러 주세요." }; })}
      onSaved={() => { setHanded(vaultLogin.id); void answerRequest({ action: "done" }); notify.current.onKept?.({ kind: "vault_login", title: vaultCardTitle(vaultLogin.vault!), site: vaultLogin.vault!, state: "sent" }); }} />}
  </section>;
  if (choice) {
    const view = { question: choice.message, options: choice.options ?? [] };
    return <section ref={section} className={styles.approval} data-agent-run-card data-layout="inline" data-status={status ?? undefined} data-choice="" hidden={handed === choice.id || undefined}>
      {handed !== choice.id && <AgentChoiceCard key={choice.id} view={view}
        onChoose={(optionId) => heldAnswer({ action: "choose", optionId })}
        onDone={(optionId) => { setHanded(choice.id); notify.current.onKept?.({ kind: "choice", title, ...view, chosen: optionId }); }} />}
    </section>;
  }
  /* 서버 브라우저 카드 — [열기]를 누르기 전 · 전체 화면에서 [← 대화로]로 돌아온 뒤(누르면 넘겨받기 전체 화면이 body 위로 뜬다) */
  if (browser && !opened) return <section ref={section} className={styles.approval} data-agent-run-card data-layout="inline" data-status={status ?? undefined} data-browser="">
    <AgentBrowserCard title={title} {...(emoji ? { emoji } : {})} line={browser.retry && !isFailLine(browser.message) ? `아직 끝나지 않은 것 같아요. ${browser.message}` : browser.message} {...(thumb ? { thumb } : {})} since={browser.since} live={!deviceRun} questionClassName={questionClassName}
      onOpen={() => { setOpened(true); setBig(true); }} />
  </section>;
  /* 끝난 일은 대화 안에 그리지 않는다(명세 10 §4-4) — 결과는 AI 가 말로 전한다 */
  if (inline && onLine && (gone || status === "done" || status === "failed" || status === "stopped")) return <section ref={section} hidden data-agent-run-card data-layout="inline" data-status={gone ? "gone" : status ?? undefined} data-ended="" />;
  if (inline && onLine && !expanded && (!state || status === "running") && !gone) return <section ref={section} hidden data-agent-run-card data-layout="inline" data-status={status ?? "starting"} data-lifted="" />;
  if (inline) return <section ref={section} className={`${styles.card} ${styles.inline}`} data-agent-run-card data-layout="inline" data-status={gone ? "gone" : status ?? undefined} data-turn={waiting && !gone ? "" : undefined} data-open={expanded ? "" : undefined} data-full={expanded && big ? "" : undefined} aria-busy={!state && !gone ? true : undefined}>
    <header className={styles.head}>
      <strong>{title}</strong>
      <span className={styles.headTools}>
        {state && !gone && badge}
        {expanded && <button type="button" className={styles.tool} onClick={() => setBig((value) => !value)} aria-label={big ? "작게 보기" : "크게 보기"} data-agent-run-big="">{big ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}</button>}
        {!expanded && active && !gone && peekButton}
        {expanded && (!waiting || quiet) && <button type="button" className={styles.tool} onClick={() => { setPeek(false); setBig(false); }} aria-label="접기"><X size={18} aria-hidden="true" /></button>}
      </span>
    </header>
    {expanded ? <>
      {guideBlock}
      {/* [확대] 토글은 서버 화면 밖(창 위)에 둔다 — 화면 위에 얹으면 그 아래 칸을 누를 수 없다 */}
      {zoomUseful(frame, room) && <div className={styles.zoomRow}><button type="button" className={styles.zoom} onClick={() => { setZoom((value) => (value === "fit" ? "actual" : "fit")); panNow.current = { x: 0, y: 0 }; setPan({ x: 0, y: 0 }); }} aria-pressed={zoom === "actual"} data-agent-run-zoom="">{zoom === "fit" ? <><ZoomIn size={16} aria-hidden="true" />확대</> : <><ZoomOut size={16} aria-hidden="true" />폭 맞춤</>}</button></div>}
      <div className={styles.window} ref={measure} data-live-room>
        {/* 그림이 창보다 좁으면(1.5배까지만 키운다) 가운데에 둔다 — 누른 자리는 그림 상자에서 재므로 그대로 맞다 */}
        {!big && liveScreen({ width: room.width, height: room.height }, { width: view.width, height: view.height, transform: `translate(${Math.max(0, Math.round((room.width - view.width) / 2)) - pan.x}px, ${-pan.y}px)` })}
      </div>
      {fullScreen}
      <footer className={styles.inlineFoot}>
        {requestCard(quiet)}
        {stopButton}
        {waiting && !quiet && <small className={styles.privacy}>{HANDOFF_PRIVACY}</small>}
      </footer>
    </> : <>
      <div className={styles.mini} data-agent-run-approve={approve ? "" : undefined}>
        {quiet ? requestCard(true) : <p className={styles.line} role="status" data-agent-run-activity={status === "running" ? "" : undefined}>{foldedLine}</p>}
      </div>
      {resultBlock}
    </>}
  </section>;

  return <section className={styles.card} data-agent-run-card data-status={gone ? "gone" : status ?? undefined} data-turn={waiting && !gone ? "" : undefined} aria-busy={!state && !gone ? true : undefined}>
    {state && !gone && <header className={styles.head}><strong>{title}</strong>{!waiting && badge}</header>}
    <p className={styles.line} role="status">{cardLine}</p>
    {!shown && resultBlock}
    {active && !gone && <AppButton variant={waiting ? "primary" : "secondary"} className={styles.action} onClick={() => (deviceRun ? setDeviceOpen(true) : setOpen(true))} data-agent-run-open="">화면 보기</AppButton>}

    <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${theme.tokens} ${styles.sheet}`} data-agent-run-dialog data-status={status ?? undefined}
      onCancel={(event) => { event.preventDefault(); close(); }}>
      {shown && <>
        <header className={styles.sheetHead}>
          <div className={styles.sheetTitle}><strong id={titleId}>{title}</strong>{badge}</div>
          <button type="button" className={styles.close} onClick={close}><X size={18} aria-hidden="true" />닫기</button>
        </header>
        <div className={styles.guide} data-agent-run-guide={status ?? "loading"}>
          {notice ? <p className={styles.guideTitle} data-agent-run-notice="">{notice}</p>
            : !state ? <p className={styles.guideTitle}>{loadingLine}</p>
            : guide ? <>
                {state.handoff?.retry && !approve && <p className={styles.retry} role="alert">{state.handoff.reason === "login" ? "아직 로그인되지 않은 것 같아요" : "아직 끝나지 않은 것 같아요"}. 끝까지 마친 뒤 다시 눌러 주세요.</p>}
                <p className={styles.guideTitle}>{guide.title}</p>
                <ol className={styles.guideSteps}>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              </>
            : status === "running" ? <><p className={styles.guideTitle}>{RUNNING_LINE}. 앱을 닫아도 이어져요</p>{lastStep && <p className={styles.now}>{lastStep}</p>}</>
            : <p className={styles.guideTitle}>{endLine}</p>}
        </div>
        <div className={styles.stage} ref={measure} data-live-room>
          {active && <div className={styles.screen} style={{ width: size.width, height: size.height }} data-live={waiting ? "" : undefined} data-small={waiting ? undefined : ""}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancelPointer}
            /* 누른 뒤 따라오는 마우스 이벤트가 키보드 초점을 빼앗지 않게 */
            onMouseDown={(event) => { if (waiting) event.preventDefault(); }}
            onWheel={onWheelAt}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={attach} alt={waiting ? "서버 브라우저 화면" : ""} draggable={false} />
            {waiting && <input ref={proxy} className={styles.proxy} aria-label="화면에 입력" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" defaultValue={SENTINEL}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={(event) => { composing.current = false; flush(event.currentTarget); }}
              onInput={(event) => { if (!composing.current) flush(event.currentTarget); }}
              onKeyDown={onProxyKey} onPaste={onProxyPaste} />}
          </div>}
          {!active && <div className={styles.after}>{resultBlock}</div>}
        </div>
        <footer className={styles.sheetFoot}>
          {requestCard(quiet)}
          {status === "running" && <AppButton variant="secondary" className={styles.action} loading={busy} onClick={() => { setBusy(true); link.current?.stop(); }}>멈추기</AppButton>}
          {state && !active && <AppButton variant={status === "done" ? "primary" : "secondary"} className={styles.action} onClick={close}>{status === "done" ? "확인" : "닫기"}</AppButton>}
          {waiting && !quiet && <small className={styles.privacy}>{HANDOFF_PRIVACY}</small>}
        </footer>
      </>}
    </dialog>
  </section>;
  })();
  return <>{body}{deviceScreen}</>;
}
