# LifeOS für iOS

Native Hülle (Capacitor 9) um die bestehende Web-App plus ein interaktives Widget (iOS 17+).
Die Web-App bleibt die eine Quelle: `index.html`, `experience.css` usw. im Hauptordner.

## Aufbau

| Teil | Ort | Aufgabe |
| --- | --- | --- |
| App | `ios/App/App` | Capacitor-App, lädt die Web-App aus `www/` (lokal gebündelt, kein Service Worker) |
| Widget-Brücke | `App/LifeOSWidgetPlugin.swift`, `App/LifeOSBridgeViewController.swift` | JS-Plugin `LifeOSWidget` mit `configure`, `clear`, `reload` |
| Widget | `ios/App/WidgetSources/` → Target `LifeOSWidgetExtension` | Klein, mittel, groß, Sperrbildschirm; Abhaken per App Intent |
| Server | Edge Function `lifeos-push`, Aktionen `widget` / `widget-toggle` | Tagesstand berechnen, Häkchen atomar setzen |

**Ablauf:** Nach dem Anmelden in der App erzeugt die Web-App über `lifeos_widget_token` einen eigenen, widerrufbaren
Widget-Schlüssel und gibt ihn per Plugin in die App Group `group.de.marvmd.lifeos`. Das Widget fragt damit die
Edge Function ab. Abhaken im Widget schreibt direkt in Supabase; die App holt sich die Änderung beim nächsten Öffnen.
In der Datenbank liegt nur der SHA-256-Hash des Schlüssels. Abmelden in der App widerruft ihn.

## Einrichtung (einmalig, auf dem Mac)

Voraussetzungen: Xcode 16+, Node 24+, Apple-Entwicklerkonto in Xcode angemeldet.

1. **Abhängigkeiten und Web-Dateien**
   ```bash
   npm install
   npm run ios        # kopiert die Web-App nach www/ und synchronisiert ins Xcode-Projekt
   npm run ios:open   # öffnet ios/App/App.xcodeproj
   ```
2. **Signing:** Team, App Group `group.de.marvmd.lifeos` und das Widget-Target `LifeOSWidgetExtension`
   (iOS 17, Quellen direkt aus `WidgetSources/`) sind im Projekt bereits eingetragen. Beim ersten Build aufs Gerät
   legt Xcode die Profile automatisch an. Wer Bundle-ID oder Team ändert, passt auch die App Group in den beiden
   `.entitlements`-Dateien und in beiden Swift-Dateien an.
3. Scheme `App` wählen, iPhone anschließen, **Run (⌘R)**.
4. In der App unter Einstellungen mit dem daheim-Login anmelden. Danach steht dort „Widget · Verbunden“.
   Homescreen lange drücken → „+“ → LifeOS → Größe wählen.

App und Widget bauen fehlerfrei (Xcode 27.2, Simulator).

## Nach Änderungen an der Web-App

```bash
git pull
npm run ios        # www/ neu bauen und in das Xcode-Projekt kopieren
```
Dann in Xcode neu starten. Für TestFlight: Product → Archive → Distribute App → TestFlight (intern, ohne Review).

## Bekannte Grenzen (Version 1)

- **Erinnerungen** kommen weiter über die installierte Web-App (Web Push). Eigene iOS-Mitteilungen mit „Erledigt“-Knopf
  folgen in Version 2 (braucht einen APNs-Schlüssel aus dem Entwicklerkonto).
- Das Widget aktualisiert sich etwa alle 30 Minuten, nach jedem Abhaken und wenn die App synchronisiert.
- Abhaken im Widget gilt für heute (Zeitzone aus den Erinnerungs-Einstellungen, Standard Europe/Berlin).
