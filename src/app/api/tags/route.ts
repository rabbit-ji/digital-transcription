import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db, ensureSchema, tableName } from "@/lib/db";
import { COOKIE_NAME, getUserType } from "@/lib/auth";

export async function GET() {
  const cookieStore = await cookies();
  const userType = getUserType(cookieStore.get(COOKIE_NAME)?.value);
  await ensureSchema(userType);
  const tagsTable = tableName(userType, "tags");
  const passageTagsTable = tableName(userType, "passage_tags");

  const result = await db(userType).execute(`
    SELECT t.id, t.name, COUNT(pt.passage_id) AS count
    FROM ${tagsTable} t
    LEFT JOIN ${passageTagsTable} pt ON t.id = pt.tag_id
    GROUP BY t.id, t.name
    ORDER BY count DESC, t.name ASC
  `);

  const tags = result.rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    count: Number(r.count),
  }));

  // 아직 태그를 붙이지 않은 필사 수 — 인용 사전이 "새 필사 N개에 태그 붙이는 중"을 안내하고
  // 0이면 태그 추출 요청 자체를 생략하는 데 쓴다(AI 호출 없음).
  const pendingResult = await db(userType).execute(
    `SELECT COUNT(*) AS c FROM ${tableName(userType, "passages")}
     WHERE (tags_extracted IS NULL OR tags_extracted = 0)
       AND content IS NOT NULL AND TRIM(content) <> ''`
  );
  const pending = Number(pendingResult.rows[0]?.c ?? 0);

  return NextResponse.json({ tags, pending });
}
