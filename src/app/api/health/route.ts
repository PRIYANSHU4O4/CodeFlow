import { getDb } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    if (!db) {
      return Response.json(
        { ok: false, configured: false, database: "unavailable" },
        { status: 503 },
      );
    }

    await db.execute(sql`select 1`);
    return Response.json({ ok: true, configured: true, database: "ok" });
  } catch {
    return Response.json(
      { ok: false, configured: true, database: "unavailable" },
      { status: 500 },
    );
  }
}
