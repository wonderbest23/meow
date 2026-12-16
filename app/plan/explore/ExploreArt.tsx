import type { CSSProperties } from "react";
import { exploreIconUrl } from "../../../lib/explore/tasks";
import styles from "./explore.module.css";

/* 일감 그림 — 선 그림 파일을 틀(mask)로 써서 화면의 파랑을 입힌다(밝은 · 어두운 화면 같은 파일). 규칙 시험: scripts/rule-tabs-new-look.test.ts T7 */
export function ExploreArt({ id }: { id: string }) {
  const image = `url(${exploreIconUrl(id)})`;
  return <i className={styles.art} style={{ WebkitMaskImage: image, maskImage: image } as CSSProperties} />;
}
