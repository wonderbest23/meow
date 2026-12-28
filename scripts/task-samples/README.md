# 찾아보기 일감 예시 만들기

찾아보기에서 일감을 누르면 보이는 "이렇게 만들어져요 (예시)"의 내용입니다. 가상의 반찬가게 사장(`shop.json`)이 되어 우리 대화에 실제로 맡기고, 받은 결과를 그대로 싣습니다.

**유료 API를 부르지 않습니다**(2026-12-27 사장님 "여기서 AI로 만들어 api안써도돼"). 미리보기 서버가 AI에게 보내는 요청을 파일로 받아, 작업 중인 AI가 같은 지시문 · 같은 도구를 보고 답합니다. 지시문 · 도구 · 계산 · 문서 만들기는 서비스 코드가 그대로 돕니다.

1. `bash scripts/preview/build.sh` 뒤 `bash scripts/task-samples/serve.sh <포트> <폴더>/ai`
2. `node scripts/task-samples/step.mjs --port=<포트> --dir=<폴더> say <일감>` — 단추가 보내는 첫 문장. 이어서 `answer < 답.json`(AI로서 답), `say <일감> 말.json`(손님의 다음 말)
3. 값이 말이 되는지 읽습니다. 틀린 답이면 결과 글을 손으로 고치지 않고 `say <일감>`으로 처음부터 다시 맡깁니다. 서비스가 틀렸으면 서비스를 고칩니다.
4. `bake.mts`가 `public/samples/tasks/<일감>.json`으로 굽습니다. 웹에서 찾은 실제 업체 이름은 `--mask` 표로 가립니다(표는 저장소에 넣지 않습니다).
5. `node --import tsx scripts/rule-task-samples.test.ts`

진짜 AI 서버(`scripts/preview/start-real.sh`)에 `talk.mts`를 바로 돌릴 수도 있지만 돈이 듭니다. 사장님께 횟수와 금액을 말하고 허락을 받은 뒤에만 합니다.

`files/`의 영수증 · 견적서 · 계약서는 모두 지어낸 것입니다.
