"use client";

import { useEffect, useState, type ReactNode } from "react";
import { deviceAvailable } from "../../../lib/native-device";

/*
 * 앱에서만 보이는 줄(settings-menu 의 app: true) — 기기 부품(OneulDevice)이 있는 새 앱에서만 그린다.
 * 웹 브라우저 · 옛 앱(1.0.x)에서는 눌러도 할 수 없는 줄이라 아예 그리지 않는다(죽은 줄 없음).
 */
export function AppOnlyRow({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(deviceAvailable()); }, []);
  return show ? <>{children}</> : null;
}
