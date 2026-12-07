"use client";

import Link from "next/link";
import { ImageViewer } from "../../../components/image-viewer";
import { DocViewer } from "../../../components/talk-doc-viewer";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Camera, ChevronRight, FileArchive, FileStack, FileText, Globe, ImageIcon, LayoutGrid, ListChecks, Plus, Stamp } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { TalkSheet } from "../../../components/talk-sheet";
import { fileGroups, fileItems, siteMedia, siteState, type FileKind, type FileSite, type HomepageState, type MediaItem } from "../../../lib/files/items";
import { isPlaceholderPhoto } from "../../../lib/landing/domain";
import { hydrateFromServer, isSamplePlan, loadState, type Plan } from "../../../lib/plan-builder/plan-store";
import { talkAskHref } from "../../../lib/talk/asks";
import { ARTIFACT_SHEET_ROWS, artifactFileItems, artifactMediaItems, type ArtifactFileItem, type ArtifactMediaItem } from "../../../lib/artifacts/sheet";
import { queueTalkSend, SEND_KEYS } from "../../../lib/talk/send-once";
import { usePress } from "../talk/TalkPress";
import { FileMenu, type FileMenuTarget } from "./FileMenu";
import { DOC_FORMAT_INFO, type ArtifactKind, type ArtifactSummary } from "../../../lib/artifacts/types";
import styles from "./files.module.css";
import { FILES_FRAME, FilesHead } from "./FilesHead";


/*
 * 보관함 탭 — 참고 앱 실측 2-6(값은 lib/talk/measured.json files · createSheet · files.module.css):
 *   흰 바탕 · 큰 제목 · 나눔 단추 2칸(파일 · 미디어) · 비었으면 가운데 빈 상태 · 오른쪽 아래 + 원 → 만들기 시트(종류 3줄).
 *   파일   이 계정의 사업계획서 · 홈페이지 · 시작 준비(lib/files/items.ts) — 날짜 묶음, 누르면 그 결과 화면. 사업 목록은 기존 저장본(hydrateFromServer), 홈페이지는 /api/plan/landing.
 *   미디어 홈페이지에 넣은 사진 — 없으면 빈 상태.
 *   만들기 시트 3줄(사업계획서 · 홈페이지 · 서류)은 대화 초안 주소(?ask= — lib/talk/asks.ts)로 간다.
 *   결과물(artifacts — 스위치를 켠 운영자만): 시트 맨 위에 참고 앱 세 줄(문서 · 이미지 · 미니앱), 파일 목록에 만든 결과물 · 대화의 서류 묶음, 미디어에 화면 캡처(lib/artifacts/sheet.ts)
 *     시트 '미니앱' 줄은 초안이 아니라 대화로 가서 바로 보낸다(참고 앱 실측 12-8 — lib/talk/send-once.ts). 결과물 줄을 누르면 열기, 길게 누르면 동작 메뉴(FileMenu — R-FILE-1)
 * 규칙 시험: scripts/five-tabs-measured.test.ts · scripts/ui-rules.mjs 규칙 ⑬
 */
const FILE_KINDS = [
  { ask: "plan", title: "사업계획서", text: "말로 사업을 설명하면 실행까지 쓸 수 있는 계획서로 정리해 드려요", icon: FileText },
  { ask: "homepage", title: "홈페이지", text: "사업 내용으로 가게 홈페이지를 만들고 공개까지 도와 드려요", icon: Globe },
  { ask: "documents", title: "서류", text: "신고 · 지원 신청에 필요한 서류를 챙기고 한 묶음으로 모아 드려요", icon: Stamp },
] as const;
const KIND_ICON: Record<FileKind, typeof FileText> = { plan: FileText, homepage: Globe, prep: ListChecks };
const KIND_LABEL: Record<FileKind, string> = { plan: "문서", homepage: "홈페이지", prep: "실행판" };
const ARTIFACT_ICON: Record<ArtifactKind, typeof FileText> = { document: FileStack, image: ImageIcon, miniapp: LayoutGrid, bundle: FileArchive, capture: Camera };

type Loaded = { plans: Plan[]; homepages: Record<string, HomepageState>; media: MediaItem[]; artifacts: ArtifactFileItem[]; captures: ArtifactMediaItem[] };
type Row = (ReturnType<typeof fileItems>[number] & { label?: undefined }) | ArtifactFileItem;
const isArtifact = (row: Row): row is ArtifactFileItem => row.label !== undefined;

const sessionStore = () => { try { return window.sessionStorage; } catch { return null; } };

export default function Files({ artifacts = false }: { /** 결과물 스위치를 켠 운영자 — 시트에 참고 앱 세 줄, 목록에 결과물 */ artifacts?: boolean }) {
  const [tab, setTab] = useState<"files" | "media">("files");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState<FileMenuTarget | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [doc, setDoc] = useState<ArtifactSummary | null>(null);
  // 길게 눌러 메뉴가 뜬 뒤 손을 떼며 생기는 누름은 열기가 아니다
  const pressedAt = useRef(0);
  const byKey = useRef(new Map<string, ArtifactSummary>());
  const press = usePress((target) => { const summary = byKey.current.get(target.id); if (!summary || !target.rect) return; pressedAt.current = Date.now(); setMenu({ summary, rect: target.rect }); });
  const notAfterPress = (event: MouseEvent) => { if (Date.now() - pressedAt.current < 800) event.preventDefault(); };
  const removed = (id: string) => setLoaded((current) => (current ? { ...current, artifacts: current.artifacts.filter((item) => item.summary.id !== id), captures: current.captures.filter((item) => item.summary.id !== id) } : current));
  useEffect(() => {
    let alive = true;
    const own = (plans: Plan[]) => plans.filter((plan) => !isSamplePlan(plan.id));
    const made: Promise<ArtifactSummary[]> = artifacts ? fetch("/api/artifacts", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null))
      .then((data: { items?: ArtifactSummary[] } | null) => data?.items ?? []).catch(() => []) : Promise.resolve([]);
    hydrateFromServer(false).catch(() => loadState()).then(async (state) => {
      const plans = own(state.plans);
      const sites = await Promise.all(plans.map((plan) => fetch(`/api/plan/landing?planId=${encodeURIComponent(plan.id)}`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null)).then((data: { site?: FileSite } | null) => data?.site ?? null).catch(() => undefined)));
      const items = await made;
      if (!alive) return;
      byKey.current = new Map(items.map((item) => [`artifact-${item.id}`, item]));
      setLoaded({
        plans,
        homepages: Object.fromEntries(plans.map((plan, index) => [plan.id, sites[index] === undefined ? null : siteState(sites[index])])),
        media: plans.flatMap((plan, index) => siteMedia(plan.id, plan.title, sites[index], isPlaceholderPhoto)),
        artifacts: artifactFileItems(items),
        captures: artifactMediaItems(items),
      });
    });
    return () => { alive = false; };
  }, [artifacts]);
  /*
   * 열기 = 앱 안에서 보기 — 문서는 문서 보기 시트(글 · 저장 · 공유), 그림 · 캡처는 그림 보기(<img> — SVG 안 스크립트가 돌지 않는다).
   * 예전엔 줄을 누르면 파일 길로 가 내려받기만 됐다(2026-12-07 사이트 점검 B-57). 규칙 시험: scripts/site-check-tabs.test.ts
   */
  const openInApp = (summary: ArtifactSummary): boolean => {
    if (summary.kind === "document") { setDoc(summary); return true; }
    const at = loaded?.captures.findIndex((item) => item.summary.id === summary.id) ?? -1;
    if (at >= 0) { setViewing(at); return true; }
    return false;
  };
  const groups = useMemo(() => (loaded ? fileGroups<Row>([...fileItems(loaded.plans, loaded.homepages), ...loaded.artifacts].sort((a, b) => b.at - a.at)) : []), [loaded]);

  const empty = (title: string, text: string, Icon: typeof FileText) => <div className={styles.empty} data-files-empty="">
    <Icon className={styles.emptyIcon} aria-hidden="true" strokeWidth={1.4} />
    <p className={styles.emptyTitle} data-files-empty-title="">{title}</p>
    <p className={styles.emptyText} data-files-empty-text="">{text}</p>
  </div>;

  return <TalkSideScreen {...FILES_FRAME}>
    <div className={styles.screen} data-files="" aria-busy={loaded ? undefined : true}>
      <FilesHead />
      <div className={styles.segment} role="tablist" aria-label="보관함 보기" data-files-segment="">
        <button type="button" role="tab" aria-selected={tab === "files"} onClick={() => setTab("files")}>파일</button>
        <button type="button" role="tab" aria-selected={tab === "media"} onClick={() => setTab("media")}>미디어</button>
      </div>
      {!loaded ? <div className={styles.empty} aria-hidden="true" />
        : tab === "files" ? (groups.length ? <div className={styles.groups}>
          {groups.map((group) => <section key={group.label} aria-label={group.label}>
            <p className={styles.day}>{group.label}</p>
            {group.items.map((item) => {
              if (isArtifact(item)) {
                const Icon = ARTIFACT_ICON[item.kind], body = <><span className={styles.itemTile}><Icon aria-hidden="true" /></span><span className={styles.itemText}><b>{item.title}</b><small>{item.label}</small></span></>;
                const own = { className: styles.item, onClick: (event: MouseEvent) => { notAfterPress(event); if (!event.defaultPrevented && item.kind !== "miniapp" && openInApp(item.summary)) event.preventDefault(); }, "data-files-item": item.kind, ...press({ id: item.key, text: item.title, role: "assistant" }) };
                return item.kind === "miniapp" ? <Link key={item.key} href={item.href} {...own}>{body}</Link> : <a key={item.key} href={item.href} {...own}>{body}</a>;
              }
              const Icon = KIND_ICON[item.kind]; return <Link key={item.key} href={item.href} className={styles.item} data-files-item={item.kind}>
              <span className={styles.itemTile}><Icon aria-hidden="true" /></span>
              <span className={styles.itemText}><b>{item.title}</b><small>{KIND_LABEL[item.kind]}</small></span>
            </Link>; })}
          </section>)}
        </div> : empty("아직 만든 문서가 없어요", "대화로 사업계획서나 홈페이지를 만들면\n여기에 모여요", FileText))
        : (loaded.media.length || loaded.captures.length ? <div className={styles.media}>
          {loaded.captures.map((item, at) => <a key={item.key} href={item.src} className={styles.photo} aria-label={item.title} onClick={(event) => { notAfterPress(event); if (!event.defaultPrevented) { event.preventDefault(); setViewing(at); } }} data-files-capture="" {...press({ id: item.key, text: item.title, role: "assistant" })}>
            <img src={item.src} alt="" loading="lazy" />
          </a>)}
          {loaded.media.map((item) => <Link key={item.key} href={item.href} className={styles.photo} aria-label={item.title}>
            <img src={item.src} alt="" loading="lazy" referrerPolicy="no-referrer" />
          </Link>)}
        </div> : empty("아직 사진이 없어요", "만든 그림과 홈페이지 사진이\n여기에 모여요", ImageIcon))}
    </div>
    <button type="button" className={styles.plus} aria-label="만들기" aria-haspopup="dialog" onClick={() => setSheet(true)} data-files-plus=""><Plus aria-hidden="true" /></button>
    <TalkSheet name="files" title="무엇을 만들어 볼까요?" open={sheet} onClose={() => setSheet(false)}>
      <nav className={styles.kinds} aria-label="만들 것" data-files-artifacts={artifacts ? "" : undefined}>
        {artifacts && ARTIFACT_SHEET_ROWS.map((row) => { const Icon = ARTIFACT_ICON[row.key], now = (SEND_KEYS as readonly string[]).includes(row.key); return <Link key={row.key} href={now ? "/plan/talk" : talkAskHref(row.key)} onClick={now ? () => queueTalkSend(sessionStore(), row.key) : undefined} className={styles.kind} data-files-kind={row.key}>
          <span className={styles.kindTile} data-files-tile=""><Icon aria-hidden="true" /></span>
          <span className={styles.kindBody}><b className={styles.kindTitle}>{row.title}</b><span className={styles.kindText}>{row.text}</span></span>
          <ChevronRight className={styles.kindArrow} aria-hidden="true" />
        </Link>; })}
        {FILE_KINDS.map((kind) => { const Icon = kind.icon; return <Link key={kind.ask} href={talkAskHref(kind.ask)} className={styles.kind} data-files-kind={kind.ask}>
          <span className={styles.kindTile} data-files-tile=""><Icon aria-hidden="true" /></span>
          <span className={styles.kindBody}><b className={styles.kindTitle}>{kind.title}</b><span className={styles.kindText}>{kind.text}</span></span>
          <ChevronRight className={styles.kindArrow} aria-hidden="true" />
        </Link>; })}
      </nav>
    </TalkSheet>
    {/* 화면 캡처를 누르면 그림 보기(실측 12-11-b) — 썸네일 줄 = 보관함의 캡처들 */}
    {viewing !== null && loaded && <ImageViewer items={loaded.captures.map((item) => ({ key: item.key, src: item.src, title: item.title, at: item.at, save: `${item.src}?download=1` }))} start={viewing} onClose={() => setViewing(null)} />}
    {doc && <DocViewer card={{ artifactId: doc.id, version: doc.version }} name={doc.format ? `${doc.title}.${DOC_FORMAT_INFO[doc.format].ext}` : doc.title} onClose={() => setDoc(null)} />}
    {menu && <FileMenu target={menu} onClose={() => setMenu(null)} onRemoved={removed} onOpen={openInApp} />}
  </TalkSideScreen>;
}
