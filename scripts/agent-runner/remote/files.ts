import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LedgerStore } from "../../../lib/agent/run/cost-meter";
import { fileLedger } from "../claude-client";
import type { CallLine } from "../../../lib/agent/run/call-log";
import type { PublicRun, SummaryStore } from "./core";

/*
 * 작업 서버가 디스크(/data 볼륨)에 두는 것 — 이 둘뿐이다. 화면 그림 · 손님 입력 · 열쇠 · 사업 정보 값은 디스크에 가지 않는다.
 *   ledger/<한국 날짜>.json   그날의 비용 장부(실행 횟수 · 토큰 · 달러). 하루 상한을 프로세스가 다시 떠도 이어서 센다
 *   runs/<runId>.json         작업 요약(걸음 기록 한 줄씩 · 결과). 끝난 뒤 24시간이면 지운다
 *   runs/<runId>.calls.json   AI 호출 한 번마다 한 줄(도구 이름 · 결과 종류 · 토큰 · 달러 — lib/agent/run/call-log.ts). 요약과 함께 지운다
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const RUN_FILE = /^(run-[0-9a-f]{20})\.json$/;
const callsFile = (dir: string, id: string) => join(dir, `${id}.calls.json`);
/** 장부를 두는 날 수 — 지난 장부에는 토큰 · 달러 숫자뿐이다 */
const LEDGER_KEEP_DAYS = 35;

export function dayLedgers(dataDir: string): (day: string) => LedgerStore {
  const dir = join(dataDir, "ledger");
  return (day) => {
    if (!DAY.test(day)) throw new Error("bad day");
    return fileLedger(join(dir, `${day}.json`));
  };
}

/** 오래된 장부 파일 지우기 */
export function pruneLedgers(dataDir: string, today: string): number {
  const dir = join(dataDir, "ledger");
  if (!existsSync(dir)) return 0;
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - LEDGER_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  let removed = 0;
  for (const name of readdirSync(dir)) { const day = name.replace(/\.json(\.tmp)?$/, ""); if (DAY.test(day) && day < cutoff) { rmSync(join(dir, name), { force: true }); removed++; } }
  return removed;
}

export function fileSummaries(dataDir: string): SummaryStore {
  const dir = join(dataDir, "runs");
  mkdirSync(dir, { recursive: true });
  return {
    all() {
      const out: PublicRun[] = [];
      for (const name of readdirSync(dir)) {
        if (!RUN_FILE.test(name)) continue;
        // 반쯤 쓰인 파일은 건너뛴다
        try { out.push(JSON.parse(readFileSync(join(dir, name), "utf8")) as PublicRun); } catch { /* 건너뜀 */ }
      }
      return out;
    },
    put(run) {
      if (!RUN_FILE.test(`${run.id}.json`)) return;
      const path = join(dir, `${run.id}.json`);
      writeFileSync(`${path}.tmp`, JSON.stringify(run));
      renameSync(`${path}.tmp`, path);
    },
    remove(id) { if (RUN_FILE.test(`${id}.json`)) { rmSync(join(dir, `${id}.json`), { force: true }); rmSync(callsFile(dir, id), { force: true }); } },
    putCalls(id, lines) {
      if (!RUN_FILE.test(`${id}.json`)) return;
      const path = callsFile(dir, id);
      writeFileSync(`${path}.tmp`, JSON.stringify(lines));
      renameSync(`${path}.tmp`, path);
    },
    calls(id) {
      if (!RUN_FILE.test(`${id}.json`)) return null;
      try { return JSON.parse(readFileSync(callsFile(dir, id), "utf8")) as CallLine[]; } catch { return null; }
    },
  };
}
