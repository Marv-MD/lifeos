// Gemeinsame Tageslogik für Push und Widget (Spiegel von index.html). Reine Funktionen, kein Datenbankzugriff.
export const DEFAULTS = { enabled: true, morning: "06:45", evening: "20:30", tz: "Europe/Berlin" };

// ---------- Datum (Schlüssel YYYY-MM-DD, Rechnen in UTC, unabhängig von der Server-Zeitzone) ----------
export const parse = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const key = (d: Date) => d.toISOString().slice(0, 10);
export const add = (k: string, n: number) => { const d = parse(k); d.setUTCDate(d.getUTCDate() + n); return key(d); };
export const weekday = (k: string) => (parse(k).getUTCDay() + 6) % 7; // 0 = Montag
export const between = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
export function localNow(tz: string, now = new Date()) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [h, m] = new Intl.DateTimeFormat("de-DE", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(now).split(":").map(Number);
  return { day, minutes: h * 60 + m };
}
export const toMin = (t: string) => { const [h, m] = String(t || "").split(":").map(Number); return h * 60 + (m || 0); };

// ---------- Tageslogik (Spiegel von index.html) ----------
export type Habit = { id: string; name: string; emoji?: string; freq: any; archived?: boolean; slot?: string };
export type Interval = { id: string; name: string; emoji?: string; log?: string[]; every?: number };
export type State = { habits: Habit[]; routine: any[]; intervals: Interval[]; push: typeof DEFAULTS; days: Record<string, { done?: Record<string, boolean> }> };

const isPerWeek = (h: Habit) => h.freq && typeof h.freq === "object" && !Array.isArray(h.freq);
export const doneOn = (s: State, k: string, dk: string) => !!s.days[k]?.done?.[dk];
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
export type Item = { dk: string; name: string; emoji?: string; slot: Slot };
export type Slot = "morning" | "day" | "evening";
export const habitSlot = (h: Habit): Slot => (h.slot === "morning" || h.slot === "evening" || h.slot === "day") ? h.slot : "day";
export const currentSlot = (minutes: number): Slot => minutes < 11 * 60 ? "morning" : minutes < 17 * 60 ? "day" : "evening";
export function items(s: State, k: string) {
  const byId = new Map(s.habits.map((h) => [h.id, h]));
  const out: Item[] = [];
  for (const r of s.routine) {
    if (r.type === "habit") {
      const h = byId.get(r.habitId);
      if (h && !h.archived && dueOn(s, h, k)) out.push({ dk: "h:" + h.id, name: h.name, emoji: h.emoji, slot: "morning" });
    } else out.push({ dk: "s:" + r.id, name: r.name, emoji: r.emoji, slot: "morning" });
  }
  const seen = new Set(out.map((i) => i.dk));
  for (const h of s.habits) if (!h.archived && dueOn(s, h, k) && !seen.has("h:" + h.id)) out.push({ dk: "h:" + h.id, name: h.name, emoji: h.emoji, slot: habitSlot(h) });
  return out;
}
export function score(s: State, k: string) { const it = items(s, k); return { total: it.length, done: it.filter((i) => doneOn(s, k, i.dk)).length }; }
export function perfectStreak(s: State, today: string) {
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
export function intervalDue(it: Interval, today: string) {
  const log = [...(it.log || [])].sort(); const last = log[log.length - 1];
  const every = Math.round(Number(it.every)) > 0 ? Math.round(Number(it.every)) : null;
  if (!last) return !!every;
  const d = between(last, today);
  if (every) return d >= every;
  if (log.length < 2) return false;
  let t = 0; for (let i = 1; i < log.length; i++) t += between(log[i - 1], log[i]);
  return d > (t / (log.length - 1)) * 1.1;
}

function names(list: { name: string; emoji?: string }[], max = 3) {
  const shown = list.slice(0, max).map((i) => `${i.emoji ? i.emoji + " " : ""}${i.name}`).join(", ");
  return list.length > max ? `${shown} +${list.length - max}` : shown;
}
export function message(s: State, today: string, kind: "morning" | "evening" | "test") {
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


// Tage seit Fälligkeit (0 = heute fällig); null, wenn nicht fällig.
export function intervalOverdue(it: Interval, today: string): number | null {
  if (!intervalDue(it, today)) return null;
  const log = [...(it.log || [])].sort(); const last = log[log.length - 1];
  if (!last) return 0;
  const every = Math.round(Number(it.every)) > 0 ? Math.round(Number(it.every)) : null;
  let target = every;
  if (!target) { let t = 0; for (let i = 1; i < log.length; i++) t += between(log[i - 1], log[i]); target = Math.round(t / (log.length - 1)); }
  return Math.max(0, between(last, today) - target);
}

// Zusammenfassung für Widgets: Punkte des Tages mit Tageszeit, fällige Intervalle, Serie.
export function widgetState(s: State, today: string, minutes: number) {
  const all = items(s, today);
  const list = all.map((i) => ({ key: i.dk, name: i.name, emoji: i.emoji || "•", slot: i.slot, done: doneOn(s, today, i.dk) }));
  const ints = s.intervals
    .filter((it) => intervalDue(it, today) || (it.log || []).includes(today))
    .map((it) => ({ id: it.id, name: it.name, emoji: it.emoji || "🔁", done: (it.log || []).includes(today), overdue: intervalOverdue(it, today) ?? 0 }))
    .sort((a, b) => Number(a.done) - Number(b.done) || b.overdue - a.overdue);
  const done = list.filter((i) => i.done).length;
  return {
    day: today, slot: currentSlot(minutes), done, total: list.length,
    open: list.length - done + ints.filter((i) => !i.done).length,
    streak: perfectStreak(s, today), items: list, intervals: ints,
  };
}
