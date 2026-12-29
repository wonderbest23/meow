"use client";

import Link from "next/link";
import { ImageViewer } from "../../../components/image-viewer";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { LineArt } from "../../../components/line-art";
import { fileArtUrl } from "../../../lib/files/art";
import { Camera, ChevronRight, FileArchive, FileStack, FileText, Globe, ImageIcon, LayoutGrid, Plus, Stamp } from "lucide-react";
import { ScreenCover } from "../../../components/screen-cover";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { TalkSheet } from "../../../components/talk-sheet";
import { fileGroups, fileItems, opensInSheet, siteMedia, siteState, type FileKind, type FileSite, type HomepageState, type MediaItem } from "../../../lib/files/items";
import { isPlaceholderPhoto } from "../../../lib/landing/domain";
import { hydrateFromServer, isSamplePlan, loadState, type Plan } from "../../../lib/plan-builder/plan-store";
import { talkAskHref } from "../../../lib/talk/asks";
import { ARTIFACT_SHEET_ROWS, artifactFileItems, artifactMediaItems, type ArtifactFileItem, type ArtifactMediaItem } from "../../../lib/artifacts/sheet";
import { queueTalkSend, SEND_KEYS } from "../../../lib/talk/send-once";
import { useBackLayer } from "../../../lib/client/back-stack";
import { usePress } from "../talk/TalkPress";
import { TalkResultSheet } from "../talk/TalkResultSheet";
import { FileMenu, type FileMenuTarget } from "./FileMenu";
import type { ArtifactKind, ArtifactSummary } from "../../../lib/artifacts/types";
import styles from "./files.module.css";
import { FILES_FRAME, FilesHead } from "./FilesHead";


/*
 * 모음함(옛 이름 보관함) 탭 — 참고 앱 실측 2-6(값은 lib/talk/measured.json files · createSheet · files.module.css):
 *   흰 바탕 · 큰 제목 줄(오른쪽 '+ 만들기' 글자 단추) · 나눔 단추 2칸(파일 · 미디어) · 비었으면 가운데 빈 상태 + [만들기] → 만들기 시트(종류 3줄).
 *   만들기 단추는 한 화면에 하나 — 빈 파일 칸은 가운데 것만, 그 밖에는 제목 줄 것만(2026-12-29 화면 점검).
 *   우리 모양(2026-12-08 사장님 "카피캣 소리 듣고 싶지 않다" — lib/look/own-look.json files.*): 참고 앱의 오른쪽 아래 떠 있는 + 원 대신 제목 줄 글자 단추 · 시트 제목 · 문서 줄 설명.
 *   파일   이 계정의 사업계획서 · 홈페이지 · 시작 준비(lib/files/items.ts) — 날짜 묶음, 누르면 그 결과가 열린다(ResultLink). 사업 목록은 기존 저장본(hydrateFromServer), 홈페이지는 /api/plan/landing.
 *   미디어 홈페이지에 넣은 사진 — 없으면 빈 상태.
 *   만들기 시트 3줄(사업계획서 · 홈페이지 · 서류)은 대화 초안 주소(?ask= — lib/talk/asks.ts)로 간다.
 *   결과물(artifacts — 스위치를 켠 운영자만): 시트 맨 위에 참고 앱 세 줄(문서 · 이미지 · 미니앱), 파일 목록에 만든 결과물 · 대화의 서류 묶음, 미디어에 화면 캡처(lib/artifacts/sheet.ts)
 *     시트 '미니앱' 줄은 초안이 아니라 대화로 가서 바로 보낸다(참고 앱 실측 12-8 — lib/talk/send-once.ts). 결과물 줄을 누르면 열기, 길게 누르면 동작 메뉴(FileMenu — R-FILE-1)
 * 규칙 시험: scripts/five-tabs-measured.test.ts · scripts/ui-rules.mjs 규칙 ⑬
 */
const FILE_KINDS = [
  { ask: "plan", title: "사업계획서", text: "", icon: FileText },
  { ask: "homepage", title: "홈페이지", text: "", icon: Globe },
  { ask: "documents", title: "서류", text: "신고 · 지원 신청", icon: Stamp },
] as const;
/** 만들기 단추 글 · 시트 제목(우리 말 — own-look files.createButton · files.sheetTitle) */
export const CREATE_LABEL = "만들기";
export const CREATE_SHEET_TITLE = "어떤 걸 맡길까요?";
/* 파일 종류 그림 — 선 그림 파일을 틀(mask)로 써서 화면의 파랑을 입힌다. 규칙 시험: scripts/rule-tabs-new-look.test.ts T7 */
const KIND_LABEL: Record<FileKind, string> = { plan: "문서", homepage: "홈페이지", prep: "실행 계획" };
const ARTIFACT_ICON: Record<ArtifactKind, typeof FileText> = { document: FileStack, image: ImageIcon, miniapp: LayoutGrid, bundle: FileArchive, capture: Camera };

type Loaded = { plans: Plan[]; homepages: Record<string, HomepageState>; media: MediaItem[]; artifacts: ArtifactFileItem[]; captures: ArtifactMediaItem[] };
type Row = (ReturnType<typeof fileItems>[number] & { label?: undefined }) | ArtifactFileItem;
const isArtifact = (row: Row): row is ArtifactFileItem => row.label !== undefined;

/** 결과 하나 — 모음함의 모든 결과(파일 줄 · 사진)가 이 부품으로 열린다. 시트로 여는 것은 단추, 제 화면이 있는 것은 링크(lib/files/items.ts opensInSheet) */
type OpenResult = (result: { title: string; href: string }) => void;
function ResultLink({ title, href, onOpen, children, ...rest }: { title: string; href: string; onOpen: OpenResult; className: string; "aria-label"?: string; "data-files-item"?: string; children: ReactNode }) {
  return opensInSheet(href) ? <button type="button" {...rest} onClick={() => onOpen({ title, href })}>{children}</button> : <Link href={href} {...rest}>{children}</Link>;
}

const sessionStore = () => { try { return window.sessionStorage; } catch { return null; } };

export default function Files({ artifacts = false }: { /** 결과물 스위치를 켠 운영자 — 시트에 참고 앱 세 줄, 목록에 결과물 */ artifacts?: boolean }) {
  const [tab, setTab] = useState<"files" | "media">("files");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState<FileMenuTarget | null>(null);
  // 연 결과(계획서 · 홈페이지) — 모음함을 떠나지 않고 위에 연다. 안드로이드 뒤로 단추 · Esc 로도 닫힌다
  const [result, setResult] = useState<{ title: string; href: string } | null>(null);
  useBackLayer(result !== null, () => setResult(null));
  useEffect(() => {
    if (!result) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setResult(null); };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [result]);
  const [viewing, setViewing] = useState<number | null>(null);
  // 파일 칸의 그림 결과물 — 원본 주소로 화면을 바꾸면 앱에 돌아갈 길이 없다(2026-12-12 운영 iOS) → 앱 안 그림 보기
  const [viewingFile, setViewingFile] = useState<string | null>(null);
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
  const groups = useMemo(() => (loaded ? fileGroups<Row>([...fileItems(loaded.plans, loaded.homepages), ...loaded.artifacts].sort((a, b) => b.at - a.at)) : []), [loaded]);

  // 빈 상태 = 아이콘 · 제목 · 단추뿐(HANDOFF 빈 상태 규칙 · 2026-12-11 사장님 '쓸데없는 문구는 없어졌으면') — 예전 설명 줄('대화로 사업계획서나 홈페이지를 만들면 여기에 모여요' ·
  // '홈페이지에 넣은 사진이 여기에 모여요')은 제목 · [만들기]가 이미 말한다. 규칙 시험 scripts/rule-card-text-plain.test.ts 15 · 화면 scripts/ui-rules.d/tab-text-plain.mjs
  const empty = (title: string, Icon: typeof FileText, create = false) => <div className={styles.empty} data-files-empty="">
    <Icon className={styles.emptyIcon} aria-hidden="true" strokeWidth={1.4} />
    <p className={styles.emptyTitle} data-files-empty-title="">{title}</p>
    {/* 빈 '파일' 칸에는 만들기 단추 하나(같은 만들기 시트) */}
    {create && <button type="button" className={styles.emptyCreate} aria-haspopup="dialog" onClick={() => setSheet(true)} data-files-create="empty"><Plus aria-hidden="true" />{CREATE_LABEL}</button>}
  </div>;

  /* 제목 줄 만들기 — 다 불러온 뒤, 가운데 만들기 단추가 없을 때만(불러오는 동안 떴다가 사라지지 않게) */
  const headCreate = loaded !== null && !(tab === "files" && !groups.length);
  return <TalkSideScreen {...FILES_FRAME}>
    <div className={styles.screen} data-files="" aria-busy={loaded ? undefined : true}>
      {/* 제목 줄 오른쪽 '+ 만들기' — 참고 앱의 떠 있는 + 원 자리를 옮겼다(own-look files.createButton). 단추 높이는 제목 줄(28)과 같아 제목이 움직이지 않는다 */}
      <div className={styles.head}><FilesHead />{headCreate && <button type="button" className={styles.create} aria-haspopup="dialog" onClick={() => setSheet(true)} data-files-create=""><Plus aria-hidden="true" />{CREATE_LABEL}</button>}</div>
      <div className={styles.segment} role="tablist" aria-label="모음함 보기" data-files-segment="">
        <button type="button" role="tab" aria-selected={tab === "files"} onClick={() => setTab("files")}>파일</button>
        <button type="button" role="tab" aria-selected={tab === "media"} onClick={() => setTab("media")}>미디어</button>
      </div>
      {!loaded ? <div className={styles.empty} aria-hidden="true" />
        : tab === "files" ? (groups.length ? <div className={styles.groups}>
          {groups.map((group) => <section key={group.label} aria-label={group.label}>
            <p className={styles.day}>{group.label}</p>
            {group.items.map((item) => {
              if (isArtifact(item)) {
                const body = <><LineArt src={fileArtUrl(item.kind)} className={styles.art} /><span className={styles.itemText}><b>{item.title}</b><small>{item.label}</small></span><ChevronRight className={styles.itemGo} aria-hidden="true" /></>;
                const own = { className: styles.item, onClick: notAfterPress, "data-files-item": item.kind, ...press({ id: item.key, text: item.title, role: "assistant" }) };
                if (item.viewer) return <a key={item.key} href={item.href} {...own} onClick={(event) => { notAfterPress(event); if (!event.defaultPrevented) { event.preventDefault(); setViewingFile(item.key); } }}>{body}</a>;
                return item.kind === "miniapp" ? <Link key={item.key} href={item.href} {...own}>{body}</Link> : <a key={item.key} href={item.href} {...own}>{body}</a>;
              }
              return <ResultLink key={item.key} title={item.title} href={item.href} onOpen={setResult} className={styles.item} data-files-item={item.kind}>
              <LineArt src={fileArtUrl(item.kind)} className={styles.art} /><span className={styles.itemText}><b>{item.title}</b><small>{KIND_LABEL[item.kind]}</small></span><ChevronRight className={styles.itemGo} aria-hidden="true" />
            </ResultLink>; })}
          </section>)}
        </div> : empty("아직 만든 파일이 없어요", FileText, true))
        : (loaded.media.length || loaded.captures.length ? <div className={styles.media}>
          {loaded.captures.map((item, at) => <a key={item.key} href={item.src} className={styles.photo} aria-label={item.title} onClick={(event) => { notAfterPress(event); if (!event.defaultPrevented) { event.preventDefault(); setViewing(at); } }} data-files-capture="" {...press({ id: item.key, text: item.title, role: "assistant" })}>
            <img src={item.src} alt="" loading="lazy" />
          </a>)}
          {loaded.media.map((item) => <ResultLink key={item.key} title={item.title} href={item.href} onOpen={setResult} className={styles.photo} aria-label={item.title}>
            <img src={item.src} alt="" loading="lazy" referrerPolicy="no-referrer" />
          </ResultLink>)}
        </div> : empty("아직 사진이 없어요", ImageIcon))}
    </div>
    <TalkSheet name="files" title={CREATE_SHEET_TITLE} open={sheet} onClose={() => setSheet(false)}>
      <nav className={styles.kinds} aria-label="만들기" data-files-artifacts={artifacts ? "" : undefined}>
        {artifacts && ARTIFACT_SHEET_ROWS.map((row) => { const Icon = ARTIFACT_ICON[row.key], now = (SEND_KEYS as readonly string[]).includes(row.key); return <Link key={row.key} href={now ? "/plan/talk" : talkAskHref(row.key)} onClick={now ? () => queueTalkSend(sessionStore(), row.key) : undefined} className={styles.kind} data-files-kind={row.key}>
          <span className={styles.kindTile} data-files-tile=""><Icon aria-hidden="true" /></span>
          <span className={styles.kindBody}><b className={styles.kindTitle}>{row.title}</b><span className={styles.kindText}>{row.text}</span></span>
          <ChevronRight className={styles.kindArrow} aria-hidden="true" />
        </Link>; })}
        {FILE_KINDS.map((kind) => { const Icon = kind.icon; return <Link key={kind.ask} href={talkAskHref(kind.ask)} className={styles.kind} data-files-kind={kind.ask}>
          <span className={styles.kindTile} data-files-tile=""><Icon aria-hidden="true" /></span>
          <span className={styles.kindBody}><b className={styles.kindTitle}>{kind.title}</b>{kind.text && <span className={styles.kindText}>{kind.text}</span>}</span>
          <ChevronRight className={styles.kindArrow} aria-hidden="true" />
        </Link>; })}
      </nav>
    </TalkSheet>
    {result && <ScreenCover className={styles.resultCover}><TalkResultSheet title={result.title} href={result.href} onClose={() => setResult(null)} /></ScreenCover>}
    {/* 화면 캡처를 누르면 그림 보기(실측 12-11-b) — 썸네일 줄 = 모음함의 캡처들 */}
    {viewing !== null && loaded && <ImageViewer items={loaded.captures.map((item) => ({ key: item.key, src: item.src, title: item.title, at: item.at, save: `${item.src}?download=1` }))} start={viewing} onClose={() => setViewing(null)} />}
    {viewingFile !== null && loaded && (() => { const images = loaded.artifacts.filter((item) => item.viewer); return <ImageViewer items={images.map((item) => ({ key: item.key, src: item.href, title: item.title, at: item.at, save: `${item.href}?download=1` }))} start={Math.max(0, images.findIndex((item) => item.key === viewingFile))} onClose={() => setViewingFile(null)} />; })()}
    {menu && <FileMenu target={menu} onClose={() => setMenu(null)} onRemoved={removed} />}
  </TalkSideScreen>;
}
