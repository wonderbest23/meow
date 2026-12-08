import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { talkPageGate } from "../../../lib/talk/server";
import { artifactsOpen } from "../../../lib/artifacts/server";
import Files from "./Files";
import { FILES_TITLE } from "./FilesHead";

export const metadata: Metadata = { title: "모음함 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 보관함 — 아래 탭 줄 넷째 칸(참고 앱 실측 2-6). 이 계정의 사업계획서 · 홈페이지 · 시작 준비와 홈페이지 사진을 한곳에(기존 API · 화면으로 이어진다).
 * 문은 자율 채팅과 같다(lib/talk/gate.ts): 꺼져 있거나 운영자 계정이 아니면 없는 화면(404), 로그인 전이면 로그인 안내.
 */
export default async function FilesPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={FILES_TITLE} next="/plan/files" />; notFound(); }
  // 결과물(문서 · 이미지 · 미니앱)은 스위치 TALK_ARTIFACTS_ENABLED + 운영자에게만(lib/artifacts/server.ts)
  return <Files artifacts={artifactsOpen(gate.sees)} />;
}
