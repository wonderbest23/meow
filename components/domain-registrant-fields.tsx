"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { DomainRegistrant } from "../lib/landing/domain-purchase";
import { AddressSearchButton } from "./address-search";
import { FieldLabel, TextField } from "./app-field";
import styles from "./domain-registrant-fields.module.css";

export const NO_REGISTRANT: DomainRegistrant = { name: "", phone: "", postalCode: "", address: "", addressDetail: "" };

/** 도메인 명의자 칸 — 결제 화면(도메인 구매)과 홈페이지 화면(홈페이지 제작의 내 주소 정하기)이 같이 쓴다. 검사는 validateRegistrant */
export function DomainRegistrantFields({ value, onChange }: { value: DomainRegistrant; onChange: Dispatch<SetStateAction<DomainRegistrant>> }) {
  const pickAddress = useCallback((picked: { postalCode: string; address: string }) => onChange(current => ({ ...current, postalCode: picked.postalCode, address: picked.address })), [onChange]);
  const set = (key: keyof DomainRegistrant) => (event: { target: { value: string } }) => onChange(current => ({ ...current, [key]: event.target.value }));
  return <fieldset className={styles.registrant}>
    <legend>도메인 명의자</legend>
    <FieldLabel><span>이름(실명)</span><TextField autoComplete="name" value={value.name} onChange={set("name")} placeholder="홍길동" /></FieldLabel>
    <FieldLabel><span>휴대폰</span><TextField type="tel" inputMode="numeric" autoComplete="tel" value={value.phone} onChange={set("phone")} placeholder="01012345678" maxLength={13} /></FieldLabel>
    {/* 주소는 카카오 우편번호 검색으로 채운다(오타·우편번호 누락 방지) — 못 불러오면 손으로 적어도 된다. 세 칸이 한 묶음이라 이름은 하나 */}
    <div className={styles.address} role="group" aria-labelledby="registrant-address">
      <span id="registrant-address">주소</span>
      <div className={styles.pair}>
        <TextField aria-label="우편번호" inputMode="numeric" autoComplete="postal-code" value={value.postalCode} onChange={set("postalCode")} placeholder="우편번호" maxLength={5} />
        <AddressSearchButton onPick={pickAddress} label={value.address ? "다시 검색" : "주소 검색"} />
      </div>
      <TextField aria-label="주소" autoComplete="street-address" value={value.address} onChange={set("address")} placeholder="도로명 주소" />
      <TextField aria-label="상세 주소(선택)" value={value.addressDetail} onChange={set("addressDetail")} placeholder="상세 주소 (선택)" />
    </div>
  </fieldset>;
}
