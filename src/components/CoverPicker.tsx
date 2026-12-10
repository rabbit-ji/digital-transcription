"use client";
import { useRef, useState } from "react";
import { resizeCoverImage } from "@/lib/cover-image";

interface CoverPickerProps {
  value: string | null;
  onChange: (value: string | null) => void;
}

/** 책 표지 미리보기 + 사진 올리기/바꾸기/빼기. 올린 사진은 썸네일로 줄여서 넘긴다. */
export default function CoverPicker({ value, onChange }: CoverPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 같은 파일을 다시 골라도 동작하도록 초기화
    if (!file) return;
    setProcessing(true);
    setError("");
    try {
      onChange(await resizeCoverImage(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "사진을 처리하지 못했어요");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="flex items-end gap-3">
      {value ? (
        <img src={value} alt="책 표지" className="w-16 h-24 object-cover rounded shadow-sm flex-shrink-0" />
      ) : (
        <div className="w-16 h-24 bg-stone-100 rounded flex items-center justify-center text-xl text-stone-300 flex-shrink-0">
          📕
        </div>
      )}
      <div className="space-y-1.5 min-w-0">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={processing}
            className="px-3 py-1.5 rounded-lg text-xs text-stone-600 border border-stone-200 hover:bg-stone-50 disabled:opacity-50 transition-colors"
          >
            {processing ? "줄이는 중…" : value ? "표지 바꾸기" : "표지 사진 올리기"}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => { onChange(null); setError(""); }}
              disabled={processing}
              className="px-3 py-1.5 rounded-lg text-xs text-stone-400 hover:text-red-400 transition-colors"
            >
              빼기
            </button>
          )}
        </div>
        {error ? (
          <p className="text-xs text-red-500">{error}</p>
        ) : (
          <p className="text-xs text-stone-400">사진은 작은 썸네일로 줄여서 저장돼요.</p>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
    </div>
  );
}
