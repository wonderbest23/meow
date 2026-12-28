"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { DomainRegistrant } from "../lib/landing/domain-purchase";
import { AddressSearchButton } from "./address-search";
import { FieldHelp, FieldLabel, TextField } from "./app-field";
import styles from "./domain-registrant-fields.module.css";

export const NO_REGISTRANT: DomainRegistrant = { name: "", phone: "", postalCode: "", address: "", addressDetail: "" };

/** 도메인 명의자 칸 — 결제 화면(도메인 구매)과 홈페이지 화면(대신 만들기의 내 주소 정하기)이 같이 쓴다. 검사는 validateRegistrant */
export function DomainRegistrantFields({ value, onChange }: { value: DomainRegistrant; onChange: Dispatch<SetStateAction<DomainRegistrant>> }) {
  const pickAddress = useCallback((picked: { postalCode: string; address: string }) => onChange(current => ({ ...current, postalCode: picked.postalCode, address: picked.address })), [onChange]);
  const set = (key: keyof DomainRegistrant) => (event: { target: { value: string } }) => onChange(current => ({ ...current, [key]: event.target.value }));
  return <fieldset className={styles.registrant}>
    <legend>도메인 명의자 <small>(도메인은 이 분 이름으로 등록돼요)</small></legend>
    <FieldLabel className={styles.row}><span>이름(실명)</span><TextField autoComplete="name" value={value.name} onChange={set("name")} placeholder="홍길동" /></FieldLabel>
    <FieldLabel className={styles.row}><span>휴대폰</span><TextField type="tel" inputMode="numeric" autoComplete="tel" value={value.phone} onChange={set("phone")} placeholder="01012345678" maxLength={13} /></FieldLabel>
    {/* 주소는 카카오 우편번호 검색으로 채운다(오타·우편번호 누락 방지) — 못 불러오면 손으로 적어도 된다 */}
    <div className={styles.pair}>
      <FieldLabel className={styles.row}><span>우편번호</span><TextField inputMode="numeric" autoComplete="postal-code" value={value.postalCode} onChange={set("postalCode")} placeholder="03900" maxLength={5} /></FieldLabel>
      <div className={styles.row}><span>주소</span><AddressSearchButton onPick={pickAddress} label={value.address ? "다시 검색" : "주소 검색"} /></div>
    </div>
    <FieldLabel className={styles.row}><TextField aria-label="주소" autoComplete="street-address" value={value.address} onChange={set("address")} placeholder="주소 검색을 누르면 채워져요" /></FieldLabel>
    <FieldLabel className={styles.row}><span>상세 주소 <small>(선택)</small></span><TextField value={value.addressDetail} onChange={set("addressDetail")} placeholder="2층 201호" /></FieldLabel>
    <FieldHelp>등록기관(도메인 관리 기관)에 그대로 전달돼요. 사업자등록증의 주소와 같으면 좋아요.</FieldHelp>
  </fieldset>;
}
