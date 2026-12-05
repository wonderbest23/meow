/*
 * 금고형 로그인 상자 열쇠 한 쌍 만들기 — 사장님이 한 번 돌린다: node --import tsx scripts/agent-vault-transit-keygen.mts
 *   공개키  → 오늘창업(Cloudflare) 환경값 AGENT_VAULT_TRANSIT_PUBLIC_KEY (비밀 아님)
 *   개인키  → 작업 서버 환경값 AGENT_VAULT_TRANSIT_KEY (비밀 — 화면에만 보이고 어디에도 저장하지 않는다. 붙여 넣은 뒤 터미널을 지운다)
 * 이 스크립트는 파일을 쓰지 않는다.
 */
import { newTransitKeys, TRANSIT_PRIVATE_ENV, TRANSIT_PUBLIC_ENV } from "../lib/agent/vault-login/transit";

const keys = await newTransitKeys();
console.log(`${TRANSIT_PUBLIC_ENV}=${keys.publicKey}`);
console.log(`${TRANSIT_PRIVATE_ENV}=${keys.privateKey}`);
