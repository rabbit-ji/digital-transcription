"use client";

import { useEffect, useState, useCallback, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

interface TagInfo {
  id: number;
  name: string;
  count: number;
}

interface PassageWithBook {
  id: number;
  content: string;
  page: number | null;
  created_at: string;
  book_id: number;
  book_title: string;
  book_cover_url: string | null;
}

function DictionaryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedTag = searchParams.get("tag") ?? null;

  const [tags, setTags] = useState<TagInfo[]>([]);
  const [tagsLoaded, setTagsLoaded] = useState(false);
  const [extractingCount, setExtractingCount] = useState(0); // 지금 태그를 붙이는 중인 새 필사 수
  const [extractNotice, setExtractNotice] = useState("");
  const [passages, setPassages] = useState<PassageWithBook[]>([]);
  const [loading, setLoading] = useState(false);

  const tagContainerRef = useRef<HTMLDivElement>(null);
  const [tagsOverflow, setTagsOverflow] = useState(false);
  const [tagsExpanded, setTagsExpanded] = useState(false);

  useEffect(() => {
    // 1) 이미 있는 태그를 먼저 보여준다(기다리지 않음).
    // 2) 태그 없는 새 필사가 있을 때만 뒤에서 태그를 붙이고, 끝나면 목록을 새로 고친다.
    //    추출이 실패하거나 한도에 걸려도 기존 태그는 그대로 보인다.
    let cancelled = false;
    async function loadTags(): Promise<number> {
      const r = await fetch("/api/tags");
      const d = await r.json();
      if (!cancelled) {
        setTags(d.tags ?? []);
        setTagsLoaded(true);
      }
      return Number(d.pending ?? 0);
    }
    (async () => {
      let pending = 0;
      try {
        pending = await loadTags();
      } catch {
        if (!cancelled) setTagsLoaded(true);
        return;
      }
      if (pending === 0 || cancelled) return;

      setExtractingCount(pending);
      try {
        const res = await fetch("/api/tags/extract", { method: "POST" });
        const data = await res.json();
        if (cancelled) return;
        if (data.quotaKind === "daily") {
          setExtractNotice(`오늘 AI 사용량을 다 써서 필사 ${data.remaining}개는 내일 태그를 붙일게요.`);
        } else if (data.quotaKind === "minute") {
          setExtractNotice(`AI가 잠시 바빠서 필사 ${data.remaining}개는 다음에 들어올 때 태그를 붙일게요.`);
        } else if (data.remaining > 0) {
          setExtractNotice(`필사 ${data.remaining}개는 다음에 들어올 때 다시 태그를 붙여볼게요.`);
        }
        await loadTags();
      } catch {
        // 무시: 기존 태그만 표시
      } finally {
        if (!cancelled) setExtractingCount(0);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const filteredTags = tags.filter((t) => t.count > 0);

  useEffect(() => {
    const el = tagContainerRef.current;
    if (!el) return;
    setTagsOverflow(el.scrollHeight > el.clientHeight + 2);
  }, [tags]);

  const fetchPassages = useCallback(async (tag: string) => {
    setLoading(true);
    const res = await fetch(`/api/passages/by-tag?tag=${encodeURIComponent(tag)}`);
    const data = await res.json();
    setPassages(data.passages ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (selectedTag) fetchPassages(selectedTag);
    else setPassages([]);
  }, [selectedTag, fetchPassages]);

  const handleTag = (tag: string) => {
    if (selectedTag === tag) {
      router.push("/dictionary");
    } else {
      router.push(`/dictionary?tag=${encodeURIComponent(tag)}`);
    }
  };

  return (
    <div className="max-w-lg mx-auto p-4 sm:p-6 space-y-8">
      <div className="flex items-center gap-2 sm:gap-3">
        <button
          onClick={() => router.push("/")}
          className="text-xs text-stone-400 hover:text-stone-600 transition-colors flex-shrink-0 cursor-pointer"
        >
          ← 홈
        </button>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-stone-800">나만의 인용 사전</h1>
          <p className="text-stone-400 text-sm mt-0.5">태그로 필사를 모아보세요</p>
        </div>
      </div>

      {!tagsLoaded ? (
        <div className="bg-stone-50 rounded-2xl p-8 text-center border border-stone-100">
          <p className="text-3xl mb-3">🏷️</p>
          <p className="text-stone-400 text-sm">태그를 불러오는 중…</p>
        </div>
      ) : filteredTags.length === 0 ? (
        <div className="bg-stone-50 rounded-2xl p-8 text-center border border-stone-100">
          <p className="text-3xl mb-3">🏷️</p>
          {extractingCount > 0 ? (
            <p className="text-stone-500 text-sm">새 필사 {extractingCount}개에 AI가 태그를 붙이고 있어요…</p>
          ) : (
            <>
              <p className="text-stone-500 text-sm">아직 태그가 없어요.</p>
              <p className="text-stone-400 text-xs mt-1">필사를 추가하면 AI가 자동으로 태그를 붙여드려요.</p>
            </>
          )}
          {extractNotice && <p className="text-stone-400 text-xs mt-2">{extractNotice}</p>}
        </div>
      ) : (
        <div>
          {extractingCount > 0 && (
            <p className="text-xs text-stone-400 mb-2">✨ 새 필사 {extractingCount}개에 태그를 붙이는 중…</p>
          )}
          {extractingCount === 0 && extractNotice && (
            <p className="text-xs text-stone-400 mb-2">{extractNotice}</p>
          )}
          <div
            ref={tagContainerRef}
            className={`flex flex-wrap gap-2 overflow-hidden ${tagsExpanded ? "" : "max-h-[104px]"}`}
          >
            {filteredTags.map((tag) => (
              <button
                key={tag.id}
                onClick={() => handleTag(tag.name)}
                className={`px-3 py-1.5 rounded-full text-xs transition-colors ${
                  selectedTag === tag.name
                    ? "bg-stone-800 text-white"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                }`}
              >
                {tag.name}
                <span className="ml-1 opacity-60">{tag.count}</span>
              </button>
            ))}
          </div>
          {tagsOverflow && (
            <button
              onClick={() => setTagsExpanded(!tagsExpanded)}
              className="mt-2 text-xs text-stone-400 hover:text-stone-600 transition-colors cursor-pointer"
            >
              {tagsExpanded ? "접기 ↑" : "더 보기 ↓"}
            </button>
          )}
        </div>
      )}

      {selectedTag && (
        <div className="space-y-4">
          <p className="text-xs text-stone-400">
            <span className="font-medium text-stone-600">#{selectedTag}</span> 태그 필사
            {!loading && <span className="ml-1">({passages.length}개)</span>}
          </p>
          {loading ? (
            <div className="text-center text-stone-300 text-sm py-8">불러오는 중…</div>
          ) : passages.length === 0 ? (
            <div className="text-center text-stone-300 text-sm py-8">필사가 없어요.</div>
          ) : (
            <div className="space-y-3">
              {passages.map((p) => (
                <Link
                  key={p.id}
                  href={`/books/${p.book_id}`}
                  className="block bg-stone-50 rounded-2xl p-4 border border-stone-100 hover:bg-stone-100 transition-colors"
                >
                  <p className="text-sm text-stone-700 leading-relaxed line-clamp-3">{p.content}</p>
                  <div className="flex items-center gap-2 mt-3">
                    {p.book_cover_url && (
                      <img src={p.book_cover_url} alt="" className="w-6 h-8 object-cover rounded" />
                    )}
                    <span className="text-xs text-stone-400 line-clamp-1">{p.book_title}</span>
                    {p.page && <span className="text-xs text-stone-300">p.{p.page}</span>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

    </div>
  );
}

export default function DictionaryPage() {
  return (
    <Suspense fallback={<div className="max-w-lg mx-auto p-4 sm:p-6 pt-16 text-stone-300 text-sm text-center">불러오는 중…</div>}>
      <DictionaryContent />
    </Suspense>
  );
}
