import { loadProjects, SLIDER_IMAGES } from "./data.js";
import { SLIDER_LINKS_ENABLED } from "./config.js";

// Slug für Bilder ohne eigenen projectSlug in data.js.
// Später pro Bild in SLIDER_IMAGES einen echten Slug eintragen.
const DEFAULT_SLUG = "platzhalter";

// Ab so vielen Pixeln Bewegung gilt eine Geste als Ziehen, nicht als Klick.
const CLICK_MAX_MOVE = 6;

/* ============================================================
   EINSTELLUNGEN
============================================================ */

// Wie stark das Bild IM Rahmen ganz am Rand gezoomt ist (0.04 = 4 %).
// In der Mitte ist es immer ganz und in Originalgrösse zu sehen.
// Rahmen und Linien bleiben gerade.
const ZOOM_DESKTOP = 0.04;
const ZOOM_PHONE = 0.02;

// Bremsen: Anteil der Geschwindigkeit, der pro Bild (1/60 s) übrig bleibt.
// Näher bei 1 = gleitet länger nach.
const FRICTION = 0.992;

// Leichtigkeit: Weg pro Scroll-Pixel. 1 = normale Seite, 75 = sehr leicht.
const WHEEL_DISTANCE = 75;

// Schwung beim Loslassen nach dem Ziehen. 1 = so schnell wie die Hand.
const FLING = 6;

// So viele Bilder gleitet eine Pfeiltaste weiter.
const KEY_SLIDES = 6;

// Weiches Tempolimit: So lange (Sekunden) braucht ein Punkt mindestens
// von einem Fensterrand zum andern.
const MIN_CROSSING_TIME = 0.25;

// Wie weich neuer Schwung einsetzt: Anteil, der pro 1/60 s ankommt.
// 1 = sofort und ruckartig, kleiner = weicher.
const IMPULSE_EASE = 0.25;

// Unter diesem Tempo (px pro 1/60 s) steht der Slider still.
const REST_VELOCITY = 0.02;

// Desktop-Raster: Zeilenhöhe = Bildbreite * 13 / 144.
// Damit sind A, B und D ohne Beschnitt genau 8, 9 und 18 Zeilen hoch.
// C wäre 14.4 Zeilen hoch und wird auf 14 gesetzt (oben und unten je ca. 1.4 % weg).
const ROW_RATIO = 13 / 144;
const ROWS = { A: 8, B: 9, C: 14, D: 18 };

// So viele Zeilen müssen mindestens ins Fenster passen: das höchste Bild (18)
// und darunter der Text. In sehr niedrigen Fenstern werden die Bilder darum kleiner.
const MIN_ROWS = 21;

// Ab diesem Tempo (px pro 1/60 s) hält ein Klick den Slider nur an
// und öffnet kein Projekt.
const STOP_CLICK_VELOCITY = 2;

// Handy hochkant: 12 Spalten, Bilder 6.5 Spalten hoch.
const COLS = { A: 9, B: 8, C: 5, D: 4 };
const PHONE_HEIGHT_COLS = 6.5;
const PHONE_PROMPT_COL = 10;

// Mindestabstand des Textes zum unteren Fensterrand am Desktop
const PROMPT_MARGIN = 32;

const LINE_COLOR_DESKTOP = "#f9f9f9";
const LINE_COLOR_PHONE = "#fafafa";

export async function initSlider() {
    await loadProjects();
    const track = document.getElementById("track");
    if (!track) return;

    renderSlides(SLIDER_IMAGES, track);
    slider.init(track);

    document.addEventListener("languageChanged", () => {
        slider.updateLayout();
    });
}

function renderSlides(images, track) {
    track.innerHTML = "";

    // Genug Kopien, damit die Endlosschleife nie eine Lücke zeigt
    const copies = Math.ceil(12 / images.length);

    for (let c = 0; c < copies; c++) {

        images.forEach(sliderImage => {

            const slide = document.createElement("a");
            slide.className = "media-wrapper";
            slide.dataset.format = sliderImage.format;
            if (SLIDER_LINKS_ENABLED) {
                const slug = sliderImage.projectSlug || DEFAULT_SLUG;
                slide.href = `project.html?slug=${encodeURIComponent(slug)}`;
                slide.draggable = false;
                slide.addEventListener("click", e => {
                    // Nach dem Ziehen oder Anhalten keinen Link öffnen (Tastatur-Klicks haben detail 0)
                    if (e.detail > 0 && (slider.dragDistance > CLICK_MAX_MOVE || slider.stoppedByPress)) {
                        e.preventDefault();
                    }
                });
            } else {
                slide.href = "#";
                slide.addEventListener("click", e => e.preventDefault());
            }

            const image = document.createElement("img");
            image.src = sliderImage.src;
            image.draggable = false;
            image.alt = sliderImage.src
                .split("/")
                .pop()
                .replace(/^\d+_[A-D]_/, "")
                .replace(/\.jpg$/i, "")
                .replaceAll("-", " ");

            slide.appendChild(image);

            track.appendChild(slide);

        });

    }
}

/* ============================================================
   SLIDER
   Die Rahmen laufen gerade auf den Linien. Nur das Bild im
   Rahmen wird zum Rand hin leicht grösser.
============================================================ */

const slider = {

    track: null,
    canvas: null,
    prompt: null,
    slides: [],

    position: 0,
    velocity: 0,

    // Schwung, der noch weich dazukommt
    impulse: 0,

    // Grösste Bewegung (px) seit dem letzten Drücken, für die Klick-Erkennung
    dragDistance: 0,

    // Das letzte Drücken hat den fahrenden Slider angehalten
    stoppedByPress: false,

    direction: "horizontal",

    slot: 0,       // Länge eines Bildes in Scrollrichtung
    unit: 0,       // Abstand der Linien
    half: 0,       // halbe Fensterlänge in Scrollrichtung
    cross: 0,      // Fensterlänge quer dazu
    zoom: 0,
    setSize: 0,
    lastFrameTime: 0,
    lastDrawn: null,

    init(track) {

        this.track = track;
        this.slides = Array.from(track.children);

        this.canvas = document.createElement("canvas");
        this.canvas.className = "slider-lines";
        this.canvas.setAttribute("aria-hidden", "true");
        track.before(this.canvas);

        this.prompt = document.getElementById("scroll-prompt");

        this.updateLayout();
        // Die Schrift kann später laden und hat andere Masse als die Ersatzschrift
        document.fonts?.ready.then(() => this.placePrompt());
        document.fonts?.addEventListener?.("loadingdone", () => this.placePrompt());

        window.addEventListener("resize", () => this.updateLayout());
        window.addEventListener("orientationchange", () => this.updateLayout());

        this.addWheel();
        this.addDrag();
        this.addKeys();

        this.animate();

    },

    updateLayout() {

        const width = window.innerWidth;
        const height = window.innerHeight;
        const isPortraitMobile = width <= 600 && height > width;
        const isPhone = isPortraitMobile
            || (window.matchMedia("(pointer: coarse)").matches && Math.min(width, height) <= 500);
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const progress = this.slot > 0 ? this.position / this.slot : 0;

        this.direction = isPortraitMobile ? "vertical" : "horizontal";
        document.body.classList.toggle("mobile-portrait", isPortraitMobile);
        document.body.classList.toggle("mobile-landscape", isPhone && !isPortraitMobile);

        this.zoom = reducedMotion ? 0 : isPhone ? ZOOM_PHONE : ZOOM_DESKTOP;

        if (isPortraitMobile) {
            this.unit = width / 12;
            this.slot = this.unit * PHONE_HEIGHT_COLS;
            this.half = height / 2;
            this.cross = width;
        } else {
            // Handy quer zeigt vier Bilder, wie im Figma
            const divisor = width > 1100 || isPhone ? 4 : width > 600 ? 3 : 1;
            this.slot = Math.min(width / divisor, height / (MIN_ROWS * ROW_RATIO));
            this.unit = this.slot * ROW_RATIO;
            this.half = width / 2;
            this.cross = height;
        }

        // Ein Pixel Überlappung, damit zwischen den Bildern keine Haarlinien
        // aufblitzen. Die Unterkante sitzt auf der gerundeten Linie.
        const dpr = window.devicePixelRatio || 1;
        const along = this.slot + 1;

        this.slides.forEach(slide => {
            const format = slide.dataset.format;
            const across = this.lineAt(isPortraitMobile ? COLS[format] : ROWS[format]);
            slide.style.width = `${isPortraitMobile ? across : along}px`;
            slide.style.height = `${isPortraitMobile ? along : across}px`;
        });

        this.canvas.width = Math.round(width * dpr);
        this.canvas.height = Math.round(height * dpr);
        this.canvas.style.width = `${width}px`;
        this.canvas.style.height = `${height}px`;

        this.setSize = this.slot * this.slides.length;
        this.position = progress * this.slot;
        this.lastDrawn = null;
        this.drawLines();
        this.placePrompt();

    },

    // Lage der n-ten Linie in px, auf ganze Bildschirmpixel gerundet
    lineAt(n) {
        const dpr = window.devicePixelRatio || 1;
        return Math.round(n * this.unit * dpr) / dpr;
    },

    // Text auf eine Linie setzen. Auf dem Handy beginnt er an einer
    // senkrechten Linie, dort hat es nur für zwei kurze Zeilen Platz.
    placePrompt() {

        if (!this.prompt) return;

        if (this.direction === "vertical") {
            this.prompt.style.left = `${this.lineAt(PHONE_PROMPT_COL)}px`;
            this.prompt.style.top = "";
            return;
        }

        this.prompt.style.left = "";

        const row = Math.max(
            MIN_ROWS - 1,
            Math.floor((this.cross - PROMPT_MARGIN) / this.unit)
        );

        // Leeres Element auf der Grundlinie, um deren Höhe im Text zu messen
        const marker = document.createElement("span");
        marker.style.display = "inline-block";
        this.prompt.appendChild(marker);
        const baseline = marker.getBoundingClientRect().bottom - this.prompt.getBoundingClientRect().top;
        marker.remove();

        this.prompt.style.top = `${this.lineAt(row) - Math.round(baseline)}px`;

    },

    // Zoom im Rahmen, wenn die Bildmitte den Abstand u (px) von der Fenstermitte hat
    zoomAt(u) {
        const reach = this.half + this.slot / 2;
        const t = Math.min(Math.abs(u) / reach, 1);
        // Weicher Anfang und weiches Ende, damit man keinen Knick spürt
        return 1 + this.zoom * t * t * (3 - 2 * t);
    },

    get maxVelocity() {
        return (this.half * 2) / (MIN_CROSSING_TIME * 60);
    },

    // Schwung dazugeben. Er wird in animate() weich ins Tempo gemischt.
    push(amount) {
        if (amount * this.impulse < 0) this.impulse = 0;
        // Gegenrichtung: zügig, aber weich abbremsen
        if (amount * this.velocity < 0) this.velocity *= 0.75;
        this.impulse += amount;
    },

    setVelocity(velocity) {
        this.impulse = 0;
        const max = this.maxVelocity;
        this.velocity = Math.max(-max, Math.min(max, velocity));
    },

    animate() {

        const now = performance.now();
        const frames = this.lastFrameTime
            ? Math.min((now - this.lastFrameTime) / 16.67, 4)
            : 1;
        this.lastFrameTime = now;

        // Je näher am Tempolimit, desto weniger kommt dazu: weich statt mit Anschlag
        const part = this.impulse * (1 - Math.pow(1 - IMPULSE_EASE, frames));
        const room = part * this.velocity > 0
            ? 1 - Math.min(1, Math.abs(this.velocity) / this.maxVelocity)
            : 1;
        this.impulse -= part;
        this.velocity += Math.max(-this.maxVelocity, Math.min(this.maxVelocity, part)) * room;

        this.position += this.velocity * frames;
        this.velocity *= Math.pow(FRICTION, frames);
        if (Math.abs(this.velocity) < REST_VELOCITY && Math.abs(this.impulse) < REST_VELOCITY) this.velocity = 0;

        if (this.setSize > 0) {
            this.position = ((this.position % this.setSize) + this.setSize) % this.setSize;
        }

        // Bewusst nicht auf ganze Pixel gerundet: sonst ruckelt das langsame Ausgleiten
        if (this.position !== this.lastDrawn) {
            this.lastDrawn = this.position;
            this.draw(this.position);
        }

        requestAnimationFrame(() => this.animate());

    },

    draw(position) {

        const horizontal = this.direction === "horizontal";
        // Bilder schon ausserhalb des Fensters bereitstellen, sonst stockt es beim Auftauchen
        const ahead = this.half + this.slot * 2;

        this.slides.forEach((slide, i) => {

            // Abstand der Bildkante zur Fenstermitte, endlos im Kreis
            let u = i * this.slot - position - this.half;
            const wrap = this.setSize / 2;
            u = ((u + this.slot / 2 + wrap) % this.setSize + this.setSize) % this.setSize - wrap - this.slot / 2;

            const visible = u + this.slot > -ahead && u < ahead;
            const visibility = visible ? "visible" : "hidden";
            if (slide.style.visibility !== visibility) slide.style.visibility = visibility;
            if (!visible) return;

            const start = u + this.half;
            slide.style.transform = horizontal
                ? `translate3d(${start}px,0,0)`
                : `translate3d(0,${start}px,0)`;
            slide.firstElementChild.style.transform =
                `scale(${this.zoomAt(u + this.slot / 2)})`;

        });

    },

    // Ganz feine, gerade Linien: waagrecht am Desktop, senkrecht auf dem Handy
    drawLines() {

        const horizontal = this.direction === "horizontal";
        const dpr = window.devicePixelRatio || 1;
        const line = Math.max(1, Math.round(dpr));
        const ctx = this.canvas.getContext("2d");

        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.fillStyle = horizontal ? LINE_COLOR_DESKTOP : LINE_COLOR_PHONE;

        for (let n = 1; n * this.unit < this.cross; n++) {
            const at = Math.round(this.lineAt(n) * dpr);
            if (horizontal) ctx.fillRect(0, at, this.canvas.width, line);
            else ctx.fillRect(at, 0, line, this.canvas.height);
        }

    },

    addWheel() {

        document.addEventListener("wheel", e => {

            // Strg/Pinch: dem Browser das Zoomen lassen
            if (e.ctrlKey) return;

            // Sonst blättert der Browser beim seitlichen Wischen eine Seite zurück
            e.preventDefault();

            let deltaX = e.deltaX;
            let deltaY = e.deltaY;

            if (e.deltaMode === 1) {
                deltaX *= 16;
                deltaY *= 16;
            } else if (e.deltaMode === 2) {
                deltaX *= window.innerWidth;
                deltaY *= window.innerHeight;
            }

            const delta =
                this.direction === "horizontal"
                    ? (Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY)
                    : deltaY;

            this.push(delta * WHEEL_DISTANCE * (1 - FRICTION));

        }, { passive: false });

    },

    addDrag() {

        let dragging = false;
        let startCoord = 0;
        let lastCoord = 0;
        let lastTime = 0;
        let flingVelocity = 0;

        const getCoord = e => {
            const point = e.touches ? e.touches[0] : e;
            return this.direction === "horizontal" ? point.clientX : point.clientY;
        };

        const down = coord => {
            dragging = true;
            this.stoppedByPress = Math.abs(this.velocity) > STOP_CLICK_VELOCITY;
            startCoord = coord;
            this.dragDistance = 0;
            lastCoord = coord;
            lastTime = performance.now();
            flingVelocity = 0;
            this.setVelocity(0);
        };

        const move = coord => {
            if (!dragging) return;

            this.dragDistance = Math.max(this.dragDistance, Math.abs(coord - startCoord));

            const now = performance.now();
            const dt = now - lastTime;
            const delta = lastCoord - coord;

            this.position += delta;

            if (dt > 0) {
                // Geglättet, damit der Schwung zur Handbewegung passt
                const speed = (delta / dt) * 16.67;
                flingVelocity = flingVelocity * 0.4 + speed * 0.6;
            }

            lastCoord = coord;
            lastTime = now;
        };

        const up = () => {
            if (!dragging) return;
            dragging = false;
            // Wer vor dem Loslassen stillhält, hält das Bild fest
            const held = performance.now() - lastTime > 90;
            this.setVelocity(held ? 0 : flingVelocity * FLING);
        };

        document.addEventListener("touchstart", e => {
            down(getCoord(e));
        }, { passive: true });

        document.addEventListener("touchmove", e => {
            move(getCoord(e));
            e.preventDefault();
        }, { passive: false });

        document.addEventListener("touchend", () => {
            up();
        });

        // Vom System abgebrochen (Anruf, Fensterwechsel …): nicht weiterziehen
        const cancel = () => {
            dragging = false;
        };

        document.addEventListener("touchcancel", cancel);
        window.addEventListener("blur", cancel);

        document.addEventListener("mousedown", e => {
            // Nur die linke Maustaste zieht
            if (e.button !== 0 || e.ctrlKey) return;
            down(getCoord(e));
            e.preventDefault();
        });

        window.addEventListener("mousemove", e => {
            move(getCoord(e));
        });

        window.addEventListener("mouseup", () => {
            up();
        });

    },

    addKeys() {

        document.addEventListener("keydown", e => {

            const forward = this.direction === "horizontal" ? "ArrowRight" : "ArrowDown";
            const backward = this.direction === "horizontal" ? "ArrowLeft" : "ArrowUp";

            if (e.key === forward) {
                this.push(this.slot * KEY_SLIDES * (1 - FRICTION));
            }

            if (e.key === backward) {
                this.push(-this.slot * KEY_SLIDES * (1 - FRICTION));
            }

        });

    }

};
