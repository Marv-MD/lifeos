// LifeOS Push: Morgen-/Abend-Erinnerungen per Web Push.
// Aufruf durch pg_cron (action "tick", Header x-cron-secret) oder durch die PWA
// (action "vapid" für den öffentlichen Schlüssel, action "test" mit Nutzer-Token).
// Widgets der iOS-App: action "widget" (Tagesstand) und "widget-toggle" (abhaken), Header x-widget-token.
// VAPID-Schlüssel und Cron-Secret liegen im Supabase Vault; nichts davon steht im Code.
import postgres from "npm:postgres@3.4.5";
import webpush from "npm:web-push@3.6.7";
import { DEFAULTS, add, localNow, toMin, message, widgetState, items, type State } from "./logic.ts";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const APP_URL = "https://marv-md.github.io/lifeos/";
const WINDOW_MIN = 30; // Cron läuft alle 10 Minuten; Erinnerung geht im ersten Lauf nach der Zielzeit raus

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-widget-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------- Vault ----------
async function secret(name: string): Promise<string | null> {
  const r = await sql`select decrypted_secret from vault.decrypted_secrets where name = ${name} limit 1`;
  return r[0]?.decrypted_secret ?? null;
}
let vapidCache: { publicKey: string; privateKey: string } | null = null;
async function vapid() {
  if (vapidCache) return vapidCache;
  let pub = await secret("lifeos_vapid_public"), priv = await secret("lifeos_vapid_private");
  if (!pub || !priv) {
    // Einmalig erzeugen; die Sperre verhindert zwei Schlüsselpaare bei gleichzeitigen Aufrufen.
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('lifeos_vapid'))`;
      const r = await tx`select name, decrypted_secret from vault.decrypted_secrets where name in ('lifeos_vapid_public', 'lifeos_vapid_private')`;
      const found = Object.fromEntries(r.map((x) => [x.name, x.decrypted_secret]));
      if (found.lifeos_vapid_public && found.lifeos_vapid_private) {
        pub = found.lifeos_vapid_public; priv = found.lifeos_vapid_private; return;
      }
      const k = webpush.generateVAPIDKeys();
      await tx`select vault.create_secret(${k.privateKey}, 'lifeos_vapid_private', 'LifeOS Web Push (privat)')`;
      await tx`select vault.create_secret(${k.publicKey}, 'lifeos_vapid_public', 'LifeOS Web Push (öffentlich)')`;
      pub = k.publicKey; priv = k.privateKey;
    });
  }
  vapidCache = { publicKey: pub, privateKey: priv };
  webpush.setVapidDetails(APP_URL, pub, priv);
  return vapidCache;
}

async function loadState(uid: string, today: string): Promise<State> {
  const from = "day:" + add(today, -400);
  const rows = await sql`select key, value from lifeos.chunks where user_id = ${uid} and (key not like 'day:%' or key >= ${from})`;
  const s: State = { habits: [], routine: [], intervals: [], push: { ...DEFAULTS }, days: {} };
  for (const r of rows) {
    if (r.key === "habits") s.habits = r.value || [];
    else if (r.key === "routine") s.routine = r.value || [];
    else if (r.key === "intervals") s.intervals = r.value || [];
    else if (r.key === "push") s.push = { ...DEFAULTS, ...(r.value || {}) };
    else if (r.key.startsWith("day:")) s.days[r.key.slice(4)] = r.value || {};
  }
  return s;
}

async function sendTo(uid: string, payload: Record<string, unknown>) {
  await vapid();
  const subs = await sql`select id, endpoint, p256dh, auth from lifeos.push_subscriptions where user_id = ${uid}`;
  let ok = 0, removed = 0, failed = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ ...payload, url: APP_URL }), { TTL: 6 * 3600, urgency: "normal" });
      await sql`update lifeos.push_subscriptions set last_ok = now() where id = ${sub.id}`; ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { await sql`delete from lifeos.push_subscriptions where id = ${sub.id}`; removed++; }
      else { failed++; console.error("push failed", code, (e as Error).message); }
    }
  }
  return { subs: subs.length, ok, removed, failed };
}

async function tick(now = new Date()) {
  const users = await sql`select distinct user_id from lifeos.push_subscriptions`;
  const report: unknown[] = [];
  for (const { user_id } of users) {
    const pushRow = await sql`select value from lifeos.chunks where user_id = ${user_id} and key = 'push'`;
    const cfg = { ...DEFAULTS, ...(pushRow[0]?.value || {}) };
    if (!cfg.enabled) continue;
    const { day, minutes } = localNow(cfg.tz, now);
    for (const kind of ["morning", "evening"] as const) {
      const target = toMin(cfg[kind]);
      if (!(minutes >= target && minutes < target + WINDOW_MIN)) continue;
      const claimed = await sql`insert into lifeos.push_log (user_id, kind, day) values (${user_id}, ${kind}, ${day}) on conflict do nothing returning kind`;
      if (!claimed.length) continue;
      const msg = message(await loadState(user_id, day), day, kind);
      report.push({ kind, sent: msg ? await sendTo(user_id, msg) : "nichts offen" });
    }
  }
  return { users: users.length, report };
}

// ---------- Widget ----------
async function sha256(t: string) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
async function widgetUser(req: Request, body: Record<string, unknown>): Promise<string | null> {
  const tok = req.headers.get("x-widget-token") || String(body.token || "");
  if (!/^[0-9a-f]{64}$/.test(tok)) return null;
  const r = await sql`update lifeos.widget_tokens set last_used = now() where token_hash = ${await sha256(tok)} returning user_id`;
  return r[0]?.user_id ?? null;
}
async function userClock(uid: string) {
  const pushRow = await sql`select value from lifeos.chunks where user_id = ${uid} and key = 'push'`;
  const cfg = { ...DEFAULTS, ...(pushRow[0]?.value || {}) };
  return localNow(cfg.tz);
}
// Häkchen bzw. Intervall-Eintrag umschalten. Atomar in einer Transaktion; client_ts = jetzt, damit die Änderung
// beim nächsten Abgleich der App als neuester Stand gilt.
async function widgetToggle(uid: string, today: string, body: Record<string, unknown>) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day)) && [today, add(today, -1)].includes(String(body.day)) ? String(body.day) : today;
  if (body.kind === "interval") {
    const id = String(body.id || "");
    await sql.begin(async (tx) => {
      const r = await tx`select value from lifeos.chunks where user_id = ${uid} and key = 'intervals' for update`;
      const list = Array.isArray(r[0]?.value) ? r[0].value : [];
      const it = list.find((x: { id: string }) => x.id === id);
      if (!it) throw new Error("unknown interval");
      const log: string[] = it.log || [];
      it.log = log.includes(day) ? log.filter((d) => d !== day) : [...log, day].sort();
      await tx`update lifeos.chunks set value = ${tx.json(list)}, client_ts = greatest(now(), client_ts + interval '1 millisecond'), updated_at = clock_timestamp()
        where user_id = ${uid} and key = 'intervals'`;
    });
    return;
  }
  const k = String(body.key || "");
  const s = await loadState(uid, day);
  if (!items(s, day).some((i) => i.dk === k)) throw new Error("unknown item");
  const ck = "day:" + day;
  await sql.begin(async (tx) => {
    const r = await tx`select value from lifeos.chunks where user_id = ${uid} and key = ${ck} for update`;
    const v = r[0]?.value && typeof r[0].value === "object" ? r[0].value : {};
    const done = { ...(v.done || {}) };
    if (done[k]) delete done[k]; else done[k] = true;
    const next = { ...v, done };
    if (r.length) {
      await tx`update lifeos.chunks set value = ${tx.json(next)}, client_ts = greatest(now(), client_ts + interval '1 millisecond'), updated_at = clock_timestamp()
        where user_id = ${uid} and key = ${ck}`;
    } else {
      await tx`insert into lifeos.chunks (user_id, key, value, client_ts) values (${uid}, ${ck}, ${tx.json(next)}, now())`;
    }
  });
}

async function userFromRequest(req: Request): Promise<string | null> {
  const auth = req.headers.get("Authorization");
  if (!auth) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey: ANON_KEY } });
  if (!r.ok) return null;
  return (await r.json())?.id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "vapid") return json({ publicKey: (await vapid()).publicKey });

    if (body.action === "tick" || body.action === "selftest") {
      const expected = await secret("lifeos_cron_secret");
      if (!expected || req.headers.get("x-cron-secret") !== expected) return json({ error: "forbidden" }, 403);
      if (body.action === "tick") return json(await tick());
      // Selbsttest: verschlüsselt eine Nachricht für einen frisch erzeugten Empfänger-Schlüssel.
      await vapid();
      const ecdh = (await import("node:crypto")).createECDH("prime256v1"); ecdh.generateKeys();
      const p256dh = ecdh.getPublicKey().toString("base64url");
      const authKey = crypto.getRandomValues(new Uint8Array(16));
      const reqDetails = webpush.generateRequestDetails(
        { endpoint: "https://web.push.apple.com/selftest", keys: { p256dh, auth: btoa(String.fromCharCode(...authKey)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") } },
        JSON.stringify({ title: "selftest" }));
      const today = localNow(DEFAULTS.tz).day;
      return json({ encrypted: reqDetails.body.length > 0, hasVapidAuth: String(reqDetails.headers.Authorization || "").startsWith("vapid"), today });
    }

    if (body.action === "test") {
      const uid = await userFromRequest(req);
      if (!uid) return json({ error: "unauthorized" }, 401);
      const pushRow = await sql`select value from lifeos.chunks where user_id = ${uid} and key = 'push'`;
      const cfg = { ...DEFAULTS, ...(pushRow[0]?.value || {}) };
      const { day } = localNow(cfg.tz);
      const msg = message(await loadState(uid, day), day, "test") ??
        { title: "LifeOS", body: "Benachrichtigungen funktionieren.", badge: 0, tag: "lifeos-test" };
      return json(await sendTo(uid, msg));
    }
    if (body.action === "widget" || body.action === "widget-toggle") {
      const uid = await widgetUser(req, body);
      if (!uid) return json({ error: "unauthorized" }, 401);
      const { day, minutes } = await userClock(uid);
      if (body.action === "widget-toggle") {
        try { await widgetToggle(uid, day, body); }
        catch (e) { return json({ error: (e as Error).message }, 400); }
      }
      return json(widgetState(await loadState(uid, day), day, minutes));
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "internal" }, 500);
  }
});
