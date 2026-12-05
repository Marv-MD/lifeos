// LifeOS Push: Morgen-/Abend-Erinnerungen per Web Push.
// Aufruf durch pg_cron (action "tick", Header x-cron-secret) oder durch die PWA
// (action "vapid" für den öffentlichen Schlüssel, action "test" mit Nutzer-Token).
// VAPID-Schlüssel und Cron-Secret liegen im Supabase Vault; nichts davon steht im Code.
import postgres from "npm:postgres@3.4.5";
import webpush from "npm:web-push@3.6.7";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const APP_URL = "https://marv-md.github.io/lifeos/";
const DEFAULTS = { enabled: true, morning: "06:45", evening: "20:30", tz: "Europe/Berlin" };
const WINDOW_MIN = 30; // Cron läuft alle 10 Minuten; Erinnerung geht im ersten Lauf nach der Zielzeit raus

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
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

// ---------- Datum (Schlüssel YYYY-MM-DD, Rechnen in UTC, unabhängig von der Server-Zeitzone) ----------
const parse = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const key = (d: Date) => d.toISOString().slice(0, 10);
const add = (k: string, n: number) => { const d = parse(k); d.setUTCDate(d.getUTCDate() + n); return key(d); };
const weekday = (k: string) => (parse(k).getUTCDay() + 6) % 7; // 0 = Montag
const between = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
function localNow(tz: string, now = new Date()) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [h, m] = new Intl.DateTimeFormat("de-DE", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(now).split(":").map(Number);
  return { day, minutes: h * 60 + m };
}
const toMin = (t: string) => { const [h, m] = String(t || "").split(":").map(Number); return h * 60 + (m || 0); };

// ---------- Tageslogik (Spiegel von index.html) ----------
type Habit = { id: string; name: string; emoji?: string; freq: any; archived?: boolean };
type Interval = { id: string; name: string; emoji?: string; log?: string[]; every?: number };
type State = { habits: Habit[]; routine: any[]; intervals: Interval[]; push: typeof DEFAULTS; days: Record<string, { done?: Record<string, boolean> }> };

const isPerWeek = (h: Habit) => h.freq && typeof h.freq === "object" && !Array.isArray(h.freq);
const doneOn = (s: State, k: string, dk: string) => !!s.days[k]?.done?.[dk];
function weekCount(s: State, h: Habit, k: string) {
  const mon = add(k, -weekday(k)); let c = 0;
  for (let i = 0; i < 7; i++) if (doneOn(s, add(mon, i), "h:" + h.id)) c++;
  return c;
}
function dueOn(s: State, h: Habit, k: string) {
  if (isPerWeek(h)) return doneOn(s, k, "h:" + h.id) || weekCount(s, h, k) < h.freq.perWeek;
  if (h.freq === "daily") return true;
  if (Array.isArray(h.freq)) return h.freq.includes(weekday(k));
  return true;
}
function items(s: State, k: string) {
  const byId = new Map(s.habits.map((h) => [h.id, h]));
  const out: { dk: string; name: string; emoji?: string }[] = [];
  for (const r of s.routine) {
    if (r.type === "habit") {
      const h = byId.get(r.habitId);
      if (h && !h.archived && dueOn(s, h, k)) out.push({ dk: "h:" + h.id, name: h.name, emoji: h.emoji });
    } else out.push({ dk: "s:" + r.id, name: r.name, emoji: r.emoji });
  }
  const seen = new Set(out.map((i) => i.dk));
  for (const h of s.habits) if (!h.archived && dueOn(s, h, k) && !seen.has("h:" + h.id)) out.push({ dk: "h:" + h.id, name: h.name, emoji: h.emoji });
  return out;
}
function score(s: State, k: string) { const it = items(s, k); return { total: it.length, done: it.filter((i) => doneOn(s, k, i.dk)).length }; }
function perfectStreak(s: State, today: string) {
  const first = Object.keys(s.days).sort()[0]; if (!first) return 0;
  const p = (k: string) => { const x = score(s, k); return x.total > 0 && x.done === x.total; };
  let k = p(today) ? today : add(today, -1), n = 0;
  for (let g = 0; g < 730 && k >= first; g++) {
    const x = score(s, k);
    if (x.total === 0) { k = add(k, -1); continue; }
    if (x.done === x.total) { n++; k = add(k, -1); } else break;
  }
  return n;
}
function intervalDue(it: Interval, today: string) {
  const log = [...(it.log || [])].sort(); const last = log[log.length - 1];
  const every = Math.round(Number(it.every)) > 0 ? Math.round(Number(it.every)) : null;
  if (!last) return !!every;
  const d = between(last, today);
  if (every) return d >= every;
  if (log.length < 2) return false;
  let t = 0; for (let i = 1; i < log.length; i++) t += between(log[i - 1], log[i]);
  return d > (t / (log.length - 1)) * 1.1;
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

function names(list: { name: string; emoji?: string }[], max = 3) {
  const shown = list.slice(0, max).map((i) => `${i.emoji ? i.emoji + " " : ""}${i.name}`).join(", ");
  return list.length > max ? `${shown} +${list.length - max}` : shown;
}
function message(s: State, today: string, kind: "morning" | "evening" | "test") {
  const all = items(s, today);
  const open = all.filter((i) => !doneOn(s, today, i.dk));
  const due = s.intervals.filter((it) => intervalDue(it, today) && !(it.log || []).includes(today));
  const streak = perfectStreak(s, today);
  const badge = open.length + due.length;
  if (kind === "morning" || (kind === "test" && open.length === all.length)) {
    if (!all.length && !due.length) return null;
    return {
      title: `☀️ Heute: ${all.length} ${all.length === 1 ? "Punkt" : "Punkte"}${due.length ? ` · ${due.length} fällig` : ""}`,
      body: [due.length ? `Fällig: ${names(due)}` : "", streak > 0 ? `🔥 ${streak} perfekte Tage in Folge.` : "Heute einen perfekten Tag starten."].filter(Boolean).join(". "),
      badge, tag: "lifeos-morning",
    };
  }
  if (!open.length && !due.length) return kind === "test" ? { title: "✅ Alles erledigt", body: "Heute ist nichts mehr offen.", badge: 0, tag: "lifeos-test" } : null;
  const rest = [...open, ...due];
  return {
    title: `🌙 Noch ${rest.length} offen`,
    body: [names(rest), streak > 0 ? `🔥 ${streak} perfekte Tage stehen auf dem Spiel.` : ""].filter(Boolean).join(". "),
    badge, tag: kind === "test" ? "lifeos-test" : "lifeos-evening",
  };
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
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "internal" }, 500);
  }
});
