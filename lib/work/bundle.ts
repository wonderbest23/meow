import JSZip from "jszip";
import { countBoard } from "./checklist";
import { safeFileName } from "./make";
import { WORK_SOURCE_LABEL, type WorkBoard, type WorkFile, type WorkRow } from "./types";

/*
 * 묶어 주기 — 준비된 파일을 zip 하나로 묶고, 세무사에게 보낼 안내 글을 만든다. 보내지는 않는다(손님이 카카오톡으로 직접 보낸다).
 * 안내 글은 상황판에서만 조립한다(AI 없음): '준비됨' 개수 · '아직 없음' 개수가 상황판과 같다(scripts/work-parts.test.ts).
 * 우리 판단은 적지 않는다 — 무엇을 준비했고 무엇이 아직 없는지, 그리고 요청 글에서 이해하지 못한 부분을 그대로 되묻는 것만.
 */
const MISSING_WORD: Record<Exclude<WorkRow["status"], "ready">, string> = { waiting: "준비 전", working: "준비하는 중", customer: "제가 챙기는 중", failed: "구하지 못함" };

export type WorkMessage = { text: string; ready: number; missing: number };

export function bundleMessage(board: WorkBoard): WorkMessage {
  const counts = countBoard(board);
  const ready = board.rows.filter((row) => row.status === "ready"), missing = board.rows.filter((row) => row.status !== "ready");
  const lines = ["안녕하세요.", `요청하신 서류 ${counts.total}건 가운데 준비된 ${ready.length}건을 보내 드립니다. 아직 없는 것은 ${missing.length}건입니다.`];
  if (ready.length) lines.push("", `[준비됨 ${ready.length}건]`, ...ready.map((row, index) => `${index + 1}. ${row.item.name}${row.blanks.length ? ` (빈칸 있음: ${row.blanks.join(", ")})` : ""}`));
  if (missing.length) lines.push("", `[아직 없음 ${missing.length}건]`, ...missing.map((row, index) => `${index + 1}. ${row.item.name} - ${MISSING_WORD[row.status as Exclude<WorkRow["status"], "ready">]}`));
  if (board.unread.length) lines.push("", "[여쭤볼 것]", "보내 주신 글에서 아래 부분은 제가 정확히 이해하지 못했습니다. 알려 주시면 준비하겠습니다.", ...board.unread.map((passage) => `- ${passage.replace(/^[\s\-•*·]+/, "")}`));
  return { text: lines.join("\n"), ready: ready.length, missing: missing.length };
}

export type WorkBundle = { filename: string; zip: Uint8Array; message: WorkMessage; files: string[]; /** 준비됨인데 파일을 찾지 못한 항목 — 있으면 묶지 않는다 */ lost: string[] };

/** 준비된 항목의 파일을 zip 으로 — 파일 이름은 '01_서류이름.확장자'(목록 순서). 안내 글도 '00_안내.txt'로 함께 넣는다 */
export async function bundleBoard(board: WorkBoard, getFile: (fileId: string) => Promise<WorkFile | null>, today: string): Promise<WorkBundle> {
  const message = bundleMessage(board);
  const zip = new JSZip(), names: string[] = [], lost: string[] = [];
  let number = 0;
  for (const row of board.rows) {
    if (row.status !== "ready") continue;
    number++;
    for (const [index, ref] of row.files.entries()) {
      const file = await getFile(ref.id);
      if (!file) { lost.push(row.item.name); continue; }
      const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase().replace(/[^.a-z0-9]/g, "") : "";
      const name = `${String(number).padStart(2, "0")}_${safeFileName(row.item.name)}${row.files.length > 1 ? `_${index + 1}` : ""}${ext}`;
      zip.file(name, file.bytes); names.push(name);
    }
  }
  zip.file("00_안내.txt", message.text);
  return { filename: `서류묶음_${today}.zip`, zip: lost.length ? new Uint8Array() : await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } }), message, files: names, lost };
}

/** 화면 · AI 에게 줄 한 줄 요약(분류별 개수) — 우리 판단 없이 세기만 한다 */
export function sourceSummary(board: WorkBoard): string {
  return (Object.keys(WORK_SOURCE_LABEL) as Array<keyof typeof WORK_SOURCE_LABEL>).map((kind) => ({ kind, count: board.rows.filter((row) => row.item.source === kind).length })).filter((entry) => entry.count).map((entry) => `${WORK_SOURCE_LABEL[entry.kind]} ${entry.count}`).join(" · ");
}
