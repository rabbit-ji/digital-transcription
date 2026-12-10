"use client";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CoverPicker from "@/components/CoverPicker";
import { flowerQuotaMessage } from "@/lib/quota-messages";

interface BookData {
  title: string;
  cover_url: string | null;
  review: string | null;
  first_sentence: string | null;
  last_sentence: string | null;
  recorded_at: string | null;
  visitor_name: string | null;
}

interface Passage {
  id: number;
  content: string;
  page: number | null;
  created_at: string;
}

export default function BookEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const [bookTitle, setBookTitle] = useState("");
  const [coverImage, setCoverImage] = useState<string | null>(null);
  const [coverChanged, setCoverChanged] = useState(false);
  const [review, setReview] = useState("");
  const [firstSentence, setFirstSentence] = useState("");
  const [lastSentence, setLastSentence] = useState("");
  const [recordedAt, setRecordedAt] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingBook, setDeletingBook] = useState(false);
  const [error, setError] = useState("");

  const [passages, setPassages] = useState<Passage[]>([]);
  const [passageContent, setPassageContent] = useState("");
  const [passagePage, setPassagePage] = useState("");
  const [addingPassage, setAddingPassage] = useState(false);
  const [reordering, setReordering] = useState(false);

  useEffect(() => {
    fetch("/api/user")
      .then((r) => r.json())
      .then((data) => setIsAdmin(data.isAdmin ?? false))
      .catch(() => setIsAdmin(false));
  }, []);

  useEffect(() => {
    fetch(`/api/books/${id}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) { setError(data.error); return; }
        const book = data.book as BookData;
        setBookTitle(book.title);
        setCoverImage(book.cover_url ?? null);
        setReview(book.review ?? "");
        setFirstSentence(book.first_sentence ?? "");
        setLastSentence(book.last_sentence ?? "");
        setRecordedAt(book.recorded_at ? String(book.recorded_at).substring(0, 10) : "");
        setVisitorName(book.visitor_name ?? "");
        setPassages(data.passages as Passage[]);
      })
      .catch(() => setError("책 정보를 불러오지 못했어요"))
      .finally(() => setLoading(false));
  }, [id]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/books/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          review,
          first_sentence: firstSentence,
          last_sentence: lastSentence,
          recorded_at: recordedAt || null,
          visitor_name: visitorName.trim() || null,
          // 표지는 바꿨을 때만 보낸다(매 저장마다 이미지 데이터를 다시 보내지 않도록)
          ...(coverChanged ? { cover_url: coverImage } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "저장 실패");
      if (data.flowerQuotaExceeded) {
        alert(flowerQuotaMessage(data.flowerQuotaKind));
      }
      router.push(`/books/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장 중 오류가 발생했어요");
      setSaving(false);
    }
  }

  async function addPassage() {
    if (!passageContent.trim()) return;
    setAddingPassage(true);
    try {
      const res = await fetch("/api/passages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          book_id: id,
          content: passageContent.trim(),
          page: passagePage ? Number(passagePage) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setPassages((prev) => [...prev, data.passage as Passage]);
      setPassageContent("");
      setPassagePage("");
    } finally {
      setAddingPassage(false);
    }
  }

  async function deletePassage(passageId: number) {
    await fetch(`/api/passages/${passageId}`, { method: "DELETE" });
    setPassages((prev) => prev.filter((p) => p.id !== passageId));
  }

  // 필사를 위/아래로 한 칸 이동하고 바뀐 순서를 즉시 저장한다.
  // 저장에 실패하면 원래 순서로 되돌린다.
  async function movePassage(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= passages.length) return;
    const previous = passages;
    const next = [...passages];
    [next[index], next[target]] = [next[target], next[index]];
    setPassages(next);
    setReordering(true);
    setError("");
    try {
      const res = await fetch("/api/passages/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ book_id: id, ordered_ids: next.map((p) => p.id) }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setPassages(previous);
      setError("순서 저장에 실패했어요. 다시 시도해주세요.");
    } finally {
      setReordering(false);
    }
  }

  async function deleteBook() {
    if (!confirm(`"${bookTitle}" 책을 삭제할까요? 필사 기록도 모두 사라져요.`)) return;
    setDeletingBook(true);
    try {
      await fetch(`/api/books/${id}`, { method: "DELETE" });
      router.push("/books");
    } finally {
      setDeletingBook(false);
    }
  }

  if (loading) return <div className="max-w-4xl mx-auto p-4 sm:p-6 text-stone-400">불러오는 중…</div>;

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:px-8 lg:py-8">
      {/* 헤더 */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => router.back()}
          className="text-stone-400 hover:text-stone-600 text-sm cursor-pointer"
        >
          ←
        </button>
        <div>
          <h1 className="text-base font-semibold text-stone-800">편집</h1>
          {bookTitle && <p className="text-xs text-stone-400 mt-0.5">{bookTitle}</p>}
        </div>
      </div>

      {error && <p className="text-sm text-red-500 bg-red-50 rounded-xl px-4 py-3 mb-6">{error}</p>}

      {/* PC: 2단 레이아웃 */}
      <div className="lg:grid lg:grid-cols-2 lg:gap-12">
        {/* 왼쪽: 메타데이터 폼 + 액션 */}
        <div className="space-y-6">
          {/* 표지 */}
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-stone-600">🖼️ 표지</label>
            <CoverPicker
              value={coverImage}
              onChange={(v) => { setCoverImage(v); setCoverChanged(true); }}
            />
          </div>

          {/* 방문자 이름 (게스트 또는 기존 값 있을 때) */}
          {(isAdmin === false || visitorName) && (
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-stone-600">👤 방문자 이름</label>
              <input
                type="text"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="이름을 남겨보세요 (선택)"
                className="w-full border border-stone-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
              />
            </div>
          )}

          {/* 등록일자 */}
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-stone-600">📅 등록일자</label>
            <input
              type="date"
              value={recordedAt}
              onChange={(e) => setRecordedAt(e.target.value)}
              className="w-full border border-stone-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
            />
            <p className="text-xs text-stone-400">날짜를 바꾸면 해당 계절의 꽃이 새로 지정돼요.</p>
          </div>

          {/* 소감 */}
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-stone-600">📝 나의 소감</label>
            <textarea
              value={review}
              onChange={(e) => setReview(e.target.value)}
              placeholder="이 책에 대한 소감을 자유롭게 적어보세요"
              rows={6}
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-stone-300"
            />
            <p className="text-xs text-stone-400">소감을 바탕으로 어울리는 꽃이 선정돼요.</p>
          </div>

          {/* 첫 문장 */}
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-stone-600">📖 첫 문장</label>
            <textarea
              value={firstSentence}
              onChange={(e) => setFirstSentence(e.target.value)}
              placeholder="책의 첫 문장을 입력하세요"
              rows={3}
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-stone-300"
            />
          </div>
        </div>

        {/* 오른쪽: 필사 + 마지막 문장 */}
        <div className="mt-8 lg:mt-0 space-y-6">
          <div className="space-y-3">
            <h2 className="text-sm font-medium text-stone-600">✍️ 필사 ({passages.length})</h2>
            {passages.length > 1 && (
              <p className="text-xs text-stone-400">↑↓ 버튼으로 순서를 바꿀 수 있어요. 바꾸면 바로 저장돼요.</p>
            )}

            {passages.length > 0 && (
              <div className="space-y-2">
                {passages.map((p, i) => (
                  <div key={p.id} className="bg-stone-50 rounded-xl border border-stone-100 p-3 relative group">
                    <p className="text-stone-700 text-sm leading-relaxed whitespace-pre-wrap pr-8">{p.content}</p>
                    {p.page && <p className="text-xs text-stone-400 mt-1">p. {p.page}</p>}
                    <div className="flex items-center gap-1 mt-2">
                      <button
                        onClick={() => movePassage(i, -1)}
                        disabled={i === 0 || reordering}
                        aria-label="위로 이동"
                        className="w-6 h-6 flex items-center justify-center text-stone-500 border border-stone-200 rounded hover:bg-stone-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => movePassage(i, 1)}
                        disabled={i === passages.length - 1 || reordering}
                        aria-label="아래로 이동"
                        className="w-6 h-6 flex items-center justify-center text-stone-500 border border-stone-200 rounded hover:bg-stone-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        ↓
                      </button>
                      <span className="text-[11px] text-stone-300 ml-1">{i + 1}</span>
                    </div>
                    <button
                      onClick={() => deletePassage(p.id)}
                      className="absolute top-3 right-3 text-xs text-stone-400 hover:text-red-400 transition-colors"
                    >
                      삭제
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* 필사 추가 폼 */}
            <div className="space-y-2">
              <textarea
                value={passageContent}
                onChange={(e) => setPassageContent(e.target.value)}
                placeholder="밑줄 그은 구절을 입력하세요…"
                rows={3}
                className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-stone-300"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  value={passagePage}
                  onChange={(e) => setPassagePage(e.target.value)}
                  placeholder="페이지 (선택)"
                  className="w-32 border border-stone-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-300"
                />
                <button
                  onClick={addPassage}
                  disabled={addingPassage || !passageContent.trim()}
                  className="flex-1 bg-stone-100 text-stone-700 py-2 rounded-xl text-sm disabled:opacity-50 hover:bg-stone-200 transition-colors"
                >
                  {addingPassage ? "저장 중…" : "+ 필사 추가"}
                </button>
              </div>
            </div>
          </div>

          {/* 마지막 문장 */}
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-stone-600">📖 마지막 문장</label>
            <textarea
              value={lastSentence}
              onChange={(e) => setLastSentence(e.target.value)}
              placeholder="책의 마지막 문장을 입력하세요"
              rows={3}
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-stone-300"
            />
          </div>
        </div>
      </div>

      {/* 저장 / 취소 + 삭제 */}
      <div className="mt-8 pt-6 border-t border-stone-100 space-y-3">
        <div className="flex gap-3">
          <button
            onClick={save}
            disabled={saving}
            className="flex-1 bg-stone-800 text-white py-3 rounded-xl text-sm font-medium disabled:opacity-50 hover:bg-stone-700 transition-colors"
          >
            {saving ? "저장 중…" : "저장하기"}
          </button>
          <button
            onClick={() => router.back()}
            className="px-6 py-3 rounded-xl text-sm text-stone-500 border border-stone-200 hover:bg-stone-50 transition-colors"
          >
            취소
          </button>
        </div>
        <button
          onClick={deleteBook}
          disabled={deletingBook}
          className="w-full py-3 rounded-xl text-sm text-red-400 border border-red-100 hover:bg-red-50 transition-colors disabled:opacity-50"
        >
          {deletingBook ? "삭제 중…" : "책 삭제"}
        </button>
      </div>
    </div>
  );
}
