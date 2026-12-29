/*
 * 바뀐 글 — 점검자가 그림 말고 글로 읽을 것(texts-1.txt …). 찍기(capture.mjs)와 시험(rule-screen-eye)이 같은 함수를 쓴다.
 * 넘길 줄을 고르지 않는다: 세는 글(look.mjs 의 counted)의 앞뒤를 통째로 견줘 그대로 넘긴다. 그림에 보이는 줄도 빼지 않는다.
 * 골라 넘기던 때는 지운 안내 · 자리를 바꾼 단추 · 다른 파일에 같은 낱말이 생긴 줄이 번갈아 빠졌다(2026-12-29 독립 대조 다섯 번).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { counted, ENV, EYE, fits, flat, settings, short } from "./look.mjs";
import { ROWS, VARS } from "./switches.mjs";

/** 긴 줄을 여러 줄로 — 한 낱말이 바뀌었다고 전문을 두 벌 읽히면 정작 바뀐 말을 못 본다. 나눈 자리에는 ⏎ 를 남긴다(붙여 쓴 것과 띄어 쓴 것이 같아 보이지 않게) */
const lay = (text) => text.split("\n").map((line) => (line.length > 160 ? line.replace(/(?<=\\n)(?=.)|(?<=>)(?=\s*[<{])|(?<=\})(?=\s*<)|(?<=[,;] )(?=["'{[`])/g, "⏎\n") : line)).join("\n");

/** 앞뒤 비교 — '-' 는 없앤 줄, '+' 는 새 줄, 나머지는 앞뒤의 그대로인 줄. 같으면 빈 글 */
export function difference(old, now) {
  if (flat(old) === flat(now)) return "";
  const dir = mkdtempSync(join(tmpdir(), "eye-"));
  try {
    for (const [name, text] of [["old", old], ["now", now]]) writeFileSync(join(dir, name), text && `${lay(text)}\n`);
    // -b: 띄어쓰기의 양(줄 들여쓰기)만 다른 줄은 같은 줄 — 파일의 값(fileLook)과 같은 눈금
    const got = spawnSync("git", ["-c", "core.quotePath=false", "diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--patience", "-b", "-U2", "old", "now"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 });
    if (got.status > 1 || got.error) throw new Error(`앞뒤를 견주지 못함: ${got.error ?? got.stderr}`);
    return got.stdout.split("\n").slice(4).filter((line) => !line.startsWith("\\")).map((line) => line.replace(/^@@ .*? @@/, "···")).join("\n").trimEnd();
  } finally { rmSync(dir, { recursive: true }); }
}

const NOTES = {
  [VARS]: `${ROWS} 와 함께 — 운영에서 켜고 끄는 것. 이 줄이 바뀌어 손님에게 새로 보이거나 사라지는 것을 찾아본다`, [ENV]: "빌드할 때 정하는 것 — 값은 번호만 적었다", [EYE]: "점검할 화면과 기준의 표 — 새로 남기기로 한 흠(남김)은 그 까닭이 맞는지, 기준이 느슨해지지 않았는지 본다. 새로 빼는 것(skip · shut · apart)은 정말 손님에게 안 보이는지 본다",
};
/**
 * 바뀐 파일마다 { path, head, text } — was · is 는 운영(main)에 있는 글과 지금 글(없으면 null).
 * 글로 견줄 수 없는 파일(open — 그림 · 받는 파일)은 점검자가 그 파일을 연다. 찍은 화면에 있다고 빼지 않는다: 옆으로 넘겨야 보이는 그림을 본 것으로 쳤다(2026-12-29 독립 대조).
 * 글에 파일의 값(looks)을 적어, 다시 구운 파일은 이미 읽은 글이 되지 않는다.
 * whole 은 세는 파일의 표(lookFiles), apart 는 세지 않는 이름, aside 는 AI 에게 주는 말이 섞인 파일.
 */
export function changedTexts({ touched, was, is, whole, apart = [], aside = {}, looks = {} }) {
  const out = [];
  for (const path of [...new Set(touched)].sort()) {
    const old = was(path), now = is(path);
    if (path in settings || (now === null ? apart.some((name) => fits(path, name)) : !(path in whole))) continue;
    const [before, after] = [old, now].map((text) => (text === null ? "" : counted(path, whole[path] ?? true, text)));
    const raw = before === null || after === null, open = raw && now !== null;
    const text = !raw ? difference(before, after) : now === null ? "(없앤 그림 · 자료 파일)" : `(그림 · 자료 파일 — 이 파일을 연다 · 값 ${looks[path]})`;
    const notes = [now === null && "지운 파일", old === null && "새 파일", whole[path] === false && "화면이 불러 쓰지 않는 코드 — 손님에게 보낼 수 있는 글만 적었다. 기록이면 넘긴다", typeof aside[path] === "string" && "AI 에게 주는 말이 섞인 파일 — 손님에게 그대로 보이는 말만 본다"].filter(Boolean);
    if (text) out.push({ path, head: `${path}${notes.map((one) => ` (${one})`).join("")}`, text, ...(open ? { open } : {}) });
  }
  for (const [path, show] of Object.entries(settings)) {
    const [old, now] = [was, is].map((get) => (get(path) === null ? "" : show((one) => get(one) ?? ""))), text = difference(old, now);
    if (text) out.push({ path, head: `${path}${NOTES[path] ? ` (${NOTES[path]})` : ""}`, text });
  }
  return out;
}

/** 읽은 글의 번호 — 앞뒤 비교에 파일의 값을 섞는다. 비교 글에는 자리가 없어, 모양이 같은 줄이 되풀이되는 표에서 다른 줄을 고쳐도 같은 번호가 나왔다(2026-12-29 독립 대조) */
export const sumOf = ({ path, text }, looks) => short(`${looks[path] ?? "없음"} ${text}`);
/**
 * 아직 안 지난 것만 — 지난 때와 값이 같은 파일(시험 '가' 가 막지 않는 바로 그 파일)과 이미 읽은 앞뒤 비교는 다시 넘기지 않는다. 다 지난 뒤 한 줄을 고치면 그 파일만 다시 읽는다.
 * 한 번도 다 지난 적이 없으면(files 가 비었으면) 모두 넘긴다
 */
export const unread = (blocks, { files = {}, read = {} }, looks) => blocks.filter(({ path, sum }) => read[path] !== sum && !(Object.keys(files).length && files[path] === looks[path]));

/**
 * 글을 여러 장으로 — 장마다 열어 봐야 지나간다. 한 장으로 두면 나눠 읽은 점검자 하나만 끝나도 다 읽은 것이 된다. 긴 파일은 나누고 다음 장에 이름을 다시 적는다.
 * texts 는 { 장 이름: 글 }, reads 는 { 파일: { sum, in: 그 파일이 적힌 장들, open: 열어야 하는 파일인가 } } — 그 장들이 모두 지나면 그 파일의 글은 지난 것이다.
 */
export function sheets(blocks, most = 45_000) {
  const out = [], reads = {}; let size = Infinity;
  for (const { path, head, text, sum, open: file } of blocks) {
    let open = false; reads[path] = { sum, in: [], ...(file ? { open: true } : {}) };
    for (const line of text.split("\n")) {
      const fresh = size + line.length > most;
      if (fresh) { out.push([]); size = 0; }
      if (fresh || !open) { out.at(-1).push(`${out.at(-1).length ? "\n" : ""}# ${head}${open ? " (이어서)" : ""}`); reads[path].in.push(`texts-${out.length}.txt`); open = true; }
      out.at(-1).push(line); size += line.length + 1;
    }
  }
  return { texts: Object.fromEntries(out.map((one, index) => [`texts-${index + 1}.txt`, one.join("\n")])), reads };
}
