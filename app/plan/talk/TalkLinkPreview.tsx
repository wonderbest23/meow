"use client";

import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import type { LinkPreview } from "../../../lib/talk/link-preview";
import styles from "./talk.module.css";

/*
 * 링크 미리보기 카드 — 주소가 든 말풍선 다음, 같은 쪽에 붙는다(손님 · AI 둘 다). 누르면 새 창으로 그 주소가 열린다.
 * 참고 앱 실측(값은 lib/talk/measured.json link): 그림 없음 #F4F4F4 288×66 r21 · 왼쪽 지구 #AAAAAA 20 · 제목 16 #000 + 도메인 13 #7A7A7A /
 *   그림 있음 288×229 r22 · 안쪽 4 에 대표 그림 158 높이 r18 · 아래 같은 줄. 말풍선과 사이 6.
 * 서버(/api/talk/link-preview)가 제목을 못 읽으면 카드를 그리지 않는다. 그림이 안 열리면 그림 없는 모양으로.
 * 실측 없는 값: 글 오른쪽 여백(왼쪽 아이콘 여백 20 과 같게) · 제목 · 도메인 줄 높이 20 · 16.
 * fallback: 맡긴 일의 링크 카드(lib/talk/result-cards.ts) — 미리보기를 못 읽어도 작업 서버가 본 쪽 제목 · 사이트로 그림 없는 카드가 남는다(주소는 이미 걸러진 방문한 쪽).
 */
const seen = new Map<string, Promise<LinkPreview | null>>();
function load(url: string): Promise<LinkPreview | null> {
  let pending = seen.get(url);
  if (!pending) {
    pending = fetch(`/api/talk/link-preview?url=${encodeURIComponent(url)}`, { cache: "default" }).then((res) => (res.ok ? res.json() : null)).then((body: { preview?: LinkPreview | null } | null) => body?.preview ?? null).catch(() => null);
    seen.set(url, pending);
    if (seen.size > 100) seen.delete(seen.keys().next().value!);
  }
  return pending;
}

export function TalkLinkPreview({ url, fallback }: { url: string; fallback?: { title: string; host: string } }) {
  const [loaded, setLoaded] = useState<LinkPreview | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => { let alive = true; void load(url).then((found) => { if (alive) setLoaded(found); }); return () => { alive = false; }; }, [url]);
  // 링크 카드는 누르면 방문한 그 주소로 간다(미리보기가 따라간 넘겨주기 주소가 아니라) — 그림만 미리보기에서 빌린다
  const preview = fallback ? { url, title: fallback.title, host: fallback.host, ...(loaded?.image ? { image: loaded.image } : {}) } : loaded;
  if (!preview) return null;
  const image = preview.image && !broken ? preview.image : null;
  return <a className={styles.link} href={preview.url} target="_blank" rel="noopener noreferrer" data-talk-link-preview="" data-image={image ? "" : undefined}>
    {/* eslint-disable-next-line @next/next/no-img-element -- 남의 사이트 그림 주소라 이미지 최적화 서버를 거치지 않는다 */}
    {image && <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />}
    <span className={styles.linkRow}><Globe aria-hidden="true" /><span className={styles.linkText}><strong>{preview.title}</strong><small>{preview.host}</small></span></span>
  </a>;
}
