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

const FETCH_SIZE = 30; // 정보나루에서 넉넉히 받아온 뒤 우리 쪽에서 관련도 순으로 거른다
const RESULT_SIZE = 10; // 화면에 보여줄 개수
const TIMEOUT_MS = 8000;

/**
 * 정보나루의 keyword 검색은 제목에 검색어가 없는 책도 섞여 나온다(예: "수족관" → 무관한 책).
 * 그래서 제목(title)·저자(author)로 따로 검색해 합치고, 검색어가 제목·저자에 실제로 들어간 책만
 * 관련도 순으로 보여준다. 둘 다 결과가 없을 때만 keyword 검색 결과를 같은 기준으로 걸러 쓴다.
 * "유래혁 수족관"처럼 저자와 제목을 섞어 써도 낱말별로 찾는다.
 */
export async function searchBooks(query: string): Promise<BookSearchResult[]> {
  const authKey = process.env.DATA4LIBRARY_AUTH_KEY;
  if (!authKey) {
    throw new Error("DATA4LIBRARY_AUTH_KEY 환경변수가 없습니다");
  }

  // 낱말이 여러 개면 어느 낱말이 제목이고 저자인지 알 수 없으니, 낱말마다 제목·저자 검색을 모두 한다
  // (너무 많이 부르지 않도록 앞의 3개 낱말까지만)
  const words = query.split(/\s+/).filter(Boolean).slice(0, 3);
  const searches: Array<Promise<BookSearchResult[]>> = [
    searchBy(authKey, "title", query),
    searchBy(authKey, "author", query),
  ];
  if (words.length > 1) {
    for (const w of words) {
      searches.push(searchBy(authKey, "title", w), searchBy(authKey, "author", w));
    }
  }
  const settled = await Promise.allSettled(searches);
  const failures = settled.filter((s): s is PromiseRejectedResult => s.status === "rejected");
  if (failures.length > 0) {
    console.error("[book-search] 일부 검색 실패:", failures.map((f) => String(f.reason?.message ?? f.reason)));
  }

  const candidates = dedupe(settled.flatMap((s) => (s.status === "fulfilled" ? s.value : [])));
  const ranked = rankBooks(candidates, query);
  if (ranked.length > 0) return ranked.slice(0, RESULT_SIZE);

  // 제목·저자 검색으로 못 찾았으면 keyword 검색 결과를 같은 기준으로 걸러 쓴다
  try {
    return rankBooks(await searchBy(authKey, "keyword", query), query).slice(0, RESULT_SIZE);
  } catch (e) {
    // 모든 검색이 실패했다면 원인을 알리고, 일부라도 성공했다면 "결과 없음"으로 본다
    if (failures.length === settled.length) throw e;
    return [];
  }
}

async function searchBy(
  authKey: string,
  field: "title" | "author" | "keyword",
  value: string
): Promise<BookSearchResult[]> {
  const params = new URLSearchParams({
    authKey,
    [field]: value,
    pageNo: "1",
    pageSize: String(FETCH_SIZE),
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

/** 같은 책(ISBN, 없으면 제목+저자)이 여러 검색에서 나오면 하나만 남긴다 */
function dedupe(books: BookSearchResult[]): BookSearchResult[] {
  const seen = new Set<string>();
  return books.filter((b) => {
    const key = b.isbn || `${b.title}|${b.author}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 띄어쓰기·기호를 무시하고 비교하기 위한 정규화 */
function normalize(s: string): string {
  return s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}

/**
 * 검색어와의 관련도로 정렬하고, 검색어 낱말이 제목·저자에 하나도 없는 책은 뺀다.
 * 점수: 제목이 검색어와 같음 > 제목이 검색어로 시작 > 제목에 검색어 포함 > 낱말별 제목·저자 일치 수.
 */
export function rankBooks(books: BookSearchResult[], query: string): BookSearchResult[] {
  const q = normalize(query);
  const words = query.split(/\s+/).map(normalize).filter(Boolean);

  const scored = books.map((book, index) => {
    const title = normalize(book.title);
    const author = normalize(book.author);
    let score = 0;
    if (q && title === q) score += 100;
    else if (q && title.startsWith(q)) score += 60;
    else if (q && title.includes(q)) score += 40;
    let matchedWords = 0;
    for (const w of words) {
      const inTitle = title.includes(w);
      const inAuthor = author.includes(w);
      if (inTitle) score += 15;
      if (inAuthor) score += 15;
      if (inTitle || inAuthor) matchedWords++;
    }
    // 모든 낱말이 제목·저자 어딘가에 들어 있으면 가산점("유래혁 수족관" → 저자+제목 모두 일치)
    if (words.length > 1 && matchedWords === words.length) score += 50;
    return { book, score, matchedWords, index };
  });

  return scored
    .filter((s) => s.matchedWords > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((s) => s.book);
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
