"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, FileStack, FileText, Globe, ImageIcon, LayoutGrid, ListChecks, Plus, Stamp } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { TalkSheet } from "../../../components/talk-sheet";
import { fileGroups, fileItems, siteMedia, siteState, type FileKind, type FileSite, type HomepageState, type MediaItem } from "../../../lib/files/items";
import { isPlaceholderPhoto } from "../../../lib/landing/domain";
import { hydrateFromServer, isSamplePlan, loadState, type Plan } from "../../../lib/plan-builder/plan-store";
import { talkAskHref } from "../../../lib/talk/asks";
import { ARTIFACT_SHEET_ROWS, artifactFileItems, type ArtifactFileItem } from "../../../lib/artifacts/sheet";
import type { ArtifactKind, ArtifactSummary } from "../../../lib/artifacts/types";
import styles from "./files.module.css";

export const FILES_TITLE = "보관함";

/*
 * 보관함 탭 — 참고 앱 실측 2-6(값은 lib/talk/measured.json files · createSheet · files.module.css):
 *   흰 바탕 · 큰 제목 · 나눔 단추 2칸(파일 · 미디어) · 비었으면 가운데 빈 상태 · 오른쪽 아래 + 원 → 만들기 시트(종류 3줄).
 *   파일   이 계정의 사업계획서 · 홈페이지 · 시작 준비(lib/files/items.ts) — 날짜 묶음, 누르면 그 결과 화면. 사업 목록은 기존 저장본(hydrateFromServer), 홈페이지는 /api/plan/landing.
 *   미디어 홈페이지에 넣은 사진 — 없으면 빈 상태.
 *   만들기 시트 3줄(사업계획서 · 홈페이지 · 서류)은 대화 초안 주소(?ask= — lib/talk/asks.ts)로 간다.
 *   결과물(artifacts — 스위치를 켠 운영자만): 시트 맨 위에 참고 앱 세 줄(문서 · 이미지 · 미니앱), 파일 목록에 만든 결과물(lib/artifacts/sheet.ts)
 * 규칙 시험: scripts/five-tabs-measured.test.ts · scripts/ui-rules.mjs 규칙 ⑬
 */
const FILE_KINDS = [
  { ask: "plan", title: "사업계획서", text: "말로 사업을 설명하면 실행까지 쓸 수 있는 계획서로 정리해 드려요", icon: FileText },
  { ask: "homepage", title: "홈페이지", text: "사업 내용으로 가게 홈페이지를 만들고 공개까지 도와 드려요", icon: Globe },
  { ask: "documents", title: "서류", text: "신고 · 지원 신청에 필요한 서류를 챙기고 한 묶음으로 모아 드려요", icon: Stamp },
] as const;
const KIND_ICON: Record<FileKind, typeof FileText> = { plan: FileText, homepage: Globe, prep: ListChecks };
const KIND_LABEL: Record<FileKind, string> = { plan: "문서", homepage: "홈페이지", prep: "실행판" };
const ARTIFACT_ICON: Record<ArtifactKind, typeof FileText> = { document: FileStack, image: ImageIcon, miniapp: LayoutGrid };

type Loaded = { plans: Plan[]; homepages: Record<string, HomepageState>; media: MediaItem[]; artifacts: ArtifactFileItem[] };
type Row = (ReturnType<typeof fileItems>[number] & { label?: undefined }) | ArtifactFileItem;
const isArtifact = (row: Row): row is ArtifactFileItem => row.label !== undefined;

export default function Files({ artifacts = false }: { /** 결과물 스위치를 켠 운영자 — 시트에 참고 앱 세 줄, 목록에 결과물 */ artifacts?: boolean }) {
  const [tab, setTab] = useState<"files" | "media">("files");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    let alive = true;
    const own = (plans: Plan[]) => plans.filter((plan) => !isSamplePlan(plan.id));
    const made = artifacts ? fetch("/api/artifacts", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null))
      .then((data: { items?: ArtifactSummary[] } | null) => artifactFileItems(data?.items ?? [])).catch(() => []) : Promise.resolve([]);
    hydrateFromServer(false).catch(() => loadState()).then(async (state) => {
      const plans = own(state.plans);
      const sites = await Promise.all(plans.map((plan) => fetch(`/api/plan/landing?planId=${encodeURIComponent(plan.id)}`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null)).then((data: { site?: FileSite } | null) => data?.site ?? null).catch(() => undefined)));
      if (!alive) return;
      setLoaded({
        plans,
        homepages: Object.fromEntries(plans.map((plan, index) => [plan.id, sites[index] === undefined ? null : siteState(sites[index])])),
        media: plans.flatMap((plan, index) => siteMedia(plan.id, plan.title, sites[index], isPlaceholderPhoto)),
        artifacts: await made,
      });
    });
    return () => { alive = false; };
  }, [artifacts]);
  const groups = useMemo(() => (loaded ? fileGroups<Row>([...fileItems(loaded.plans, loaded.homepages), ...loaded.artifacts].sort((a, b) => b.at - a.at)) : []), [loaded]);

  const empty = (title: string, text: string, Icon: typeof FileText) => <div className={styles.empty} data-files-empty="">
    <Icon className={styles.emptyIcon} aria-hidden="true" strokeWidth={1.4} />
    <p className={styles.emptyTitle} data-files-empty-title="">{title}</p>
    <p className={styles.emptyText} data-files-empty-text="">{text}</p>
  </div>;

  return <TalkSideScreen title={FILES_TITLE} current="files" side={16}>
    <div className={styles.screen} data-files="" aria-busy={loaded ? undefined : true}>
      <h1 className={styles.title} data-page-title="">{FILES_TITLE}</h1>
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
                return item.href ? <a key={item.key} href={item.href} download className={styles.item} data-files-item={item.kind}>{body}</a>
                  : <div key={item.key} className={styles.item} aria-disabled="true" data-files-item={item.kind}>{body}</div>;
              }
              const Icon = KIND_ICON[item.kind]; return <Link key={item.key} href={item.href} className={styles.item} data-files-item={item.kind}>
              <span className={styles.itemTile}><Icon aria-hidden="true" /></span>
              <span className={styles.itemText}><b>{item.title}</b><small>{KIND_LABEL[item.kind]}</small></span>
            </Link>; })}
          </section>)}
        </div> : empty("아직 만든 문서가 없어요", "대화로 사업계획서나 홈페이지를 만들면\n여기에 모여요", FileText))
        : (loaded.media.length ? <div className={styles.media}>
          {loaded.media.map((item) => <Link key={item.key} href={item.href} className={styles.photo} aria-label={item.title}>
            <img src={item.src} alt="" loading="lazy" referrerPolicy="no-referrer" />
          </Link>)}
        </div> : empty("아직 사진이 없어요", "홈페이지에 넣은 사진이\n여기에 모여요", ImageIcon))}
    </div>
    <button type="button" className={styles.plus} aria-label="만들기" aria-haspopup="dialog" onClick={() => setSheet(true)} data-files-plus=""><Plus aria-hidden="true" /></button>
    <TalkSheet name="files" title="무엇을 만들어 볼까요?" open={sheet} onClose={() => setSheet(false)}>
      <nav className={styles.kinds} aria-label="만들 것" data-files-artifacts={artifacts ? "" : undefined}>
        {artifacts && ARTIFACT_SHEET_ROWS.map((row) => { const Icon = ARTIFACT_ICON[row.key]; return <Link key={row.key} href={talkAskHref(row.key)} className={styles.kind} data-files-kind={row.key}>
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
  </TalkSideScreen>;
}
