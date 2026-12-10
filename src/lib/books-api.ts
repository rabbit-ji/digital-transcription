/**
 * 책 검색 — 도서관 정보나루(국립중앙도서관) Open API의 도서 검색(srchBooks)을 사용한다.
 * 네이버 책 검색 API는 2026-07-31에 종료되어 404가 나므로 공공 API로 교체했다.
 * 인증키는 Render 환경변수 DATA4LIBRARY_AUTH_KEY에 둔다(코드·git에 넣지 않는다).
 */

export interface BookSearchResult {
  title: string;
  author: string;
  isbn: string;
  image: string; // 표지 URL (정보나루에 표지가 없는 책은 빈 문자열)
  description: string;
  pubdate: string;
}

interface Data4LibraryDoc {
  bookname?: string;
  authors?: string;
  publisher?: string;
  publication_year?: string;
  isbn13?: string;
  bookImageURL?: string;
}

interface Data4LibraryResponse {
  response?: {
    error?: string;
    docs?: Array<{ doc?: Data4LibraryDoc } | Data4LibraryDoc>;
  };
}

const PAGE_SIZE = 10;
const TIMEOUT_MS = 8000;

export async function searchBooks(query: string): Promise<BookSearchResult[]> {
  const authKey = process.env.DATA4LIBRARY_AUTH_KEY;
  if (!authKey) {
    throw new Error("DATA4LIBRARY_AUTH_KEY 환경변수가 없습니다");
  }

  const params = new URLSearchParams({
    authKey,
    keyword: query,
    pageNo: "1",
    pageSize: String(PAGE_SIZE),
    format: "json",
  });

  const data = await fetchSrchBooks(params);
  if (data.response?.error) {
    // 인증키 미승인·만료, 일일 호출 한도 초과 등은 정보나루가 error 문자열로 알려준다
    throw new Error(`정보나루 응답 오류: ${data.response.error}`);
  }

  const docs = data.response?.docs ?? [];
  return docs
    .map((item) => ("doc" in item && item.doc ? item.doc : (item as Data4LibraryDoc)))
    .filter((doc) => (doc.bookname ?? "").trim() !== "")
    .map((doc) => ({
      title: (doc.bookname ?? "").trim(),
      author: cleanAuthors(doc.authors ?? ""),
      isbn: (doc.isbn13 ?? "").trim(),
      image: toHttps((doc.bookImageURL ?? "").trim()),
      description: "",
      pubdate: (doc.publication_year ?? "").trim(),
    }));
}

/**
 * 정보나루 공식 예시는 http 주소라 https를 먼저 시도하고,
 * 연결 자체가 실패할 때만 http로 한 번 더 시도한다.
 */
async function fetchSrchBooks(params: URLSearchParams): Promise<Data4LibraryResponse> {
  const path = `data4library.kr/api/srchBooks?${params.toString()}`;
  let res: Response;
  try {
    res = await fetch(`https://${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    res = await fetch(`http://${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  }
  if (!res.ok) {
    throw new Error(`정보나루 책 검색 실패: HTTP ${res.status}`);
  }
  try {
    return (await res.json()) as Data4LibraryResponse;
  } catch {
    throw new Error("정보나루 응답을 JSON으로 읽지 못했습니다");
  }
}

/** "지은이: 장 지오노 ;옮긴이: 김경온" → "장 지오노, 김경온" */
function cleanAuthors(raw: string): string {
  return raw
    .split(/[;,]/)
    .map((part) => part.replace(/^[^:]*:\s*/, "").trim())
    .filter(Boolean)
    .join(", ");
}

/** 표지가 http 주소면 https 페이지에서 차단될 수 있어 https로 바꾼다 */
function toHttps(url: string): string {
  return url.startsWith("http://") ? `https://${url.slice("http://".length)}` : url;
}
