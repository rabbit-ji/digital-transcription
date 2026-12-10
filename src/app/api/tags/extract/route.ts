import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db, ensureSchema, tableName } from "@/lib/db";
import { COOKIE_NAME, getUserType } from "@/lib/auth";
import { extractTagsBatch, QuotaExceededError, TAG_BATCH_SIZE, type QuotaKind, type TagTarget } from "@/lib/gemini";

/**
 * 아직 태그를 추출하지 않은 필사(tags_extracted != 1)에 태그를 붙인다.
 * 인용 사전(dictionary)이 기존 태그를 먼저 보여준 뒤 뒤에서 호출한다.
 *
 * - 필사를 TAG_BATCH_SIZE개씩 묶어 AI를 한 번만 부른다(필사마다 따로 부르면 분당 한도에 쉽게 걸림).
 * - AI 응답에 들어있는 필사만 "완료"(tags_extracted=1)로 표시한다. 빠진 필사는 다음 진입 때 다시 처리.
 * - 한도(429)를 만나면 처리한 만큼만 반영하고 멈춘다. 미처리 필사가 없으면 AI를 아예 부르지 않는다.
 */
export async function POST() {
  const cookieStore = await cookies();
  const userType = getUserType(cookieStore.get(COOKIE_NAME)?.value);
  await ensureSchema(userType);
  const passagesTable = tableName(userType, "passages");
  const tagsTable = tableName(userType, "tags");
  const passageTagsTable = tableName(userType, "passage_tags");

  const pending = await db(userType).execute(
    `SELECT id, content FROM ${passagesTable}
     WHERE (tags_extracted IS NULL OR tags_extracted = 0)
       AND content IS NOT NULL AND TRIM(content) <> ''
     ORDER BY created_at ASC, id ASC`
  );
  const targets: TagTarget[] = pending.rows.map((row) => ({
    id: Number(row.id),
    content: String(row.content ?? "").trim(),
  }));

  if (targets.length === 0) {
    return NextResponse.json({ extracted: 0, remaining: 0, quotaExceeded: false, quotaKind: null });
  }

  let extracted = 0;
  let quotaKind: QuotaKind | null = null;
  let failed = false;

  for (let i = 0; i < targets.length; i += TAG_BATCH_SIZE) {
    const batch = targets.slice(i, i + TAG_BATCH_SIZE);
    let tagsById: Map<number, string[]>;
    try {
      tagsById = await extractTagsBatch(batch);
    } catch (e) {
      if (e instanceof QuotaExceededError) {
        quotaKind = e.kind;
      } else {
        failed = true;
        console.error("[tags-extract]", e instanceof Error ? e.message : e);
      }
      break; // 남은 필사는 다음 진입 때 이어서 처리
    }

    for (const [passageId, tags] of tagsById) {
      for (const tagName of tags) {
        await db(userType).execute({
          sql: `INSERT OR IGNORE INTO ${tagsTable} (name) VALUES (?)`,
          args: [tagName],
        });
        const tagRow = await db(userType).execute({
          sql: `SELECT id FROM ${tagsTable} WHERE name = ?`,
          args: [tagName],
        });
        if (tagRow.rows[0]) {
          await db(userType).execute({
            sql: `INSERT OR IGNORE INTO ${passageTagsTable} (passage_id, tag_id) VALUES (?, ?)`,
            args: [passageId, tagRow.rows[0].id],
          });
        }
      }
      await db(userType).execute({
        sql: `UPDATE ${passagesTable} SET tags_extracted = 1 WHERE id = ?`,
        args: [passageId],
      });
      extracted++;
    }
  }

  return NextResponse.json({
    extracted,
    remaining: targets.length - extracted,
    quotaExceeded: quotaKind !== null,
    quotaKind,
    failed,
  });
}
