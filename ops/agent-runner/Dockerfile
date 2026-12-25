# 오늘창업 작업 서버(가상 브라우저 + 두뇌) 컨테이너 — ops/agent-runner/README.md
# 빌드 자리(context)는 저장소 루트(또는 deploy.sh 가 올린 /opt/oneul-agent/app): lib/agent · lib/prefs/autonomy.ts · lib/rules/human-demands.json · lib/rules/identity-methods.json · 보여 주며 가르치기 기록기(lib/staff-learn/config·record · lib/staff-map/scrub·types · lib/talk/pii) · scripts/agent-runner · ops/agent-runner 만 쓴다.

# ── 1) 묶기: 필요한 소스만 한 파일로(esbuild). 이 단계의 node_modules 는 최종 이미지에 들어가지 않는다
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY ops/agent-runner/package.json ops/agent-runner/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY lib/agent ./lib/agent
COPY lib/llm/cost.ts ./lib/llm/cost.ts
COPY lib/llm/models.ts ./lib/llm/models.ts
COPY lib/prefs/autonomy.ts ./lib/prefs/autonomy.ts
COPY lib/rules/human-demands.json ./lib/rules/human-demands.json
COPY lib/rules/identity-methods.json ./lib/rules/identity-methods.json
COPY lib/staff-learn/config.ts ./lib/staff-learn/config.ts
COPY lib/staff-learn/record.ts ./lib/staff-learn/record.ts
COPY lib/staff-map/scrub.ts ./lib/staff-map/scrub.ts
COPY lib/staff-map/types.ts ./lib/staff-map/types.ts
COPY lib/talk/pii.ts ./lib/talk/pii.ts
COPY scripts/agent-runner ./scripts/agent-runner
RUN npx esbuild scripts/agent-runner/main.ts scripts/agent-runner/probe.ts scripts/agent-runner/connect-probe.ts \
      --bundle --platform=node --format=cjs --target=node22 --legal-comments=none \
      --external:bufferutil --external:utf-8-validate \
      --outdir=/out --out-extension:.js=.cjs
# 이름표 — 다시 빌드해서 이름을 잃은 옛 이미지를 이것으로 골라 지운다(deploy.sh · verify-local.sh)
LABEL oneul-agent.image=runner

# ── 2) 실행: node 22 + 크롬(데비안 chromium) + 한글 글꼴 + 가상 화면(xvfb). 루트가 아닌 사용자로 돈다
# xvfb 는 AGENT_CHROME_HEADLESS=0 일 때만 쓴다(화면 있는 보통 크롬 — scripts/agent-runner/remote/display.ts). 기본은 창 없는 크롬 그대로
# ffmpeg 는 AGENT_LIVE_WEBRTC=1 일 때만 쓴다(화면 그림 → H.264 실시간 영상 — scripts/agent-runner/remote/rtc.ts). WebRTC(werift)는 순수 JS 라 위의 한 파일에 묶인다
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium chromium-l10n fonts-noto-cjk ca-certificates tini xvfb ffmpeg \
 && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/man \
 && groupadd --gid 10001 agent && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin agent \
 && mkdir -p /app /data /work && chown 10001:10001 /data /work
COPY --from=build /out/main.cjs /out/probe.cjs /out/connect-probe.cjs /app/
ENV NODE_ENV=production \
    AGENT_RUNNER_MODE=server \
    AGENT_LISTEN_HOST=0.0.0.0 \
    AGENT_PORT=18311 \
    AGENT_DATA_DIR=/data \
    AGENT_RUNNER_TMP=/work \
    CHROME_PATH=/usr/bin/chromium \
    LANGUAGE=ko_KR:ko \
    HOME=/tmp \
    XDG_CONFIG_HOME=/tmp/.config \
    XDG_CACHE_HOME=/tmp/.cache
# LANGUAGE + chromium-l10n(한국어 꾸러미): 화면 있는 크롬은 실행 옵션(--lang)이 아니라 이 값으로 말을 정한다 — 손님의 말(한국어). 없으면 사이트가 영어 화면을 준다
LABEL oneul-agent.image=runner
USER 10001:10001
WORKDIR /app
EXPOSE 18311
# 실시간 영상(WebRTC, 켰을 때만) — 손님 기기가 직접 붙는 UDP 포트(AGENT_RTC_PORTS 와 같게)
EXPOSE 50000-50019/udp
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:18311/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# tini 가 1번 프로세스 — 끝난 크롬 자식 프로세스를 거둬 좀비가 남지 않는다
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/app/main.cjs"]
