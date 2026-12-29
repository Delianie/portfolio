/* ============================================================
   PROJECT.JS
   Eine Seite für alle Projekte: project.html?slug=… lädt das
   Projekt aus data/projects.json (erzeugt aus der Excel-Tabelle).
   Ohne passendes Projekt bleibt der Platzhalter aus project.html.
============================================================ */

import { fetchProjects } from "./data.js";
import { getCurrentLang } from "./language.js";
import { initMenu } from "./menu.js";

/* ============================================================
   RENDER
============================================================ */

function renderProject(project) {

    const lang = getCurrentLang();
    const title = project.title[lang] || project.title.de || project.slug;
    const text = project.text[lang] || project.text.de;

    document.title = `${title} – Delia Niederberger`;
    document.querySelector(".project__title").textContent = `${title}//`;

    const paragraphs = text
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => createElement("p", "", line));

    if (paragraphs.length > 0) {
        document.querySelector('meta[name="description"]').content = paragraphs[0].textContent;
    }

    const textBox = document.querySelector(".project__text");
    textBox.replaceChildren(...paragraphs);
    textBox.hidden = paragraphs.length === 0;

    const gallery = document.querySelector(".project__gallery");
    gallery.classList.add("project__gallery--stack");
    gallery.replaceChildren(...project.gallery.map((item, index) => createMedia(item, title, index)));

    document.querySelectorAll("[data-project-row]").forEach(row => row.remove());
    document.querySelector(".project-tree").prepend(...createInfoRows(project));

}

function createElement(tag, className, text = "") {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
}

/* ============================================================
   GALLERY
============================================================ */

function createMedia(item, title, index) {

    const src = encodeURI(item.src);

    if (item.type === "video") return createVideo(src, title);

    const image = document.createElement("img");
    image.width = item.width;
    image.height = item.height;
    image.alt = `${title}, Bild ${index + 1}`;
    image.decoding = "async";
    image.loading = index === 0 ? "eager" : "lazy";
    image.src = src;

    return image;

}

// Videos laufen stumm in Endlosschleife, solange sie sichtbar sind.
// Bei «Bewegung reduzieren» startet man sie selbst.
function createVideo(src, title) {

    const video = document.createElement("video");
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.setAttribute("aria-label", `${title}, Video`);
    video.src = src;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        video.controls = true;
    } else {
        videoObserver.observe(video);
    }

    return video;

}

const videoObserver = new IntersectionObserver(entries => {
    entries.forEach(({ target, isIntersecting }) => {
        if (isIntersecting) {
            // Stromsparmodus kann Autoplay blockieren: dann Bedienelemente zeigen
            target.play().catch(error => {
                if (error.name === "NotAllowedError") target.controls = true;
            });
        } else {
            target.pause();
        }
    });
}, { threshold: 0.25 });

/* ============================================================
   TREE
============================================================ */

function createInfoRows(project) {

    const fields = project.projectType.split("/").map(field => field.trim()).filter(Boolean);

    const groups = [
        [
            project.year && createRow("├─ ", `Year // ${project.year}`),
            project.client && createRow("├─ ", `Client // ${project.client}`)
        ],
        createBranch("Fields", fields),
        createBranch("Credits", project.credits),
        [project.copyright && createRow("├─ ", `Copyright // ${project.copyright}`)]
    ];

    const filled = groups
        .map(group => group.filter(Boolean))
        .filter(group => group.length > 0);

    return [
        createRow("┌─ ", `${project.slug}//`),
        createRow("│", ""),
        ...filled.flatMap(group => [...group, createRow("│", "")])
    ];

}

function createBranch(label, leaves) {
    if (leaves.length === 0) return [];
    return [
        createRow("├─ ", label),
        ...leaves.map((leaf, i) => createRow(i === leaves.length - 1 ? "│  └─ " : "│  ├─ ", leaf))
    ];
}

function createRow(prefix, text) {

    const row = createElement("div", "tree-row");
    row.dataset.projectRow = "";

    const prefixEl = createElement("span", "tree-prefix", prefix);
    prefixEl.setAttribute("aria-hidden", "true");

    row.append(prefixEl, createElement("span", "tree-label", text));

    return row;

}

/* ============================================================
   INIT
============================================================ */

function showPlaceholder() {
    const robots = createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, follow";
    document.head.appendChild(robots);
}

async function initProject() {

    const slug = new URLSearchParams(window.location.search).get("slug");

    try {

        const projects = slug ? await fetchProjects() : [];
        const project = projects.find(p => p.slug === slug && p.online);

        if (project) {
            renderProject(project);
            document.addEventListener("languageChanged", () => renderProject(project));
        } else {
            showPlaceholder();
        }

    } finally {
        document.documentElement.classList.remove("project-loading");
    }

}

initMenu();
initProject();
