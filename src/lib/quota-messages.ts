/** AI 한도 초과 시 사용자 안내 문구 (하루 한도 / 분당 한도 구분) */
export type QuotaKindValue = "daily" | "minute" | null | undefined;

export function flowerQuotaMessage(kind: QuotaKindValue): string {
  return kind === "daily"
    ? "오늘의 AI 꽃 매칭 한도를 모두 사용해서 꽃을 배정하지 못했어요.\n내일 정원에서 '꽃 동기화'를 누르면 꽃을 받을 수 있어요."
    : "AI가 잠시 바빠서 꽃을 배정하지 못했어요.\n1분쯤 뒤에 정원에서 '꽃 동기화'를 누르면 꽃을 받을 수 있어요.";
}
