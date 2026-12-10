import { GoogleGenAI } from "@google/genai";

/**
 * 사용 모델. gemini-2.5-flash는 2026-12-01부터 종료되어 Google이 요청을 3.5 Flash-Lite로
 * 자동 전달하고 있었으므로, 실제로 쓰던 모델로 이름을 맞췄다.
 * Flash-Lite는 태그·꽃 고르기 같은 간단한 작업에 충분하고 무료 한도가 넉넉하다(하루 500회, 분당 15회).
 */
export const GEMINI_MODEL = "gemini-3.5-flash-lite";

let _ai: GoogleGenAI | null = null;

function getAi(): GoogleGenAI {
  if (!_ai) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY is not set");
    _ai = new GoogleGenAI({ apiKey: key });
  }
  return _ai;
}

/**
 * Gemini 한도 초과(429). 한도는 두 종류라 안내와 대응이 다르다.
 * - "daily": 하루 총량을 다 씀 → 내일(태평양 시간 자정) 초기화까지 기다려야 한다.
 * - "minute": 1분에 너무 많이 부름 → 잠시 뒤 다시 하면 된다.
 */
export type QuotaKind = "daily" | "minute";

export class QuotaExceededError extends Error {
  readonly kind: QuotaKind;
  constructor(kind: QuotaKind) {
    super(
      kind === "daily"
        ? "Gemini API 하루 사용 한도를 초과했어요"
        : "Gemini API를 짧은 시간에 너무 많이 불렀어요. 잠시 후 다시 시도해 주세요"
    );
    this.name = "QuotaExceededError";
    this.kind = kind;
  }
}

/** @google/genai 에러가 429(한도 초과)인지 판별 */
export function isQuotaError(e: unknown): boolean {
  if (e instanceof QuotaExceededError) return true;
  const status = (e as { status?: number })?.status;
  if (status === 429) return true;
  const message = errorMessage(e);
  return message.includes("RESOURCE_EXHAUSTED") || message.includes("exceeded your current quota");
}

/**
 * 429 에러 본문(Google이 준 JSON 문자열)의 quotaId로 한도 종류를 구분한다.
 * 예: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" / "...PerMinute..."
 * 구분이 안 되면 "minute"으로 본다 — 잠깐 기다리면 풀리는 쪽으로 안내하는 게 덜 해롭다.
 */
export function quotaKindOf(e: unknown): QuotaKind {
  if (e instanceof QuotaExceededError) return e.kind;
  return /PerDay/i.test(errorMessage(e)) ? "daily" : "minute";
}

/** 429 에러 본문의 retryDelay(예: "34s")를 밀리초로. 없으면 null */
function retryDelayMs(e: unknown): number | null {
  const m = errorMessage(e).match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e ?? "");
}

const MAX_RETRY_WAIT_MS = 15_000;
const DEFAULT_RETRY_WAIT_MS = 5_000;

/**
 * Gemini 호출을 감싼다.
 * 분당 한도에 걸리면 Google이 알려준 대기 시간(15초 이하일 때만)만큼 기다렸다가 한 번 다시 시도한다.
 * 하루 한도이거나 다시 해도 걸리면 QuotaExceededError(kind)로 바꿔 던져 호출부가 안내할 수 있게 한다.
 */
async function callGemini<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    const kind = quotaKindOf(e);
    const wait = retryDelayMs(e) ?? DEFAULT_RETRY_WAIT_MS;
    if (kind === "daily" || wait > MAX_RETRY_WAIT_MS) throw new QuotaExceededError(kind);
    await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return await fn();
    } catch (e2) {
      if (isQuotaError(e2)) throw new QuotaExceededError(quotaKindOf(e2));
      throw e2;
    }
  }
}

/** 한 번의 묶음 요청에 넣을 최대 필사 수(응답이 너무 길어져 뒤쪽을 빠뜨리지 않도록) */
export const TAG_BATCH_SIZE = 25;

export interface TagTarget {
  id: number;
  content: string;
}

/**
 * 여러 필사의 태그를 AI 호출 한 번으로 뽑는다.
 * 반환: 필사 id → 태그 배열. AI가 빠뜨린 id는 결과에 없다(호출부가 다음 기회에 다시 처리).
 */
export async function extractTagsBatch(items: TagTarget[]): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  if (items.length === 0) return result;

  const list = items
    .map((item) => `- id ${item.id}: ${JSON.stringify(item.content)}`)
    .join("\n");

  const res = await callGemini(() =>
    getAi().models.generateContent({
      model: GEMINI_MODEL,
      contents: `아래는 책에서 옮겨 적은 문장 목록입니다. 각 문장마다 핵심 주제나 감정을 나타내는 한글 태그를 5개 이하로 뽑아주세요.

반드시 모든 id에 대해, 아래 형식의 JSON 객체로만 답해야 합니다. 키는 id 숫자(문자열), 값은 태그 배열입니다.
예: {"12": ["성장", "외로움"], "15": ["관계", "사랑"]}

문장 목록:
${list}`,
      config: { responseMimeType: "application/json" },
    })
  );

  let parsed: unknown;
  try {
    parsed = JSON.parse(res.text ?? "{}");
  } catch {
    return result; // 형식이 깨지면 이번 묶음은 처리하지 않은 것으로 둔다
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return result;

  const validIds = new Set(items.map((item) => item.id));
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const id = Number(key);
    if (!validIds.has(id) || !Array.isArray(value)) continue;
    const tags = value
      .filter((t): t is string => typeof t === "string")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 5);
    result.set(id, tags);
  }
  return result;
}

export interface FlowerCandidate {
  name: string;
  meaning: string;
  season: string;
  emoji: string;
}

export interface FlowerResult {
  name: string;
  meaning: string;
  season: string;
  emoji: string;
  reason: string;
}

export async function matchFlower(
  review: string,
  candidates: FlowerCandidate[]
): Promise<FlowerResult | null> {
  if (candidates.length === 0) return null;

  const candidateList = candidates
    .map((c) => `- ${c.emoji} ${c.name}: 꽃말 "${c.meaning}"`)
    .join("\n");

  const res = await callGemini(() =>
    getAi().models.generateContent({
      model: GEMINI_MODEL,
      contents: `다음은 어떤 책에 대한 독자의 소감입니다:
"${review}"

아래 꽃 목록 중에서 이 소감의 감정이나 주제와 꽃말이 가장 잘 어울리는 꽃 하나를 선택하고, 왜 그 꽃을 선택했는지 한 문장으로 설명해주세요.

꽃 목록:
${candidateList}

반드시 아래 JSON 형식으로만 답해야 합니다:
{"name": "꽃 이름", "reason": "이 꽃을 선택한 이유 한 문장"}`,
      config: { responseMimeType: "application/json" },
    })
  );

  try {
    const parsed = JSON.parse(res.text ?? "{}") as { name?: string; reason?: string };
    const chosen = candidates.find((c) => c.name === parsed.name?.trim());
    if (!chosen) return null;
    return { ...chosen, reason: parsed.reason ?? "" };
  } catch {
    return null;
  }
}
