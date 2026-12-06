import { cadenceFromDates, kstDayNumber } from "./cadence";
import { addressDomain, isPersonalDomain, registrableDomain } from "./mail-filter";
import type { StaffMapLimits } from "./config";
import type { Cadence, EvidenceKind, FileKind, PeopleKind, SourceFile, SourceMail } from "./types";

/*
 * 묶기 — 코드가 한다(AI 없이). 메타데이터(파일 이름 · 종류 · 날짜 · 폴더, 메일 제목 · 주고받은 곳)만으로 되풀이 묶음을 만든다.
 *   ① 이름을 낱말로 자르고, 날짜 · 번호 · 판 표시(최종 · 사본 · v2 · (1)) · 빈 이름(제목 없는 문서)과 아는 사람 이름을 뺀다
 *   ② 낱말마다 몇 개의 파일(메일)에 나오는지 센다. 이름에서 가장 많이 나오는 낱말이 그 자료의 열쇠(발주서_가나상사_12월1주 → 발주서)
 *      거래처 · 손님 이름처럼 몇 번만 나오는 낱말은 열쇠가 되지 못한다 — 업종마다 규칙을 두지 않고 세기 하나로
 *   ③ 열쇠가 없는 파일은 폴더로 묶는다(같은 폴더에 되풀이로 쌓이는 것)
 *   ④ 메일 묶음의 열쇠가 파일 묶음 열쇠를 품거나 품기면 한 묶음으로(발주 메일 + 발주서 시트)
 *   ⑤ 서로 다른 날이 minRepeats 번 이상인 묶음만 남긴다. 점수 = 횟수 × 최근일수록 × (내가 답한 묶음 · 첨부 있는 메일이면 더) — 위에서 clustersMax 개
 * 사람은 이름 · 주소가 아니라 종류별 수만(같은 회사 사람 · 바깥 회사(도메인 수) · 개인 메일 쓰는 사람).
 */
export type Cluster = {
  key: string;
  /** AI 에게 주는 힌트 — 묶음에서 자주 나온 낱말(셋까지 · 사람 이름 뺀 것) */
  words: string[];
  files: SourceFile[];
  mails: SourceMail[];
  cadence: Cadence;
  days: number[];
  lastOn: string;
  nextOn: string | null;
  evidence: Array<{ kind: EvidenceKind; count: number }>;
  total: number;
  people: Array<{ kind: PeopleKind; count: number }>;
  /** 내가 답한 묶음 · 첨부 있는 메일 몫(0~1) — 점수에만 */
  replied: number;
  attached: number;
  score: number;
};

const VERSION_WORDS = new Set([
  "최종", "최최종", "진짜최종", "수정", "수정본", "사본", "복사본", "copy", "final", "draft", "초안", "new", "새", "old", "백업", "backup", "임시", "temp", "tmp",
  "제목", "없는", "제목없는", "untitled", "문서", "document", "doc", "스프레드시트", "spreadsheet", "sheet", "시트", "프레젠테이션", "presentation", "슬라이드", "slide",
  "파일", "file", "image", "img", "사진", "photo", "스크린샷", "screenshot", "scan", "스캔", "kakaotalk", "카카오톡", "다운로드", "download",
  "re", "fw", "fwd", "답장", "전달", "회신", "자동", "안녕하세요", "감사합니다", "드립니다", "입니다", "합니다", "부탁드립니다", "요청드립니다", "관련", "건", "the", "and", "for", "of",
  // 날짜 낱말(숫자가 떨어져 남은 것) · 어느 일에나 붙는 동사 — 이것이 열쇠가 되면 서로 다른 일이 한 묶음이 된다
  "주차", "분기", "회차", "반기", "월분", "년도", "연도", "오늘", "내일", "이번", "지난", "다음", "이번주", "다음주",
  "요청", "확인", "부탁", "송부", "공유", "보내", "보냅니다", "드림", "올림", "안내", "알림", "please", "check", "request", "fyi",
]);
const DATE_WORD = /^(?:\d+(?:년|월|일|주|주차|차|분기|회|호|번|기|반기|q\d?)?|q\d|\d+[-./]\d+(?:[-./]\d+)?|v\d+(?:\.\d+)*|\(\d+\)|월|화|수|목|금|토|일|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*|오전|오후|am|pm)$/i;
const TAIL = /(?:입니다|합니다|드립니다|드려요|해요|이에요|예요|요청|에서|으로|에게|님께|님|을|를|은|는|이|가|의|에|과|와|도)$/;

/** 이름 → 낱말(소문자 · 확장자 · 날짜 · 판 표시 · 아는 이름 뺀 것) */
export function wordsOf(name: string, names: ReadonlyArray<string> = []): string[] {
  let text = name.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, "");
  for (const person of names) if (person.length >= 2) text = text.split(person.toLowerCase()).join(" ");
  const out: string[] = [];
  for (let word of text.split(/[\s_\-.,()[\]{}<>/\\|:;'"!?~@#$%^&*+=·…]+/)) {
    word = word.replace(/^\d+(?=[가-힣])/, "").replace(/(?<=[가-힣])\d+.*$/, "");
    if (word.length > 2) word = word.replace(TAIL, "");
    if (word.length < 2 || DATE_WORD.test(word) || VERSION_WORDS.has(word) || /^\d/.test(word)) continue;
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

/** 낱말마다 몇 개의 이름에 나오나 */
function frequency(lists: ReadonlyArray<string[]>): Map<string, number> {
  const df = new Map<string, number>();
  for (const words of lists) for (const word of words) df.set(word, (df.get(word) ?? 0) + 1);
  return df;
}
/** 이름 하나의 열쇠 — 가장 자주 나오는 낱말(같으면 앞에 있는 것). 두 번 이상 나온 낱말만 */
function keyWord(words: string[], df: Map<string, number>): string | null {
  let best: string | null = null, bestCount = 1;
  for (const word of words) { const n = df.get(word) ?? 0; if (n > bestCount) { best = word; bestCount = n; } }
  return best;
}

const FILE_EVIDENCE: Record<FileKind, EvidenceKind> = { doc: "doc", sheet: "sheet", slide: "slide", pdf: "pdf", image: "file", other: "file" };

type Draft = { key: string; files: SourceFile[]; mails: SourceMail[]; words: Map<string, number> };
const addWords = (draft: Draft, words: string[]) => { for (const word of words) draft.words.set(word, (draft.words.get(word) ?? 0) + 1); };

export function buildClusters(input: {
  files: ReadonlyArray<SourceFile>;
  /** 보낸 메일 + 사람이 쓴 받은 메일(자동 메일은 넣지 않는다) */
  mails: ReadonlyArray<SourceMail>;
  me: string | null;
  names: ReadonlyArray<string>;
  limits: Pick<StaffMapLimits, "minRepeats" | "clustersMax">;
  now: Date;
}): Cluster[] {
  const fileWords = input.files.map((file) => wordsOf(file.name, input.names));
  const mailWords = input.mails.map((mail) => wordsOf(mail.subject, input.names));
  const fileDf = frequency(fileWords), mailDf = frequency(mailWords);
  const drafts = new Map<string, Draft>();
  const draft = (key: string) => { let d = drafts.get(key); if (!d) { d = { key, files: [], mails: [], words: new Map() }; drafts.set(key, d); } return d; };

  input.files.forEach((file, index) => {
    const word = keyWord(fileWords[index], fileDf);
    const key = word ? `w:${word}` : file.folderId ? `f:${file.folderId}` : null;
    if (!key) return;
    const d = draft(key); d.files.push(file); addWords(d, fileWords[index]);
  });
  const mailDrafts = new Map<string, Draft>();
  input.mails.forEach((mail, index) => {
    const word = keyWord(mailWords[index], mailDf);
    if (!word) return;
    let d = mailDrafts.get(word);
    if (!d) { d = { key: `m:${word}`, files: [], mails: [], words: new Map() }; mailDrafts.set(word, d); }
    d.mails.push(mail); addWords(d, mailWords[index]);
  });
  // 메일 묶음 → 열쇠가 서로 품는 파일 묶음에 합친다(가장 큰 것 하나)
  for (const [word, mailDraft] of mailDrafts) {
    const target = [...drafts.values()].filter((d) => d.key.startsWith("w:") && (d.key.slice(2).includes(word) || word.includes(d.key.slice(2))))
      .sort((a, b) => b.files.length - a.files.length)[0];
    if (target) { target.mails.push(...mailDraft.mails); for (const [w, n] of mailDraft.words) target.words.set(w, (target.words.get(w) ?? 0) + n); }
    else drafts.set(mailDraft.key, mailDraft);
  }

  const myDomain = input.me ? registrableDomain(addressDomain(input.me)) : null;
  const sentThreads = new Set(input.mails.filter((mail) => mail.sent).map((mail) => mail.threadId));
  const today = kstDayNumber(input.now);
  const clusters: Cluster[] = [];
  for (const d of drafts.values()) {
    const timing = cadenceFromDates([...d.files.map((file) => file.modifiedAt), ...d.mails.map((mail) => mail.at)], input.now);
    if (!timing || timing.days.length < input.limits.minRepeats) continue;
    const evidence = new Map<EvidenceKind, number>();
    for (const file of d.files) evidence.set(FILE_EVIDENCE[file.kind], (evidence.get(FILE_EVIDENCE[file.kind]) ?? 0) + 1);
    for (const mail of d.mails) evidence.set(mail.sent ? "mail_sent" : "mail_received", (evidence.get(mail.sent ? "mail_sent" : "mail_received") ?? 0) + 1);
    const people = peopleOf(d, input.me, myDomain);
    const replied = d.mails.length ? d.mails.filter((mail) => mail.sent || sentThreads.has(mail.threadId)).length / d.mails.length : 0;
    const attached = d.mails.length ? d.mails.filter((mail) => mail.hasAttachment).length / d.mails.length : 0;
    const age = today - timing.days[timing.days.length - 1];
    const score = timing.days.length * (1 / (1 + age / 30)) * (1 + 0.5 * replied + 0.5 * attached) * (d.key.startsWith("f:") ? 0.7 : 1);
    const words = [...d.words.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([word]) => word);
    clusters.push({
      key: d.key, words, files: d.files, mails: d.mails, cadence: timing.cadence, days: timing.days, lastOn: timing.lastOn, nextOn: timing.nextOn,
      evidence: [...evidence.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind)),
      total: d.files.length + d.mails.length, people, replied, attached, score,
    });
  }
  return clusters.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)).slice(0, input.limits.clustersMax);
}

/** 관련된 사람 — 종류별 수. 같은 회사(내 도메인 · 개인 도메인이 아닐 때) · 바깥 회사(도메인 수) · 개인 메일 쓰는 사람 */
function peopleOf(d: Draft, me: string | null, myDomain: string | null): Cluster["people"] {
  const inside = new Set<string>(), company = new Set<string>(), person = new Set<string>();
  const add = (address: string | null) => {
    if (!address || (me && address.toLowerCase() === me.toLowerCase())) return;
    const domain = registrableDomain(addressDomain(address));
    if (!domain) return;
    if (isPersonalDomain(domain)) person.add(address.toLowerCase());
    else if (myDomain && domain === myDomain && !isPersonalDomain(myDomain)) inside.add(address.toLowerCase());
    else company.add(domain);
  };
  for (const mail of d.mails) for (const address of mail.sent ? mail.to.map((to) => to.address) : [mail.from.address]) add(address);
  for (const file of d.files) add(file.modifier);
  const out: Cluster["people"] = [];
  if (inside.size) out.push({ kind: "inside", count: inside.size });
  if (company.size) out.push({ kind: "company", count: company.size });
  if (person.size) out.push({ kind: "person", count: person.size });
  return out;
}

/** 대표 자료 — 읽을 수 있는 최근 파일 하나 + 최근 메일 하나(보낸 것 · 첨부 있는 것 먼저). 한쪽이 없으면 다른 쪽으로 채운다 */
export function samplesOf(cluster: Cluster, perCluster: number): Array<{ type: "file" | "mail"; id: string; kind: string }> {
  const files = cluster.files.filter((file) => file.readable).sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
  const mails = [...cluster.mails].sort((a, b) => Number(b.sent) - Number(a.sent) || Number(b.hasAttachment) - Number(a.hasAttachment) || Date.parse(b.at) - Date.parse(a.at));
  const out: Array<{ type: "file" | "mail"; id: string; kind: string }> = [];
  let fi = 0, mi = 0;
  while (out.length < perCluster && (fi < files.length || mi < mails.length)) {
    const takeFile = fi < files.length && (out.length % 2 === 0 || mi >= mails.length);
    if (takeFile) { out.push({ type: "file", id: files[fi].id, kind: files[fi].kind }); fi++; }
    else if (mi < mails.length) { out.push({ type: "mail", id: mails[mi].id, kind: mails[mi].sent ? "보낸 메일" : "받은 메일" }); mi++; }
    else { out.push({ type: "file", id: files[fi].id, kind: files[fi].kind }); fi++; }
  }
  return out;
}
