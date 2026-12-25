/* ============================================================
   DATA.JS
   Lädt die Dateien, die data/sync.js aus der Tabelle und den
   Bildordnern erzeugt.
============================================================ */

async function fetchJson(file) {
    const response = await fetch(file);

    if (!response.ok) {
        throw new Error(`Could not load ${file}`);
    }

    return response.json();
}

export function fetchProjects() {
    return fetchJson("data/projects.json");
}

export async function loadSliderImages() {
    const images = await fetchJson("data/slider.json");

    if (window.Preloader) {
        await window.Preloader.run(images);
    }

    return images;
}
