import { appInitial } from "../../../../lib/connect/apps";
import styles from "./apps.module.css";

/** 앱 칸 — 이름 첫 글자(로고 그림을 가져오지 않는다). row: 줄의 둥근 네모 40 r10(실측 12-12-b) · face: '연결됨' 줄의 겹친 원 24 · detail: 연결 상세 위 */
export function AppTile({ name, kind }: { name: string; kind: "row" | "face" | "detail" }) {
  return <span className={styles[`tile_${kind}`]} aria-hidden="true" data-apps-tile={kind}>{appInitial(name)}</span>;
}
