import type { Frame, Page } from "puppeteer-core";
import { PHONE_FRAME_NAME } from "../../lib/client/phone-frame";

/*
 * 눌러 보는 스크립트(scripts/*-preview/*.ts)의 PC 장면용 — PC(넓은 화면)에서는 손님 화면이 휴대폰 틀 안(iframe)에서 돈다.
 * 화면 안을 보는 일(evaluate · $ · $eval · type · waitForSelector …)은 틀 안으로, 나머지(goto · keyboard · screenshot · on …)는 맨 위로 보낸다.
 * 틀이 없으면(휴대폰 폭 · /admin) 원래 화면 그대로다. PR 마다 도는 scripts/ui-rules.mjs 에 같은 모양이 있다.
 */
const IN_VIEW = new Set<string | symbol>(["evaluate", "evaluateHandle", "$", "$$", "$eval", "$$eval", "type", "click", "waitForSelector", "waitForFunction", "addStyleTag", "url", "content"]);
export const phoneFrameView = (page: Page): Frame => page.frames().find((frame) => frame.name() === PHONE_FRAME_NAME) ?? page.mainFrame();
export function inPhoneFrame(page: Page): Page {
  return new Proxy(page, {
    get(target, key) {
      const owner: Page | Frame = IN_VIEW.has(key) ? phoneFrameView(target) : target;
      const value = (owner as unknown as Record<string | symbol, unknown>)[key];
      return typeof value === "function" ? value.bind(owner) : value;
    },
  });
}
