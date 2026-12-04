import type { ActionKind } from "../prefs/autonomy";

/*
 * MCP 서버 목록 — 손님 화면에 보이는 '앱에 허락받은 연결'(저장소 밖 설계 13 의 3-6). 순수 데이터: 서버마다 코드에 조건을 덧붙이지 않고 여기 한 줄을 고친다.
 * 넣는 기준(사장님 2026-12-04 22시): 앱 심사 없이 바로 붙는 곳 = OAuth 동적 클라이언트 등록(DCR, RFC 7591)이 된다고 **그 회사 공식 문서에 적힌** 원격 MCP 서버만.
 *   구글처럼 콘솔 앱 등록 · 심사가 필요한 곳, DCR 을 막아 둔 곳(Slack · Asana · GitHub — 공식 문서), 허용 목록 신청이 필요한 곳(Intercom · Square · Dropbox · Figma)은 넣지 않는다(2단계).
 *   source 는 읽은 공식 문서 주소 · checkedAt 은 읽은 날. 다시 확인할 때는 문서를 직접 읽고 고친다(기억 · 제3자 목록으로 채우지 않는다).
 *   authDomains  권한 서버(OAuth) 주소가 이 도메인(하위 포함) 밖이면 연결을 멈춘다 — 서버의 안내 문서가 엉뚱한 곳을 가리키는 것을 막는다(설계 3-5 의 2)
 *   tools        도구 검토표(도구 이름 → 행동 종류 — lib/prefs/autonomy.ts 의 ActionKind). review 가 'reviewed' 일 때만 쓴다: 표 밖 도구는 AI 에게 보이지 않는다.
 *                'pending'(아직 실제 도구 목록을 받아 검토하지 않음)이면 받은 도구를 모두 '늘 묻기'로 고정한다(운영자가 주소로 넣은 서버와 같다)
 * 지금은 모두 운영자 계정만(스위치 MCP_CONNECT_ENABLED). 손님에게 여는 것은 약관 조항 검토 뒤(설계 7장).
 * 규칙 시험: scripts/connect-mcp.test.ts
 */
export type McpCatalogEntry = {
  id: string;
  name: string;
  /** 연결해 두면 무엇을 해 줄 수 있는지(사업하는 사람 기준, 우리 말) */
  summary: string;
  url: string;
  authDomains: readonly string[];
  review: "reviewed" | "pending";
  tools: Readonly<Record<string, ActionKind>>;
  status: "ready" | "soon";
  source: string;
  checkedAt: string;
};

export const MCP_KEY_PREFIX = "mcp-";

export const MCP_CATALOG: readonly McpCatalogEntry[] = [
  { id: "notion", name: "노션", summary: "업무 기록 · 매뉴얼 페이지를 찾아 읽고 정리해요.", url: "https://mcp.notion.com/mcp", authDomains: ["notion.com"], review: "pending", tools: {}, status: "ready",
    source: "https://developers.notion.com/guides/mcp/build-mcp-client", checkedAt: "2026-12-04" },
  { id: "calendly", name: "캘린들리", summary: "예약 일정과 빈 시간을 살펴요.", url: "https://mcp.calendly.com", authDomains: ["calendly.com"], review: "pending", tools: {}, status: "ready",
    source: "https://developer.calendly.com/calendly-mcp-server", checkedAt: "2026-12-04" },
  { id: "airtable", name: "에어테이블", summary: "주문 · 고객 · 재고 표를 읽고 정리해요.", url: "https://mcp.airtable.com/mcp", authDomains: ["airtable.com"], review: "pending", tools: {}, status: "ready",
    source: "https://airtable.com/developers/agents/mcp/getting-started", checkedAt: "2026-12-04" },
  { id: "miro", name: "미로", summary: "회의 보드 · 기획 메모를 읽고 정리해요.", url: "https://mcp.miro.com/", authDomains: ["miro.com"], review: "pending", tools: {}, status: "ready",
    source: "https://developers.miro.com/docs/miro-mcp", checkedAt: "2026-12-04" },
  { id: "zapier", name: "재피어", summary: "이미 만들어 둔 자동화를 살피고 이어서 써요.", url: "https://mcp.zapier.com/api/v1/connect", authDomains: ["zapier.com"], review: "pending", tools: {}, status: "ready",
    source: "https://zapier.com/auth.md", checkedAt: "2026-12-04" },
  { id: "linear", name: "리니어", summary: "할 일 · 업무 요청을 살피고 정리해요.", url: "https://mcp.linear.app/mcp", authDomains: ["linear.app"], review: "pending", tools: {}, status: "ready",
    source: "https://linear.app/docs/mcp", checkedAt: "2026-12-04" },
];

export const findMcpEntry = (id: unknown): McpCatalogEntry | undefined => (typeof id === "string" ? MCP_CATALOG.find((entry) => entry.id === id) : undefined);
export const mcpEntryByKey = (key: string): McpCatalogEntry | undefined => (key.startsWith(MCP_KEY_PREFIX) ? findMcpEntry(key.slice(MCP_KEY_PREFIX.length)) : undefined);
