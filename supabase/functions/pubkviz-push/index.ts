import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const secretKeys = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); } catch { return {}; }
})();
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || secretKeys.default;
if (!supabaseUrl || !serviceKey) throw new Error("Missing Supabase service credentials");
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function b64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromB64url(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}
async function userFromRequest(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}
async function setupKeys() {
  const existing = await admin.rpc("pubkviz_get_push_public_key");
  if (existing.error) throw existing.error;
  if (existing.data) {
    const scheduled = await admin.rpc("pubkviz_schedule_push_dispatch");
    if (scheduled.error) throw scheduled.error;
    return existing.data as string;
  }
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const privatePkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const publicKey = b64url(publicRaw);
  const privateKey = b64url(privatePkcs8.slice(-32));
  const random = new Uint8Array(48);
  crypto.getRandomValues(random);
  const cronSecret = b64url(random);
  const { error } = await admin.rpc("pubkviz_store_push_keys", {
    p_public_key: publicKey,
    p_private_key: privateKey,
    p_cron_secret: cronSecret,
  });
  if (error) throw error;
  const scheduled = await admin.rpc("pubkviz_schedule_push_dispatch");
  if (scheduled.error) throw scheduled.error;
  const saved = await admin.rpc("pubkviz_get_push_public_key");
  if (saved.error || !saved.data) throw saved.error || new Error("VAPID public key was not saved");
  return saved.data as string;
}
function localParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(p => [p.type, p.value]));
}
async function dispatch(req: Request) {
  const cronSecret = req.headers.get("x-cron-secret") || "";
  const { data: privateKey, error: keyError } = await admin.rpc("pubkviz_get_push_private_key", { p_cron_secret: cronSecret });
  if (keyError || !privateKey) return json({ error: "Forbidden" }, 403);

  const { data: publicKey, error: publicKeyError } = await admin.rpc("pubkviz_get_push_public_key");
  if (publicKeyError || !publicKey) return json({ error: "VAPID public key unavailable" }, 500);
  webpush.setVapidDetails("https://github.com/mirekfrank28-creator/PUB-KVIZ", publicKey, privateKey);

  const now = new Date();
  const p = localParts(now);
  const hour = Number(p.hour), minute = Number(p.minute);
  if (minute !== 0 || ![0, 12].includes(hour)) return json({ skipped: true, reason: "Not a quiz release time" });

  const dateKey = `${p.year}-${p.month}-${p.day}`;
  const releases: Array<{ kind: "morning" | "afternoon" | "special"; title: string; body: string }> = [];
  if (hour === 0) releases.push({ kind: "morning", title: "Dopolední kvíz je právě dostupný!", body: "Nový kvíz v Mozkovně je odemčený. Pusť se do 20 otázek!" });
  if (hour === 12) releases.push({ kind: "afternoon", title: "Odpolední kvíz je právě dostupný!", body: "Nový kvíz v Mozkovně je odemčený. Vyzvi ostatní hráče!" });
  if (dateKey === "2027-01-17" && hour === 12) releases.push({ kind: "special", title: "Harry Potter speciál právě začal!", body: "Tematický kvíz je odemčený. Otestuj své znalosti kouzelnického světa!" });

  let sent = 0, failed = 0;
  for (const release of releases) {
    const releaseKey = `${dateKey}-${release.kind}`;
    const claim = await admin.from("pubkviz_push_dispatches").insert({ release_key: releaseKey, quiz_kind: release.kind }).select("release_key").maybeSingle();
    if (claim.error?.code === "23505") continue;
    if (claim.error) { console.error("Could not claim push release", claim.error); continue; }

    const { data: subscriptions, error } = await admin
      .from("pubkviz_web_push_subscriptions")
      .select("id,endpoint,p256dh,auth_key,app_url")
      .eq(release.kind, true);
    if (error) { console.error("Could not load subscriptions", error); continue; }

    for (const sub of subscriptions || []) {
      try {
        const target = new URL(sub.app_url);
        target.searchParams.set("openQuiz", release.kind);
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
          JSON.stringify({ title: release.title, body: release.body, url: target.toString(), tag: `mozkovna-${release.kind}` }),
          { TTL: 3600, urgency: "high" },
        );
        sent++;
      } catch (e) {
        failed++;
        const statusCode = (e as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await admin.from("pubkviz_web_push_subscriptions").delete().eq("id", sub.id);
        } else {
          console.error("Push delivery failed", statusCode, String(e));
        }
      }
    }
  }
  return json({ sent, failed, releases: releases.map(r => r.kind) });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  if (body.action === "dispatch") return await dispatch(req);

  const user = await userFromRequest(req);
  if (!user) return json({ error: "Unauthorized" }, 401);

  try {
    if (body.action === "config") {
      const publicKey = await setupKeys();
      return json({ publicKey });
    }
    const endpoint = String(body.endpoint || "");
    if (!endpoint.startsWith("https://")) return json({ error: "Invalid push endpoint" }, 400);

    if (body.action === "status") {
      const { data, error } = await admin.from("pubkviz_web_push_subscriptions")
        .select("morning,afternoon,special").eq("user_id", user.id).eq("endpoint", endpoint).maybeSingle();
      if (error) throw error;
      return json(data || { morning: false, afternoon: false, special: false });
    }
    if (body.action === "save") {
      const subscription = body.subscription as { keys?: { p256dh?: string; auth?: string } } | undefined;
      const p256dh = String(subscription?.keys?.p256dh || "");
      const authKey = String(subscription?.keys?.auth || "");
      const appUrl = String(body.appUrl || "");
      if (!p256dh || !authKey || !appUrl.startsWith("https://")) return json({ error: "Invalid subscription" }, 400);
      const flags = body.flags as Record<string, unknown>;
      const { error } = await admin.from("pubkviz_web_push_subscriptions").upsert({
        user_id: user.id, endpoint, p256dh, auth_key: authKey, app_url: appUrl,
        morning: flags?.morning === true, afternoon: flags?.afternoon === true, special: flags?.special === true,
        updated_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (error) throw error;
      return json({ saved: true });
    }
    if (body.action === "remove") {
      const { error } = await admin.from("pubkviz_web_push_subscriptions").delete().eq("user_id", user.id).eq("endpoint", endpoint);
      if (error) throw error;
      return json({ removed: true });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("Push handler error", error);
    return json({ error: error instanceof Error ? error.message : "Push request failed" }, 500);
  }
});
