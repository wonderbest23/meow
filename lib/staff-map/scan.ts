import { STAFF_MAP_LIMITS, type StaffMapLimits } from "./config";
import { capLevel, classifyRequest, parseClassify, type ClassifyResult, type StaffMapAi } from "./classify";
import { buildClusters, samplesOf, type Cluster } from "./group";
import { buildSignals, mailClass } from "./mail-filter";
import { maskForAi, nameList, scrubLine, workMapViolations, WORK_MAP_TEXT_MAX, type ScrubContext } from "./scrub";
import { CODE_WHY, codeName } from "./text";
import type { GapHint, SourceMail, WorkItem, WorkMap, WorkSource } from "./types";

/*
 * 훑기 → 분류 → 일 지도. 원칙: 읽기는 연결이(WorkSource — 읽기 다섯 가지뿐), 분류 · 요약은 AI 가(classify.ts), 개수 · 주기 계산은 코드가(group.ts · cadence.ts).
 *   1 읽기     파일 · 메일 메타데이터(상한 driveFilesMax · mailSentMax · mailInboxMax)
 *   2 거르기   메일을 보낸 것 · 사람이 쓴 것 · 자동 발송으로(mail-filter.ts). 자동 발송은 '되풀이 신호'로만
 *   3 묶기     메타데이터로 묶고 세기(AI 없이) — 되풀이 묶음 clustersMax 개까지
 *   4 대표     묶음마다 대표 자료 samplesPerCluster 개의 앞부분만 읽어 가린 뒤 AI 에게(읽은 글은 이 함수가 끝나면 버린다)
 *   5 분류     AI 를 clustersPerCall 묶음씩 — 한 번 훑기에 aiCallsMax 번을 넘지 않는다(넘으려 하면 멈춘다: AiBudgetError). 실패한 묶음은 코드가 이름을 짓는다
 *   6 지도     요약 · 개수 · 종류만 + 빈 곳 안내(어디를 더 연결하면 채워지는지). 마지막 문(workMapViolations)을 못 넘으면 내보내지 않는다
 */
export class AiBudgetError extends Error {
  constructor() { super("AI 호출 상한을 넘으려 했어요."); this.name = "AiBudgetError"; }
}
export class WorkMapLeakError extends Error {
  constructor(readonly problems: string[]) { super("일 지도에 남기면 안 되는 글이 있어요."); this.name = "WorkMapLeakError"; }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** AI 를 상한까지만 부르는 덮개 — 상한을 넘는 부름은 보내지 않고 던진다 */
export function budgetedAi(ai: StaffMapAi, cap: number) {
  let calls = 0;
  const call: StaffMapAi = async (request) => {
    if (calls >= cap) throw new AiBudgetError();
    calls++;
    return ai(request);
  };
  return { call, calls: () => calls };
}

async function pool<T, R>(items: ReadonlyArray<T>, size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    for (;;) { const at = next++; if (at >= items.length) return; out[at] = await run(items[at]); }
  }));
  return out;
}

export type ScanResult = { map: WorkMap; ctx: ScrubContext };

export async function scanWorkMap(input: { source: WorkSource; ai: StaffMapAi | null; now: Date; limits?: StaffMapLimits }): Promise<ScanResult> {
  const limits = input.limits ?? STAFF_MAP_LIMITS;
  const now = input.now;
  const since = new Date(now.getTime() - limits.windowDays * DAY_MS).toISOString();
  const inWindow = (iso: string) => { const at = Date.parse(iso); return Number.isFinite(at) && at >= Date.parse(since) && at <= now.getTime() + DAY_MS; };

  // 1 읽기
  const me = (await input.source.me()).address;
  const files = (await input.source.listFiles(since, limits.driveFilesMax)).filter((file) => inWindow(file.modifiedAt)).slice(0, limits.driveFilesMax);
  const listing = await input.source.listMail(since, { sentMax: limits.mailSentMax, inboxMax: limits.mailInboxMax });
  const mails = listing.mails.filter((mail) => inWindow(mail.at)).slice(0, limits.mailSentMax + limits.mailInboxMax);

  // 2 거르기
  const sent: SourceMail[] = [], human: SourceMail[] = [], auto: SourceMail[] = [];
  for (const mail of mails) ({ sent, human, auto })[mailClass(mail)].push(mail.sent || mail.labels.includes("SENT") ? { ...mail, sent: true } : mail);
  const names = nameList([
    ...[...sent, ...human].flatMap((mail) => [mail.from.name, ...mail.to.map((to) => to.name)]),
    ...files.map((file) => file.modifierName ?? ""),
  ]);
  const signals = buildSignals(auto, now);

  // 3 묶기
  const clusters = buildClusters({ files, mails: [...sent, ...human], me, names, limits, now });

  // 4 대표 자료 — 앞부분만 읽어 가린다. 가리기 전 글은 메아리 검사에만(이 함수 밖으로 나가지 않는다)
  const rawTexts: string[] = [...sent, ...human].map((mail) => mail.subject);
  const prepared = await pool(clusters, 3, async (cluster) => {
    const samples: Array<{ kind: string; text: string }> = [];
    for (const sample of samplesOf(cluster, limits.samplesPerCluster)) {
      const raw = sample.type === "file" ? await input.source.readFile(sample.id, limits.sampleChars) : await input.source.readMail(sample.id, limits.sampleChars);
      if (!raw) continue;
      const head = raw.slice(0, limits.sampleChars);
      rawTexts.push(head);
      samples.push({ kind: sample.kind, text: maskForAi(head, names) });
    }
    return { cluster, samples };
  });
  const ctx: ScrubContext = { names, rawTexts, fileNames: files.map((file) => file.name) };

  // 5 분류 — clustersPerCall 묶음씩, 상한 안에서
  const results: Array<ClassifyResult | null> = new Array(clusters.length).fill(null);
  let failed = 0;
  let aiCalls = 0;
  if (input.ai && clusters.length) {
    const guarded = budgetedAi(input.ai, limits.aiCallsMax);
    const batches: Array<Array<{ cluster: Cluster; index: number; samples: Array<{ kind: string; text: string }> }>> = [];
    for (let at = 0; at < prepared.length; at += limits.clustersPerCall) batches.push(prepared.slice(at, at + limits.clustersPerCall).map((row, n) => ({ ...row, index: at + n })));
    const usable = batches.slice(0, limits.aiCallsMax);
    await pool(usable, 3, async (batch) => {
      let answer: Record<string, unknown> | null = null;
      try { answer = await guarded.call(classifyRequest(batch, limits)); }
      catch (error) { if (error instanceof AiBudgetError) throw error; answer = null; }
      const parsed = parseClassify(answer, batch.length);
      if (!parsed) { failed += batch.length; return; }
      parsed.forEach((row, n) => { results[batch[n].index] = row; if (!row) failed++; });
    });
    // 상한 밖 묶음(설정이 어긋났을 때)은 코드로만
    failed += batches.slice(limits.aiCallsMax).reduce((sum, batch) => sum + batch.length, 0);
    aiCalls = guarded.calls();
  }

  // 6 지도
  let dropped = 0;
  const items: WorkItem[] = [];
  clusters.forEach((cluster, index) => {
    const result = results[index];
    if (result?.noise) { dropped++; return; }
    const mailSent = cluster.evidence.some((row) => row.kind === "mail_sent");
    const aiName = result ? scrubLine(result.name, ctx, WORK_MAP_TEXT_MAX.name) : null;
    const level = capLevel(result?.level ?? "draft", { money: result?.money ?? false, outward: result?.outward ?? false, mailSent });
    const why = (result ? scrubLine(result.why, ctx, WORK_MAP_TEXT_MAX.why) : null) ?? (mailSent ? CODE_WHY.mail : CODE_WHY.plain);
    items.push({
      id: `w${items.length + 1}`,
      name: aiName ?? codeName(cluster.cadence, cluster.evidence),
      namedBy: aiName ? "ai" : "code",
      cadence: cluster.cadence,
      evidence: cluster.evidence,
      total: cluster.total,
      lastOn: cluster.lastOn,
      nextOn: cluster.nextOn,
      template: result ? scrubLine(result.template, ctx, WORK_MAP_TEXT_MAX.template) : null,
      people: cluster.people,
      counterpart: result?.counterpart ?? "없음",
      delegate: { level, why },
    });
  });

  const received = human.length + auto.length;
  const gaps: GapHint[] = [];
  for (const signal of signals.filter((row) => row.kind === "unread").slice(0, 3)) gaps.push({ kind: "unread_elsewhere", count: signal.count, service: signal.service });
  if (!mails.length) gaps.push({ kind: "no_mail", count: null, service: null });
  else if (sent.length < 5) gaps.push({ kind: "mail_sent_low", count: sent.length, service: null });
  if (!files.length) gaps.push({ kind: "no_drive", count: null, service: null });
  else if (files.length < 20) gaps.push({ kind: "drive_low", count: files.length, service: null });
  if (received >= 20 && auto.length / received >= 0.7) gaps.push({ kind: "auto_heavy", count: Math.round((auto.length / received) * 100), service: null });

  const map: WorkMap = {
    version: 1,
    scannedAt: now.toISOString(),
    windowDays: limits.windowDays,
    source: input.source.kind,
    coverage: {
      files: files.length, mailSent: sent.length, mailHuman: human.length, mailAuto: auto.length, categories: listing.categories,
      truncated: files.length >= limits.driveFilesMax || sent.length >= limits.mailSentMax || human.length + auto.length >= limits.mailInboxMax,
    },
    items,
    signals,
    gaps,
    ai: { calls: aiCalls, cap: limits.aiCallsMax, failed: input.ai ? failed : 0, dropped },
  };
  const problems = workMapViolations(map, ctx);
  if (problems.length) throw new WorkMapLeakError(problems);
  return { map, ctx };
}
