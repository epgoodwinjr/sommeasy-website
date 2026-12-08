import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Must run on every request — a statically prerendered response would never
// touch Supabase and the keep-alive would be a no-op
export const dynamic = "force-dynamic";
// …and so must every call it makes. In Next 14.2 a GET-only route handler
// caches its fetches in the Data Cache even under force-dynamic, so the
// keepalive answered from the cache and never reached Supabase: the project
// hibernated on Dec 7, 2026 while this route said ok (routeCache.test.js).
export const fetchCache = "force-no-store";

// A proper server-side client. This route has no user session — it's a cron
// health ping — so the cookie adapter is a read-nothing/write-nothing no-op
// (using the browser factory here was wrong: it's built for a document
// context, not a Route Handler).
function createHealthClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createServerClient(url, key, {
    cookies: { getAll() { return []; }, setAll() {} },
  });
}

const failure = (reason) => NextResponse.json({ ok: false, error: reason }, { status: 500 });

// Daily cron target (vercel.json) — a real read keeps the free-tier Supabase
// project active so it never auto-pauses (the March incident: paused >90
// days, unrecoverable, database rebuilt from scratch).
//
// A real GET, and ok ONLY on a 200 with rows: supabase-js reports an empty
// 404 to a HEAD as success (no body, no error), so the old HEAD-only select
// read a missing API as a healthy one. RLS gives
// the anon key no rows — an empty array is the expected 200.
export async function GET() {
  try {
    const supabase = createHealthClient();
    if (!supabase) {
      console.error("[keepalive] Supabase env vars missing");
      return failure("not configured");
    }
    const { data, error, status } = await supabase
      .from("wine_profiles")
      .select("id")
      .limit(1);
    if (error || status !== 200 || !Array.isArray(data)) {
      console.error(
        `[keepalive] failed: status=${status} ${error ? `error=${String(error.message).slice(0, 200)}` : "no rows array"}`
      );
      return failure(`supabase ${status || "unreachable"}`);
    }
    return NextResponse.json({ ok: true, ts: new Date().toISOString() });
  } catch (err) {
    console.error("[keepalive] failed:", err?.message || err);
    return failure("exception");
  }
}
