#!/usr/bin/env node
/*
 * 앱 자동 시험 결과 표 — scripts/app-e2e/run.sh 가 끝에 부른다. node scripts/app-e2e/report.mjs <날짜 폴더>
 * 날짜 폴더 안의 기기 폴더(ios-375 · ios-414 · android)마다 steps.jsonl(단계 기록) · meta.json(기기 · 종료 코드)을 읽어 report.md 를 쓴다.
 * 단계 기록 모양(아이폰 XCUITest · 안드로이드 스크립트가 같이 쓴다):
 *   {"id","title","planned":true}           처음에 계획한 단계
 *   {"id","title","ok","ms","shot","detail"} 단계 결과(실패면 ok=false · detail 까닭 · shot 그 순간 화면)
 *   {"meta":true,"width","height","device"} 화면 크기(pt · dp)
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const dayDir = process.argv[2];
if (!dayDir || !existsSync(dayDir)) { console.error("쓰는 법: node scripts/app-e2e/report.mjs <날짜 폴더>"); process.exit(64); }

const ORDER = (name) => (name.startsWith("ios-") ? 0 : 1) * 1000 + (Number(name.replace(/\D/g, "")) || 999);
const devices = readdirSync(dayDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && existsSync(join(dayDir, entry.name, "meta.json")))
  .map((entry) => entry.name).sort((a, b) => ORDER(a) - ORDER(b));

const seconds = (ms) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}분 ${Math.round((ms % 60_000) / 1000)}초` : `${(ms / 1000).toFixed(1)}초`);
// 아이폰 쪽 파일 이름은 한글이 풀어 쓴 모양(NFD)으로 적힌다 — 표에는 모아 쓴 모양(NFC)으로(APFS 는 두 모양을 같은 파일로 찾는다)
const nfc = (file) => String(file ?? "").normalize("NFC");
const link = (dir, file) => `[${nfc(file)}](${encodeURI(`${dir}/${nfc(file)}`)})`;
const MODEL = { "iPhone-13-mini": "iPhone 13 mini", "iPhone-11": "iPhone 11" };

const rows = [], sections = [];
for (const name of devices) {
  const meta = JSON.parse(readFileSync(join(dayDir, name, "meta.json"), "utf8"));
  const lines = existsSync(join(dayDir, name, "steps.jsonl")) ? readFileSync(join(dayDir, name, "steps.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean) : [];
  const planned = lines.filter((line) => line.planned);
  const results = new Map(lines.filter((line) => "ok" in line).map((line) => [line.id, line]));
  const size = lines.find((line) => line.meta);
  const passed = [...results.values()].filter((line) => line.ok).length;
  const failed = [...results.values()].find((line) => !line.ok);
  const total = planned.length;
  const ok = meta.exit === 0 && !failed && total > 0 && passed === total;
  const screen = size ? `${size.width}×${size.height}${meta.platform === "ios" ? "pt" : "dp"}` : "-";
  const model = MODEL[meta.model] ?? meta.model;
  rows.push(`| ${name} | ${model} | ${screen} | ${ok ? "통과" : "**실패**"} | ${passed}/${total || "?"} | ${seconds(meta.seconds * 1000)} |`);

  const out = [`## ${name} — ${model} (${screen})`, ""];
  if (failed) {
    out.push(`**실패한 단계: ${failed.id} ${failed.title}** — ${failed.detail ?? "까닭 없음"}`, "", `그 순간 화면: ${link(name, failed.shot)}`, "", `![${failed.id} 실패](${encodeURI(`${name}/${nfc(failed.shot)}`)})`, "");
  } else if (!ok) {
    out.push(`**시험이 단계 기록 없이 끝났어요(종료 코드 ${meta.exit})** — 기록: ${link(name, "logs/xcodebuild.log")} · ${link(name, "logs/server.log")}`, "");
  }
  out.push("| 단계 | 결과 | 걸린 시간 | 캡처 |", "| --- | --- | --- | --- |");
  for (const step of planned) {
    const result = results.get(step.id);
    const state = !result ? (failed ? "건너뜀(앞 단계 실패)" : "기록 없음") : result.ok ? "통과" : "**실패**";
    out.push(`| ${step.id} ${step.title} | ${state} | ${result ? seconds(result.ms) : "-"} | ${result?.shot ? link(name, result.shot) : "-"} |`);
  }
  out.push("");
  sections.push(out.join("\n"));
}

const report = [
  `# 앱 자동 시험 결과 — ${basename(dayDir)}`,
  "",
  `- 코드: ${process.env.GIT_LINE || "(모름)"}`,
  "- 서버: 이 Mac 의 시험 서버(가짜 AI · 메모리 DB · 합성 로그인 · 가짜 가게) — 운영 사이트 · 운영 DB · 실제 AI 0, 사장님 로그인 0",
  "- 앱: 시험 빌드(시작 주소만 이 Mac 의 합성 로그인으로 바꾼 복사본). 운영 앱 · 운영 설정은 그대로",
  "- 다시 돌리기: `bash scripts/app-e2e/run.sh ios` · `bash scripts/app-e2e/run.sh android`",
  "",
  "| 기기 | 기종 | 화면 | 결과 | 통과 단계 | 걸린 시간 |",
  "| --- | --- | --- | --- | --- | --- |",
  ...rows,
  "",
  ...sections,
].join("\n");
writeFileSync(join(dayDir, "report.md"), report);
console.log(rows.join("\n"));
