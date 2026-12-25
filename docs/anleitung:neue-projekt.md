# Neue Projekte hinzufügen

Den Code musst du dafür nie anfassen.

## Einmalig einrichten

Im Terminal im Portfolio-Ordner (braucht Node.js):

```bash
npm install
```

## 1. Bilder ablegen

Einen Ordner mit dem Slug des Projekts anlegen und Bilder und Videos hineinlegen.
Die Dateinamen bestimmen die Reihenfolge.

```
media/rolling-bagels/
├── 01.jpg
├── 02.webp
└── 03.mp4
```

- Slug: nur Kleinbuchstaben, Zahlen und Bindestriche
- Bilder: jpg, png, webp, avif. Sie werden automatisch fürs Web verkleinert (Ordner `web/`), das Original bleibt.
- Videos: mp4. Sie werden nicht verkleinert, also am besten unter 10 MB exportieren.

## 2. Zeile in der Tabelle ergänzen

`data/projects.xlsx` öffnen, eine Zeile ausfüllen, speichern.

| Spalte | Inhalt |
|---|---|
| Slug | gleich wie der Ordner in `media/` |
| Title, Text (DE / EN) | fehlt Englisch, wird Deutsch gezeigt |
| Year, Client, Copyright | leere Felder werden weggelassen |
| Project Type | mit `/` getrennt, z. B. `Branding / Animation` |
| Credits | eine Person pro Zeile |
| Online | `nein` = noch nicht anklickbar, sonst `ja` |

## 3. Slider-Bild ablegen

Ein Bild in `media/slider/` legen. Der Name verbindet es mit dem Projekt:

```
10_B_rolling-bagels.jpg
│  │ └─ Slug
│  └─ Format: A (am breitesten), B, C oder D (am schmalsten)
└─ Reihenfolge
```

Mehrere Bilder pro Projekt: `11_C_rolling-bagels_2.jpg`

## 4. Aktualisieren und veröffentlichen

```bash
node data/sync.js
git add .
git commit -m "Neues Projekt"
git push
```

`sync.js` sagt dir, wenn etwas fehlt oder falsch geschrieben ist.

## Projekt ändern oder entfernen

Tabelle oder Bilder ändern und Schritt 4 wiederholen. Zum Entfernen die Zeile
und das Bild in `media/slider/` löschen.

`projects.json`, `slider.json`, `media-cache.json` und die `web/`-Ordner nie von Hand
bearbeiten, sie werden immer neu erzeugt.
