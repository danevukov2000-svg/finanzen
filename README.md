# Finanzen – Offline-Haushaltsbuch fürs iPhone

Eine kleine Web-App (PWA) für deine Finanzen.
Die Startseite **Vermögen** zeigt, was du besitzt (Bargeld, Konto, Gutscheine …) und was du schuldest –
mit Gesamtvermögen, zwei Vergleichsbalken und der Verteilung als Kreisdiagramm.
Unter **Budget** planst du jeden Monat: Kategorien mit Monatsbudget, Ausgaben eintragen, Balken zeigen,
wie viel noch übrig ist. Neue Monate übernehmen automatisch die Kategorien und Budgets des Vormonats.
Unter **Einträge** erfasst du Einnahmen und Ausgaben und siehst die Summen des Monats.
Sie funktioniert komplett offline. **Alle Daten bleiben auf deinem Gerät** (im `localStorage` des Browsers).

## Dateien

| Datei | Was sie macht |
|---|---|
| `index.html` | Das Gerüst der App: Kopfzeile, die vier Ansichten, Navigationsleiste und das Formular. |
| `styles.css` | Das Aussehen: Farben (hell/dunkel), Abstände, große Buttons, Abstand zur Notch (Safe Area). |
| `app.js` | Die Logik: Einträge speichern/laden, Summen berechnen, Diagramme zeichnen, Export/Import. |
| `sw.js` | Der Service Worker: speichert alle Dateien auf dem Gerät, damit die App ohne Internet startet. |
| `manifest.json` | Steckbrief der App: Name, Icon, Farben, „wie eine echte App öffnen“. |
| `icons/` | Die App-Icons (PNG für das iPhone, SVG für Browser). |

## Layout dichter oder luftiger machen

Ganz oben in `styles.css` stehen zwei Regler:

```css
--density: 1;      /* Abstände und Zeilenhöhen: 0.85 = dichter, 1.15 = luftiger */
--font-scale: 1;   /* Schriftgrößen: 0.95 = kleiner, 1.1 = größer */
```

Tippflächen bleiben dabei immer mindestens 44 px hoch.

## Lokal ausprobieren

Ein Service Worker funktioniert nur über `http://localhost` oder `https://`, nicht per Doppelklick auf die Datei.

```powershell
python -m http.server 8765
```

Dann im Browser `http://localhost:8765` öffnen.

## Veröffentlichen mit GitHub Pages

1. Auf github.com ein neues Repository anlegen, z. B. `finanzen`.
2. Die Dateien hochladen (committen und pushen):
   ```powershell
   git add index.html styles.css app.js sw.js manifest.json icons README.md
   git commit -m "Finanz-App"
   git remote add origin https://github.com/DEIN-NAME/finanzen.git
   git push -u origin main
   ```
3. Im Repository: **Settings → Pages → Source: „Deploy from a branch“ → Branch `main`, Ordner `/ (root)` → Save**.
4. Nach ca. 1 Minute ist die App erreichbar unter `https://DEIN-NAME.github.io/finanzen/`.

## Auf dem iPhone installieren

1. Die Adresse in **Safari** öffnen (nicht Chrome).
2. Unten auf **Teilen** tippen (Quadrat mit Pfeil nach oben).
3. **„Zum Home-Bildschirm“** wählen → **Hinzufügen**.
4. Die App einmal über das neue Icon öffnen – ab dann läuft sie auch im Flugmodus.

## Wichtig zu deinen Daten

- Die installierte App hat **eigenen Speicher**, getrennt von Safari. Einträge, die du in Safari machst, siehst du nicht in der installierten App – und umgekehrt.
- Wenn du die App vom Home-Bildschirm löschst, sind die Daten weg. Mach daher regelmäßig ein **Backup** (Tab „Backup“ → „Backup exportieren“ → „In Dateien sichern“).

## Updates

Wenn du Dateien änderst und neu pushst, lädt die App die neue Version beim Öffnen im Hintergrund und zeigt sie beim **nächsten** Start.
Bei größeren Änderungen in `sw.js` die Zeile `const CACHE_NAME = 'finanzen-v1';` hochzählen (`v2`, `v3`, …).
