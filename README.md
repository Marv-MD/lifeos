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

## Prüfung

`node --test tests/daily-logic.test.cjs`

Die Tests prüfen Wochentage, Wochenziele, archivierte/verwaiste Verknüpfungen, doppelte Anzeige, Rückgängigmachen und leere Listen. Manuell geprüft: Routine bis zum Abschluss, Speicherung nach Neuladen, Journal, alle neun Bereiche, Desktop/Hell/Dunkel und mobile Ansicht bei 390 px.

## Veröffentlichen

Diese Version wird direkt in `lifeos-pwa` gepflegt. Den kompletten Inhalt inklusive `experience.css` veröffentlichen; die älteren `index.html`/`index-v2.html` im übergeordneten Ordner sind historische Stände und würden die Überarbeitung überschreiben. Bei Änderungen an gecachten Dateien die Cache-Version in `sw.js` erhöhen. Chart.js bleibt die bereits vorhandene externe Abhängigkeit für Diagramme.

## Intervalle

„Eintragen“ öffnet eine gemeinsame Auswahl für Heute, Gestern oder ein vergangenes Datum. Im Verlauf lässt sich jeder Eintrag über „Ändern“ korrigieren. Doppelte und ungültige Datumsangaben werden abgefangen. Neue Aktivitäten bieten eine Symbolauswahl und ein separates Feld für eigene Emojis.

Zusätzlich geprüft: Eintragen für gestern, Korrektur auf heute ohne zusätzlichen Verlaufseintrag, Speicherung nach Neuladen, neue Aktivität mit ausgewähltem Emoji und Austausch durch ein eigenes Emoji. Die Tests decken außerdem Datumsvalidierung, Duplikate, Korrekturen und mehrteilige Emojis ab.
