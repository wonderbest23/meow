import { ScreenBackdrop } from "../../../../../components/screen-backdrop";
export default function Loading() {
  return <main aria-busy="true" style={{ minHeight: "100dvh", background: "var(--app-surface, #ffffff)" }} data-screen-bg="white"><ScreenBackdrop tone="white" /></main>;
}
