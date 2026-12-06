// Kopiert die Web-App nach www/ (Quelle für Capacitor). Der Service Worker bleibt draußen:
// In der iOS-App liefert Capacitor die Dateien lokal aus, Offline-Cache und Web Push braucht es dort nicht.
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
const out = "www";
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const f of ["index.html", "experience.css", "manifest.json", "icon-180.png", "icon-192.png", "icon-512.png", "vendor"]) {
  if (existsSync(f)) cpSync(f, `${out}/${f}`, { recursive: true });
}
console.log("www/ aktualisiert");
