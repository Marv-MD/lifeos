#!/bin/bash
# Kopiert die Widget-Quellen in das Widget-Target, das Xcode beim Anlegen erzeugt hat,
# und entfernt die Vorlagen-Dateien, die wir nicht brauchen. Einmalig nach Schritt 3 der Anleitung.
set -euo pipefail
cd "$(dirname "$0")/App"
if [ ! -d LifeOSWidget ]; then
  echo "Ordner ios/App/LifeOSWidget fehlt. Erst in Xcode das Widget-Target „LifeOSWidget“ anlegen (siehe ios/README.md)."
  exit 1
fi
cp WidgetSources/LifeOSWidget.swift WidgetSources/LifeOSWidgetBundle.swift WidgetSources/PrivacyInfo.xcprivacy LifeOSWidget/
for f in AppIntent.swift LifeOSWidgetControl.swift LifeOSWidgetLiveActivity.swift; do
  if [ -f "LifeOSWidget/$f" ]; then
    rm "LifeOSWidget/$f"
    echo "Vorlage entfernt: $f (in Xcode ggf. rote Referenz löschen)"
  fi
done
echo "Widget-Quellen kopiert. In Xcode: Product → Build (⌘B)."
