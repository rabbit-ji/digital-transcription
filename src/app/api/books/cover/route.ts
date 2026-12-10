import { NextResponse } from "next/server";
import { searchBooks } from "@/lib/books-api";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const query = searchParams.get("q")?.trim();
  if (!query) {
    return NextResponse.json({ error: "q 파라미터가 필요합니다" }, { status: 400 });
  }
  try {
    const books = await searchBooks(query);
    return NextResponse.json({ books });
  } catch (err) {
    // 원인(인증키·한도·외부 장애)은 서버 로그(Render Logs)에 남기고,
    // 사용자에게는 직접 추가라는 우회 경로를 안내한다.
    console.error("[book-search]", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "지금은 책 검색이 잘 안 돼요. 아래 '직접 추가하기'로 책을 추가할 수 있어요." },
      { status: 502 }
    );
  }
}
