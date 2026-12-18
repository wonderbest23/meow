# 오늘창업 작업 서버 — 서버에 올리기

"작업 서버"는 손님 대신 사이트를 여는 **가상 브라우저(크롬)** 와 그것을 움직이는 **두뇌(Claude)** 가 도는 프로그램이다.
오늘창업 사이트와 따로, 컨테이너 하나로 돈다. 이 폴더에는 그 컨테이너를 만들고 올리고 지우는 데 필요한 것이 다 있다.

- 코드: `scripts/agent-runner/remote/`(잠금 · 상한) · `lib/agent/run/`(엔진 · 안전 규칙) · 설명: `docs/실행형-에이전트-가상브라우저-시제품-2026-12-03.md`
- 운영 사이트(Cloudflare) 배포와 무관하다. `main` 에 병합해도 이 서버는 바뀌지 않는다 — 올리는 것은 아래 `deploy.sh` 뿐이다.

| 파일 | 하는 일 |
| --- | --- |
| `Dockerfile` | node 22 + 크롬(chromium · 한국어 꾸러미) + 한글 글꼴 + 가상 화면(xvfb). 소스를 한 파일로 묶어 넣는다. 루트가 아닌 사용자로 돈다 |
| `compose.yml` | 서비스 하나. `127.0.0.1:18311` 에만 열림(+ 실시간 영상을 켰을 때만 쓰이는 UDP `50000-50019/udp`) · 메모리 2.5GB · CPU 1.5 · 읽기 전용 · 전용 네트워크 |
| `seccomp-chrome.json` | 도커 기본 보안 프로필 + 크롬 샌드박스가 쓰는 호출 4개(아래 '크롬 샌드박스') |
| `nginx-site.conf.example` | 앞에 두는 nginx 설정 예시(독립 파일) |
| `deploy.sh` · `rollback.sh` · `remove.sh` | 올리기 · 전 이미지로 되돌리기 · 지우기(이 Mac 에서 ssh 로) |
| `stage.sh` | 올릴 소스만 모은다(deploy · 검증이 같이 쓴다) |
| `smoke.mjs` · `verify-local.sh` · `fake-vault.mjs` | 약속을 전부 쳐 보는 점검 · 이 Mac 에서 컨테이너 통째로 검증(0원) · 검증용 가짜 금고 API |
| `package.json` · `package-lock.json` | 이미지를 묶을 때만 쓰는 의존성(루트와 같은 버전) |

## 1. 올리는 순서

서버에는 이미 전용 계정 `oneulagent`, 폴더 `/opt/oneul-agent`(`app/` · `work/` · `.env`)가 있다.

1. **환경값 넣기** — 서버의 `/opt/oneul-agent/.env` 에 아래 표의 "꼭" 항목을 넣는다(값은 서버에서 직접. 채팅 · 저장소에 붙이지 않는다).
2. **올리기** — 이 Mac 의 저장소 폴더에서:
   ```bash
   bash ops/agent-runner/deploy.sh <ssh 호스트별칭>
   ```
   소스를 `/opt/oneul-agent/app` 에 올리고 → 이미지를 만들고(그동안 옛 판은 그대로 일한다) → **옛 판이 돌던 일을 마무리하기를 기다리고**(남은 일 수를 30초마다 보인다 · 최대 25분 · 남은 일이 0 이면 곧바로) → 새 판을 띄우고 → healthz 가 `"draining":false` 인지 본다. 첫 빌드는 몇 분 걸린다.
   - 기다리는 동안 새 일은 받지 않는다 — 손님에게는 "작업 서버를 새로 올리는 중이에요. 몇 분 뒤 다시 말씀해 주세요." 한 줄(하루 횟수에 세지 않는다). 손님이 없는 시간에 올리면 기다림이 없다.
   - 급하게 바꿔야 하면(돌던 일을 끊어도 될 때만) 서버에서 `docker compose -p oneul-agent up -d --timeout 30` — 30초 뒤 남은 일은 "서버가 다시 시작돼 멈췄어요"로 끝난다.
   건드리는 것은 `/opt/oneul-agent/app` 과 이름이 `oneul-agent` 로 시작하는 컨테이너 · 이미지 · 네트워크뿐이다.
3. **확인** — 서버에서:
   ```bash
   curl -s http://127.0.0.1:18311/healthz        # {"ok":true,"draining":false,"active":0} — active = 지금 도는 일 수(숫자만)
   docker ps --filter name=oneul-agent-runner     # (healthy) · 127.0.0.1:18311
   docker logs --tail 20 oneul-agent-runner       # 'agent runner up mode=server brain=claude …' 한 줄
   ```
4. **nginx** — `nginx-site.conf.example` 의 `AGENT_HOST` 를 실제 호스트 이름으로 바꿔 `/etc/nginx/sites-available/oneul-agent.conf` 로 두고:
   ```bash
   sudo ln -s /etc/nginx/sites-available/oneul-agent.conf /etc/nginx/sites-enabled/oneul-agent.conf
   sudo nginx -t && sudo systemctl reload nginx
   curl -s https://<호스트 이름>/healthz           # {"ok":true,"draining":false,"active":0}
   ```
   인증서는 그 호스트 이름용을 먼저 받아 둔다. 다른 사이트의 설정 파일은 열지 않는다. `nginx -t` 가 실패하면 링크만 지우면 원래대로다.
5. **오늘창업 쪽에 알려 줄 것** — 작업 서버 주소(`https://<호스트 이름>`)와 같은 `AGENT_RUNNER_KEY`.

## 2. 환경값 (`/opt/oneul-agent/.env` — 이름과 뜻만, 값은 여기 적지 않는다)

| 이름 | 뜻 | 기본값 |
| --- | --- | --- |
| `AGENT_RUNNER_KEY` | **꼭.** 오늘창업 서버와 나눠 갖는 열쇠(32자 이상). 없거나 짧으면 시작하지 않는다 | 없음 |
| `ANTHROPIC_API_KEY` | **꼭.** Claude 두뇌(모델 `claude-sonnet-5-5`)를 부르는 열쇠. 없으면 시작하지 않는다 | 없음 |
| `AGENT_ALLOWED_ORIGINS` | **꼭.** 손님 화면이 열리는 주소(쉼표로 여럿). 예: `https://oneulstart.com`. 비어 있으면 손님 기기가 붙지 못한다 | 비어 있음 |
| `AGENT_POST_FILE_HOSTS` | 준비된 게시물(인스타그램에 대신 올리기)의 사진을 받아 올 주소의 호스트(쉼표로 여럿) — 우리 사진 보관소(Supabase Storage) 호스트만. 비어 있으면 그 일을 받지 않는다(400) | 비어 있음 |
| `AGENT_VAULT_KEY` | 로그인 저장(금고) 열쇠. `v1:<base64 32바이트>` 모양, 또는 값만 넣고 버전은 아래에. 없으면 금고만 끄고 작업은 돈다 | 없음(금고 꺼짐) |
| `AGENT_VAULT_KEY_VERSION` | 금고 열쇠의 버전(`v1` 또는 `1`) — 위 값에 `v1:` 이 안 붙어 있을 때만 쓴다 | 없음 |
| `AGENT_MAX_CONCURRENT` | 동시에 도는 작업(브라우저) 수 | 2 |
| `AGENT_HANDOFF_TIMEOUT_MINUTES` | 손님을 기다리는 시간(분). 넘으면 작업을 닫고 브라우저 프로필을 지운다 | 30 |
| `AGENT_RUN_MAX_MINUTES` | 한 실행에서 에이전트가 움직이는 시간(분, 손님을 기다린 시간 제외) | 25 |
| `AGENT_RUN_MAX_STEPS` | 한 실행의 걸음(= AI 호출) 수 | 45 |
| `AGENT_RUN_USD_LIMIT` | 한 실행의 AI 비용 상한(달러) | 1.0 |
| `AGENT_GLOBAL_DAILY_USD_LIMIT` | **서버 전체** 하루 AI 비용 총액 상한(달러, 한국 시간 자정에 새로 센다). 예전 이름 `AGENT_DAILY_USD_LIMIT` 도 새 이름이 없을 때만 이 값으로 읽는다(경고) | 5 |
| `AGENT_GLOBAL_DAILY_RUN_LIMIT` | **서버 전체** 하루에 시작할 수 있는 작업 수. 예전 이름 `AGENT_DAILY_RUN_LIMIT` 도 새 이름이 없을 때만 이 값으로 읽는다(경고) — 사이트 쪽 같은 이름(손님별)과 헷갈리지 않게 바꿨다 | 10 |
| `AGENT_OWNER_DAILY_USD_LIMIT` | **손님 한 명**의 하루 AI 비용 상한(달러) — 장부 줄의 손님 가명으로 센다 | 2 |
| `AGENT_OWNER_DAILY_RUN_LIMIT` | **손님 한 명**이 하루에 시작할 수 있는 작업 수 | 5 |
| `AGENT_CHROME_SANDBOX` | `off` 로 두면 크롬 샌드박스를 끈다 — 샌드박스가 안 켜지는 서버에서만(아래) | 켜짐 |
| `AGENT_VAULT_API_URL` | 금고를 운영 DB 에 두는 길 — 오늘창업 서버의 금고 API 주소(`https://oneulstart.com/api/agent/vault`). 없으면 메모리(다시 뜨면 사라진다). https 가 아니면 시작하지 않는다 | 없음(메모리) |
| `AGENT_EVENT_API_URL` | 작업 상태가 바뀌면(사람 필요 · 끝 · 실패) 오늘창업 서버에 알리는 길 — `https://oneulstart.com/api/agent/runs`(작업 서버가 `POST <주소>/<작업 번호>/event`, 머리글 `x-agent-key` = `AGENT_RUNNER_KEY`). 손님이 앱을 닫아도 메일이 가게 한다. 글(화면 글 · 안내 · 요약)은 보내지 않는다. 없으면 알리지 않는다 · 모양이 틀리면 경고만 하고 알리지 않는다 | 없음(알림 꺼짐) |
| `AGENT_PAYMENT_GUARD` | `AGENT_PAYMENT_GUARD=1` 이면 결제 지킴이를 켠다 — 결제 승인 카드에 상품 · 합계 · 예약 조건, 승인 금액 기록 · 결제 화면 금액이 다르면 차이를 먼저 보이고 다시 묻기, 팁은 손님이 정함, 결제 뒤 확인 번호 확인 · 결제됐는지 모르면 재결제 막기 · 같은 오류 두 번이면 멈춤(lib/agent/run/payment-guard.ts). 그 밖의 값 · 없음은 꺼짐 | 꺼짐 |
| `AGENT_LIVE_WEBRTC` | `AGENT_LIVE_WEBRTC=1` 이면 손님 기기에 서버 화면을 실시간 영상(WebRTC · H.264)으로 보낸다. 5초 안에 영상이 안 서면 기기는 JPEG 화면 그대로. 그 밖의 값 · 없음은 꺼짐(JPEG 만) | 꺼짐 |
| `AGENT_RTC_PUBLIC_IP` | 실시간 영상용 — 서버의 **공인 IPv4 숫자**(Lightsail 고정 IP). 없으면 서버 밖의 기기는 영상이 서지 않는다. 이름(도메인) · 틀린 모양이면 영상을 끄고 경고만 | 없음 |
| `AGENT_RTC_PORTS` | 실시간 영상이 쓰는 UDP 포트 범위(`시작-끝`, 1024~65535, 100개까지). 바꾸면 `compose.yml` 의 포트 줄과 서버 방화벽도 같게 | `50000-50019` |
| `AGENT_DRAIN_MAX_MINUTES` | 내려갈 때(새 판 올리기 · `docker stop`) 돌던 일이 끝나기를 기다리는 한도(분, 0~25). 그동안 새 일은 받지 않고, 한도에 닿으면 남은 일(손님 차례 — 승인 · 로그인 대기 포함)은 "서버가 다시 시작돼 멈췄어요"로 멈춘다. 기본 = 한 실행 시간 상한 기본(25분) — 배포 순간에 움직이던 일은 제 상한까지 돈다. 위쪽 끝 25분은 `compose.yml` 의 `stop_grace_period: 26m` 에 맞춘 것(올리려면 둘을 함께 · `scripts/agent-runner-drain.test.ts`). `AGENT_RUN_MAX_MINUTES` 보다 짧으면 경고 | 25 |
| `AGENT_CHROME_HEADLESS` | `0` 이면 화면 있는 보통 크롬을 가상 화면(Xvfb) 위에 띄운다 — 창 없는 크롬을 막는 사이트(쿠팡 판매자센터)용. 그 밖의 값 · 없음은 창 없는 크롬 | 창 없는 크롬 |

- 숫자가 틀린 모양이면 시작하지 않는다(로그에 어느 이름인지 나온다 — 값은 나오지 않는다).
- 값에 `$` 가 들어 있으면 작은따옴표로 감싼다(`KEY='…'`).
- **넣으면 안 되는 것**: `AGENT_VERIFY_FAKE_SITE`, `AGENT_BRAIN` — 검증 전용이다(가짜 사이트로만 간다). `deploy.sh` 가 `.env` 에 이 이름이 있으면 멈춘다. 켜진 채 뜨면 시작 로그에 `!!!` 로 크게 경고가 나온다.
- 값을 바꾼 뒤에는 서버에서 `cd /opt/oneul-agent/app/ops/agent-runner && docker compose up -d --force-recreate` — 옛 판이 돌던 일을 마무리할 때까지(최대 25분) 기다렸다가 바뀐다. 기다림 중 남은 일 수: `curl -s http://127.0.0.1:18311/healthz`.

### 실시간 영상(WebRTC) 켜기 — 사장님 확인 뒤에만

기본은 꺼짐이고, 꺼져 있으면 손님 기기는 지금처럼 JPEG 화면을 본다. 켜는 순서:

1. **방화벽** — Lightsail 콘솔 → 인스턴스 → 네트워킹 → IPv4 방화벽에 규칙 추가: 사용자 지정 · **UDP** · `50000-50019`. (열지 않으면 영상이 서지 않고 기기는 5초 뒤 JPEG 로 본다 — 망가지지는 않는다)
2. **환경값** — `/opt/oneul-agent/.env` 에 `AGENT_LIVE_WEBRTC=1` 과 `AGENT_RTC_PUBLIC_IP=<고정 IP 숫자>`.
3. **다시 띄우기** — `docker compose up -d --force-recreate` 뒤 `docker logs --tail 5 oneul-agent-runner` 에 `rtc=on ports=50000-50019` 가 보이면 켜진 것.
4. **끄기** — `.env` 에서 `AGENT_LIVE_WEBRTC` 줄을 지우고 다시 띄우면 JPEG 만. 방화벽 규칙도 지운다.

- 영상은 손님 기기가 서버의 UDP 포트로 **직접** 붙는다(TURN 중계 없음). 회사 · 학교 망처럼 UDP 를 막는 곳에서는 JPEG 로 본다.
- 영상 하나에 ffmpeg 하나가 돈다 — 동시 영상 수는 `AGENT_MAX_CONCURRENT`(기본 2)까지. 넘으면 그 기기는 JPEG.
- 신호(SDP)는 기존 입장권 통로로만 오가고, SDP · 화면 그림 · ffmpeg 출력은 로그에 남지 않는다.

## 3. 잠금과 상한 (코드가 지키는 것 — `scripts/agent-server.test.ts` 가 PR 마다 확인)

**누가 부를 수 있나**

| 길 | 조건 | 아니면 |
| --- | --- | --- |
| `GET /healthz` | 없음 — `{"ok":true,"draining":참거짓,"active":숫자}` 만 준다(내려가는 중인가 · 남은 일 수, 손님 · 작업 번호 없음) | — |
| `POST /runs` · `GET /runs/:id` · `POST /runs/:id/stop` | 머리글 `x-agent-key` 가 `AGENT_RUNNER_KEY` 와 같다 | 401 |
| `WebSocket /runs/:id/live?token=…` | Origin 이 허용 목록에 있고, 입장권이 그 작업 것 · 만료 전 · 그 손님 것 | 403(Origin) · 401(입장권) |

- `POST /runs` 본문 `{ owner, kind: "connect", connectionId, viewport }` → `{ runId }` — 앱 · 서비스 연결(`lib/agent/connections.ts`). 열려 있고 로그인 상태를 받는 서비스만(아니면 400), 금고가 꺼져 있으면 503 `vault_off`. AI 를 부르지 않는다(장부에 0원 한 줄). 상한은 아래와 같이 센다.
- `POST /runs` 본문 `{ owner, planId, recipeId, vault, viewport }` → `{ runId }`.
  상한에 걸리면 `429 {reason:"busy"}`(동시 실행) · `429 {reason:"daily_limit"}`(그 손님의 하루 횟수 · 금액 — 내 한도) · `429 {reason:"server_limit"}`(서버 전체 하루 횟수 · 금액 — 모두 거절) · `409 {reason:"owner_active", runId}`(그 손님이 이미 돌리는 작업 — 그 번호를 돌려준다).
- 두 시작 모양 모두 `autonomy`(손님이 고른 '어디까지 알아서 할까요' — `ask_all` · `ask_irreversible` · `max_auto`)를 받는다. 없거나 이상하면 `ask_irreversible`(예전 동작)로 돌고 거절하지 않는다. 단계와 상관없이 결제 · 송금 · 최종 제출은 승인해도 누르지 않고, 비밀 칸 · 주소 규칙은 그대로다(`scripts/agent-autonomy.test.ts`). 시작 기록에 `autonomy=…` 가 남는다.
- `GET /runs/:id` 는 상태 · 걸음 기록 · 결과 · `owner` · `planId`. 화면 그림과 입력 내용은 없다.
- `owner` 는 오늘창업 서버가 만든 32글자 가명(`[A-Za-z0-9_-]{32}`)이다 — 계정 번호 · 이메일은 오지 않는다. `recipeId` 는 열렸고(`ready`) 화면을 띄우는 방식(`screen`)인 일만(아니면 400). `vault` 는 받은 사업 정보를 그대로 쓰고, `viewport` 는 없으면 412×640.
- 화면 통로 메시지(웹 쪽 `lib/agent/remote/live.ts` 와 같은 모양): 서버 → 기기 `{event:"state"|"frame"|"fields", data}` — 붙자마자 지금 상태 · 마지막 화면 · 입력칸 자리를 보낸다. 기기 → 서버 `{type:"input", input:{type:"tap"|"text"|"key"|"scroll", …}}`(좌표는 0~1 비율) · `{type:"resume", saveLogin}`.
  입장권이 만료되면 번호 `4401`(`token_expired`)로 끊는다 — 기기는 새 입장권으로 다시 붙는다. 작업이 끝나면 `4410`.
- 개발용 길(가짜 사이트 · `/vault` · `/events` · `/input`)은 server 모드에 없다(401).

**얼마나 돌 수 있나**

| 상한 | 기본 | 넘으면 |
| --- | --- | --- |
| 동시 실행 | 2개 | 429 busy — 브라우저를 열지 않는다 |
| 손님당 동시 | 1개 | 409 owner_active |
| 넘겨받기 대기 | 30분 | 작업을 닫고 브라우저 · 프로필 삭제 |
| 내려가기(새 판 올리기) 기다림 | 25분 | 새 일은 503 `shutting_down`, 남은 일은 "서버가 다시 시작돼 멈췄어요" |
| 한 실행(움직이는 시간 · 걸음) | 25분 · 45걸음 | 그 작업만 멈춘다 |
| 한 실행(기다린 시간 포함) | 25분 + 대기 상한 × 2 | 그 작업만 멈춘다 |
| 한 실행 AI 비용 | 1달러 | 넘기 **직전에** 스스로 멈춘다(다음 한 번이 가장 비쌀 때를 더해 본다) |
| 손님 한 명 하루 AI 비용 | 2달러 | 그 손님의 도는 작업은 직전에 멈추고("오늘 쓰실 수 있는 한도…"), 새 작업은 429 daily_limit. 다른 손님은 그대로 |
| 손님 한 명 하루 시작 횟수 | 5번 | 429 daily_limit(그 손님만) |
| 서버 전체 하루 AI 비용 | 5달러 | 도는 작업은 직전에 멈추고("이용하는 분이 많아…"), 새 작업은 누구든 429 server_limit |
| 서버 전체 하루 시작 횟수 | 10번 | 429 server_limit(누구든) |
| 컨테이너 | 메모리 2.5GB · CPU 1.5 · 프로세스 800개 | 도커가 막는다(다른 서비스에 번지지 않는다) |

- 갈 수 있는 사이트는 작업 설명서(`lib/agent/recipes.ts`)에서 `ready` 인 일의 사이트뿐이다 — 지금은 사업자등록(홈택스) 하나.
- **정부 사이트는 로그인을 저장하지 않는다.** `lib/agent/run/site-policy.ts` 의 표(`go.kr` · `gov.kr` · `4insure.or.kr`)에 있는 사이트에서는 "다음부터 자동으로 로그인"을 묻지 않고, 저장하라는 답이 와도 무시한다.
- 제출 · 결제 · 로그인 · 비밀번호 칸은 에이전트가 하지 않고 손님에게 넘긴다(`lib/agent/run/guard.ts` — 두뇌가 무엇이든 같다).

## 4. 디스크 · 로그에 남는 것

| 자리 | 내용 | 얼마나 |
| --- | --- | --- |
| `/opt/oneul-agent/work/data/ledger/<날짜>.json` | 그날의 비용 장부(작업 번호 · 토큰 수 · 달러) | 35일 |
| `/opt/oneul-agent/work/data/runs/<작업 번호>.json` | 작업 요약(쉬운 말 걸음 기록 · 결과 · 손님 번호) | 끝난 뒤 24시간 |
| `/opt/oneul-agent/work/profiles/` | 작업이 도는 동안의 브라우저 프로필 | 작업이 끝나면 바로 삭제(작업이 없으면 비어 있다) |
| `docker logs oneul-agent-runner` | 요청 한 줄(방법 · 경로 모양 · 상태 · 걸린 시간 · 작업 번호)과 작업 시작 · 끝 한 줄 | 10MB × 3 |

- 화면 그림 · 손님이 친 글 · 열쇠 · 입장권 · 사업 정보 값 · 손님 번호 · AI 응답은 **로그에 쓰지 않는다**(시험이 표식 문자열 0번으로 고정).
- nginx 예시는 접속 기록에 주소의 `?token=…` 을 남기지 않게 경로만 적는다.
- **내려갈 때**(`docker stop` · 재배포 · SIGTERM): 새 일은 받지 않고(`POST /runs` 503 `shutting_down` — 웹이 "새로 올리는 중" 한 줄로 보이고 하루 횟수는 돌려준다), 돌던 일은 `AGENT_DRAIN_MAX_MINUTES`(25분)까지 스스로 끝나기를 기다린다 — 그 안에 끝난 일은 제 결과로 남는다. 그동안 손님 화면 · 답 · 넘겨받기는 그대로 통한다. 한도에 닿으면 남은 일은 "서버가 다시 시작돼 멈췄어요"로 멈추고 크롬과 프로필을 정리한 뒤 내려간다. 로그: `drain start active=N limit=초` · `drain end finished=N stopped=N`(숫자만).
- 프로세스가 갑자기 죽었으면(SIGKILL · 정전) 다시 뜰 때: 끝난 작업의 결과는 그대로 조회되고, 돌던 작업은 "서버가 다시 시작돼 멈췄어요"로 보인다. 하루 상한은 이어서 센다.

## 5. 금고(로그인 저장)

- 금고에 드는 것은 **로그인 상태(쿠키 묶음)** 뿐이다 — 손님이 '앱 · 서비스 연결'에서 직접 로그인했을 때(또는 일 도중 '다음부터 자동으로 로그인'에 동의했을 때). 아이디 · 비밀번호는 받지 않는다.
- 내용은 작업 서버의 `AGENT_VAULT_KEY` 로 잠근다(봉투 암호화). 평문은 브라우저에 넣는 순간에만 작업 서버 메모리에 있다.
- **저장소**(`scripts/agent-runner/remote/main.ts` 의 `createSealedStore()`):
  - `AGENT_VAULT_API_URL` 이 있으면 오늘창업 서버의 금고 API(`/api/agent/vault/items` — 머리글 `x-agent-key`, 값은 `AGENT_RUNNER_KEY`)를 거쳐 운영 DB 표 `agent_sealed_items` 에 **암호문만** 둔다. 작업 서버는 DB 열쇠를 갖지 않는다. 컨테이너가 다시 떠도 남는다.
  - 없으면 메모리 — 다시 뜨면 사라진다(손님이 다시 연결하면 된다). 시작 로그에 `vault=remote` 또는 `vault=memory` 로 나온다.
- 금고 API 가 잠깐 안 되면: 일은 이어지고 기록에 "로그인을 저장하지 못했어요" 한 줄이 남는다. 연결하기 작업은 "로그인 상태를 저장하지 못했어요. 잠시 뒤 다시 연결해 주세요"로 끝난다.
- 정부 사이트(`go.kr` · `gov.kr` · `4insure.or.kr`)의 로그인 상태는 엔진도 금고 API 도 받지 않는다.
- `AGENT_VAULT_KEY` 를 잃으면 저장된 로그인 상태는 열 수 없다(손님이 다시 연결). `AGENT_RUNNER_KEY` 를 바꾸면 손님 가명이 바뀌어 예전 줄을 찾지 못한다 — 바꿀 때는 표 `agent_sealed_items` 를 비우는 것까지 한 묶음으로 한다(운영 DB 변경 — 사장님 OK 먼저).

### 본인확인 정보(간편인증 대행)

- 오늘창업 서버가 `POST /identity {owner, identity:{name, birth, phone}}`(머리글 `x-agent-key`)로 넘기면 금고 열쇠로 봉인해 금고에 한 줄로 둔다(손님마다 하나 · 자리 `identity.self`). `GET /identity` 는 맡을 수 있는지(`vault`)만 답한다. 금고가 꺼져 있으면(`AGENT_VAULT_KEY` 없음) 503 — 사이트는 입력 카드를 묻지 않고 손님이 화면에서 직접 인증한다.
- 로그에는 `POST /identity 200 12ms` 한 줄뿐이다(값 · 손님 번호 없음). 값은 디스크에 평문으로 남지 않는다.
- 엔진은 작업 설명서의 `identity` 단계가 있는 일에서만, 두뇌(AI)에게 묻기 전에 금고 → 브라우저 입력칸으로 넣고 [인증 요청]을 누른다. 그 화면이 떠 있는 동안 두뇌에게 화면 그림과 그 칸의 값을 주지 않는다. 규칙: `scripts/agent-identity.test.ts`.
- 검증 전용(`AGENT_VERIFY_FAKE_SITE=1`)의 가짜 사이트에는 가짜 간편인증 화면이 있다. `AGENT_FAKE_APPROVE=manual` 이면 저절로 승인되지 않는다(시험이 승인한다).

## 6. 크롬 샌드박스 — 어떻게 했고 무엇을 타협했나

크롬은 사이트 코드를 가두는 자체 샌드박스를 갖고 있다. 컨테이너 안에서는 이것이 기본으로는 켜지지 않는다(도커 기본 보안 프로필이 샌드박스가 쓰는 "사용자 이름공간" 호출을 막는다).
이 Mac 의 도커(우분투 24.04 · AppArmor 켜짐 — 대상 서버와 같은 종류)에서 재 본 결과:

| 구성 | 결과 |
| --- | --- |
| 도커 기본 그대로 + 권한 전부 뺌(`cap_drop: ALL`) + `no-new-privileges` | 크롬이 뜨지 않는다 |
| 위 + **`seccomp-chrome.json`**(도커 기본 프로필에 호출 4개 `chroot · clone · setns · unshare` 만 더 연 것) | **샌드박스 켠 채 뜬다 ← 이 구성을 쓴다** |
| 위 + AppArmor 끔 | 뜨지 않는다(우분투 24.04 는 AppArmor 밖의 프로세스에 사용자 이름공간을 막는다) — **AppArmor 는 도커 기본 그대로 둔다** |
| 도커 기본 그대로 + `AGENT_CHROME_SANDBOX=off`(`--no-sandbox`) | 뜬다. 샌드박스는 꺼진다 |

- 고른 것: `--cap-add=SYS_ADMIN` 없이, `--no-sandbox` 없이, **맞춤 seccomp 프로필 하나**로 샌드박스를 켠다. 컨테이너에 주는 권한(capability)은 0개다.
- 타협: 도커 기본보다 호출 4개를 더 연다. 그 4개는 컨테이너 안에서 새 이름공간을 만드는 호출이라, 리눅스 커널의 이름공간 쪽 버그가 있으면 닿는 면이 조금 넓어진다. 대신 사이트 코드가 크롬 샌드박스 안에 갇힌다 — 낯선 사이트를 여는 프로그램에는 이쪽이 낫다고 봤다.
- `seccomp-chrome.json` 은 도커 기본 프로필(moby `profiles/seccomp/default.json`, Apache-2.0)에 마지막 규칙 하나를 더한 것이다. 도커를 크게 올린 뒤에는 기본 프로필을 다시 받아 같은 규칙을 더해 갱신한다.
- 시작할 때 크롬이 뜨는지 한 번 본다. **이 서버에서 샌드박스가 안 켜지면 시작하지 않고** 로그에 "크롬이 뜨지 않아요(샌드박스 켬 …)" 가 나온다(`deploy.sh` 가 그 로그를 보여 준다).
  그때는 `.env` 에 `AGENT_CHROME_SANDBOX=off` 를 넣고 다시 띄우면 돈다 — 그 경우 가두는 것은 컨테이너(권한 0 · 읽기 전용 · 전용 네트워크 · 메모리 제한)뿐이라는 점을 알고 고른다.
- 크롬은 위장하지 않는다. 주는 실행 옵션은 `--lang=ko-KR`(창 없는 크롬은 기본이 영어라서)와, 위에서 고른 경우의 `--no-sandbox` 뿐이다.
- **화면 있는 크롬**(`AGENT_CHROME_HEADLESS=0`): 작업 서버가 가상 화면(Xvfb `:99` — TCP 로 열지 않는다)을 직접 띄우고, 보통 크롬을 그 위에 연다. 실행 옵션은 더하지 않는다 — 자동화 표시 · 사용자 에이전트는 크롬이 알리는 그대로다. 말(한국어)은 이미지의 `LANGUAGE=ko_KR:ko` 와 한국어 꾸러미(`chromium-l10n`)로 정한다.
  위의 가둠(읽기 전용 · 권한 0개 · seccomp · 샌드박스 켬)이 그대로 통하는 것을 이 Mac 의 도커에서 확인했다. 가상 화면이 뜨지 않으면 시작하지 않는다(`AGENT_CHROME_HEADLESS` 를 빼면 창 없는 크롬으로 돈다).
  되돌리기: `.env` 에서 그 줄을 지우고 `docker compose up -d --force-recreate`.

## 7. 되돌리기 · 지우기

```bash
bash ops/agent-runner/rollback.sh <ssh 호스트별칭>           # 바로 전 이미지로(빌드 없이). deploy 가 매번 previous 로 남겨 둔다
bash ops/agent-runner/remove.sh <ssh 호스트별칭>             # 컨테이너 · 네트워크 · 이미지 지우기
bash ops/agent-runner/remove.sh <ssh 호스트별칭> --purge     # + 비용 장부 · 작업 요약 · 올린 소스까지
```

완전히 지우려면 그 뒤에 서버에서(직접):

```bash
sudo rm /etc/nginx/sites-enabled/oneul-agent.conf /etc/nginx/sites-available/oneul-agent.conf
sudo nginx -t && sudo systemctl reload nginx
sudo rm -rf /opt/oneul-agent        # .env(열쇠)까지 — 지운 뒤에는 오늘창업 쪽 열쇠도 바꾼다
```

잠깐 멈추기만: 서버에서 `docker stop oneul-agent-runner`(다시: `docker start oneul-agent-runner`). 다른 컨테이너 이름은 쓰지 않는다.

## 8. 이 Mac 에서 통째로 검증 (0원)

```bash
bash ops/agent-runner/verify-local.sh <캡처를 둘 저장소 밖 폴더>
```

이미지를 만들고(서버에 올리는 것과 같은 묶음으로) → 시작 거부 4가지 → `127.0.0.1:60351` 에 띄워 `smoke.mjs` 로 약속 전부(열쇠 · 입장권 · Origin · 접속 → 로그인 넘겨받기 → 채움 → 제출 넘겨받기 → 완료 · 상한 · 다시 뜸 · 대기 상한 · 메모리 · 좀비) → 로그에 민감한 값 0번 → 홈택스 첫 화면 캡처 1장 → 컨테이너 · 볼륨 · 이미지 정리.
이어서 [11] 화면 있는 크롬(가상 화면) + 이 Mac 의 가짜 금고 API(`fake-vault.mjs` — 규칙은 진짜와 같은 코드)로 새로 띄워: 프레임 · 넘겨받기 입력 · 메모리 · 좀비 → 앱 · 서비스 연결 → **컨테이너 다시 띄움** → 그 손님의 일이 로그인 없이 진행 → 끊으면 다시 로그인.
실제 AI 는 부르지 않는다(검증 전용 스위치: 대본 두뇌 + 컨테이너 안 가짜 사이트). 홈택스는 첫 화면만 열고 아무것도 누르지 않는다.
포트는 `VERIFY_PORT`(기본 60351) · `VAULT_PORT`(기본 60352)로 바꾼다. `ONLY_CONNECT=1` 이면 [11] 만 돈다.

서버에 올린 뒤 같은 점검을 서버에 대고 돌리지는 않는다(검증 전용 스위치를 운영에 켜지 않는다). 서버에서는 1장의 `healthz` 와 로그 한 줄, 그리고 오늘창업 화면에서 실제 한 번(유료 — 사장님 허락 뒤)으로 확인한다.

## 9. 2026-12-03 이 Mac 에서 잰 값

- 메모리(`docker stats`, 가짜 신청 사이트 기준): 브라우저 0개 약 33MB · 1개 약 215MB · 2개 약 390MB. 홈택스 같은 무거운 사이트는 브라우저 하나에 더 든다 — 2개 동시에 2.5GB 안인지는 서버에서 실제로 돌려 봐야 안다.
- 화면 있는 크롬(가상 화면)일 때: 브라우저 0개 약 56MB · 1개 약 259MB · 2개 약 449MB.
- 이미지: 풀린 크기 약 1.67GB(크롬과 그 라이브러리 · 한국어 꾸러미 · 한글 글꼴 약 90MB · 가상 화면 · node). xvfb · 한국어 꾸러미를 넣기 전에는 약 1.5GB(내려받는 크기 약 430MB)였다.
- 내려가기: `docker stop` 뒤 1초 안에 스스로 정리하고 종료(종료 번호 0), 크롬 프로세스 · 좀비 0개. (2026-12-03 — 돌던 일을 기다리는 내려가기 전. 지금은 돌던 일이 있으면 한도까지 기다린다 · 검증 환경은 한도 3초)

### 2026-12-04 실시간 영상(WebRTC)

- 이미지: ffmpeg(데비안 5.1) + werift(묶음 +1.8MB)를 넣어 풀린 크기 약 1.67GB → 약 1.89GB(+약 220MB).
- 화면 나이(서버 페이지가 그린 때 → 손님 크롬이 푼 때, `scripts/agent-remote-preview/rtc-latency.ts`): 이 Mac — 계속 바뀌는 화면 p50 66ms · p95 85ms(25fps · 1.7Mbps, 같은 조건의 JPEG 는 17Mbps) · 가끔 바뀌는 화면(글자 입력처럼) p50 20ms · p95 23ms. 영상이 서기까지 0.4~0.8초.
- CPU(이 Mac, 영상 하나): node 약 5% · ffmpeg 약 6%. 컨테이너(colima · CPU 1.5)에서는 node 약 10% · ffmpeg 약 13% — 서버(Lightsail)에서는 다시 잰다.
- 컨테이너 안(데비안 크롬 · ffmpeg 5.1)에서도 영상이 선다(0.2~0.7초). 서버 밖 휴대폰에서 UDP 로 붙는지는 방화벽을 연 뒤 실제로 봐야 안다.
