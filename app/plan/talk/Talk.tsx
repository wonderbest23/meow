"use client";

import { Fragment, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { keepTyping } from "../../../lib/client/keep-typing";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowUp, AudioLines, ChevronDown, CircleAlert, Plus, X } from "lucide-react";
import { hydrateFromServer } from "../../../lib/plan-builder/plan-store";
import { whenLine } from "../../../lib/talk/bubbles";
import { settledBubbles, talkBubbles, talkStreamText, talkWriting } from "../../../lib/talk/stream-events";
import { answerMark, newAnswerPreview, type AnswerMark } from "../../../lib/talk/new-answer";
import { applyLive } from "../../../lib/talk/live-apply";
import { TALK_LIMITS } from "../../../lib/talk/config";
import { takeTalkOpen, type TalkStart } from "../../../lib/talk/explore-start";
import { tabStorage, takeHomeStart } from "../../../lib/talk/home-start";
import { keepTalkDraft, takeTalkDraft } from "../../../lib/talk/draft-keep";
import { TALK_FROM_LINE, type TalkFrom } from "../../../lib/talk/from";
import { INTRO_IDS, INTRO_PICK_ID, introMessages, isIntro } from "../../../lib/talk/intro";
import { talkFailBandLink, talkFailChips, talkFailLine, talkFailure, type TalkFailKind } from "../../../lib/talk/fail-table";
import { agreedNow, consentBand, reopenSend, resendable, sendMark } from "../../../lib/talk/send-fail";
import { TALK_MESSAGES, type TalkCard, type TalkEvent, type TalkMessage, type TalkReply } from "../../../lib/talk/protocol";
import { REWIND_BODY, rewindTo } from "../../../lib/talk/rewind";
import { firstLink } from "../../../lib/talk/link-preview";
import { react, unreact } from "../../../lib/talk/reactions";
import { createReportHold, keptPlace, REPORT_HOLD_MS } from "../../../lib/talk/kept-place";
import { reopenAsked } from "../../../lib/talk/reopen";
import { resumeForVisit, type TalkResume } from "../../../lib/talk/resume";
import { TALK_REPORT_SAID } from "../../../lib/talk/report";
import { thinkingEnd, thinkingInto, thinkingOn, thinkingPlan, thinkingStart, workPatchOf, workPlaceAt } from "../../../lib/talk/thinking";
import { againTurns, dueAsks, type QueuedAsk } from "../../../lib/talk/queued-asks";
import { keptAsks, newAsks, withQueued } from "../../../lib/talk/work-line-keep";
import { openTalkDevice, talkHistory, type TalkDevice } from "../../../lib/talk/storage";
import { boldOnce } from "../../../lib/talk/reply-style";
import { boundText } from "../../../components/bound-text";
import { clearServerNewTalk, fetchServerTalk, mergeTalk, pushServerTalk, talkAnswerId, talkUploadsAs, talkWrite } from "../../../lib/talk/history-sync";
import { oneShotDone, oneShotLeft } from "../../../lib/client/one-shot-open";
import { recoverTalkTurn, TALK_FINISH_BAND, TALK_FINISH_HEADER, wakeableSleep } from "../../../lib/talk/finish-turn";
import { epochChanged, keepAcrossEpoch, knownEpoch, rememberEpoch } from "../../../lib/talk/seq-sync";
import type { AgentApproved, AgentKept, AgentRunLine } from "../../../components/agent-run-card";
import { approvalSaid, declinedStepLine } from "../../../lib/agent/run/approval";
import { TalkPill } from "../../../components/talk-pill";
import { STATUS_WORDS } from "../../../lib/agent/status-words";
import { rememberApprovalThumb, TalkCardView, type WorkPatch } from "./TalkCards";
import { browserCardEnded, browserTalkCard } from "../../../lib/talk/browser-card";
import { turnCards } from "../../../lib/talk/result-cards";
import { workSite } from "../../../lib/talk/result-link";
import { restStates } from "../../../lib/talk/cards-rest";
import { liveRegionCard } from "../../../lib/providers/region-card";
import { usePayOpened } from "./pay-opened";
import { AutonomyChoice } from "./TalkFirst";
import { TalkFrame } from "./TalkFrame";
import { TalkRunWatch } from "./TalkRunWatch";
import { TalkThinkingBlock } from "./TalkThinking";
import { isSilentAnswer } from "../../../lib/talk/no-reply";
import { cardPlaces } from "../../../lib/talk/card-places";
import { TalkNewAnswer } from "./TalkNewAnswer";
import { TalkMenu, usePress, type PressTarget } from "./TalkPress";
import { useTalkFind, useTalkJump, useTalkSendOnce } from "./use-talk-extras";
import { useTyping } from "./use-typing";
import { useT } from "../../../lib/i18n/client";
import { pushAskMoment } from "../../../lib/push/ask-moment";
import { opensNewThread } from "../../../lib/talk/search";
import { keepCapture } from "../../../lib/artifacts/capture-client";
import { TalkAttachMenu } from "./TalkAttachMenu";
import { TalkLinkPreview } from "./TalkLinkPreview";
import { pickedMeta, readPicked, tilesOf, type PickedAttachment } from "./talk-attach";
import { TalkAttachTray } from "./TalkAttachTray";
import { TalkFiles, TalkImageViewer } from "./TalkFiles";
import { EmojiSheet, ReactionBadge, reactedClass, SelectOverlay } from "./TalkReactions";
import { saveThumbs } from "./talk-media";
import { TalkDictationBar, TalkMic, talkCallFeatures, useDictation } from "./TalkVoice";
import { TalkVoiceCall } from "./TalkVoiceCall";
import type { CallScreenAction } from "../../../lib/voice/call-screen";
import type { VoiceReply } from "../../../lib/voice/session";
import { useScheduleEditOpen } from "./talk-profile";
import { patchCallCard, type CallPatch } from "../../../lib/talk/call-card";
import { patchContactCard, type ContactPatch } from "../../../lib/talk/contact-card";
import { patchOutboundCard, type OutboundPatch } from "../../../lib/integrations/card";
import { useTalkLiveEvents } from "../../../lib/talk/live-events-client";
import styles from "./talk.module.css";
import { goToMessage, stickAfterScroll } from "./talk-stick";
import { useBackLayer } from "../../../lib/client/back-stack";
import { deviceBrowserPlugin } from "../../../lib/agent/device/bridge";

/*
 * 자율 채팅 화면 — 하나의 대화 흐름. 틀과 부품은 참고 앱 실측(저장소 밖 10 문서 2장 · 3장, 표 lib/talk/measured.json)대로다(2026-12-04 사장님: "추측으로 구현하면 절대 안 돼").
 *   틀            TalkFrame — 떠 있는 머리줄(☰ 원 · 로고 원 + 이름 알약 · 위 흐림) · 아래 탭 줄(대화 · 둘러보기 · 내 설정). 휴대폰 한 가지 생김새.
 *   말풍선        AI 는 왼쪽 회색(#F4F4F4) · 손님은 오른쪽 우리 색. 같은 쪽이 이어지면 2 · 쪽이 바뀌면 12. 날짜 · 시각 줄은 무리 맨 위 가운데.
 *   읽음          손님 마지막 말 아래 오른쪽 한 줄: 보내면 '전송됨' → 받으면 '읽음' · 끊기면 '전송 안 됨'. AI 답 글이 오면 사라진다.
 *   생각하는 중   진행은 대화 안 덩어리에만(2026-12-06 사장님: "우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼" — 참고 앱의 머리줄 한 줄과 일부러 다르다).
 *                 보내면 AI 답 자리에 덩어리 → 단계가 한 줄씩 쌓이고(맡긴 일의 걸음 포함) → 끝나면 'N초 동안 생각함' 한 줄로 접힌다(누르면 펼침). 답 · 카드는 그 아래.
 *                 어디에 무엇을 그릴지는 lib/talk/thinking.ts thinkingPlan 한 곳, 그리기는 TalkThinking.tsx. 머리줄에는 일하는 동안 이름 알약만(진행 글 없음).
 *                 대화 안에 진행 카드 · '끝났어요' 줄은 없다 — 결과는 AI 가 말로 전한다. 답 앞 점 셋 · 대화 맨 아래 점 셋도 덩어리가 대신한다.
 *   보내기 실패   연결이 끊겼으면 말풍선은 남고 '전송 안 됨' + 입력창 위 회색 띠 — 누를 단추 없이 연결되면 저절로 같은 번호로 보낸다.
 *                 서버가 거절했으면(한도 · 동의 안 함) 다시 보내도 같으니 말풍선을 거두고 쓴 말은 입력창으로, 까닭은 같은 띠에.
 *   입력창        48 알약 [+][글][검정 원] — 글이 있을 때만 보낸다. 여러 줄이면 위로 커지고 + · 원은 아래 줄. 답을 기다리는 동안에도 열려 있고, 보낸 말은 줄을 선다.
 *   첫 대화       빈 화면 · 예시 칩 대신 대화 맨 위에 인사 → 할 수 있는 일 → '어디까지 알아서 할까요' 선택지(lib/talk/intro.ts · TalkFirst).
 *   카드          결과물 · 확인 · 작업 · 서류 카드는 대화 사이에 낀다(카드 생김새는 TalkCards). 서버 일의 승인 · 선택지 · 서버 브라우저 카드는 components/agent-*-card.tsx(명세 09 §5-1 · 10 §4). 결과물은 아래에서 올라오는 시트로 열리고 입력창은 남는다.
 *   다시 들어오면 지난 대화(이 기기) + "여기까지 했어요 / 다음은 ○○" 한 줄 + 단추 하나 — 들어올 때 한 번, 말이 될 때만(보내면 그 방문에서는 다시 안 붙는다 · lib/talk/resume.ts resumeForVisit).
 * 실측 없는 값(지금 동작 유지): 다시 보내 보는 간격 5초 · '최신으로' 원의 자리 · 여러 줄 한계(5줄).
 * 대화 기록은 이 기기에 사업별로 둔다(lib/talk/storage.ts). 서버 기록이 켜져 있으면(/api/talk/history) 열 때 받아 합친다 — 서버가 기준, 기기에만 있는 말 · 더 나아간 일 카드는 올린다(lib/talk/history-sync.ts).
 * 꺼져 있으면 지금처럼 기기 기록만. 첫 대화의 고정 글은 기록이 아니다 — 그릴 때만 맨 앞에 붙인다(이 기기 · 서버 · AI 기록 어디에도 없다).
 * 규칙 시험: scripts/talk-frame-measured.test.ts · scripts/talk-screen.test.ts · scripts/talk-history.test.ts · scripts/ui-rules.mjs 규칙 ⑨
 */
/** 답이 끊겼을 때 붙는 칩 — 누르면 이 말이 손님 말로 보내진다 */
const CONTINUE = "이어서 해 줘";
/** 연결이 끊겨 못 보낸 말을 다시 보내 보는 간격(연결이 돌아왔다는 신호가 오면 바로) */
/* 끊긴 말 저절로 재전송 — 실측 12-5: 연결이 돌아오면 바로 다시 보낸다(우리도 online 이벤트에서 바로). 5초 간격은 online 이벤트를 놓친 경우의 보조 확인(손님 눈에 안 보임) */
const RETRY_MS = 5_000;
/** 카드 없이 줄 앞에 선 일을 지켜보는 부품의 이름 앞머리 · 그 일의 상태 한 줄은 그리지 않는다 */
const LINE_WATCH = "line-";
const quietLine = () => undefined;
/** 입력창 글 한 줄 · 최대 5줄 높이(talk.module.css 와 같은 값) */
const ONE_LINE = 48, MAX_LINES_HEIGHT = 110;
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m${Date.now()}${Math.random().toString(16).slice(2)}`);
const spoke = (message: TalkMessage) => message.role === "assistant" && Boolean(message.text.trim() || message.cards?.length);

/**
 * extras: 사진 · 파일 첨부 · 링크 미리보기를 쓰는 계정(운영자 · 스위치 — lib/talk/extras.ts) · artifacts: 결과물 스위치를 켠 운영자 — 화면 캡처를 보관함에(lib/artifacts/capture-client.ts)
 * account: 서버가 이 화면을 그릴 때 확인한 지금 계정의 구분값(/api/plan/state 의 accountKey 와 같은 값) — 이 기기의 지난 대화는 이 계정 것만 읽고 쓰고 올린다(lib/talk/storage.ts openTalkDevice)
 */
export default function Talk({ extras = false, artifacts = false, account = null, live = false }: { extras?: boolean; artifacts?: boolean; account?: string | null; live?: boolean }) {
  return <Suspense fallback={<TalkFrame title="대화" state="loading" busy />}><Conversation extras={extras} artifacts={artifacts} account={account} live={live} /></Suspense>;
}

function Conversation({ extras, artifacts, live, account }: { extras: boolean; artifacts: boolean; live: boolean; account: string | null }) {
  const tr = useT();
  const shots = useRef(artifacts);
  /** 이 기기의 대화 사본 — 지금 계정으로 연 것(처음 열 때 한 번). 계정을 모르면 null: 읽지도 쓰지도 않는다 */
  const device = useRef<TalkDevice | null>(null);
  const params = useSearchParams();
  const [planId, setPlanId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [hasPlan, setHasPlan] = useState(false);
  const [messages, setMessages] = useState<TalkMessage[]>([]);
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState<string[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  /** 지금 하는 일 한 줄 — 쌓지 않는다. 글 조각이 오거나 차례가 끝나면 지운다 */
  const [activity, setActivity] = useState("");
  /** 이번 차례에 도구를 한 번이라도 썼나 — 앱 안 상태 activity_tool_used_local(명세 01 §2-3 `JADX/rr1.java:31`). 구현(앱 코드): 상태로만 들고 활동 줄 자리에 data-tool-used 로 */
  const [toolUsed, setToolUsed] = useState(false);
  /** 돌고 있는 서버 일의 한 줄 — 작업 카드가 올려 준다(대화 안에는 그리지 않는다) */
  const [workLine, setWorkLine] = useState<AgentRunLine>(null);
  /** 일 지킴이(TalkRunWatch)가 물어 온 상태 한 줄 — 실시간 통로가 없을 때도 진행이 보이게(작업 번호와 함께) */
  const [watchLine, setWatchLine] = useState<{ runId: string; text: string } | null>(null);
  const onWatchLine = useCallback((runId: string, text: string | null) => setWatchLine((current) => (text ? { runId, text } : current?.runId === runId ? null : current)), []);
  /** 서버로 떠난 손님 말('전송됨') · 서버가 받아 답을 시작한 손님 말('읽음') */
  const [sending, setSending] = useState<string | null>(null);
  const [seen, setSeen] = useState<string | null>(null);
  /** 연결이 끊겨 못 보낸 말이 있다(띠) · 서버가 거절한 까닭(띠) */
  const [cut, setCut] = useState(false);
  const [band, putBand] = useState("");
  /* 띠를 바꾸는 길은 하나 — 바꿀 때마다 차례 번호가 오른다. 늦게 온 확인(다시 열 때의 동의 상태)은 그 사이 번호가 바뀌었으면 옛 띠를 띄우지 않는다(규칙 scripts/rule-press-feel.test.ts 13) */
  const bandSeq = useRef(0);
  const setBand = useCallback((line: string) => { bandSeq.current += 1; putBand(line); }, []);
  // 띠 안 단추 — 하루 한도를 다 썼을 때 [사용량 보기](서버가 실어 준 것만 · 그 글이 띠에 있을 때만, lib/talk/daily-limit.ts)
  const [bandLink, setBandLink] = useState<{ for: string; href: string; label: string } | null>(null);
  /** 활동 소식이 올 때마다 하나씩 — 같은 글이 다시 와도 15초 시계를 새로 잰다 */
  const [activityTick, setActivityTick] = useState(0);
  /** 대화 GET 이 준 이어 하기 한 줄 · 이번 방문에서 손님이 무엇이든 보냈나 — 보일지는 그릴 때 resumeForVisit 한 곳에서 정한다(lib/talk/resume.ts) */
  const [resumeLine, setResumeLine] = useState<TalkResume | null>(null);
  const [acted, setActed] = useState(false);
  const [sheet, setSheet] = useState<{ title: string; href: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [multi, setMulti] = useState(false);
  const [attach, setAttach] = useState(false);
  /** 위로 올려 읽는 중 — '최신으로' 원 · 올리기 시작할 때 보이던 마지막 AI 말풍선 자리(그 뒤 새 답이면 알약 — lib/talk/new-answer.ts) */
  const [away, setAway] = useState(false);
  const [mark, setMark] = useState<AnswerMark | null>(null);
  /** 답장 중인 말풍선 · 길게 눌러 연 메뉴 · 알림 링크(?run=)로 연 작업 */
  const [reply, setReply] = useState<TalkReply | null>(null);
  const [menu, setMenu] = useState<PressTarget | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  /** 보내기 전에 고른 사진 · 파일(app/plan/talk/talk-attach.ts) · 보낸 말의 첨부(서버에 닿을 때까지 이 화면 메모리에만) */
  const [tray, setTray] = useState<PickedAttachment[]>([]);
  const attached = useRef(new Map<string, PickedAttachment[]>());
  /** 프로필의 예약 고치기(?schedule-edit=)로 들어온 예약 번호 — AI 가 먼저 묻는다(talk-profile.tsx) */
  const [editSchedule, setEditSchedule] = useState<string | null>(null);
  /** 읽는 중인 첨부 수 · 취소 번호 · 이모지 판 · 글 선택 · 그림 보기(TalkReactions · TalkFiles) */
  const [reading, setReading] = useState(0);
  const pickRound = useRef(0);
  const [extra, setExtra] = useState<{ kind: "emoji"; target: PressTarget } | { kind: "select"; target: PressTarget } | { kind: "viewer"; messageId: string; index: number } | null>(null);
  const all = useRef<TalkMessage[]>([]);
  const plan = useRef<string | null>(null);
  const queue = useRef<string[]>([]);
  /** 줄 세운 부탁 — 앞 일(runId)이 도는 중에 보낸 다른 부탁(말 번호). 그 일의 결과 차례가 끝나면 숨은 차례로 다시 보낸다(lib/talk/tools.ts WORK_ONE_AT_A_TIME.queued) */
  const asks = useRef<QueuedAsk[]>([]);
  /** 카드 없이 줄 앞에 선 일(다른 기기에서 시작 등) — 화면이 따로 지켜보고(TalkRunWatch), 끝나면 endedRuns 에 넣어 줄 선 부탁을 다시 보낸다 */
  const [lineRuns, setLineRuns] = useState<string[]>([]);
  const endedRuns = useRef(new Set<string>());
  const busy = useRef(false);
  /** 지금 서버로 가고 있는 말 · 연결이 끊겨 다시 보낼 말 */
  const flying = useRef<string | null>(null);
  const pending = useRef(new Set<string>());
  /** 둘러보기 [시작] · 첫 화면 입력칸에서 온 바로 보낼 말 — 지난 대화를 확인한 뒤(ready) 한 번만 보낸다(첫 화면 말은 출처 꼬리표 없이) */
  const startOnce = useRef<{ text: string; from?: TalkStart["from"] } | null>(null);
  const thread = useRef<HTMLDivElement | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const stick = useRef(true);
  /** 마지막으로 우리가 맨 아래로 놓은 자리 — 손님이 이보다 위로 올렸을 때만 붙음이 풀린다(app/plan/talk/talk-stick.ts) */
  const pinned = useRef<number | null>(null);
  const press = usePress(setMenu);
  /** 화면을 연 때 — 대화가 비어 있을 때 첫 대화 고정 글의 시각 */
  const [openedAt] = useState(() => Date.now());

  const update = useCallback((change: (current: TalkMessage[]) => TalkMessage[]) => { all.current = change(all.current); setMessages(all.current); }, []);

  /*
   * 서버 기록과 합친다 — 서버가 기준(같은 번호의 글 · 상태는 서버 것), 기기에만 있는 말 · 더 나아간 일 카드는 서버에 올린다. 읽은 위치도 함께.
   * 받는 동안 이 화면에서 새로 생긴 말(보내는 중 · 줄 선 말)은 뒤에 그대로 잇는다. 꺼져 있거나 못 받으면 아무것도 바꾸지 않는다(기기 기록 그대로)
   */
  const syncServer = useCallback(async (key: string | null, saved: TalkMessage[]) => {
    const server = await fetchServerTalk(key);
    if (!server.enabled || plan.current !== key) return;
    // 다른 기기에서 되감아 기록 번호 체계(logEpoch)가 바뀌었으면 기기 기록은 버리고 서버 것으로(lib/talk/seq-sync.ts — 보내지 못한 말만 남는다)
    const epoch = "logEpoch" in server ? server.logEpoch : undefined;
    const { merged, upload } = mergeTalk(server.messages, epochChanged(knownEpoch(key), epoch) ? saved.filter(keepAcrossEpoch) : saved);
    rememberEpoch(key, epoch);
    const fresh = all.current.filter((message) => !saved.some((item) => item.id === message.id) && !merged.some((item) => item.id === message.id));
    all.current = [...merged, ...fresh]; setMessages(all.current);
    pushServerTalk(key, { messages: upload, ...(server.lastSeq ? { read: server.lastSeq } : {}) });
    // 서버가 끝까지(명세 10 §12-5 강제 종료) — 앱을 껐다 연 사이 아직 만드는 중인 답은 끝날 때까지 다시 받아 채운다(lib/talk/finish-turn.ts)
    for (const id of server.sending ?? []) { const saidId = id.endsWith("-a") ? id.slice(0, -2) : undefined; void recoverTalkTurn({ answerId: id, saidId, read: () => fetchServerTalk(key), sleep: wakeableSleep, now: Date.now }).then((got) => { if (got && plan.current === key) update((current) => current.map((message) => (message.id === id ? got.answer : message.id === saidId && got.queued.length ? got.queued.reduce(withQueued, message) : message))); }); }
  }, [update]);
  /** 실시간으로 받은 말 — 받는 사이 다른 대화로 옮겼거나 답이 돌기 시작했으면 버린다 */
  const liveApply = useCallback((key: string | null) => (change: (current: TalkMessage[]) => TalkMessage[]) => { if (plan.current === key && !busy.current) update(change); }, [update]);
  // 실시간 통로(TALK_EVENTS_ENABLED · 운영자 — lib/talk/live-events.ts): 다른 기기 · 서버에서 대화가 바뀌면 — 앞 번호가 이어지면 붙이고, 비면 빈 곳만 받고,
  // epoch 이 바뀌었거나 번호를 모르면 서버 기록과 처음부터 다시 합친다(lib/talk/live-apply.ts)
  // 스위치가 꺼져 있으면(live — 서버 화면이 알려 준다) 부르지 않는다 — 꺼진 기능의 주소를 부르면 매번 404 가 남았다(2026-12-07 사이트 점검 A-70)
  useTalkLiveEvents(ready && live ? planId ?? "new" : null, (data) => { if (!busy.current) void applyLive(data, { current: () => all.current, apply: liveApply(plan.current), full: () => void syncServer(plan.current, all.current), fetchAfter: (afterSeq) => fetchServerTalk(plan.current, afterSeq), knownEpoch: () => knownEpoch(plan.current), read: (seq) => pushServerTalk(plan.current, { read: seq }) }); });
  const patch = useCallback((id: string, change: (message: TalkMessage) => TalkMessage) => update((current) => current.map((message) => (message.id === id ? change(message) : message))), [update]);

  /*
   * 처음 열 때 — 주소의 사업(없으면 마지막으로 이야기한 사업)을 서버에 한 번 물어 이 계정의 사업인지 확인한 뒤, 이 기기에 적어 둔 지난 대화를 보인다.
   * 확인 전에는 지난 대화를 그리지 않는다(같은 기기를 쓰는 다른 계정의 대화가 잠깐이라도 보이지 않게). 없는 사업 · 남의 사업이면 그 기록을 지우고 새 대화로.
   */
  useEffect(() => {
    // 둘러보기 [시작](?task=)은 바로 보낼 말, 사례(?showcase=) · 사람 · 보관함 탭(?ask=)은 입력창 초안, 알림 [확인하기](?run=)는 그 작업 — 다른 주소 바꾸기보다 먼저 꺼내고 주소에서 지운다(새로 고침 · 뒤로 가기로 다시 넣지 않게)
    const opened = takeTalkOpen(window);
    if (opened.draft) setDraft(opened.draft);
    if (opened.start) startOnce.current = opened.start;
    // 첫 화면(/) 입력칸 · 시작 단추에서 쓴 말 — 이 탭에 맡겨 둔 것을 한 번 꺼내 바로 보낸다(주소는 보지 않는다 · lib/talk/home-start.ts). 새 사업 이야기라 사업 전 대화로
    const homeSay = takeHomeStart(tabStorage(), Date.now());
    if (homeSay && !startOnce.current) startOnce.current = { text: homeSay };
    if (opened.runId) setOpenRun(opened.runId);
    if (opened.scheduleEdit) setEditSchedule(opened.scheduleEdit);
    // 이 기기의 지난 대화는 서버가 확인해 준 지금 계정으로만 연다 — 같은 기기를 쓴 다른 계정의 사본은 읽지 않고 지운다. 서버 기록으로 올리는 것도 이 계정 것으로만
    const mine = openTalkDevice(account);
    device.current = mine;
    talkUploadsAs(account);
    const lastPlan = () => mine?.lastPlan() ?? null;
    const fresh = params.get("new") === "1";
    // 대화 찾기 결과의 사업 전 대화(?thread=new)는 마지막 사업 대화로 가지 않는다(lib/talk/search.ts talkJumpHref)
    const wanted = params.get("planId") ?? (fresh || opensNewThread(params) || homeSay ? null : lastPlan());
    // 새 대화 지시(?new=1)는 여기서 한 번 한다 — 누구의 화면이 했는지 적어 둔다: 화면이 스스로 새로 불러올 때(계정이 바뀜 등) 그 지시를 다른 계정에게 되풀이하지 않게(lib/client/one-shot-open.ts)
    if (fresh) { mine?.forget(null); clearServerNewTalk(); oneShotDone("newTalk", account); }
    if (!wanted) { all.current = mine?.read(null) ?? []; setMessages(all.current); setReady(true); if (!fresh) void syncServer(null, all.current); return; }
    plan.current = wanted; setPlanId(wanted);
    if (params.get("planId") !== wanted) window.history.replaceState(null, "", `/plan/talk?planId=${encodeURIComponent(wanted)}`);
    let alive = true;
    const show = (body: { business?: { title: string; hasPlan: boolean } | null; resume?: TalkResume | null } | null) => {
      if (!alive) return;
      if (body && !body.business) {
        mine?.forget(wanted); mine?.rememberPlan(null);
        if (plan.current === wanted) { plan.current = null; setPlanId(null); window.history.replaceState(null, "", "/plan/talk"); all.current = [...(mine?.read(null) ?? []), ...all.current]; setMessages(all.current); }
        setReady(true);
        return;
      }
      // 확인을 기다리는 동안 손님이 이미 보낸 말이 있으면 지난 대화 뒤에 잇는다
      const saved = mine?.read(wanted) ?? [];
      all.current = [...saved, ...all.current]; setMessages(all.current);
      if (body?.business) { setTitle(body.business.title); setHasPlan(body.business.hasPlan); mine?.rememberPlan(wanted); }
      // 이어 하기 한 줄은 받아만 둔다 — 보일지는 그릴 때(이번 방문에 보냈나 · 지금 대화가 어떤가) 정한다. 늦게 와도 보낸 말의 답 뒤에 다시 붙지 않는다
      setResumeLine(body?.resume ?? null);
      setReady(true);
      if (body?.business) void syncServer(wanted, saved);
    };
    void fetch(`/api/talk?planId=${encodeURIComponent(wanted)}`, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then(show).catch(() => show(null));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 이 화면이 떠나면 '새 대화 지시를 했다'는 표시를 지운다 — 다음에 열리는 화면은 그 지시를 처음부터 한다
  useEffect(() => () => oneShotLeft("newTalk"), []);

  /*
   * 이 기기의 사업 저장본(다른 /plan 화면이 쓰는 것)을 지금 계정 것으로 맞춰 둔다 — 읽기만 하고 올리지 않는다.
   * 안 해 두면 시트 안에서 기존 화면이 처음 열릴 때 '계정이 바뀌었다'는 신호가 와서 대화 화면이 통째로 새로 고쳐진다(2026-12-04 미리보기에서 확인).
   */
  useEffect(() => { void hydrateFromServer(false).catch(() => undefined); }, []);


  /* 이 기기에 적어 둔다 — 글자가 흘러나오는 동안에는 조금 모아서 */
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => device.current?.write(planId, messages), streaming ? 600 : 0);
    return () => window.clearTimeout(timer);
  }, [ready, planId, messages, streaming]);

  const adoptPlan = useCallback((nextId: string, nextTitle: string) => {
    if (plan.current !== nextId) { plan.current = nextId; setPlanId(nextId); device.current?.forget(null); device.current?.rememberPlan(nextId); window.history.replaceState(null, "", `/plan/talk?planId=${encodeURIComponent(nextId)}`); }
    setTitle(nextTitle);
  }, []);

  /*
   * 줄 세운 부탁을 다시 보낸다 — 앞 일이 끝났고 그 일의 결과 차례도 끝났으면, 처음 보낸 그 말을 숨은 차례(again)로 줄 끝에 세운다.
   * 손님 말풍선은 처음 그 말 하나 · 답은 앞 일의 답 뒤에 따로(lib/talk/queued-asks.ts). 차례가 끝날 때마다 본다
   */
  const flushAsks = useCallback(() => {
    const due = dueAsks(asks.current, all.current, [...queue.current, flying.current], endedRuns.current);
    if (!due.length) return;
    asks.current = asks.current.filter((ask) => !due.includes(ask));
    const again = againTurns(due, all.current, uid, Date.now());
    if (!again.length) return;
    update((current) => [...current, ...again]);
    queue.current.push(...again.map((message) => message.id)); setWaiting([...queue.current]); stick.current = true;
  }, [update]);

  /* 줄 선 말을 차례대로 보낸다 — 한 번에 하나. 답은 그 말 바로 아래에 흘러나온다 */
  const pump = useCallback(async () => {
    if (busy.current) return;
    const id = queue.current.shift();
    if (!id) return;
    busy.current = true; setWaiting([...queue.current]);
    const index = all.current.findIndex((message) => message.id === id), said = all.current[index];
    if (!said) { busy.current = false; void pump(); return; }
    flying.current = id;
    // 답의 번호는 손님 말 번호 + '-a' — 서버 기록의 AI 답 줄과 같은 번호(다시 열 때 한 줄로 합쳐진다)
    const reply: TalkMessage = { id: talkAnswerId(said.id), role: "assistant", text: "", at: Date.now(), thinking: thinkingStart(Date.now(), said.report ? "report" : "ask") };
    // 서버에 닿지 못한 말(sendError) · 첫 대화 고정 글 · 답을 못 받은 고른 단계는 AI 가 본 적이 없다 — 기록에 넣지 않는다(답을 받은 고른 단계는 넣는다)
    const history = talkHistory(all.current.slice(0, index).filter((message) => !message.sendError && !(isIntro(message.id) && !all.current.some((answer) => answer.id === talkAnswerId(message.id))))).slice(-TALK_LIMITS.historyTurns);
    // 바로 앞 AI 차례에 보인 보기 칩 — 서버가 같은 보기를 잇달아 내지 않게 함께 보낸다
    const lastAnswer = all.current.slice(0, index).filter((message) => message.role === "assistant").at(-1);
    const shown = lastAnswer?.choices ?? lastAnswer?.next;
    // 다시 보내는 말이면 '전송 안 됨'을 거두고 '전송됨'으로
    update((current) => [...current.slice(0, index), said.sendError ? { ...said, sendError: undefined } : said, reply, ...current.slice(index + 1)]);
    setStreaming(reply.id); setActivity(STATUS_WORDS.thinking); setSending(said.id);
    // 지금 돌고 있는 서버 일 — 대기 중인 승인 요청에 손님이 말로 답할 수 있게 함께 보낸다
    const working = all.current.flatMap((message) => message.cards ?? []).filter((card) => card.kind === "work" && card.runId && !card.outcome).at(-1);
    const runId = working?.kind === "work" ? working.runId : undefined;
    // 결과 차례가 실패하면(한도 · 연결) 작업 서버가 준 결과 한 줄을 그대로 보인다 — 결과가 대화에서 사라지지 않게
    const reported = said.report ? all.current.flatMap((message) => message.cards ?? []).find((card) => card.kind === "work" && card.runId === said.report?.runId) : undefined;
    const backup = reported?.kind === "work" ? reported.outcome?.line : undefined;
    let reached = false;
    /* 연결이 끊겼다 — 말풍선은 남기고 '전송 안 됨'. 연결되면 retry 가 같은 번호로 다시 보낸다(서버는 같은 번호를 하루 횟수에 두 번 세지 않는다) */
    const offline = (kind: TalkFailKind = "offline") => {
      pending.current.add(said.id); setCut(true);
      update((current) => current.filter((message) => message.id !== reply.id).map((message) => (message.id === said.id ? { ...message, ...sendMark(TALK_MESSAGES.unsent, kind) } : message)));
    };
    /* 서버가 거절했다(한도 · 동의 안 함 등) — 다시 보내도 같다. 말풍선을 거두고 쓴 말은 입력창으로(비어 있을 때), 까닭은 입력창 위 띠에.
       까닭의 종류(sendFail)도 남긴다 — 탭을 옮기거나 다시 열어도 연결 띠로 바뀌지 않고 재전송 줄에 들지 않는다(lib/talk/send-fail.ts · 2026-12-10 점검 7차 6) */
    const refused = (why: string, kind: TalkFailKind) => {
      pending.current.delete(said.id);
      // 거절돼도 보낸 말은 지우지 않는다(명세 02 §2-2 failed 로 남김 · ou6:64 '입력창에 그대로') — 말풍선을 '전송 안 됨'으로 남기고, 입력창이 비었으면 글도 돌려준다. 까닭은 띠
      update((current) => current.filter((message) => message.id !== reply.id).map((message) => (message.id === said.id ? { ...message, ...sendMark(why, kind) } : message)));
      setDraft((current) => (current.trim() ? current : said.text)); setBand(why);
    };
    const fail = (text: string) => patch(reply.id, (message) => ({ ...message, text: message.text ? `${message.text}\n\n${text}` : backup ?? text, failed: !backup && !message.text && !message.cards?.length }));
    /* 서버가 끝까지(명세 10 §12-5) — 흐름이 도중에 끊겨도 서버는 답을 마저 만든다. 실패 문구 · 칩 대신 띠를 띄우고 서버 기록에서 끝난 답을 받아 채운다(lib/talk/finish-turn.ts) */
    let finish = false;
    const recover = async () => {
      setBand(TALK_FINISH_BAND);
      // 끊긴 뒤 약 11초에 상태 줄 · 타자 중만 걷는다(10 §12-5 [실측] — 띠는 남는다)
      const quiet = window.setTimeout(() => { setStreaming(null); setActivity(""); }, 11_000);
      const got = await recoverTalkTurn({ answerId: reply.id, saidId: said.id, read: () => fetchServerTalk(plan.current), sleep: wakeableSleep, now: Date.now });
      window.clearTimeout(quiet); setBand("");
      // 끊긴 사이 서버가 줄 세운 부탁도 손님 말에 — 다시 세우기는 기록에서(lib/talk/work-line-keep.ts)
      if (got) { patch(reply.id, () => got.answer); if (got.queued.length) patch(said.id, (message) => got.queued.reduce(withQueued, message)); } else fail(TALK_MESSAGES.failed);
    };
    try {
      const res = await talkWrite("/api/talk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(plan.current ? { planId: plan.current } : {}), clientMsgId: said.id, ...(said.again ? { again: said.again } : {}), ...(said.replyTo ? { replyTo: said.replyTo } : {}), message: said.text, history, ...(shown?.length ? { shown } : {}), ...(runId ? { runId } : {}), ...(said.report ? { report: said.report } : {}), ...(deviceBrowserPlugin() !== null ? { deviceBrowser: true } : {}), ...(attached.current.get(said.id)?.length ? { attachments: attached.current.get(said.id)!.map(({ kind, name, mediaType, data }) => ({ kind, name, mediaType, data })) } : {}) }) });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null) as { error?: { code?: string; message?: string; link?: { href?: unknown; label?: unknown } } } | null;
        // 실패 표 한 곳(lib/talk/fail-table.ts) — 코드로 손님 한 줄 + 다음 행동. 표에 없는 코드는 기본 줄, 응답 없음 · 5xx 는 저절로 다시
        const failure = talkFailure({ status: res.status, code: body?.error?.code, message: body?.error?.message }), why = failure.line;
        if (said.report) fail(failure.next === "auto" ? talkFailLine("failed") : why); else if (failure.next === "auto") offline(failure.kind); else refused(why, failure.kind);
        const link = body?.error?.link;
        // 안쪽 주소(/ 로 시작, // 아님)만 단추로 — 밖으로 나가는 주소는 그리지 않는다
        if (why && typeof link?.href === "string" && /^\/(?!\/)/.test(link.href) && typeof link.label === "string") setBandLink({ for: why, href: link.href, label: link.label });
        if (body?.error?.code === "ENTRY_INVITE_REQUIRED") window.location.assign("/plan/entry"); // 입장 제한 — 초대 코드 넣는 화면(lib/entry/gate.ts)
      } else {
        reached = true; attached.current.delete(said.id); finish = res.headers.get(TALK_FINISH_HEADER) === "1";
        pending.current.delete(said.id); if (!pending.current.size) setCut(false);
        setSeen(said.id); setBand("");
        const reader = res.body.getReader(), decoder = new TextDecoder(), stream = talkStreamText();
        let buffer = "";
        const handle = (event: TalkEvent) => {
          // 생각하는 중 덩어리 — 도구는 한 줄 더하고, 답 글 · 카드가 오면 멈춘다(lib/talk/thinking.ts · 바뀐 게 없으면 다시 그리지 않는다)
          update((current) => thinkingInto(current, reply.id, (message) => thinkingOn(message, event, Date.now())));
          if (event.type === "activity") { setActivityTick((tick) => tick + 1); setToolUsed(Boolean(event.toolUsed)); }
          if (event.type === "activity") setActivity(event.state === "thinking" || event.state === "tool" || event.state === "retrying" ? String(event.label ?? "").slice(0, 20) : "");
          // 답 글이 오는 동안은 '입력 중…', 카드가 뜨면 상태 줄이 사라진다(실측 16 · 10 §12-9 — lib/agent/status-words.ts)
          else if (event.type === "text" || event.type === "retract" || event.type === "assistant" || event.type === "system") { if (event.type === "text") { setActivity(STATUS_WORDS.typing); } else if (event.type === "assistant") setActivity(""); patch(reply.id, (message) => talkStreamText.message(message, event, stream)); }
          else if (event.type === "card") { setActivity(""); patch(reply.id, (message) => ({ ...message, cards: [...(message.cards ?? []), event.card] })); }
          else if (event.type === "choices") patch(reply.id, (message) => ({ ...message, choices: event.options }));
          else if (event.type === "next") patch(reply.id, (message) => ({ ...message, next: event.says }));
          else if (event.type === "plan") adoptPlan(event.planId, event.title);
          else if (event.type === "accepted") patch(said.id, (message) => ({ ...message, seq: event.seq }));
          else if (event.type === "error") fail(talkFailure({ code: event.code, message: event.message }).line);
          // 앞 일이 도는 중이라 줄 세운 부탁 — 그 일의 결과 차례 뒤에 다시 보낸다(아래 flushAsks)
          else if (event.type === "queued") {
            asks.current.push({ runId: event.runId, id: said.id, ...(event.goal ? { goal: event.goal } : {}), order: event.order });
            // 대화 기록에도 — 앱을 닫았다 열어도 줄이 남게(lib/talk/work-line-keep.ts)
            patch(said.id, (message) => withQueued(message, { runId: event.runId, ...(event.goal ? { goal: event.goal } : {}), order: event.order }));
            // 이 화면에 카드가 없는 앞 일 — 따로 지켜본다(끝나면 lineEnded)
            if (!all.current.some((message) => message.cards?.some((card) => card.kind === "work" && card.runId === event.runId))) setLineRuns((runs) => (runs.includes(event.runId) ? runs : [...runs, event.runId]));
          }
          // 말로 멈춘 일 — 그 일 카드에 '멈춤'을 바로 적는다(결과 차례가 같은 멈춤을 또 말하지 않게 · lib/talk/stop.ts)
          else if (event.type === "stopped") update((current) => current.map((message) => (message.cards?.some((card) => card.kind === "work" && card.runId === event.runId && !card.outcome) ? { ...message, cards: message.cards.map((card) => (card.kind === "work" && card.runId === event.runId && !card.outcome ? { ...card, outcome: { status: "stopped" as const, line: event.line } } : card)) } : message)));
          // 서버 기록에도(멈춘 일 · 조건을 바꿔 거둔 일) — 다시 연 화면 · 다른 기기가 그 일의 결과 차례를 다시 세우지 않게(lib/talk/change-work.ts)
          if (event.type === "stopped") { const holder = all.current.find((message) => message.cards?.some((card) => card.kind === "work" && card.runId === event.runId)); if (holder) pushServerTalk(plan.current, { messages: [holder] }); }
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) { if (!line.trim()) continue; try { handle(JSON.parse(line) as TalkEvent); } catch { /* 읽지 못한 줄은 건너뛴다 */ } }
        }
      }
    } catch { if (reached && finish) await recover(); else if (reached || said.report) fail(TALK_MESSAGES.failed); else offline(); }
    // 덩어리를 끝낸다(실패면 '끝내지 못함') · 아무 말도 카드도 없이 끝났거나 할 말 없는 답('(답장 없음)' — lib/talk/no-reply.ts)이면 말풍선도 생각 줄도 남기지 않는다
    update((current) => thinkingInto(current, reply.id, (message) => thinkingEnd(message, Date.now())));
    update((current) => current.filter((message) => message.id !== reply.id || message.text.trim() || message.cards?.length));
    update((current) => current.filter((message) => message.id !== reply.id || !isSilentAnswer(message)));
    busy.current = false; flying.current = null; setStreaming(null); setActivity(""); setSending(null);
    flushAsks();
    void pump();
  }, [adoptPlan, flushAsks, patch, update]);

  /** 카드 없이 지켜본 앞 일이 끝났다 — 그 뒤에 줄 선 부탁을 다시 보낸다(상태 한 줄은 그리지 않는다) */
  const lineEnded = useCallback((cardId: string, patch: WorkPatch) => {
    if (!patch.outcome) return;
    const runId = cardId.slice(LINE_WATCH.length);
    endedRuns.current.add(runId);
    setLineRuns((runs) => runs.filter((run) => run !== runId));
    flushAsks();
    void pump();
  }, [flushAsks, pump]);

  /* 앱을 닫았다 열어도 줄 선 부탁이 남게 — 대화 기록(손님 말의 queued)에서 아직 다시 가지 않은 항목을 줄에 다시 세운다(lib/talk/work-line-keep.ts) */
  useEffect(() => {
    if (!ready) return;
    const added = newAsks(keptAsks(all.current, Date.now()), asks.current);
    if (!added.length) return;
    asks.current = [...asks.current, ...added];
    const loose = added.map((ask) => ask.runId).filter((runId) => !all.current.some((message) => message.cards?.some((card) => card.kind === "work" && card.runId === runId)));
    if (loose.length) setLineRuns((runs) => [...new Set([...runs, ...loose])]);
    flushAsks();
    void pump();
  }, [ready, messages, flushAsks, pump]);

  /** 끊겨서 못 보낸 말 가운데 아직 줄에 없는 것 — 새 말보다 먼저 줄 세운다(말한 차례대로 가게) */
  const backlog = useCallback(() => all.current.filter((message) => resendable(message) && pending.current.has(message.id) && !queue.current.includes(message.id) && message.id !== flying.current).map((message) => message.id), []);

  /** from: 손님 말의 출처(둘러보기 [시작] — 말풍선 위 꼬리표 한 줄, lib/talk/from.ts) */
  const send = useCallback((text: string, replyTo?: TalkReply | null, files: PickedAttachment[] = [], from?: TalkFrom): string | null => {
    const said = text.replace(/\s+$/g, "").trim().slice(0, TALK_LIMITS.message);
    if (!said && !files.length) return null;
    const message: TalkMessage = { id: uid(), role: "user", text: said, at: Date.now(), ...(replyTo ? { replyTo } : {}), ...(files.length ? { files: pickedMeta(files) } : {}), ...(from ? { from } : {}) };
    if (files.length) { attached.current.set(message.id, files); void saveThumbs(message.id, tilesOf(files).map((tile) => tile.thumb ?? "")); }
    update((current) => [...current, message]);
    queue.current.push(...backlog(), message.id); setWaiting([...queue.current]);
    setActed(true); setBand(""); stick.current = true;
    void pump();
    return message.id;
  }, [backlog, pump, update]);
  // 보관함 '미니앱' 줄 → 저절로 보내기 · 보관함 '대화에서 보기' → 그 카드까지(실측 12-8 · R-FILE-1 — use-talk-extras.ts)
  useTalkSendOnce(ready, send);
  // 둘러보기 [시작] — 묻지 않고 바로 손님 말로 보낸다(말풍선 위에 출처 꼬리표 한 줄 · scripts/talk-explore-start.test.ts)
  useEffect(() => {
    if (!ready || !startOnce.current) return;
    const start = startOnce.current;
    startOnce.current = null;
    send(start.text, null, [], start.from);
  }, [ready, send]);
  /* 대화 안의 어떤 말로 일부러 간다(찾기 결과 · 대화에서 보기 · 알림 작업) — 한 길: 붙음을 먼저 풀고 가운데로, '최신으로'는 간 자리로 바로(talk-stick.ts goToMessage) */
  const goTo = useCallback((node: Element) => setAway(goToMessage(node, thread.current, { stick, pinned })), []);
  useTalkFind(ready, messages, goTo);
  // 대화 찾기 결과 → 그 말까지 내려 잠깐 강조(?msg= — use-talk-extras.ts)
  useTalkJump(ready, messages, goTo);

  /* 음성 대화(TalkVoiceCall) — 확정된 손님 말은 위 보내기 길 그대로(말풍선 · 하루 횟수 · 동의가 채팅과 같다). 답 말풍선이 자라는 만큼 글 조각을 돌려준다 */
  const [voiceCall, setVoiceCall] = useState<{ preview: boolean } | null>(null);
  const [callAction, setCallAction] = useState<{ id: number; act: CallScreenAction } | null>(null);
  useEffect(() => { let alive = true; void talkCallFeatures().then((features) => { if (alive && features.voiceCall) setVoiceCall({ preview: features.preview }); }); return () => { alive = false; }; }, []);
  const voiceAsk = useCallback<VoiceReply>(async function* (text, signal) {
    const id = send(text);
    if (!id) return;
    let given = 0;
    while (!signal.aborted) {
      const answer = all.current.find((message) => message.id === talkAnswerId(id));
      const grown = answer?.text ?? "";
      if (grown.length > given) { yield grown.slice(given); given = grown.length; }
      // 이 말의 차례가 끝났다(답이 다 왔거나 거절 · 끊김으로 말풍선이 거둬졌다)
      if (flying.current !== id && !queue.current.includes(id)) return;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }, [send]);

  /* 연결이 돌아오면 · 몇 초마다(화면이 보일 때) — 끊겨서 못 보낸 말을 같은 번호로 다시 보낸다. 누를 단추는 없다 */
  const retry = useCallback(() => {
    if (document.hidden || navigator.onLine === false) return;
    const ids = backlog();
    if (!ids.length) return;
    queue.current.push(...ids); setWaiting([...queue.current]); stick.current = true;
    void pump();
  }, [backlog, pump]);
  useEffect(() => {
    if (!cut) return;
    window.addEventListener("online", retry);
    const timer = window.setInterval(retry, RETRY_MS);
    return () => { window.removeEventListener("online", retry); window.clearInterval(timer); };
  }, [cut, retry]);
  /* 다시 열었을 때 맨 끝에 못 보낸 말이 남아 있으면(답이 없는 채로) — 연결 때문에 못 보낸 말만 다시 보내고, 거절된 말은 그 까닭 띠를 다시 띄운다(lib/talk/send-fail.ts) */
  useEffect(() => {
    if (!ready) return;
    // 띠의 링크([동의하기])로 나가며 맡겨 둔 입력칸의 글 — 맡긴 계정의 화면이 같은 대화로 돌아왔을 때 빈 입력칸에 한 번만 돌려준다. 보내지는 않는다(보내기는 손님이 누른다 · lib/talk/draft-keep.ts)
    const keptDraft = takeTalkDraft(tabStorage(), plan.current, Date.now(), account);
    if (keptDraft) setDraft((current) => (current.trim() ? current : keptDraft));
    const back = reopenSend(all.current);
    back.resend.forEach((id) => pending.current.add(id));
    // 동의 안 함 띠는 그 사이 동의했으면 다시 띄우지 않는다(띠의 [동의하기]로 동의하고 돌아온 손님). 이 화면에 들어올 때 읽는 동의 상태를 같이 쓴다 — 못 읽으면 띄운다(lib/talk/send-fail.ts agreedNow)
    const seq = bandSeq.current;
    if (back.band && consentBand(back.band)) void agreedNow(window.fetch as { enter?: unknown; agreed?: unknown }).then((agreed) => { if (bandSeq.current !== seq) return; if (!agreed) setBand(back.band); });
    else if (back.band) setBand(back.band);
    if (pending.current.size) { setCut(true); retry(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /* 되돌리기 — 고른 손님 말 뒤의 대화를 이 기기 기록에서 지운다(lib/talk/rewind.ts). 서버 작업은 멈추지 않는다. 답을 기다리는 중에는 하지 않는다 */
  const rewind = useCallback((id: string) => {
    if (busy.current || queue.current.length) return;
    const back = rewindTo(all.current, id);
    if (!back) return;
    all.current = back.kept; setMessages(back.kept); setActed(true);
    pushServerTalk(plan.current, { rewind: id });
  }, []);

  /* 첫 대화 선택지에서 고른 단계 — 손님 말풍선 + 저장한 서버가 돌려준 한 줄(그 답)로 끝난다. AI 를 부르지 않는다(줄 세우기 · 보내기 없음 · 하루 말 수 0).
     2026-12-06 운영: 고른 이름을 손님 말처럼 AI 에게 보내자 AI 가 인사를 또 했다. AI 없이 끝나는 차례는 한 표 lib/talk/no-ai-turns.ts(scripts/no-ai-turns.test.ts).
     기록은 서버 기록으로 올린다 — 다른 기기에서도 고른 것으로 보이고, 다음 말에 AI 가 고른 단계를 안다(답이 있으니 기록에서 빠지지 않는다) */
  const picked = useCallback((label: string, line: string) => {
    if (all.current.some((message) => message.id === INTRO_PICK_ID)) return;
    setActed(true);
    const at = Date.now();
    const pick: TalkMessage = { id: INTRO_PICK_ID, role: "user", text: label, at };
    const reply: TalkMessage = { id: talkAnswerId(INTRO_PICK_ID), role: "assistant", text: line, at: at + 1 };
    update((current) => [...current, pick, reply]);
    stick.current = true;
    pushServerTalk(plan.current, { messages: [pick, reply] });
  }, [update]);

  /* 알림 [확인하기](?run=)로 들어왔으면 — 이 기기 대화에 그 작업 카드가 있으면 그 카드를 펼쳐 보이고, 없으면(다른 기기 · 지운 대화) 그 작업 카드를 하나 더한다.
     그 손님의 작업인지는 카드가 작업 서버에 물을 때 문지기(/api/agent/*)가 본다 — 남의 작업이면 '작업을 찾지 못했어요' */
  useEffect(() => {
    if (!ready || !openRun) return;
    const known = all.current.some((message) => message.cards?.some((card) => card.kind === "work" && card.runId === openRun));
    if (!known) {
      const opened: TalkMessage = { id: uid(), role: "assistant", text: "", at: Date.now(), cards: [{ kind: "work", id: uid(), title: "맡긴 일", line: "", goal: "", runId: openRun, at: Date.now() }] };
      update((current) => [...current, opened]);
      pushServerTalk(plan.current, { messages: [opened] });
    }
    const timer = window.setTimeout(() => { const node = thread.current?.querySelector("[data-talk-open-run]"); if (node) goTo(node); }, 120);
    return () => window.clearTimeout(timer);
  }, [ready, openRun, update, goTo]);

  /* 프로필의 예약 고치기(?schedule-edit=)로 들어왔으면 — AI 가 먼저 말풍선 둘(지금 설정 · 말로 바꿔 달라, app/plan/talk/talk-profile.tsx) */
  const addEdit = useCallback((message: TalkMessage) => { update((current) => [...current, message]); pushServerTalk(plan.current, { messages: [message] }); stick.current = true; }, [update]);
  useScheduleEditOpen(ready, editSchedule, addEdit, uid);

  /* 초안이 들어왔으면(둘러보기 · 사례) 입력창에 커서를 둔다 — 보내는 것은 손님 */
  useEffect(() => { if (ready && draft) box.current?.focus(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ready]);

  const submit = () => { if (!draft.trim() && !tray.length) return; send(draft, reply, tray); setDraft(""); setReply(null); setTray([]); setAttach(false); box.current?.focus(); };
  /* 첨부 상자에서 고른 사진 · 파일 — 줄이고 읽어서 보내기 전 목록에(받지 못한 것은 까닭을 입력창 위 띠에) */
  const pick = (files: File[]) => { const round = ++pickRound.current; setReading((count) => count + 1); void readPicked(files, tray).then(({ items, refused }) => { setReading((count) => Math.max(0, count - 1)); if (round !== pickRound.current) return; if (items.length) setTray((current) => [...current, ...items]); setBand(refused ?? ""); }); };
  /* 말풍선 반응 — 이 기기 대화 기록에 적는다(lib/talk/reactions.ts) */
  /** 반응 — 같은 이모지를 다시 고르면 뗀다(실측 12-23: 단 반응은 반응 줄에서 동그라미로 보인다) */
  const myReaction = (id: string, part: number) => messages.find((message) => message.id === id)?.reactions?.find((item) => item.actor === "user" && item.part === part)?.emoji;
  const reactTo = (id: string, part: number, emoji: string) => patch(id, (message) => (message.reactions?.some((item) => item.actor === "user" && item.part === part && item.emoji === emoji) ? unreact(message, part) : react(message, part, emoji, Date.now())));
  const photoShots = messages.flatMap((message) => (message.role === "user" ? (message.files ?? []).flatMap((file, index) => (file.kind === "file" ? [] : [{ messageId: message.id, index, at: message.at, name: file.name }])) : []));
  const badge = (message: TalkMessage, part: number, side: "ai" | "me") => <ReactionBadge reactions={message.reactions} part={part} side={side} onRemove={() => patch(message.id, (current) => unreact(current, part))} />;
  const reactedAt = (message: TalkMessage, part: number) => (message.reactions?.some((item) => item.part === part) ? ` ${reactedClass}` : "");
  /* 받아쓰기 — 듣는 동안(dictating) 입력창은 받아쓰기 줄 하나로 바뀌고 대화 칸은 쉰다(TalkVoice.tsx) */
  const dictation = useDictation({ draft, onDraft: setDraft, onError: setBand });
  const dictating = dictation.phase !== null;
  const onKey = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (dictating) return;
    // 누르고 있는 Enter 는 보내지 않는다 — 받아쓰기를 Enter 로 끝낸 손이 그대로 남아 방금 받아쓴 글이 보내질 수 있다
    if (event.key === "Enter" && event.repeat) { if (!window.matchMedia("(pointer: coarse)").matches && !event.shiftKey) event.preventDefault(); return; }
    // PC 는 Enter 로 보내고 Shift+Enter 로 줄을 바꾼다. 휴대폰은 Enter 가 줄바꿈이다(보내기 원으로 보낸다)
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault(); submit();
  };

  /* 상태 한 줄은 마지막 소식 뒤 15초가 지나면 지운다(멈춘 줄이 남아 있지 않게). 일의 한 줄은 작업 카드가 소식마다 바꾼다 */
  useEffect(() => { if (!activity) return; const timer = window.setTimeout(() => setActivity(""), 15_000); return () => window.clearTimeout(timer); }, [activity, activityTick]);
  /*
   * 입력창 — 한 줄이면 48 알약 한 칸, 넘치면 여러 줄(글은 위 칸 꽉 · + 와 원은 아래 줄)로 위로 커진다(5줄까지).
   * 한 줄 칸 폭에서 재 보고 정한다(여러 줄 칸에서 재면 폭이 넓어 다시 한 줄로 돌아갔다 왔다 한다)
   */
  useLayoutEffect(() => {
    const node = box.current, form = node?.form;
    if (!node || !form) return;
    node.style.height = "auto"; form.removeAttribute("data-multi");
    /*
     * 한 줄 높이는 글자 크기를 따라 잰다(2026-12-07 사이트 점검 A-61: 큰 글씨 200%에서 빈 입력창 안내 글이 한 줄 48을 넘어
     * 여러 줄 칸으로 바뀌고 + 가 아래 줄로 밀렸다). 빈 칸은 늘 한 줄 — 안내 글은 한 줄에서 말줄임(talk.module.css ::placeholder)
     */
    const style = getComputedStyle(node), lineHeight = parseFloat(style.lineHeight) || 20;
    const oneLine = Math.max(ONE_LINE, lineHeight + (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0));
    const next = draft !== "" && (draft.includes("\n") || node.scrollHeight > oneLine + 1);
    if (next) form.setAttribute("data-multi", "");
    node.style.height = next ? `${Math.min(node.scrollHeight, MAX_LINES_HEIGHT * Math.max(1, lineHeight / 20))}px` : "";
    setMulti(next);
  }, [draft, dictating]);
  /* 받아쓰기가 끝나면 — 마우스 · 글쇠로 쓰는 기기는 글 끝에서 이어 쓴다. 휴대폰은 초점을 옮기지 않는다(글쇠판이 뜨지 않아 바로 보내기를 누를 수 있게) */
  const dictated = useRef(false);
  useEffect(() => {
    const ended = dictated.current && !dictating; dictated.current = dictating;
    const node = box.current; if (!ended || !node || !window.matchMedia("(pointer: fine)").matches) return;
    node.focus({ preventScroll: true }); node.setSelectionRange(node.value.length, node.value.length);
  }, [dictating]);
  /* 새 말 · 흘러나오는 글을 따라 내려간다 — 손님이 위로 올려 읽는 중이면 그대로 둔다 */
  // 그리기 전에(useLayoutEffect) — 그린 뒤에 놓으면 그 사이 온 스크롤 사건이 늘어난 내용을 '손님이 멀어짐'으로 읽었다(13차 17)
  const pin = useCallback((node: HTMLDivElement) => { node.scrollTop = node.scrollHeight; pinned.current = node.scrollTop; }, []);
  useLayoutEffect(() => { const node = thread.current; if (node && stick.current) pin(node); }, [messages, resumeLine, acted, streaming, pin]);
  /*
   * 답이 끝난 뒤 늦게 바뀌는 자리 — 확정 답이 말풍선 여럿으로 다시 감김 · 카드가 붙음 · 글꼴 · 그림이 늦게 옴. 다음 두 그림 차례 · 글꼴 준비 · 그림 다 받음마다 붙어 있으면 다시 맨 아래로(13차 17)
   */
  useEffect(() => {
    if (streaming) return;
    const node = thread.current;
    if (!node) return;
    const again = () => { if (stick.current && thread.current) pin(thread.current); };
    let frame = requestAnimationFrame(() => { again(); frame = requestAnimationFrame(again); });
    const timer = window.setTimeout(again, 400);
    void document.fonts?.ready.then(again).catch(() => {});
    node.addEventListener("load", again, true);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); node.removeEventListener("load", again, true); };
  }, [streaming, messages, pin]);
  /*
   * 대화 칸 · 대화 줄의 크기가 바뀌면(자판이 열리고 닫힘 · 아래 탭 줄이 걷히고 돌아옴 · 보기 칩 · 늦게 뜬 그림) — 맨 아래에 붙어 있던 화면은 다시 맨 아래로.
   * 2026-12-07 운영 iOS: 보기 칩을 낸 뒤 자판이 바뀌자 칩이 입력창 뒤에 반쯤 가렸다(칸만 작아지고 스크롤 자리는 그대로). 규칙: scripts/ui-rules.d/talk-bottom-visible.mjs
   */
  useEffect(() => {
    const node = thread.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => { if (stick.current) pin(node); });
    watch.observe(node);
    if (node.firstElementChild) watch.observe(node.firstElementChild);
    return () => watch.disconnect();
  }, [pin]);
  const onScroll = () => {
    const node = thread.current; if (!node) return;
    const next = stickAfterScroll({ scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight, pinned: pinned.current, stick: stick.current });
    stick.current = next.stick; setAway(!stick.current);
    if (next.repin) pin(node); else if (next.stick) pinned.current = node.scrollTop; else pinned.current = null;
    if (stick.current) setMark(null); else setMark((was) => was ?? answerMark(messages, streaming));
  };
  const latest = () => { const node = thread.current; if (!node) return; stick.current = true; pinned.current = node.scrollTop; setAway(false); setMark(null); node.scrollTo({ top: node.scrollHeight, behavior: "smooth" }); };
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(Boolean(sheet || attach), () => { setSheet(null); setAttach(false); });
  useEffect(() => {
    if (!sheet && !attach) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { setSheet(null); setAttach(false); } };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [sheet, attach]);

  /*
   * 일 카드에 적어 둔다 — 시작한 작업 번호 · 손님에게 새 일이 생긴 때(at) · 끝난 결과. 새로 열어도 같은 작업 · 같은 자리로 남는다.
   * 일이 막 끝났으면 숨은 결과 차례를 줄 세운다 — 서버가 작업 서버에서 결과를 읽어 AI 가 말로 전한다(작업 하나에 한 번 · 기기 기록에 남아 새로 열어도 다시 묻지 않는다)
   */
  /* 전화 대행 카드의 답 · 진행 · 결과를 적어 둔다 — 끝났으면 결과 한 마디를 AI 말풍선으로(app/plan/talk/TalkCall.tsx) */
  const saveCall = useCallback((cardId: string, change: CallPatch, say?: string) => {
    update((current) => [...patchCallCard(current, cardId, change), ...(say ? [{ id: uid(), role: "assistant" as const, text: say, at: Date.now() }] : [])]);
    pushServerTalk(plan.current, { messages: all.current.filter((message) => message.cards?.some((card) => card.id === cardId) || (say && message.text === say)) });
    if (say) stick.current = true;
  }, [update]);
  /* 연락 방법 카드의 고름 · 연 방법을 적어 둔다 — AI 대신 걸기를 고르면 그 자리가 예전 전화 카드(app/plan/talk/TalkContact.tsx) */
  const saveContact = useCallback((cardId: string, change: ContactPatch) => {
    update((current) => patchContactCard(current, cardId, change));
    pushServerTalk(plan.current, { messages: all.current.filter((message) => message.cards?.some((card) => card.id === cardId)) });
  }, [update]);
  /* 문자 · 알림톡 · 서명 요청 카드의 답 · 결과를 적어 둔다 — 결과 한 줄은 AI 말풍선으로(app/plan/talk/TalkOutbound.tsx) */
  const saveOutbound = useCallback((cardId: string, change: OutboundPatch, say?: string) => {
    update((current) => [...patchOutboundCard(current, cardId, change), ...(say ? [{ id: uid(), role: "assistant" as const, text: say, at: Date.now() }] : [])]);
    pushServerTalk(plan.current, { messages: all.current.filter((message) => message.cards?.some((card) => card.id === cardId) || (say && message.text === say)) });
    if (say) stick.current = true;
  }, [update]);
  /* 결과 차례를 줄 끝에 세운다 — 맡아 두었다 세우면 시각은 세우는 때(카드 · 손님 말풍선 뒤) */
  const queueReport = useCallback((notice: TalkMessage) => {
    const report = { ...notice, at: Math.max(notice.at, Date.now()) };
    update((current) => [...current, report]);
    queue.current.push(report.id); setWaiting([...queue.current]); stick.current = true;
    void pump();
  }, [pump, update]);
  /* 답하는 중인 일 카드 — 승인 · 선택을 누른 때부터 그 카드가 대화 기록에 들어갈 때까지(실패하거나 오래 걸리면 놓는다) */
  const reports = useRef(createReportHold());
  const holdTimers = useRef(new Map<string, number>());
  const releaseReport = useCallback((cardId?: string) => {
    if (!cardId) return;
    window.clearTimeout(holdTimers.current.get(cardId)); holdTimers.current.delete(cardId);
    const notice = reports.current.release(cardId);
    if (notice) queueReport(notice);
  }, [queueReport]);
  const holdReport = useCallback((cardId: string, on: boolean) => {
    if (!on) { releaseReport(cardId); return; }
    reports.current.hold(cardId);
    window.clearTimeout(holdTimers.current.get(cardId));
    holdTimers.current.set(cardId, window.setTimeout(() => releaseReport(cardId), REPORT_HOLD_MS));
  }, [releaseReport]);
  const saveWork = useCallback((cardId: string, patch: WorkPatch) => {
    const before = all.current.flatMap((message) => message.cards ?? []).find((card) => card.id === cardId);
    // 작업 서버 상태(걸음)는 생각하는 중 덩어리로 바꿔 적는다 — 바뀐 것이 하나도 없으면 적지 · 올리지 않는다(lib/talk/thinking.ts)
    const change = workPatchOf(before, patch, Date.now());
    if (!change) return;
    update((current) => current.map((message) => (message.cards?.some((card) => card.id === cardId) ? { ...message, cards: message.cards.map((card) => (card.id === cardId && card.kind === "work" ? { ...card, ...change } : card)) } : message)));
    // 서버 기록에도 — 일 카드의 작업 번호 · 결과는 화면이 작업 서버에서 받는다(다른 기기에서도 같은 카드로)
    const holder = all.current.find((message) => message.cards?.some((card) => card.id === cardId));
    if (holder) pushServerTalk(plan.current, { messages: [holder] });
    const runId = change.runId ?? (before?.kind === "work" ? before.runId : undefined);
    if (!change.outcome || before?.kind !== "work" || before.outcome || !runId || all.current.some((message) => message.report?.runId === runId)) return;
    // site: 결과 링크 카드의 사이트(일 카드의 시작 주소 · 설명서 사이트 → 첫 화면 주소만 — lib/talk/result-link.ts)
    const site = workSite(before);
    const notice: TalkMessage = { id: uid(), role: "user", text: TALK_REPORT_SAID, at: Math.max(Date.now(), change.at ?? 0) + 1, report: { runId, ...(site ? { site } : {}) } };
    // 손님이 이 일의 카드에 답하는 중이면(그 카드가 아직 대화 기록에 들어가기 전) 결과 차례는 맡아 둔다 — 카드가 들어간 뒤 세운다(lib/talk/kept-place.ts ReportHold)
    if (!reports.current.stash(cardId, notice)) queueReport(notice);
  }, [queueReport, update]);

  /*
   * 승인 카드에 답이 받아졌다(참고 앱 실측 §4) — 그 카드를 '답한 승인 카드'(회색 + ✓, 질문 말풍선 그대로)로 대화에 남기고, 고른 뜻을 손님 말풍선으로 하나 더한다.
   * 이 말풍선은 AI 에게 보내지 않는다(답은 이미 작업 서버가 받았다 — 같은 답을 AI 가 또 넘기지 않게, 말 한 번 값이 들지 않게). 다음 차례의 지난 대화에는 들어간다.
   * 작업 서버가 받은 말이라 '읽음'을 붙인다. 썸네일은 이 기기 메모리에만(rememberApprovalThumb).
   */
  /*
   * 실시간 순서 = 다시 읽은 순서 — 기록으로 넘긴 카드 · 말풍선은 아직 떠나지 않은 결과 차례 앞에 넣고(keptPlace) 그 순간 서버에 올린다(서버 순서 번호도 같은 차례).
   * 그다음 이 일의 맡아 둔 결과 차례를 세운다(releaseReport). 규칙 시험: scripts/talk-live-order.test.ts
   */
  const sentAway = useCallback((message: TalkMessage) => message.seq !== undefined || message.id === flying.current, []);
  const keepInTalk = useCallback((items: TalkMessage[], from?: string) => {
    update((current) => { const place = keptPlace(current, sentAway); return [...current.slice(0, place), ...items, ...current.slice(place)]; });
    pushServerTalk(plan.current, { messages: items });
    stick.current = true;
    releaseReport(from);
  }, [releaseReport, sentAway, update]);
  const approved = useCallback((card: AgentApproved, from?: string) => {
    const at = Date.now(), cardId = uid(), said: TalkMessage = { id: uid(), role: "user", text: card.said ?? approvalSaid(card.verb, card.chosen), at: at + 1 };
    if (card.thumb) rememberApprovalThumb(cardId, card.thumb);
    if (shots.current && card.thumb) keepCapture({ cardId, title: card.title, image: card.thumb, planId: plan.current });
    const kept: TalkCard = { kind: "approval", id: cardId, title: card.title, line: "", ...(card.emoji ? { emoji: card.emoji } : {}), ...(card.site ? { site: card.site } : {}), pairs: card.pairs ?? [], verb: card.verb, question: card.question, chosen: card.chosen };
    // 단계 카드(열기 · 누르기 · 채우기)의 [취소] — 그 걸음만 하지 않고 일은 이어 간다는 한 줄(lib/agent/run/approval.ts declinedStepLine). AI 에게는 보내지 않는다
    const after = card.chosen === "decline" ? declinedStepLine(card.verb) : null;
    keepInTalk([{ id: uid(), role: "assistant", text: "", at, cards: [kept] }, said, ...(after ? [{ id: uid(), role: "assistant" as const, text: after, at: at + 2 }] : [])], from);
    setSeen(said.id);
  }, [keepInTalk]);
  /*
   * 선택지 카드에 답이 받아졌다 · 화면 넘겨받기가 끝났다(참고 앱 실측 명세 10 §4-2 · §4-3) — 그 카드를 대화 기록에 남긴다.
   * 선택지면 고른 보기 글을 손님 말풍선으로 하나 더한다(승인 카드와 같이 AI 에게는 보내지 않는다 — 답은 이미 작업 서버가 받았다). 브라우저 카드는 '만료' 모양으로만 남는다.
   */
  const kept = useCallback((card: AgentKept, from?: string) => {
    const at = Date.now(), cardId = uid();
    if (card.kind === "said") { keepInTalk([{ id: uid(), role: "assistant", text: card.text, at }], from); return; }
    const said: TalkMessage | null = card.kind === "choice" ? { id: uid(), role: "user", text: card.options.find((option) => option.id === card.chosen)?.label ?? "", at: at + 1 } : null;
    if (card.kind === "browser" && card.thumb) rememberApprovalThumb(cardId, card.thumb);
    if (shots.current && card.kind === "browser" && card.thumb) keepCapture({ cardId, title: card.title, image: card.thumb, planId: plan.current });
    const view: TalkCard = card.kind === "choice" ? { kind: "choice", id: cardId, title: card.title, line: "", question: card.question, options: card.options, chosen: card.chosen } : card.kind === "vault_login" ? { kind: "vault_login", id: cardId, title: card.title, line: "", site: card.site, state: card.state } : browserTalkCard(card, cardId, from);
    // 넘겨받기가 끝난 그 순간 결과 차례가 먼저 줄을 섰을 수 있다 — 카드는 아직 떠나지 않은 그 차례 앞에(카드 → AI 의 결과 말 순서, lib/talk/kept-place.ts)
    keepInTalk([{ id: uid(), role: "assistant", text: "", at, cards: [view] }, ...(said?.text ? [said] : [])], from);
    if (said?.text) setSeen(said.id);
  }, [keepInTalk]);

  const payOpened = usePayOpened();
  const empty = ready && !messages.length;
  const last = messages.at(-1);
  /* 맡긴 일 가운데 아직 끝나지 않은 것 — 일 지킴이 · 상태 한 줄 · 이어 하기 판단이 같이 쓴다 */
  const unfinished = messages.flatMap((message) => message.cards ?? []).flatMap((card) => (card.kind === "work" && card.runId && !card.outcome ? [{ cardId: card.id, runId: card.runId }] : []));
  /* 이어 하기 한 줄 — 들어올 때 한 번, 말이 될 때만(이번 방문에 보냈으면 · 기다리는 중 · 도는 일 · 칩 · 사업 뒤 다른 말이면 없음) */
  const resume = ready ? resumeForVisit({ line: resumeLine, thread: messages, acted, busy: Boolean(streaming || waiting.length), working: unfinished.length > 0 || Boolean(workLine?.text) }) : null;
  // 이어 하기 줄이 보일 때는 그 단추 하나만(보기 칩이 있으면 줄이 뜨지 않는다 — resumeForVisit)
  const chips = last && last.role === "assistant" && !streaming && !waiting.length && !resume ? talkFailChips(last, CONTINUE) : null;
  /* 첫 대화(고정 글) — 기록이 아니라 그릴 때만 맨 앞에 붙인다. 시각은 첫 말 바로 앞(대화가 비어 있으면 화면을 연 때) */
  const introAt = (messages.find((message) => !message.report && !message.again)?.at ?? openedAt) - INTRO_IDS.length;
  const view = ready ? [...introMessages(introAt), ...messages] : messages;
  /* 읽음 · 전송 상태 — 손님 말 아래 오른쪽 한 줄. 그 뒤로 AI 답 글 · 카드가 오면 사라진다(끊겨 못 보낸 말은 계속 '전송 안 됨') */
  const lastSpoken = view.findLastIndex(spoke);
  const receipt = (message: TalkMessage, index: number) => message.sendError ? "전송 안 됨"
    : waiting.includes(message.id) ? "차례를 기다려요"
    : index < lastSpoken ? null
    : message.id === seen ? "읽음" : message.id === sending ? "전송됨" : null;
  /* 날짜 · 시각 줄 — 보이는 말(숨은 결과 차례 제외) 사이가 30분 넘게 비거나 날짜가 바뀌면 그 무리 맨 위에 한 번 */
  const shownAt = view.filter((message) => !message.report && !message.again);
  const when = new Map(shownAt.flatMap((message, index) => { const line = whenLine(message.at, index ? shownAt[index - 1].at : null, Date.now()); return line ? [[message.id, line] as const] : []; }));
  /* 일 · 값 요약 · 서류 카드 가운데 마지막 하나만 살아 있다(서버 작업 하나에 화면 하나). 알림 링크(?run=)로 연 작업은 지난 것이어도 붙는다 */
  const lastWork = messages.flatMap((message) => message.cards ?? []).filter((card) => card.kind === "work" || card.kind === "task" || card.kind === "documents").at(-1)?.id;
  // 지역 고르기 카드는 뒤에 손님 말이 없는 마지막 한 장만 살아 있다(lib/providers/region-card.ts)
  const regionLive = liveRegionCard(messages);
  const isLive = (card: TalkCard) => card.kind === "region" ? card.id === regionLive : (card.kind !== "work" && card.kind !== "task" && card.kind !== "documents") || card.id === lastWork || (card.kind === "work" && !!openRun && card.runId === openRun);
  /*
   * 시간 순서 — 일 카드에서 손님에게 새 일이 생겼으면(at: 승인 요청 · 끝) 그 카드는 그때까지 나온 말 아래에 놓는다.
   * 카드를 낸 말보다 뒤에 손님이 한 말(예: "본인 정보를 맡겼어요")이 있고 요청이 그 뒤에 왔다면, 요청 카드는 그 말 아래다.
   */
  // 도는 일은 새 걸음이 올 때마다 맨 아래로(덩어리가 늘 대화 맨 아래에서 자란다 — lib/talk/thinking.ts workPlaceAt). 카드는 늘 보이는 말 아래(숨은 말 아래로 가면 카드도 사라진다 — lib/talk/card-places.ts)
  const { moved, movedOut } = cardPlaces(messages, { placeAt: (card) => { const placeAt = workPlaceAt(card); return placeAt; }, hidden: (message) => Boolean(message.report || message.again || (message.id !== streaming && isSilentAnswer(message))) });
  const rest = restStates(messages, payOpened.ids);
  /*
   * 알림 허용 질문이 뜨는 때 — 한 표(lib/push/ask-moment.ts). 일이 끝난 뒤 · 키보드 · 기다리는 카드 · 답 만드는 중이 없을 때 한 번(scripts/push-ask-moment.test.ts).
   * 2026-12-06 운영: 일을 맡기자마자(도는 중 · 키보드가 뜬 채로) 전체 화면 질문이 덮었다. 한 번 보이면 그대로 둔다(키보드가 떠도 사라지지 않는다)
   */
  const keyboardUp = useTyping();
  const workCards = messages.flatMap((message) => message.cards ?? []).flatMap((card) => (card.kind === "work" ? [card] : []));
  const workState = unfinished.length || (workCards.length && !workCards.at(-1)?.outcome) ? "running" : workCards.length ? "ended" : "none";
  const moment = pushAskMoment({ work: workState, keyboard: keyboardUp, cardWaiting: [...rest.values()].some((item) => item.state === "waiting"), replying: Boolean(streaming || waiting.length || sending) });
  const [askPush, setAskPush] = useState(false);
  useEffect(() => { if (moment.answer === "show") setAskPush(true); }, [moment.answer]);
  /* 생각하는 중 덩어리를 어디에 그릴지 — 한 곳(lib/talk/thinking.ts). 위로 올라오던 한 줄(전화 · 줄 서기)도 덩어리가 없으면 대화 맨 아래 덩어리로 */
  const thinking = thinkingPlan(messages, { streaming, busy: new Set([...waiting, ...(sending ? [sending] : [])]), line: workLine?.text ?? null, calling: messages.some((message) => message.cards?.some((card) => card.kind === "call" && Boolean(card.live) && !card.ended)), writing: talkWriting(messages, streaming), now: Date.now() });
  const cardView = (card: TalkCard) => {
    const view = <TalkCardView key={card.id} pushAsk={askPush} rest={rest.get(card.id)} onRestOpened={payOpened.add} card={card} live={isLive(card)} hasPlan={hasPlan} onOpen={setSheet} onPlanReady={() => setHasPlan(true)} onWork={saveWork} onSay={send} onLine={setWorkLine} onApproved={(answered) => approved(answered, card.id)} onKept={(answered) => kept(answered, card.id)} onHold={(on) => holdReport(card.id, on)} reopened={card.kind === "browser" && reopenAsked(messages, card.id)} ended={card.kind === "browser" ? browserCardEnded(messages, card) : undefined} onCall={saveCall} onOutbound={saveOutbound} onContact={saveContact} />;
    const shown = card.kind === "work" && openRun && card.runId === openRun ? <div key={card.id} data-talk-open-run>{view}</div> : view;
    // 맡긴 일의 생각하는 중 덩어리는 그 일 카드 바로 앞 — 승인 · 선택 카드는 일 카드 자리에서 나오므로 덩어리 아래에 온다
    const block = thinking.work.get(card.id);
    return block ? <Fragment key={card.id}><TalkThinkingBlock view={block} />{shown}</Fragment> : shown;
  };
  /** 손님 말에서 되돌리기를 고를 수 있는가 — 손님 말이면 늘(실측 3-7 · 보내기 실패한 말은 부르는 쪽이 뺀다), 답을 기다리는 중이 아닐 때. 확인 문구를 돌려준다 */
  const rewindAsk = (id: string) => (waiting.length || streaming ? undefined : rewindTo(messages, id)?.confirm ?? REWIND_BODY);
  const after = (message: TalkMessage) => { const cards = moved.get(message.id); return cards ? <div key={`${message.id}-moved`} className={styles.turn} data-side="ai" data-talk-moved>{cards.map(cardView)}</div> : null; };
  const introPick = messages.find((message) => message.id === INTRO_PICK_ID)?.text ?? null;
  /* 링크 미리보기 — 말 안의 첫 주소 하나, 그 주소가 든 말풍선 다음(손님 · AI 둘 다 · 흘러나오는 중에는 아직) */
  const linkAfter = (text: string, message: TalkMessage) => { if (!extras || streaming === message.id) return null; const url = firstLink(text); return url && firstLink(message.text) === url ? <TalkLinkPreview key={`${message.id}-link`} url={url} /> : null; };
  const shownBand = cut ? TALK_MESSAGES.unsent : band;
  // 띠 링크 — 서버가 실어 준 것(하루 한도), 없으면 실패 표가 그 띠 글에 정해 둔 것(동의 안 함 → 내 설정의 AI 동의). 다시 열어 띠만 남았을 때도 글로 찾는다(lib/talk/fail-table.ts talkFailBandLink)
  const shownLink = bandLink && bandLink.for === shownBand ? bandLink : talkFailBandLink(shownBand);
  /* 새 답 알약 — 위로 올린 뒤 새로 보인 첫 말풍선(lib/talk/new-answer.ts) */
  const fresh = away && mark ? newAnswerPreview(messages, streaming, mark) : null;

  /* 일하는 중인가 — AI 차례가 돌거나 맡긴 일이 돌 때. 머리줄에는 이름 알약만 뜬다(진행 글은 대화 안 덩어리 — 2026-12-06 사장님 결정) */
  const working = Boolean(activity || workLine?.text || (watchLine && unfinished.some((run) => run.runId === watchLine.runId)));

  return <TalkFrame title={title || "대화"} state={empty ? "empty" : "thread"} sheet={!!sheet} working={working} planId={planId}>
    <div className={styles.stage}>
      {/* 대화 칸 — 결과물 시트는 이 칸 안에서 열린다. 입력창은 칸 아래에 따로 있어 가려지지 않는다 */}
      <div className={styles.room} inert={dictating}>
        <div className={styles.thread} ref={thread} onScroll={onScroll} data-talk-thread>
          <div className={styles.lines} aria-live="polite">
            {view.flatMap((message, index) => {
              if (message.report) return [];
              // 줄 세웠던 부탁을 다시 보낸 숨은 차례 — 손님 말풍선은 처음 그 말 하나
              if (message.again) return [];
              // 할 말 없는 답(예전 기록의 '(답장 없음)' · 빈 답 포함)은 말풍선도 생각 줄도 그리지 않는다 — 흐르는 중인 답은 그린다(lib/talk/no-reply.ts)
              if (message.id !== streaming && isSilentAnswer(message)) return [];
              const said = receipt(message, index);
              // 말풍선 → 카드 자리 — 말 앞 카드(결과 표) · 말풍선 아래 카드(가격 비교 첫 줄 아래) · 말 뒤 카드 한 곳(lib/talk/result-cards.ts turnCards)
              const bubbles = message.role === "user" ? [] : (streaming === message.id && !message.parts ? settledBubbles(message.text, { keepBold: true }) : talkBubbles(message.text, message.parts, { keepBold: true }));
              const split = turnCards(message.cards ?? [], bubbles);
              const typing = streaming === message.id && !message.text.trim() && !message.cards?.length;
              const top = thinking.top.get(message.id);
              return [when.has(message.id) ? <p key={`${message.id}-when`} className={styles.when} data-talk-when>{when.get(message.id)}</p> : null,
              top ? <TalkThinkingBlock key={`${message.id}-thinking`} view={top} toolUsed={streaming === message.id && toolUsed} /> : null, message.role === "user"
              ? <div key={message.id} className={styles.mine} data-side="me" data-talk-id={message.id}>
                  {message.from && <p className={styles.from} data-talk-from=""><span>{TALK_FROM_LINE[message.from.kind]}</span><i>, </i><b>{message.from.title}</b></p>}
                  {message.files?.length ? <TalkFiles messageId={message.id} files={message.files} at={message.at} onOpen={(start) => setExtra({ kind: "viewer", ...start })} /> : null}
                  {(message.text || message.replyTo || !message.files?.length) && <p className={`${styles.me}${reactedAt(message, 0)}`} data-talk-message="user" data-talk-bubble="" data-queued={waiting.includes(message.id) ? "" : undefined} data-unsent={message.sendError ? "" : undefined} {...press({ id: message.id, text: message.text, role: "user", part: 0, rewind: message.sendError ? undefined : rewindAsk(message.id) })}>
                    {message.replyTo && <span className={styles.quote} data-talk-reply-quote>{message.replyTo.text}</span>}
                    {message.text}
                    {badge(message, 0, "me")}
                  </p>}
                  {linkAfter(message.text, message)}
                  {said && <p className={styles.receipt} data-talk-receipt>{said}</p>}
                </div>
              : <div key={message.id} className={styles.turn} data-side="ai" data-talk-message="assistant" data-talk-id={message.id} data-talk-intro={isIntro(message.id) ? "" : undefined} data-failed={message.failed ? "" : undefined} data-typing={typing ? "" : undefined}>
                  {/* 맡긴 일의 결과 — 표 카드가 말(맺음 글)보다 먼저(lib/talk/result-cards.ts turnCards) */}
                  {split.before.map(cardView)}
                  {bubbles.map((bubble) => ({ bubble, text: bubble.replace(/\*\*/g, "") })).flatMap(({ bubble, text }, n) => [<p key={n} className={`${styles.ai}${reactedAt(message, n)}`} data-talk-bubble="" {...(streaming === message.id ? {} : press({ id: message.id, text, role: "assistant", part: n }))}>{boldOnce(bubble).map((piece, k) => (piece.bold ? <strong key={k}>{boundText(piece.text, "bubble")}</strong> : <Fragment key={k}>{boundText(piece.text, "bubble")}</Fragment>))}{badge(message, n, "ai")}</p>, linkAfter(text, message), ...(split.at.get(n) ?? []).filter((card) => !movedOut.has(card.id)).map(cardView)])}
                  {split.after.filter((card) => !movedOut.has(card.id)).map(cardView)}
                </div>,
              message.id === INTRO_IDS[1] ? <AutonomyChoice key="intro-choice" answered={introPick} onPicked={picked} /> : null,
              after(message)]; })}
            {thinking.extra && <TalkThinkingBlock key={thinking.extra.key} view={thinking.extra} />}
            {chips && <div className={styles.chips} data-side="ai" data-chip-kind={last?.failed || last?.cut ? "again" : last?.choices?.length ? "choices" : "next"} data-talk-choices>{chips.map((text) => <button key={text} type="button" className={styles.chip} onClick={() => send(text)}>{text}</button>)}</div>}
            {resume && <div className={styles.resume} data-side="ai" data-talk-resume>
              <p><span>여기까지 했어요</span>{resume.done}. 다음은 <b>{resume.next}</b>예요.</p>
              <TalkPill onClick={() => send(resume.say)}>{resume.next}</TalkPill>
            </div>}
          </div>
        </div>

        {/* 위로 올려 읽는 중 — 그사이 새 답이 오면 입력창 위 알약(얼굴 + 답 첫머리 · 실측 10 §12-2), 아니면 ∨ 원. 둘 다 누르면 맨 아래로 */}
        {away && (fresh ? <TalkNewAnswer text={fresh.text} onOpen={latest} /> : <button type="button" className={styles.latest} aria-label="최신 대화로" onClick={latest} data-talk-latest><ChevronDown aria-hidden="true" /></button>)}

        {menu && <TalkMenu target={menu} current={myReaction(menu.id, menu.part ?? 0)} onReply={(next) => { setReply(next); box.current?.focus(); }} onRewind={rewind} onReact={reactTo} onMore={(target) => setExtra({ kind: "emoji", target })} onSelect={(target) => setExtra({ kind: "select", target })} onClose={() => setMenu(null)} />}
        {extra?.kind === "emoji" && <EmojiSheet current={myReaction(extra.target.id, extra.target.part ?? 0)} onPick={(emoji) => { reactTo(extra.target.id, extra.target.part ?? 0, emoji); setExtra(null); }} onClose={() => setExtra(null)} />}
        {extra?.kind === "select" && <SelectOverlay target={extra.target} onClose={() => setExtra(null)} />}
        {extra?.kind === "viewer" && <TalkImageViewer shots={photoShots} start={Math.max(0, photoShots.findIndex((shot) => shot.messageId === extra.messageId && shot.index === extra.index))} onClose={() => setExtra(null)} />}

        {/* 결과물 시트 — 아래에서 올라온다. 대화방을 떠나지 않고, 입력창은 그대로 남는다 */}
        {sheet && <>
          <button type="button" className={styles.scrim} aria-label="닫기" onClick={() => setSheet(null)} />
          <section className={styles.sheet} aria-label={sheet.title} data-talk-sheet>
            <span className={styles.sheetHandle} aria-hidden="true" data-talk-sheet-handle />
            <header><strong>{sheet.title}</strong><button type="button" className={styles.close} aria-label="닫기" onClick={() => setSheet(null)}><X aria-hidden="true" /></button></header>
            <iframe src={sheet.href} title={sheet.title} />
          </section>
        </>}
      </div>

      {/* 보내기 실패 · 거절 — 입력창 바로 위 가로 꽉 찬 회색 띠(글 끝에 링크: 하루 한도 [사용량 보기] · 동의 안 함 [동의하기]) */}
      {shownBand && <p className={styles.band} role="status" data-talk-band><CircleAlert aria-hidden="true" /><span>{shownBand}{shownLink && <>{" "}<Link href={shownLink.href} data-talk-band-link="" onClick={() => { keepTalkDraft(tabStorage(), plan.current, draft, Date.now(), account); }}>{shownLink.label}</Link></>}</span></p>}

      {/* 입력창 — 어떤 상태에서도 열려 있다(막거나 숨기지 않는다). 답을 기다리는 동안 보낸 말은 줄을 선다 */}
      <div className={styles.dock}>
        {reply && <p className={styles.replying} data-talk-replying><span>{reply.role === "user" ? "내 말" : "오늘창업"}에 답장 · {reply.text}</span><button type="button" aria-label="답장 취소" onClick={() => setReply(null)}><X size={16} aria-hidden="true" /></button></p>}
        {/* 첨부(+) — 입력창 위 작은 상자(실측 3-11 · TalkAttachMenu) */}
        {attach && <TalkAttachMenu planId={planId} pickable={extras} onPick={pick} onClose={() => setAttach(false)} />}
        <form className={styles.composer} data-talk-composer onMouseDown={keepTyping} data-multi={multi ? "" : undefined} data-tray={tray.length || reading ? "" : undefined} data-dictating={dictating ? "" : undefined} onSubmit={(event) => { event.preventDefault(); if (!dictating) submit(); }}>
          <TalkAttachTray items={tray} reading={reading} onRemove={(ids) => setTray((current) => current.filter((item) => !ids.includes(item.id)))} onCancel={() => { pickRound.current += 1; setReading(0); }} />
          {!dictating && <button type="button" className={styles.plus} aria-label="첨부" aria-expanded={attach} onClick={() => setAttach((open) => !open)}><Plus aria-hidden="true" /></button>}
          <textarea ref={box} value={draft} rows={1} maxLength={TALK_LIMITS.message} aria-label="메시지" enterKeyHint="send" readOnly={dictating}
            placeholder={dictating ? tr("talk.dictate.hint") : reply ? "답장 쓰기" : chips ? "답하거나, 궁금한 걸 물어보세요" : "무엇이든 물어보세요"}
            onChange={(event) => setDraft(event.target.value)} onKeyDown={onKey} onFocus={() => setAttach(false)} />
          {dictating ? <TalkDictationBar dictation={dictation} /> : <TalkMic dictation={dictation} />}
          {/* 빈 칸의 검정 원 = 음성 대화(enter_voice_call) — 음성 대화 스위치가 켜진 운영자만. 글을 쓰면 보내기 원으로 돌아간다 */}
          {dictating ? null : voiceCall && !draft.trim() && !tray.length
            ? <button type="button" className={styles.send} aria-label="음성 대화" data-on="" data-call-action="enter_voice_call" onClick={() => setCallAction((last) => ({ id: (last?.id ?? 0) + 1, act: { kind: "enter_voice_call", with_video: false } }))}><AudioLines aria-hidden="true" /></button>
            : <button type="submit" className={styles.send} aria-label="보내기" data-on={draft.trim() || tray.length ? "" : undefined}><ArrowUp aria-hidden="true" /></button>}
        </form>
      </div>
    </div>
    {/* 아직 끝나지 않은 일마다 지킴이 하나 — 알림 · 실시간 통로 없이도 진행 한 줄과 끝난 결과가 온다(TalkRunWatch) */}
    {ready && unfinished.map((run) => <TalkRunWatch key={run.cardId} cardId={run.cardId} runId={run.runId} onWork={saveWork} onLine={onWatchLine} />)}
    {/* 카드 없이 줄 앞에 선 일(다른 기기에서 시작 등) — 끝나면 줄 선 부탁을 다시 보낸다 */}
    {ready && lineRuns.map((runId) => <TalkRunWatch key={`${LINE_WATCH}${runId}`} cardId={`${LINE_WATCH}${runId}`} runId={runId} onWork={lineEnded} onLine={quietLine} />)}
    {voiceCall && <TalkVoiceCall preview={voiceCall.preview} ask={voiceAsk} action={callAction} />}
  </TalkFrame>;
}
