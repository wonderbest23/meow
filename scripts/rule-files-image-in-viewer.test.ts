import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { archiveLinks } from "../lib/artifacts/archive-actions";
import { ARTIFACT_IMAGE_KINDS, artifactFileItems } from "../lib/artifacts/sheet";
import type { ArtifactKind, ArtifactSummary } from "../lib/artifacts/types";

/*
 * 규칙: 모음함의 결과물 이미지 줄은 원본 파일 주소로 화면을 바꾸지 않고 앱 안 보기 창(ImageViewer)으로 연다.
 * 2026-12-12 운영 iOS 앱 — '운동화 세탁 입간판'(이미지)을 누르니 앱 화면 전체가 원본 그림 파일로 바뀌고 뒤로 · 닫기가 없어 앱을 꺼야 했다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 모든 결과물 종류 — 그림 종류이고 열기 주소가 원본 파일 길이면 줄은 viewer=true, 아니면 false(문서 · 서류 묶음 · 미니앱은 그대로)
 *   2) Files.tsx — viewer 줄은 누름을 막고(preventDefault) ImageViewer 를 연다 · 길게 누르기 메뉴(own) · notAfterPress 는 그대로 · 보기 창은 viewer 줄만 모은다
 */
const KINDS: ArtifactKind[] = ["document", "image", "miniapp", "bundle", "capture"];
const summary = (kind: ArtifactKind): ArtifactSummary => ({ id: `00000000-0000-4000-8000-00000000000${KINDS.indexOf(kind)}`, kind, title: kind, icon: null, planId: null, format: kind === "document" ? "pdf" : null, version: 1, createdAt: "2026-12-12T00:00:00Z", updatedAt: "2026-12-12T00:00:00Z", deletable: true, chatKey: null, inTab: true });
let failed = 0;
const test = (name: string, run: () => void) => { try { run(); console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${String(error)}`); } };

test("1) 그림 종류 + 원본 파일 길 = 앱 안 보기 창", () => {
  assert.ok(ARTIFACT_IMAGE_KINDS.has("image"), "이미지 결과물은 그림 종류");
  for (const kind of KINDS) {
    const item = summary(kind), raw = archiveLinks(item).open.startsWith("/api/artifacts/");
    for (const row of artifactFileItems([item])) assert.equal(row.viewer, ARTIFACT_IMAGE_KINDS.has(kind) && raw, `${kind} 줄의 viewer`);
  }
  assert.equal(artifactFileItems([summary("image")])[0]?.viewer, true, "'파일' 칸의 이미지 줄은 보기 창으로");
});

test("2) Files.tsx — viewer 줄은 화면을 바꾸지 않고 ImageViewer", () => {
  const src = readFileSync(new URL("../app/plan/files/Files.tsx", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const row = src.match(/if \(item\.viewer\) return <a [^\n]*/)?.[0] ?? "";
  assert.ok(row, "viewer 줄을 따로 그린다");
  assert.match(row, /\{\.\.\.own\}/, "길게 누르기 메뉴 · 줄 모양 그대로");
  assert.match(row, /notAfterPress\(event\)/, "메뉴 뒤 손 떼기는 열기가 아니다");
  assert.match(row, /event\.preventDefault\(\)/, "원본 주소로 화면을 바꾸지 않는다");
  assert.match(row, /setViewingFile\(/, "앱 안 보기 창을 연다");
  assert.ok(src.indexOf("if (item.viewer)") < src.indexOf('item.kind === "miniapp" ?'), "다른 줄 그리기보다 먼저 가른다");
  assert.match(src, /viewingFile !== null[^\n]*filter\(\(item\) => item\.viewer\)[^\n]*<ImageViewer/, "보기 창은 viewer 줄만 모은다");
});

if (failed) { console.log(`\nrule-files-image-in-viewer: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-files-image-in-viewer: 모음함 그림 줄 규칙 통과");
