# LifeOS

Persönliche, lokal speichernde PWA für Routinen, Gewohnheiten, Journal, Körper, Intervalle und Finanzen.

## Lokal ansehen

In diesem Ordner `python3 -m http.server 9183 --bind 127.0.0.1` starten und http://127.0.0.1:9183 öffnen. Der Vorschaubrowser hat einen eigenen Datenbestand; bestehende Daten der veröffentlichten App werden nicht automatisch übernommen.

## Tageserlebnis

- Tagesfortschritt aus tatsächlich vorgesehenen Routine-Schritten und Gewohnheiten.
- Geführte Morgenroutine mit einem Schritt pro Ansicht; jederzeit verlassen und fortsetzen.
- Stimmung und Tagesfokus direkt auf der Startseite; Reflexion im eigenen Journal.
- Wochentage zum Zurückblicken; Aktivität bedeutet mindestens einen erledigten Schritt, Stimmung, Fokus oder Journaleintrag.
- Gemeinsame Gestaltung für alle Bereiche, Hell-/Dunkelmodus, mobile Navigation mit fünf Einträgen, Tastaturbedienung der Tages-Checkboxen und reduzierte Animation bei entsprechender Systemeinstellung.

Speicherschlüssel und JSON-Datenformat bleiben unverändert (`lifeOS_v1`). Alle Einträge bleiben lokal. Vor einem Update empfiehlt sich ein Export über die bestehende Backup-Funktion. Keine privaten Backups in dieses Repository übernehmen.

## Tagesfokus (Dezember 2026)

- Heute-Screen als Score: offene Punkte als Überschrift, Fortschrittsring, perfekte Tage in Folge, Rekord und Wochenleiste mit Tagesfüllstand.
- Habits haben eine Tageszeit (`slot`: `morning` | `day` | `evening`, Standard `day`). Routine-Schritte gehören immer zum Morgen. Der aktuelle Abschnitt ist mit „jetzt“ markiert.
- Intervalle haben optional ein Ziel-Intervall (`every` in Tagen). Ohne Ziel gilt weiterhin der Durchschnitt aus dem Verlauf. Fällige Intervalle erscheinen automatisch auf „Heute“ und lassen sich mit einem Tap eintragen; ein Toast bietet „Rückgängig“.
- Zähler am App-Icon (Badging API): offene Habits plus fällige Intervalle. Auf iOS nur in der installierten Home-Bildschirm-App mit Mitteilungs-Erlaubnis (Einstellungen → Zähler am App-Icon).
- Navigation: Heute, Habits, Intervalle, Journal als Kern; Körper, Review, Finanzen, Statistik und Einstellungen unter „Weitere“/„Mehr“.

Beide neuen Felder sind optional; ältere Backups bleiben ohne Migration lesbar.

## Sync & Erinnerungen (Dezember 2026)

Optional, unter Einstellungen → „Sync & Erinnerungen“ mit dem daheim-Login (Supabase-Projekt „daheim“, eigenes Schema `lifeos`).

- **Synchronisiert wird alles:** Habits, Routine, Intervalle, Erinnerungszeiten, je Tag Häkchen, Stimmung, Fokus und Journal, Weekly Reviews, Finanzmonate und Körpereinträge. Fotos landen komprimiert im privaten Bucket `lifeos-photos` (nur der eigene Ordner `<user_id>/` ist lesbar) und werden auf anderen Geräten bei Bedarf geladen. Gelöschte Monate/Einträge werden als Löschmarker weitergegeben.
- **Abgleich:** Jedes Datenstück einzeln, die neuere Änderung gewinnt. Beim ersten Anmelden eines Geräts gewinnt der Cloud-Stand; was nur lokal existiert, wird hochgeladen. Lokale Daten sind in `lifeOS_v1`, Sitzung in `lifeOS_auth`, Sync-Stand in `lifeOS_sync`.
- **Erinnerungen:** Web Push (iOS 16.4+, nur als Home-Bildschirm-App). Morgens Tagesplan mit fälligen Intervallen, abends offene Punkte und Streak. Zeiten einstellbar (Standard 06:45 / 20:30, Europe/Berlin). Der Zähler am App-Icon wird mit jeder Benachrichtigung aktualisiert.
- **Backend:** `supabase/migrations` (Tabellen, RLS, RPC `lifeos_pull`/`lifeos_push`/`lifeos_subscribe`/`lifeos_unsubscribe`, Cron) und `supabase/functions/lifeos-push` (Edge Function, `verify_jwt` aus, eigene Prüfung per Cron-Secret bzw. Nutzer-Token). VAPID-Schlüssel und Cron-Secret liegen im Supabase Vault.
- Der Publishable Key in `index.html` ist öffentlich gedacht; Zugriff nur angemeldet und per RLS auf die eigenen Zeilen.

## Weekly Review & Finanzen (Dezember 2026)

- **Review abschließen:** Sobald One Thing und „Was lief gut?“ ausgefüllt sind, lässt sich die Woche abschließen. Es folgt eine Feier mit Konfetti (ohne Animation bei „Bewegung reduzieren“), Habit-Quote, perfekten Tagen, Review-Serie, Meilensteinen (1/4/8/12/26/52 Wochen) und dem One Thing für die nächste Woche. Am Wochenende sowie Mo/Di (für die Vorwoche) erinnert „Heute“ an ein offenes Review.
- **Finanzen:** Zeitraum (1 Jahr, 3 Jahre, Max) steuert Diagramme und Kennzahl. Die Differenz bezieht sich auf den letzten erfassten Wert zum Startmonat. Die x-Achse ist eine echte Zeitachse: Lücken bleiben sichtbar, der letzte Monat ist immer beschriftet.

## iOS-App & Widget (Dezember 2026)

Native Hülle mit Capacitor und interaktivem Widget (abhaken direkt auf dem Homescreen, iOS 17+). Einrichtung und Aufbau: [`ios/README.md`](ios/README.md).
Das Widget nutzt einen eigenen, widerrufbaren Schlüssel (`lifeos.widget_tokens`, nur Hash gespeichert) und die Aktionen `widget`/`widget-toggle` der Edge Function `lifeos-push`; die Tageslogik dafür liegt in `supabase/functions/lifeos-push/logic.ts`. Chart.js liegt jetzt lokal unter `vendor/`.

## Prüfung

`node --test tests/daily-logic.test.cjs`

Die Tests prüfen Sync-Abgleich (Konflikte, erster Abgleich, Journal, Reviews, Finanzen, Körper mit Löschmarkern und Foto-Upload), Review-Serie und -Hinweis, Finanz-Zeitraum mit Lücken, Wochentage, Wochenziele, archivierte/verwaiste Verknüpfungen, doppelte Anzeige, Rückgängigmachen und leere Listen. Manuell geprüft: Routine bis zum Abschluss, Speicherung nach Neuladen, Journal, alle neun Bereiche, Desktop/Hell/Dunkel und mobile Ansicht bei 390 px.

## Veröffentlichen

Diese Version wird direkt in `lifeos-pwa` gepflegt. Den kompletten Inhalt inklusive `experience.css` veröffentlichen; die älteren `index.html`/`index-v2.html` im übergeordneten Ordner sind historische Stände und würden die Überarbeitung überschreiben. Bei Änderungen an gecachten Dateien die Cache-Version in `sw.js` erhöhen. Chart.js bleibt die bereits vorhandene externe Abhängigkeit für Diagramme.

## Intervalle

„Eintragen“ öffnet eine gemeinsame Auswahl für Heute, Gestern oder ein vergangenes Datum. Im Verlauf lässt sich jeder Eintrag über „Ändern“ korrigieren. Doppelte und ungültige Datumsangaben werden abgefangen. Neue Aktivitäten bieten eine Symbolauswahl und ein separates Feld für eigene Emojis.

Zusätzlich geprüft: Eintragen für gestern, Korrektur auf heute ohne zusätzlichen Verlaufseintrag, Speicherung nach Neuladen, neue Aktivität mit ausgewähltem Emoji und Austausch durch ein eigenes Emoji. Die Tests decken außerdem Datumsvalidierung, Duplikate, Korrekturen und mehrteilige Emojis ab.
