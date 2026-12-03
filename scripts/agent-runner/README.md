# 가상 브라우저 에이전트 — 이 Mac 에서 도는 개발용 서버

운영에 배포되지 않는다. 앱 코드(`app/` · `lib/` · `components/`)는 이 폴더를 가져다 쓰지 않는다.
실제 AI · 유료 서비스를 부르지 않는다(두뇌는 대본, 브라우저는 이 Mac 의 크롬).
설명은 [docs/실행형-에이전트-가상브라우저-시제품-2026-12-03.md](../../docs/실행형-에이전트-가상브라우저-시제품-2026-12-03.md).

| 파일 | 하는 일 |
| --- | --- |
| `server.ts` | 작업 서버(127.0.0.1:60311). 작업 시작 · 상태와 화면 흘려보내기 · 넘겨받기 입력 · 이어 가기 · 중지 · 저장한 로그인 지우기 |
| `local-chrome-driver.ts` | 이 Mac 의 크롬을 띄우는 브라우저 구현(손님별 분리 프로필, 위장 없음) |
| `fake-site.ts` | 가짜 신청 사이트(127.0.0.1:60312). 로그인 → 신청서 → 제출 → 접수 번호 |
| `workspace.ts` | 작업마다 임시 폴더 · 프로필 폴더를 만들고 끝나면 지운다 |
| `e2e.ts` | 통합 시험 — 사람 없이 전체 흐름 |
| `card-shots.ts` | 375px 휴대폰 화면에서 카드를 눌러 전체 흐름 + 캡처 |

## 돌려 보기

```bash
node --import tsx scripts/agent-runner/server.ts
```

다른 터미널에서 개발 서버를 띄우고(`.env.local` 이 없는 작업 폴더에서) `http://127.0.0.1:60313/dev/agent-run` 을 연다.

```bash
bash scripts/preview/dev.sh 60313
```

`node_modules` 를 다른 폴더로 건 링크로 쓰는 작업 폴더에서는 위 명령이 멈춘다. 그때는:

```bash
bash -c 'source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port 60313'
```

## 시험 (크롬 필요 — PR 검사에는 들어 있지 않다)

```bash
node --import tsx scripts/agent-runner/e2e.ts
```

홈택스 간편인증 창 앞까지도 보려면(아무것도 입력 · 로그인 · 제출하지 않는다):

```bash
node --import tsx scripts/agent-runner/e2e.ts --hometax
```

카드 확인(개발 서버가 60313 에 떠 있어야 한다). 캡처는 저장소 밖 폴더로:

```bash
SHOTS=/tmp/agent-shots node --import tsx scripts/agent-runner/card-shots.ts
```

브라우저 없이 도는 규칙 시험은 PR 마다 돈다: `scripts/agent-run.test.ts` · `scripts/agent-vault-sealed.test.ts`.

## 주의

- 포트 60311(작업 서버) · 60312(가짜 사이트)를 쓴다. 크롬은 디버그 포트를 열지 않는다.
- 크롬 위치는 `CHROME_PATH`, 임시 폴더는 `AGENT_RUNNER_TMP` 로 바꿀 수 있다.
- 금고 열쇠 `AGENT_VAULT_KEY` 가 없으면 프로세스 안에서만 사는 임시 열쇠를 쓴다 — 서버를 끄면 저장한 로그인도 사라진다.
- 화면 프레임과 손님 입력은 메모리로만 지나간다. 이 폴더의 코드는 그것을 파일 · console 에 쓰지 않는다.
