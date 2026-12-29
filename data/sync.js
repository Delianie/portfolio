/* ============================================================
   SYNC.JS
   Aufruf: node data/sync.js

   Liest data/projects.xlsx und die Bilder in media/ und schreibt
   daraus alles, was die Website braucht:
     - media/<slug>/web/   verkleinerte Bilder fürs Web
     - data/projects.json  alle Projekte
     - data/slider.json    alle Bilder im Slider

   Diese Dateien nie von Hand bearbeiten.
============================================================ */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

let XLSX, sharp;

try {
    XLSX = require("xlsx");
    sharp = require("sharp");
} catch (error) {
    console.error("❌ Es fehlen Pakete. Einmal «npm install» ausführen und dann nochmals «node data/sync.js».");
    console.error(`   (${error.message.split("\n")[0]})`);
    process.exit(1);
}

const mediaRoot = path.join(__dirname, "..", "media");
const sliderFolder = path.join(mediaRoot, "slider");
const excelPath = path.join(__dirname, "projects.xlsx");
const projectsPath = path.join(__dirname, "projects.json");
const sliderPath = path.join(__dirname, "slider.json");
const cachePath = path.join(__dirname, "media-cache.json");

const IMAGE_EXTENSIONS = [".webp", ".jpg", ".jpeg", ".png", ".avif"];
const VIDEO_EXTENSIONS = [".mp4", ".mov"];

const WEB_MAX_SIZE = 1600;
const WEB_QUALITY = 80;

// GitHub lehnt Dateien ab 100 MB ab.
const MAX_FILE_MB = 95;

// Slider-Formate: Spaltenbreite / Höhe, wie in home.css
const SLIDER_FORMATS = { A: 9 / 6.5, B: 8 / 6.5, C: 5 / 6.5, D: 4 / 6.5 };

// Ordner in media/, die keine Projekte sind
const RESERVED_SLUGS = ["slider", "about", "platzhalter"];

const errors = [];
const warnings = [];

/* ============================================================
   HILFSFUNKTIONEN
============================================================ */

function cell(row, column) {
    return String(row[column] ?? "").trim();
}

function extension(file) {
    return path.extname(file).toLowerCase();
}

function baseName(file) {
    return path.parse(file).name;
}

function listFiles(folder) {
    return fs.readdirSync(folder, { withFileTypes: true })
        .filter(entry => entry.isFile() && !entry.name.startsWith("."))
        .map(entry => entry.name)
        .sort((a, b) => a.localeCompare(b, "de", { numeric: true }));
}

function readJson(file, fallback) {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
}

function writeJson(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

/* ============================================================
   TABELLE
============================================================ */

function readRows() {

    const workbook = XLSX.readFile(excelPath);
    const worksheet = workbook.Sheets[workbook.SheetNames[0]];

    return XLSX.utils.sheet_to_json(worksheet)
        .filter(row => Object.values(row).some(value => String(value).trim() !== ""));

}

function checkRows(rows) {

    const folders = fs.readdirSync(mediaRoot);
    const seen = new Set();

    rows.forEach(row => {

        const slug = cell(row, "Slug");

        if (!slug) {
            errors.push(`Eine Zeile hat keinen Slug (Titel: «${cell(row, "Title (DE)")}»).`);
            return;
        }

        if (!/^[a-z0-9-]+$/.test(slug)) {
            errors.push(`Slug «${slug}»: nur Kleinbuchstaben, Zahlen und Bindestriche verwenden.`);
            return;
        }

        if (RESERVED_SLUGS.includes(slug)) {
            errors.push(`Slug «${slug}» ist reserviert, bitte einen anderen wählen.`);
        }

        if (seen.has(slug)) errors.push(`Slug «${slug}» kommt in der Tabelle zweimal vor.`);
        seen.add(slug);

        // Exakter Vergleich: Der Mac ignoriert Gross-/Kleinschreibung, GitHub nicht.
        if (isOnline(row) && !folders.includes(slug)) {
            errors.push(`Projekt «${slug}»: Der Ordner media/${slug}/ fehlt oder ist anders geschrieben.`);
        }

        if (!cell(row, "Title (DE)")) warnings.push(`Projekt «${slug}»: Titel (DE) fehlt.`);

    });

}

function isOnline(row) {
    return cell(row, "Online").toLowerCase() !== "nein";
}

/* ============================================================
   BILDER
============================================================ */

async function buildGallery(slug, oldCache, newCache) {

    const folder = path.join(mediaRoot, slug);
    if (!fs.existsSync(folder)) return [];

    const webFolder = path.join(folder, "web");
    const usedNames = new Set();
    const gallery = [];

    for (const file of listFiles(folder)) {

        const ext = extension(file);
        const source = path.join(folder, file);
        const label = `media/${slug}/${file}`;

        if (baseName(file).toLowerCase() === "slider") continue;

        if (fs.statSync(source).size > MAX_FILE_MB * 1024 * 1024) {
            errors.push(`${label} ist grösser als ${MAX_FILE_MB} MB, das nimmt GitHub nicht an. Bitte kleiner exportieren.`);
            continue;
        }

        if (VIDEO_EXTENSIONS.includes(ext)) {
            gallery.push({ type: "video", src: label.normalize("NFC") });
            continue;
        }

        if (!IMAGE_EXTENSIONS.includes(ext)) {
            warnings.push(`${label} wird übersprungen, Browser können dieses Format nicht zeigen (erlaubt: ${[...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS].join(" ")}).`);
            continue;
        }

        let name = baseName(file).normalize("NFC").replace(/[^A-Za-z0-9_-]+/g, "-");
        if (usedNames.has(name)) name += `-${ext.slice(1)}`;
        usedNames.add(name);

        const target = path.join(webFolder, `${name}.webp`);
        const src = `media/${slug}/web/${name}.webp`;
        const hash = crypto.createHash("sha1").update(fs.readFileSync(source)).digest("hex");

        let entry = oldCache[src];

        // Nur neue oder ausgetauschte Bilder umrechnen
        if (entry?.hash !== hash || !fs.existsSync(target)) {
            try {
                fs.mkdirSync(webFolder, { recursive: true });
                const info = await sharp(source)
                    .rotate()
                    .resize({ width: WEB_MAX_SIZE, height: WEB_MAX_SIZE, fit: "inside", withoutEnlargement: true })
                    .webp({ quality: WEB_QUALITY })
                    .toFile(target);
                entry = { hash, width: info.width, height: info.height };
                console.log(`🖼  ${src} (${Math.round(info.size / 1024)} KB)`);
            } catch (error) {
                errors.push(`${label} konnte nicht gelesen werden (${error.message}).`);
                continue;
            }
        }

        newCache[src] = entry;
        gallery.push({ type: "image", src, width: entry.width, height: entry.height });

    }

    return gallery;

}

// Web-Bilder löschen, deren Original es nicht mehr gibt
function removeOldWebImages(oldCache, newCache) {
    Object.keys(oldCache)
        .filter(src => !newCache[src])
        .forEach(src => fs.rmSync(path.join(__dirname, "..", src), { force: true }));
}

/* ============================================================
   SLIDER
   Dateiname: Reihenfolge_Format_slug.jpg, z. B. 02_B_london.jpg
   Mehrere Bilder pro Projekt: 07_A_london_2.jpg
   Ohne Buchstaben wird das Format aus dem Bild berechnet.
============================================================ */

async function buildSlider(projects) {

    const slides = [];

    for (const file of listFiles(sliderFolder)) {

        if (!IMAGE_EXTENSIONS.includes(extension(file))) {
            warnings.push(`media/slider/${file} wird übersprungen, der Slider zeigt nur Bilder.`);
            continue;
        }

        const match = baseName(file).normalize("NFC").match(/^\d+_(?:([A-D])_)?([^_]+)/);

        if (!match) {
            warnings.push(`media/slider/${file} wird übersprungen, der Name muss wie «02_B_london.jpg» aufgebaut sein.`);
            continue;
        }

        const [, letter, name] = match;
        const project = projects.find(p => p.slug === name);

        if (!project) {
            warnings.push(`media/slider/${file}: Kein Projekt «${name}» in der Tabelle, der Klick führt auf die Platzhalterseite.`);
        }

        slides.push({
            src: `media/slider/${file.normalize("NFC")}`,
            format: letter || await closestFormat(path.join(sliderFolder, file)),
            projectSlug: project?.online ? project.slug : null,
            alt: project?.title.de || name.replaceAll("-", " ")
        });

    }

    projects
        .filter(p => p.online && !slides.some(slide => slide.projectSlug === p.slug))
        .forEach(p => warnings.push(`Projekt «${p.slug}» hat kein Bild in media/slider/ und ist nur über das Menü erreichbar.`));

    return slides;

}

async function closestFormat(file) {
    const { width, height } = (await sharp(file).rotate().toBuffer({ resolveWithObject: true })).info;
    const distance = ratio => Math.abs(Math.log(width / height / ratio));
    return Object.keys(SLIDER_FORMATS)
        .sort((a, b) => distance(SLIDER_FORMATS[a]) - distance(SLIDER_FORMATS[b]))[0];
}

/* ============================================================
   START
============================================================ */

function stopOnErrors() {
    if (errors.length === 0) return;
    console.error("\n❌ Bitte zuerst beheben, die Website-Daten wurden nicht geändert:");
    errors.forEach(message => console.error(`   • ${message}`));
    process.exit(1);
}

async function main() {

    const rows = readRows();
    checkRows(rows);
    stopOnErrors();

    const oldCache = readJson(cachePath, {});
    const newCache = {};
    const projects = [];

    for (const row of rows) {

        const slug = cell(row, "Slug");
        const gallery = await buildGallery(slug, oldCache, newCache);
        const online = isOnline(row);

        if (online && gallery.length === 0) {
            warnings.push(`Projekt «${slug}» ist online, hat aber keine Bilder in media/${slug}/.`);
        }

        projects.push({
            slug,
            online,
            title: { de: cell(row, "Title (DE)"), en: cell(row, "Title (EN)") },
            year: Number(row["Year"]) || null,
            client: cell(row, "Client"),
            projectType: cell(row, "Project Type"),
            text: { de: cell(row, "Text (DE)"), en: cell(row, "Text (EN)") },
            credits: cell(row, "Credits")
                .split(/\r?\n/)
                .map(line => line.replace(/^\s*\/\s*/, "").trim())
                .filter(Boolean),
            copyright: cell(row, "Copyright"),
            gallery
        });

    }

    const slider = await buildSlider(projects);
    stopOnErrors();

    writeJson(projectsPath, projects);
    writeJson(sliderPath, slider);
    writeJson(cachePath, newCache);
    removeOldWebImages(oldCache, newCache);

    console.log("");
    projects.forEach(p => console.log(`${p.online ? "🟢" : "⚪️"} ${p.slug}: ${p.gallery.length} Medien${p.online ? "" : " (offline)"}`));

    if (warnings.length > 0) {
        console.log("\n⚠️  Hinweise:");
        warnings.forEach(message => console.log(`   • ${message}`));
    }

    console.log(`\n✅ ${projects.length} Projekte und ${slider.length} Slider-Bilder sind bereit. Jetzt committen und pushen.`);

}

main().catch(error => {
    console.error("❌ Unerwarteter Fehler:", error);
    process.exit(1);
});
