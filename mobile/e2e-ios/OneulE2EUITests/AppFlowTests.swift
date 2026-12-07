import XCTest

/*
 * 오늘창업 앱 한 바퀴 — 설치된 시험 빌드(번들 E2E_BUNDLE_ID)를 손님처럼 누른다. 사람 손 · 사장님 로그인 · 실제 AI 0.
 * 앱은 이 Mac 의 시험 서버(scripts/app-e2e/server.ts — 가짜 AI · 메모리 DB · 합성 로그인 · 가짜 가게)를 연다. 앱 프로젝트에는 손대지 않는다.
 * 흐름: 앱 열기 → 합성 로그인 → 대화 화면 앞 AI 동의 단계(한 화면) → 대화 탭 → 사업 한 문장 → AI 답 말풍선 → 아래 탭 5칸 → 내 설정 화면
 *       → 넘겨받기 시험(가짜 가게: 서버 브라우저 카드 → 전체 화면 → 대화로) → 말풍선 길게 누르기 메뉴
 * 돌리기: bash scripts/app-e2e/run.sh ios
 */
final class AppFlowTests: E2ECase {
    func testAppFlow() throws {
        let business = env["E2E_BUSINESS"] ?? "동네에서 수제 쿠키 가게를 열고 싶어요"
        let shopAsk = "https://dalbit.example/ 에서 주문 내역 확인해 줘"
        // 가짜 AI 답의 고정 꼬리표(scripts/synthetic-e2e/fake-anthropic.mjs talkScript) — 대화는 범용이라(계획서는 옵션) 첫 답은 확인 카드가 아니라 말풍선
        let aiMark = "(미리보기 가짜 AI)"

        run([
            E2EStep(id: "01", title: "앱 열기") { [self] in
                app.terminate()
                app.launch()
                try wait(web, "웹 화면", 30)
            },
            E2EStep(id: "02", title: "합성 로그인 - 들어가기 전 AI 동의 단계 - 대화 화면") { [self] in
                // 시험 빌드의 시작 주소가 합성 로그인(/api/dev/synthetic-login → /plan/talk) — 운영자 계정이라 대화가 열린다
                // 동의 기록이 없는 계정은 대화 화면 대신 동의 단계(한 화면 · 시트 아님)를 먼저 본다(2026-12-06). 체크하고 [동의하고 시작] → 대화 화면
                try wait(button("동의하고 시작"), "AI 국외 이전 동의 단계(들어가기 전)", 60)
                try tap(text("AI 국외 이전"), "동의 체크 줄(이름 글자를 누르면 체크된다)")
                try tap(button("동의하고 시작"), "동의하고 시작")
                try wait(link("대화"), "아래 탭 '대화'", 60)
                try wait(composer, "입력창", 20)
                try wait(text("어디까지 알아서 할까요"), "첫 인사의 자율 단계 질문", 20)
            },
            E2EStep(id: "03", title: "대화 탭") { [self] in
                try tap(link("대화"), "아래 탭 '대화'")
                try wait(composer, "입력창")
            },
            E2EStep(id: "04", title: "사업 한 문장 입력") { [self] in
                try typeInComposer(business)
            },
            E2EStep(id: "05", title: "보내기 - 동의 창 없이 바로 보냄") { [self] in
                try tap(button("보내기"), "보내기 단추")
                try wait(text(String(business.prefix(8))), "보낸 손님 말풍선", 20)
            },
            E2EStep(id: "06", title: "AI 답") { [self] in
                try wait(text(aiMark), "AI 답 말풍선", 60)
                try waitGone(button("동의하고 시작"), "AI 동의 카드")
                try wait(text(String(business.prefix(8))), "보낸 손님 말풍선", 5)
            },
            E2EStep(id: "07", title: "탭 1 대화") { [self] in
                try tap(link("대화"), "아래 탭 '대화'")
                try wait(composer, "입력창")
                try wait(text(aiMark), "대화 기록(AI 답 말풍선)", 10)
            },
            E2EStep(id: "08", title: "탭 2 둘러보기") { [self] in
                try tap(link("둘러보기"), "아래 탭 '둘러보기'")
                try wait(web.staticTexts["둘러보기"], "둘러보기 제목", 20)
            },
            E2EStep(id: "09", title: "탭 3 사람") { [self] in
                try tap(link("사람"), "아래 탭 '사람'")
                try wait(web.staticTexts["사람"], "사람 제목", 20)
            },
            E2EStep(id: "10", title: "탭 4 보관함") { [self] in
                try tap(link("보관함"), "아래 탭 '보관함'")
                try wait(web.staticTexts["보관함"], "보관함 제목", 20)
            },
            E2EStep(id: "11", title: "탭 5 내 설정") { [self] in
                try tap(link("내 설정"), "아래 탭 '내 설정'")
                try wait(web.staticTexts["내 설정"], "내 설정 제목", 20)
                try wait(text("오늘 사용량"), "오늘 사용량 카드", 10)
            },
            E2EStep(id: "12", title: "내 설정 - 어디까지 알아서 할까요") { [self] in
                try tap(link("어디까지 알아서 할까요"), "설정 줄 '어디까지 알아서 할까요'")
                try wait(link("내 설정으로 돌아가기"), "← 내 설정으로 돌아가기", 20)
                try wait(web.staticTexts["어디까지 알아서 할까요"], "설정 화면 제목", 10)
            },
            E2EStep(id: "13", title: "설정에서 돌아오기") { [self] in
                try tap(link("내 설정으로 돌아가기"), "← 내 설정으로 돌아가기")
                try wait(text("오늘 사용량"), "내 설정 화면", 20)
            },
            E2EStep(id: "14", title: "넘겨받기 시험 - 서버 브라우저 카드") { [self] in
                try tap(link("대화"), "아래 탭 '대화'")
                try wait(composer, "입력창")
                try typeInComposer(shopAsk)
                try tap(button("보내기"), "보내기 단추")
                // 가짜 가게의 주문 내역은 로그인이 필요하다 → 작업 서버가 손님에게 넘긴다 → 대화에 서버 브라우저 카드 [열기]
                try wait(button("열기"), "서버 브라우저 카드의 [열기]", 120)
                try wait(text("로그인해 주세요"), "카드 안내 한 줄", 10)
            },
            E2EStep(id: "15", title: "넘겨받기 전체 화면") { [self] in
                // 앱 첫 작업이면 알림 묻기 전 화면(전체 화면 · PushAskScreen)이 먼저 뜬다 — 손님처럼 [나중에]
                if button("나중에").waitForExistence(timeout: 5) { try tap(button("나중에"), "알림 묻기 [나중에]"); try waitGone(button("나중에"), "알림 묻기 화면") }
                try tap(button("열기"), "[열기]")
                try wait(button("대화로 돌아가기"), "넘겨받기 화면의 ← 대화로", 15)
                settle(2.0) // 서버 화면 첫 장이 그려질 때까지
            },
            E2EStep(id: "16", title: "넘겨받기에서 대화로") { [self] in
                try tap(button("대화로 돌아가기"), "← 대화로")
                try waitGone(button("대화로 돌아가기"), "넘겨받기 화면")
                try wait(button("열기"), "서버 브라우저 카드(넘겨받기는 계속)", 15)
            },
            E2EStep(id: "17", title: "말풍선 길게 누르기 메뉴") { [self] in
                let bubble = text("주문 내역 확인해 줘")
                try wait(bubble, "보낸 손님 말풍선")
                bubble.press(forDuration: 0.9)
                try wait(named("답장"), "메뉴 [답장]", 5)
                try wait(named("복사"), "메뉴 [복사]", 2)
                try wait(named("되돌리기"), "메뉴 [되돌리기]", 2)
            },
            E2EStep(id: "18", title: "메뉴 닫기") { [self] in
                try tap(button("닫기"), "메뉴 바깥(닫기)")
                try waitGone(named("되돌리기"), "말풍선 메뉴")
                try wait(composer, "입력창")
            },
        ])
    }
}
