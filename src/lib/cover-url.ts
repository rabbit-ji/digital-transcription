/**
 * (서버) 책 표지 값(cover_url) 검증.
 * 허용: 비움(null), 검색 API가 준 http(s) 이미지 주소, 브라우저에서 썸네일로 줄인 이미지 data URL.
 * 썸네일은 보통 5~15KB라, 큰 원본이 그대로 DB에 들어오는 것을 막기 위해 상한을 둔다.
 */

const MAX_DATA_URL_LENGTH = 100_000; // 약 75KB 이미지
const MAX_HTTP_URL_LENGTH = 2_048;
const DATA_URL_PATTERN = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

export type CoverUrlResult = { ok: true; value: string | null } | { ok: false; error: string };

export function normalizeCoverUrl(input: unknown): CoverUrlResult {
  if (input == null) return { ok: true, value: null };
  if (typeof input !== "string") return { ok: false, error: "표지 형식이 올바르지 않아요" };
  const value = input.trim();
  if (!value) return { ok: true, value: null };

  if (value.startsWith("data:")) {
    if (value.length > MAX_DATA_URL_LENGTH) {
      return { ok: false, error: "표지 이미지가 너무 커요" };
    }
    if (!DATA_URL_PATTERN.test(value)) {
      return { ok: false, error: "표지 이미지 형식이 올바르지 않아요" };
    }
    return { ok: true, value };
  }

  if (/^https?:\/\//.test(value) && value.length <= MAX_HTTP_URL_LENGTH) {
    return { ok: true, value };
  }
  return { ok: false, error: "표지 주소가 올바르지 않아요" };
}
