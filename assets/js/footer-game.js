/*
 * footer-game.js
 * Mini-Game im Footer: Ein Pixel-Schaf läuft über Hügel und jagt einen Schmetterling.
 *
 * Drei Zustände:
 *   auto  Das Schaf läuft von selbst und springt selbst über Zäune und Lücken.
 *   play  Startet beim Tippen/Klicken. Farben kehren um, das Tempo steigt laufend.
 *         Tippen = Springen. Zaun berührt oder in eine Lücke gefallen = verloren.
 *         Schmetterling im Sprung gefangen = Bonuspunkte.
 *   over  Game over mit Bestwert. Tippen = nochmal, sonst läuft nach ein paar
 *         Sekunden wieder «auto».
 *
 * Einbinden:
 *   <span data-footer-score>0000</span>
 *   <canvas data-footer-game tabindex="0" role="img" aria-label="..."></canvas>
 *   <script src="assets/js/footer-game.js" defer></script>
 *
 * Das Canvas braucht per CSS: display:block; width:100%; height:104px; touch-action:manipulation; cursor:pointer;
 * Farben: nimmt die CSS-Variablen --ink und --bg von :root (Fallback #111 / #fff).
 * Ohne Farbwechsel beim Spielen: data-invert="off" auf das Canvas setzen.
 *
 * Tastatur: Leertaste / Pfeil hoch / Enter, wenn das Canvas Fokus hat. Escape beendet das Spiel.
 * So bleibt das normale Scrollen mit der Leertaste auf der restlichen Seite erhalten.
 */
(function () {
  'use strict';

  /* ---- Einstellungen zum Abstimmen ---- */
  var CONFIG = {
    /* Automatik */
    speed: 70,          // Laufgeschwindigkeit in px pro Sekunde
    jumpTime: 1.1,      // Dauer eines Sprungs in Sekunden (länger = schwebender)
    jumpHeight: 34,     // Sprunghöhe in px (gilt auch beim Spielen)

    /* Spiel */
    playSpeed: 110,     // Tempo beim Start
    maxSpeed: 340,      // schneller wird es nicht
    speedStep: 22,      // so viel schneller wird es pro Stufe
    levelEvery: 100,    // alle so viele Punkte kommt eine neue Stufe
    playJumpTime: 1.0,  // Sprungdauer beim Start
    fastJumpTime: 0.6,  // Sprungdauer beim höchsten Tempo
    catchBonus: 50,     // Punkte für den Schmetterling
    backToAuto: 7       // Sekunden nach Game over, bis das Schaf wieder von selbst läuft
  };

  /* ---- Texte ---- */
  var TEXT = {
    startTouch: 'tap to play', startMouse: 'click to play',
    faster: 'faster', over: 'game over', best: 'best ',
    retryTouch: 'tap to retry', retryMouse: 'click to retry'
  };

  var STAGE_H = 104;   // Höhe der Stage in px (entspricht Figma)
  var GROUND_Y = 96;   // y-Position der Grundlinie in der Stage
  var COL_W = 28;      // Breite einer Gelände-Spalte in px
  var SHEEP_PX = 3;    // Pixelgrösse Schaf
  var BFLY_PX = 2;     // Pixelgrösse Schmetterling
  var FENCE_W = 18;    // Breite eines Zauns in px
  var FENCE_H = 15;    // Höhe eines Zauns in px
  var GAP = -1;        // Kennzeichen für eine Lücke in den Gelände-Spalten
  var BEST_KEY = 'dn-footer-game-best';

  /* ---- Pixel-Grafiken (X = gefüllt) ---- */
  var BODY = ['..XXXXXX.....', '.XXXXXXXXX.XX', 'XXXXXXXXXXXXX', 'XXXXXXXXXXX.X', '.XXXXXXXXXXX.', '..XXXXXXXX...'];
  var LEGS_A = ['..X.X...X.X..', '..X.X...X.X..'];
  var LEGS_B = ['...X.X.X.X...', '...X.X.X.X...'];
  var LEGS_AIR = ['.X..X...X..X.', '.X..X...X..X.'];
  var BF_OPEN = ['XX..X..XX', 'XXX.X.XXX', 'XXXXXXXXX', '.XXXXXXX.', '..XX.XX..', '..X...X..'];
  var BF_HALF = ['....X....', '..X.X.X..', '.XXXXXXX.', '..XXXXX..', '...X.X...', '...X.X...'];

  var FENCE = ['X....X', 'XXXXXX', 'X....X', 'XXXXXX', 'X....X'];

  /* Gelände-Formen: Höhen in px je Spalte. Zwischen den Formen liegen 2-4 flache Spalten. */
  var SHAPES = [[0, 0, 0], [0, 0], [6, 6], [6, 12, 12, 6], [6, 6, 12, 6, 6], [12, 12], [6, 12, 18, 12, 6], [6, 6]];

  function pad(n) {
    var s = String(Math.floor(n));
    while (s.length < 4) s = '0' + s;
    return s;
  }

  function init(cv) {
    var ctx = cv.getContext('2d');
    var scoreEl = document.querySelector('[data-footer-score]');
    var root = document.documentElement;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

    var ink = '#111', paper = '#fff', font = 'monospace', W = 343, dpr = 1;
    var mode = 'auto', visible = true, last = 0, t = 0, modeT = 0;

    /* Welt: cols = Höhe je Spalte (GAP = Lücke), fences = x-Positionen der Zäune */
    var cols = [], base = 0, fences = [], scroll = 0;
    /* Schaf: sx = Position auf der Stage, hy = Höhe über der Grundlinie */
    var sx = 0, hy = 0, vy = 0, air = false, falling = false, legT = 0, wish = 0, crash = '';
    var speed = CONFIG.speed, dist = 0, bonus = 0, level = 0, best = 0, shown = '';
    /* Schmetterling und kurze Meldungen */
    var bx = 0, by = 24, swoopIn = 4, swoop = false, note = '', noteT = 0;

    try { best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* ohne Bestwert */ }

    /* ---- Welt ---- */

    function homeX() { return Math.round(mode === 'auto' ? W * 0.3 : Math.max(20, W * 0.12)); }

    function jumpTime() {
      if (mode === 'auto') return CONFIG.jumpTime;
      var k = (speed - CONFIG.playSpeed) / (CONFIG.maxSpeed - CONFIG.playSpeed);
      return CONFIG.playJumpTime + (CONFIG.fastJumpTime - CONFIG.playJumpTime) * Math.max(0, Math.min(1, k));
    }

    function seed() {
      cols = []; fences = []; base = 0; scroll = 0;
      for (var i = 0; i < 12; i++) cols.push(0);
      sx = homeX(); hy = 0; vy = 0; air = false; falling = false; wish = 0;
    }

    function extend(minIdx) {
      while (base + cols.length < minIdx) {
        /* Zuerst freie Strecke mit Hügeln: genug zum Landen und Reagieren */
        var free = Math.max(196, speed * (jumpTime() + 0.55 + Math.random() * 1.1)), end = cols.length + Math.ceil(free / COL_W), i;
        cols.push(0, 0);
        while (cols.length < end - 2) {
          var s = SHAPES[Math.random() * SHAPES.length | 0];
          for (i = 0; i < s.length; i++) cols.push(s[i]);
          cols.push(0);
        }
        cols.push(0, 0);
        /* Dann ein Hindernis: Zaun oder Lücke */
        if (Math.random() < 0.5) {
          fences.push((base + cols.length) * COL_W + (COL_W - FENCE_W) / 2);
          cols.push(0);
        } else {
          var n = 2 + (speed >= 170 && Math.random() < 0.5 ? 1 : 0) + (speed >= 270 && Math.random() < 0.5 ? 1 : 0);
          for (i = 0; i < n; i++) cols.push(GAP);
        }
      }
    }

    function colAt(x) {
      var i = Math.floor(x / COL_W) - base;
      return i >= 0 && i < cols.length ? cols[i] : 0;
    }

    /* Hindernisse direkt vor dem Schaf wegräumen, damit der Start fair ist */
    function clearAhead(px) {
      var x0 = scroll, x1 = scroll + sx + px;
      for (var i = 0; i < cols.length; i++) {
        if (cols[i] === GAP && (base + i) * COL_W < x1) cols[i] = 0;
      }
      while (cols[Math.floor(x1 / COL_W) - base] === GAP) { cols[Math.floor(x1 / COL_W) - base] = 0; x1 += COL_W; }
      fences = fences.filter(function (x) { return x < x0 - FENCE_W || x > x1; });
    }

    /* Mitte des nächsten Hindernisses vor x, für die Automatik */
    function nextHazard(x) {
      var hit = Infinity, i, a;
      for (i = 0; i < fences.length; i++) {
        if (fences[i] + FENCE_W / 2 > x) { hit = fences[i] + FENCE_W / 2; break; }
      }
      for (i = Math.max(0, Math.floor(x / COL_W) - base); i < cols.length; i++) {
        if (cols[i] === GAP) {
          a = i;
          while (cols[i] === GAP) i++;
          return Math.min(hit, (base + (a + i) / 2) * COL_W);
        }
      }
      return hit;
    }

    /* ---- Ablauf ---- */

    function setMode(m) {
      mode = m; modeT = 0;
      root.style.touchAction = m === 'play' ? 'manipulation' : '';
      cv.style.touchAction = m === 'play' ? 'none' : '';
    }

    function start() {
      var fresh = mode === 'over' || !bx;
      setMode('play');
      speed = CONFIG.playSpeed; dist = 0; bonus = 0; level = 0;
      swoop = false; swoopIn = 4; note = '';
      if (fresh) { seed(); bx = W + 20; } else clearAhead(speed * 2);
      showScore();
    }

    function toAuto() {
      setMode('auto');
      speed = CONFIG.speed; note = ''; swoop = false;
      seed(); /* neue Strecke, die breiten Lücken vom Spiel sind für die Automatik zu weit */
    }

    function lose(how) {
      crash = how;
      setMode('over');
      note = '';
      vy = how === 'fence' ? 110 : Math.min(vy, 0);
      best = Math.max(best, Math.floor(dist + bonus));
      try { localStorage.setItem(BEST_KEY, best); } catch (e) { /* nicht speichern */ }
    }

    function jump() {
      if (air || falling && hy < -8) { wish = 0.13; return; }
      air = true; falling = false; wish = 0;
      vy = 4 * CONFIG.jumpHeight / jumpTime();
    }

    function say(s) { note = s; noteT = 1.2; }

    function showScore() {
      if (!scoreEl) return;
      var s = pad(dist + bonus);
      if (s !== shown) { shown = s; scoreEl.textContent = s; }
    }

    function step(dt) {
      t += dt; modeT += dt;
      if (mode === 'over') { stepOver(dt); return; }

      if (mode === 'play') {
        var want = Math.min(CONFIG.maxSpeed, CONFIG.playSpeed + CONFIG.speedStep * level);
        speed += (want - speed) * Math.min(1, dt * 2);
        if (Math.floor(dist / CONFIG.levelEvery) > level) {
          level++;
          if (want < CONFIG.maxSpeed) say(TEXT.faster);
        }
      }
      scroll += speed * dt;
      dist += speed * dt / 12;
      var home = homeX(), glide = 50 * dt;
      sx += Math.max(-glide, Math.min(glide, home - sx));

      extend(Math.floor((scroll + W) / COL_W) + 8);
      var drop = Math.floor(scroll / COL_W) - base - 6;
      if (drop >= 8) { cols.splice(0, drop); base += drop; }
      while (fences.length && fences[0] < scroll - 60) fences.shift();

      var x = scroll + sx, mid = x + 19, ground = colAt(mid);
      if (mode === 'auto' && !air && nextHazard(mid) - mid <= speed * CONFIG.jumpTime / 2) jump();

      var T = jumpTime(), g = 8 * CONFIG.jumpHeight / (T * T);
      if (air || falling) {
        vy -= g * dt;
        hy += vy * dt;
        /* Knapp verfehlte Kanten (bis 8 px) zählen noch als gelandet */
        if (ground !== GAP && vy < 0 && hy < ground && hy > -8) { hy = ground; vy = 0; air = falling = false; }
        else if (ground !== GAP && air && hy < ground) hy = ground;
      } else if (ground === GAP) {
        falling = true; vy = 0;
      } else {
        hy += (ground - hy) * Math.min(1, dt * 18);
        if (Math.abs(ground - hy) < 0.4) hy = ground;
      }
      if (wish > 0) { wish -= dt; if (!air && !falling) jump(); }
      legT += dt * speed / 70;

      if (mode === 'play') {
        if (hy <= -8) { lose('gap'); return; }
        for (var i = 0; i < fences.length; i++) {
          if (x + 33 > fences[i] && x + 6 < fences[i] + FENCE_W && hy < FENCE_H - 4) { lose('fence'); return; }
        }
      } else if (hy < -8) { hy = 0; vy = 0; air = falling = false; }

      butterfly(dt);
      if (noteT > 0 && (noteT -= dt) <= 0) note = '';
      showScore();
    }

    /* Automatik: bleibt vor dem Schaf und weicht nach oben aus.
       Spiel: flattert rechts und fliegt immer wieder tief am Schaf vorbei. */
    function butterfly(dt) {
      var tx, ty;
      if (mode === 'auto') {
        tx = sx + 92 + 16 * Math.sin(t * 1.1);
        ty = Math.max(4, 24 + 6 * Math.sin(t * 1.9) - Math.min(16, Math.max(0, hy) * 0.3));
      } else if (swoop) {
        bx -= speed * 0.7 * dt;
        by += (40 + 3 * Math.sin(t * 6) - by) * Math.min(1, dt * 4);
        var top = GROUND_Y - hy - 24;
        if (air && bx < sx + 39 && bx + 18 > sx && by + 12 > top && by < top + 18) {
          bonus += CONFIG.catchBonus;
          say('+' + CONFIG.catchBonus);
          bx = W + 60; swoop = false; swoopIn = 4 + Math.random() * 4;
        } else if (bx < -30) { bx = W + 30; swoop = false; swoopIn = 3 + Math.random() * 3; }
        return;
      } else {
        tx = Math.min(W - 50, sx + 260) + 14 * Math.sin(t * 1.1);
        ty = 26 + 6 * Math.sin(t * 1.9);
        if ((swoopIn -= dt) <= 0) swoop = true;
      }
      if (!bx) { bx = tx; by = ty; }
      bx += (tx - bx) * Math.min(1, dt * 3);
      by += (ty - by) * Math.min(1, dt * 5);
    }

    function stepOver(dt) {
      vy -= 420 * dt;
      hy += vy * dt;
      var floor = crash === 'fence' ? Math.max(0, colAt(scroll + sx + 19)) : -60;
      if (hy < floor) { hy = floor; vy = 0; }
      /* Der Schmetterling setzt sich aufs Schaf (oder schaut in die Lücke) */
      bx += (sx + 10 - bx) * Math.min(1, dt * 2.2);
      by += ((crash === 'fence' ? GROUND_Y - floor - 37 : 62 + 4 * Math.sin(t * 3)) - by) * Math.min(1, dt * 2.2);
      if (modeT > CONFIG.backToAuto) toAuto();
    }

    /* ---- Zeichnen ---- */

    function rows(r, p, x, y) {
      for (var j = 0; j < r.length; j++) {
        var row = r[j], i = 0;
        while (i < row.length) {
          if (row.charAt(i) === 'X') {
            var e = i;
            while (e < row.length && row.charAt(e) === 'X') e++;
            ctx.fillRect(x + i * p, y + j * p, (e - i) * p, p);
            i = e;
          } else i++;
        }
      }
    }

    function label(str, x, y, align, cursor) {
      ctx.textAlign = align;
      ctx.fillText(str + (cursor ? (reduced || Math.floor(t * 2) % 2 ? '_' : ' ') : ''), x, y);
    }

    function draw() {
      var dark = mode !== 'auto' && cv.getAttribute('data-invert') !== 'off';
      ctx.clearRect(0, 0, W, STAGE_H);
      if (dark) { ctx.fillStyle = ink; ctx.fillRect(0, 0, W, STAGE_H); }
      ctx.fillStyle = dark ? paper : ink;

      /* Hügel als 1-px-Umriss, bei Lücken bricht die Linie ab */
      var i0 = Math.floor(scroll / COL_W), prev = colAt((i0 - 1) * COL_W);
      for (var i = i0; ; i++) {
        var xl = Math.round(i * COL_W - scroll), xr = Math.round((i + 1) * COL_W - scroll);
        if (xl > W) break;
        var h = colAt(i * COL_W);
        if (h !== GAP) ctx.fillRect(xl, GROUND_Y - h, xr - xl, 1);
        if ((h === GAP) !== (prev === GAP)) ctx.fillRect(xl, GROUND_Y, 1, STAGE_H - GROUND_Y);
        else if (h !== prev) ctx.fillRect(xl, GROUND_Y - Math.max(h, prev), 1, Math.abs(h - prev) + 1);
        prev = h;
      }
      for (i = 0; i < fences.length; i++) rows(FENCE, 3, Math.round(fences[i] - scroll), GROUND_Y - FENCE_H);

      /* Schaf, nach einem Sturz auf dem Rücken */
      var x = Math.round(sx), top = GROUND_Y - Math.round(hy) - 24;
      var legs = air || mode === 'over' ? LEGS_AIR : (Math.floor(legT * 5) % 2 ? LEGS_B : LEGS_A);
      if (mode === 'over' && crash === 'fence') {
        rows(legs, SHEEP_PX, x, top);
        rows(BODY.slice().reverse(), SHEEP_PX, x, top + 6);
      } else {
        rows(BODY, SHEEP_PX, x, top);
        rows(legs, SHEEP_PX, x, top + 18);
      }

      rows(Math.floor(t * 7) % 2 ? BF_HALF : BF_OPEN, BFLY_PX, Math.round(bx), Math.round(by));

      /* Texte */
      ctx.font = '14px ' + font;
      ctx.textBaseline = 'top';
      if (mode === 'auto') {
        label(touch ? TEXT.startTouch : TEXT.startMouse, 0, 1, 'left', true);
      } else if (mode === 'play') {
        if (note) label(note, W - 10, 8, 'right');
      } else {
        var cx = Math.round(Math.max(W / 2, sx + 110)) - 50;
        label(TEXT.over, cx, 12, 'left');
        label(TEXT.best + pad(best), cx, 32, 'left');
        label(touch ? TEXT.retryTouch : TEXT.retryMouse, cx, 52, 'left', true);
      }
    }

    function frame(ts) {
      if (!last) last = ts;
      var dt = Math.min(0.05, (ts - last) / 1000);
      last = ts;
      if (visible) { if (!reduced || mode !== 'auto') step(dt); draw(); }
      requestAnimationFrame(frame);
    }

    function fit() {
      var r = cv.getBoundingClientRect();
      W = Math.max(200, Math.round(r.width));
      dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(STAGE_H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      draw();
    }

    function readInk() {
      var css = getComputedStyle(root);
      ink = css.getPropertyValue('--ink').trim() || '#111';
      paper = css.getPropertyValue('--bg').trim() || '#fff';
      font = getComputedStyle(cv).fontFamily || 'monospace';
      draw();
    }

    /* ---- Bedienung ----
       Start per click: Wer nur über das Canvas scrollt, startet nichts.
       Beim Spielen zählt jeder Druck sofort, auch neben dem Canvas,
       damit der Daumen auf dem Handy nicht das Schaf verdeckt. */

    function onLink(e) { return e.target.closest && e.target.closest('a, button, input, select, textarea'); }

    function restart() { if (modeT > 0.6) start(); }

    cv.addEventListener('click', function () {
      if (mode === 'auto') { cv.focus({ preventScroll: true }); start(); }
    });
    document.addEventListener('pointerdown', function (e) {
      if (mode === 'play' && e.button === 0 && !onLink(e)) jump();
    });
    document.addEventListener('click', function (e) {
      if (mode === 'over' && !onLink(e)) restart();
    });
    cv.addEventListener('keydown', function (e) {
      if (e.code === 'Escape' && mode !== 'auto') { toAuto(); return; }
      if (e.code !== 'Space' && e.code !== 'ArrowUp' && e.code !== 'Enter') return;
      e.preventDefault();
      if (e.repeat) return;
      if (mode === 'auto') start();
      else if (mode === 'play') jump();
      else restart();
    });

    if (window.ResizeObserver) new ResizeObserver(fit).observe(cv);
    else window.addEventListener('resize', fit);
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        if (!visible && mode !== 'auto') toAuto();
      }).observe(cv);
    }
    if (window.MutationObserver) {
      new MutationObserver(readInk).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    }

    cv.setAttribute('aria-label', 'Mini-Game: Ein Pixel-Schaf jagt einen Schmetterling. Tippen oder Leertaste startet das Spiel und lässt das Schaf über Zäune und Lücken springen.');
    cv.style.userSelect = cv.style.webkitUserSelect = 'none';

    fit();
    seed();
    extend(Math.ceil(W / COL_W) + 8);
    butterfly(0);
    showScore();
    readInk();
    requestAnimationFrame(frame);
  }

  function boot() {
    var cv = document.querySelector('canvas[data-footer-game]');
    if (cv && cv.getContext) init(cv);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
