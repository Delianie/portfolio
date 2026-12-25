/*
 * footer-game.js
 * Mini-Game im Footer: Ein Pixel-Schaf läuft über Hügel und jagt einen Schmetterling.
 *
 * Drei Zustände:
 *   auto  Das Schaf läuft von selbst und springt selbst über Hindernisse und Lücken.
 *   play  Startet beim Tippen/Klicken, das Tempo steigt laufend.
 *         Tippen = Springen, gedrückt halten = länger fliegen.
 *         Hindernis berührt oder in eine Lücke gefallen = verloren.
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
 * Die Höhe bestimmt die Grösse: ab 100px normal, darunter kompakt (gedacht für 64px,
 * alles auf zwei Drittel, Linien und Schrift bleiben gleich fein).
 * Farbe: nimmt die CSS-Variable --ink von :root (Fallback #111).
 * Hindernis: // wie im Menü.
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
    playSpeed: 90,      // Tempo beim Start
    maxSpeed: 300,      // schneller wird es nicht
    speedStep: 20,      // so viel schneller wird es pro Stufe
    levelEvery: 100,    // alle so viele Punkte kommt eine neue Stufe
    playJumpTime: 1.1,  // Sprungdauer beim Start, gleich schwebend wie in der Automatik
    fastJumpTime: 0.8,  // Sprungdauer beim höchsten Tempo
    glide: 0.9,         // gedrückt halten: so viel länger fliegen (Anteil der Sprungdauer)
    glideFall: 0.12,    // Schwerkraft beim Gleiten (0 = schwebt, 1 = fällt normal)
    catchBonus: 50,     // Punkte für den Schmetterling
    backToAuto: 7       // Sekunden nach Game over, bis das Schaf wieder von selbst läuft
  };

  /* ---- Texte ---- */
  var TEXT = {
    startTouch: 'tap to play', startMouse: 'click to play',
    hint: 'hold to fly', faster: 'faster', over: 'game over', best: 'best ',
    retryTouch: 'tap to retry', retryMouse: 'click to retry'
  };

  /* Alle Masse gelten für die normale Grösse, beim Zeichnen rechnen X() und Y() um */
  var GROUND_Y = 96;   // y-Position der Grundlinie
  var COL_W = 28;      // Breite einer Gelände-Spalte in px
  var SHEEP_PX = 3;    // Pixelgrösse Schaf
  var BFLY_PX = 2;     // Pixelgrösse Schmetterling
  var GAP = -1;        // Kennzeichen für eine Lücke in den Gelände-Spalten
  var BEST_KEY = 'dn-footer-game-best';

  /* ---- Pixel-Grafiken (X = gefüllt) ---- */
  var BODY = ['..XXXXXX.....', '.XXXXXXXXX.XX', 'XXXXXXXXXXXXX', 'XXXXXXXXXXX.X', '.XXXXXXXXXXX.', '..XXXXXXXX...'];
  var LEGS_A = ['..X.X...X.X..', '..X.X...X.X..'];
  var LEGS_B = ['...X.X.X.X...', '...X.X.X.X...'];
  var LEGS_AIR = ['.X..X...X..X.', '.X..X...X..X.'];
  var BF_OPEN = ['XX..X..XX', 'XXX.X.XXX', 'XXXXXXXXX', '.XXXXXXX.', '..XX.XX..', '..X...X..'];
  var BF_HALF = ['....X....', '..X.X.X..', '.XXXXXXX.', '..XXXXX..', '...X.X...', '...X.X...'];

  /* Hindernis //: Text in FONT. w und h = Trefferfläche in px, etwas kleiner
     als das Zeichen, damit ein knapper Sprung noch zählt */
  var SLASH = { w: 11, h: 9 };
  var FONT = '"Fragment Mono"'; // Schrift im Game, wird auf der Seite über Google Fonts geladen
  var TEXT_PX = 14;    // Schriftgrösse in px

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

    var ink = '#111', font = 'monospace', charW = 8.4, dpr = 1;
    /* W = Breite der Welt, pw/ph = Canvas in px, k = Verkleinerung, floorY = Grundlinie in px */
    var W = 343, pw = 343, ph = 104, k = 1, floorY = 96;
    var mode = 'auto', visible = true, last = 0, t = 0, modeT = 0;

    /* Welt: cols = Höhe je Spalte (GAP = Lücke), blocks = Mitte der Hindernisse */
    var cols = [], base = 0, blocks = [], scroll = 0;
    /* Schaf: sx = Position auf der Stage, hy = Höhe über der Grundlinie */
    var sx = 0, hy = 0, vy = 0, air = false, falling = false, legT = 0, wish = 0, crash = '';
    var held = false, fuel = 0;
    var speed = CONFIG.speed, dist = 0, bonus = 0, level = 0, best = 0, shown = '';
    /* Schmetterling und kurze Meldungen */
    var bx = 0, by = 24, swoopIn = 4, swoop = false, wild = 0, qx = 0, qy = 24, note = '', noteT = 0, trail = [];

    try { best = +localStorage.getItem(BEST_KEY) || 0; } catch (e) { /* ohne Bestwert */ }

    /* ---- Welt ---- */

    function homeX() { return Math.round(mode === 'auto' ? W * 0.3 : Math.max(20, W * 0.12)); }

    function jumpTime() {
      if (mode === 'auto') return CONFIG.jumpTime;
      var f = (speed - CONFIG.playSpeed) / (CONFIG.maxSpeed - CONFIG.playSpeed);
      return CONFIG.playJumpTime + (CONFIG.fastJumpTime - CONFIG.playJumpTime) * Math.max(0, Math.min(1, f));
    }

    function seed() {
      cols = []; blocks = []; base = 0; scroll = 0;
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
        /* Dann ein Hindernis oder eine Lücke */
        if (Math.random() < 0.5) {
          blocks.push((base + cols.length) * COL_W + COL_W / 2);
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
      blocks = blocks.filter(function (x) { return x < x0 - 30 || x > x1; });
    }

    /* Mitte des nächsten Hindernisses vor x, für die Automatik */
    function nextHazard(x) {
      var hit = Infinity, i, a;
      for (i = 0; i < blocks.length; i++) {
        if (blocks[i] > x) { hit = blocks[i]; break; }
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
      held = false;
      /* Langes Drücken soll auf dem Handy keinen Text markieren */
      root.style.touchAction = m === 'play' ? 'manipulation' : '';
      noSelect(root, m !== 'auto');
      cv.style.touchAction = m === 'play' ? 'none' : '';
    }

    function noSelect(el, on) {
      el.style.userSelect = el.style.webkitUserSelect = on ? 'none' : '';
      el.style.webkitTouchCallout = on ? 'none' : '';
    }

    function start() {
      var fresh = mode === 'over' || !bx;
      setMode('play');
      speed = CONFIG.playSpeed; dist = 0; bonus = 0; level = 0;
      say(TEXT.hint, 2.5);
      if (fresh) {
        seed();
        enter(2.5);
      } else {
        /* Der Schmetterling von vorher flattert ohne Sprung weiter, nur aufgeregter */
        var fromX = bx, fromY = by;
        clearAhead(speed * 2);
        enter(2.5);
        qx = fromX; qy = fromY;
        flutter(0);
        qx += fromX - bx; qy += fromY - by;
        flutter(0);
      }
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
      vy = how === 'block' ? 110 : Math.min(vy, 0);
      best = Math.max(best, Math.floor(dist + bonus));
      try { localStorage.setItem(BEST_KEY, best); } catch (e) { /* nicht speichern */ }
    }

    function jump() {
      if (air || falling && hy < -8) { wish = 0.13; return; }
      air = true; falling = false; wish = 0;
      fuel = mode === 'play' ? CONFIG.glide * jumpTime() : 0;
      vy = 4 * CONFIG.jumpHeight / jumpTime();
    }

    function say(s, sec) { note = s; noteT = sec || 1.2; }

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
      while (blocks.length && blocks[0] < scroll - 60) blocks.shift();

      var x = scroll + sx, mid = x + 19, ground = colAt(mid);
      if (mode === 'auto' && !air && nextHazard(mid) - mid <= speed * CONFIG.jumpTime / 2) jump();

      var T = jumpTime(), g = 8 * CONFIG.jumpHeight / (T * T);
      if (air || falling) {
        /* Über dem höchsten Punkt gleitet das Schaf, solange man gedrückt hält */
        if (air && held && fuel > 0 && vy <= 0) { fuel -= dt; vy -= g * CONFIG.glideFall * dt; }
        else vy -= g * dt;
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
        for (var i = 0; i < blocks.length; i++) {
          if (x + 33 > blocks[i] - SLASH.w / k / 2 && x + 6 < blocks[i] + SLASH.w / k / 2 && hy < SLASH.h / k) { lose('block'); return; }
        }
      } else if (hy < -8) { hy = 0; vy = 0; air = falling = false; }

      butterfly(dt);
      if (noteT > 0 && (noteT -= dt) <= 0) note = '';
      showScore();
    }

    /* Ein neuer Schmetterling kommt von rechts und ist am Anfang besonders aufgeregt */
    function enter(wait) {
      qx = W + 30; qy = 10 + Math.random() * 40; wild = 1;
      swoop = false; swoopIn = wait + Math.random() * 3;
    }

    /* Flattern um die Flugbahn: beim Hereinkommen gross, danach ruhiger */
    function flutter(dt) {
      wild = Math.max(0, wild - dt / 3.5);
      var a = 0.35 + 0.65 * wild;
      bx = qx + a * (20 * Math.sin(t * 4.3) + 9 * Math.sin(t * 7.9));
      by = Math.max(2, Math.min(62, qy + a * (17 * Math.sin(t * 5.7) + 8 * Math.sin(t * 9.1))));
    }

    /* Automatik: fliegt vor dem Schaf und zieht den Starttext hinter sich her.
       Spiel: flattert rechts und fliegt immer wieder tief am Schaf vorbei. */
    function butterfly(dt) {
      var tx, ty;
      if (mode === 'auto') {
        /* so weit vor dem Schaf, dass der Text dazwischen Platz hat */
        var textW = (startText().length * charW + 8) / k;
        tx = Math.min(W - 24, sx + 56 + textW + 6 * Math.sin(t * 1.1));
        ty = 26 + 10 * Math.sin(t * 2.1) + 4 * Math.sin(t * 3.7);
      } else if (swoop) {
        qx -= speed * 0.7 * dt;
        qy += (40 - qy) * Math.min(1, dt * 4);
        flutter(dt);
        var top = GROUND_Y - hy - 24;
        if (air && bx < sx + 39 && bx + 18 > sx && by + 12 > top && by < top + 18) {
          bonus += CONFIG.catchBonus;
          say('+' + CONFIG.catchBonus);
          enter(4);
        } else if (bx < -30) enter(3);
        return;
      } else {
        tx = Math.min(W - 60, sx + 260);
        qx += (tx - qx) * Math.min(1, dt * 1.6);
        qy += (26 - qy) * Math.min(1, dt * 3);
        flutter(dt);
        if ((swoopIn -= dt) <= 0) swoop = true;
        return;
      }
      if (!bx) { bx = tx; by = ty; }
      bx += (tx - bx) * Math.min(1, dt * 3);
      by += (ty - by) * Math.min(1, dt * 5);
      trail.unshift(by);
      if (trail.length > 200) trail.pop();
    }

    function stepOver(dt) {
      vy -= 420 * dt;
      hy += vy * dt;
      var floor = crash === 'block' ? Math.max(0, colAt(scroll + sx + 19)) : -60;
      if (hy < floor) { hy = floor; vy = 0; }
      /* Der Schmetterling setzt sich aufs Schaf (oder schaut in die Lücke) */
      bx += (sx + 10 - bx) * Math.min(1, dt * 2.2);
      by += ((crash === 'block' ? GROUND_Y - floor - 37 : 62 + 4 * Math.sin(t * 3)) - by) * Math.min(1, dt * 2.2);
      if (modeT > CONFIG.backToAuto) toAuto();
    }

    /* ---- Zeichnen ---- */

    function startText() { return (touch ? TEXT.startTouch : TEXT.startMouse) + '_'; }

    function X(x) { return Math.round(x * k); }
    function Y(y) { return Math.round(floorY - (GROUND_Y - y) * k); }
    /* Kleine Pixel (Schmetterling): auf scharfen Bildschirmen geht auch 1.5 px */
    function fine() { return k === 1 || dpr < 2 ? BFLY_PX : 1.5; }

    /* Echter Text, unten bündig auf der Grundlinie */
    function drawBlock(mid) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('//', Math.round((mid - scroll) * k), floorY - (ctx.measureText('//').actualBoundingBoxDescent || 0));
    }

    /* Jeder Buchstabe fliegt die Bahn des Schmetterlings etwas später nach */
    function drawTail() {
      var s = startText(), n = s.length;
      ctx.textAlign = 'left';
      for (var i = 0; i < n; i++) {
        if (i === n - 1 && !reduced && Math.floor(t * 2) % 2) break;
        var y = trail[Math.min(trail.length - 1, (n - i) * 5)];
        ctx.fillText(s.charAt(i), Math.round(bx * k - 6 - (n - i) * charW), Math.max(0, Y(y === undefined ? by : y)));
      }
    }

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
      ctx.clearRect(0, 0, pw, ph);
      ctx.fillStyle = ink;

      /* Hügel als 1-px-Umriss, bei Lücken bricht die Linie ab */
      var i0 = Math.floor(scroll / COL_W), prev = colAt((i0 - 1) * COL_W);
      for (var i = i0; ; i++) {
        var xl = X(i * COL_W - scroll), xr = X((i + 1) * COL_W - scroll);
        if (xl > pw) break;
        var h = colAt(i * COL_W), y0 = Y(GROUND_Y - h), y1 = Y(GROUND_Y - prev);
        if (h !== GAP) ctx.fillRect(xl, y0, xr - xl, 1);
        if ((h === GAP) !== (prev === GAP)) ctx.fillRect(xl, floorY, 1, ph - floorY);
        else if (h !== prev) ctx.fillRect(xl, Math.min(y0, y1), 1, Math.abs(y0 - y1) + 1);
        prev = h;
      }
      ctx.font = TEXT_PX + 'px ' + font;
      for (i = 0; i < blocks.length; i++) drawBlock(blocks[i]);

      /* Schaf, nach einem Sturz auf dem Rücken */
      var px = SHEEP_PX * k, x = X(sx), top = Y(GROUND_Y - hy) - 8 * px;
      var legs = air || mode === 'over' ? LEGS_AIR : (Math.floor(legT * 5) % 2 ? LEGS_B : LEGS_A);
      if (mode === 'over' && crash === 'block') {
        rows(legs, px, x, top);
        rows(BODY.slice().reverse(), px, x, top + 2 * px);
      } else {
        rows(BODY, px, x, top);
        rows(legs, px, x, top + 6 * px);
      }

      rows(Math.floor(t * 7) % 2 ? BF_HALF : BF_OPEN, fine(), X(bx), Math.max(0, Y(by)));

      /* Texte */
      ctx.textBaseline = 'top';
      if (mode === 'auto') {
        drawTail();
      } else if (mode === 'play') {
        if (note) label(note, pw, 1, 'right');
      } else {
        var retry = touch ? TEXT.retryTouch : TEXT.retryMouse, cx;
        if (k < 1) {
          cx = Math.round(Math.max(pw / 2 - 84, sx * k + 44));
          label(TEXT.over + ', ' + TEXT.best + pad(best), cx, 2, 'left');
          label(retry, cx, 20, 'left', true);
        } else {
          cx = Math.round(Math.max(pw / 2, sx + 110)) - 50;
          label(TEXT.over, cx, 12, 'left');
          label(TEXT.best + pad(best), cx, 32, 'left');
          label(retry, cx, 52, 'left', true);
        }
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
      pw = Math.max(200, Math.round(r.width));
      ph = Math.round(r.height) || 104;
      k = ph >= 100 ? 1 : 2 / 3;
      floorY = ph - (k === 1 ? 8 : 6);
      W = pw / k;
      dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(pw * dpr);
      cv.height = Math.round(ph * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      draw();
    }

    function readInk() {
      var css = getComputedStyle(root);
      ink = css.getPropertyValue('--ink').trim() || '#111';
      draw();
    }

    /* Erst auf FONT wechseln, wenn sie wirklich geladen ist: Safari behält im Canvas
       sonst die Ersatzschrift, auch nachdem die richtige da ist */
    function loadFont() {
      if (!document.fonts || !document.fonts.load) { font = FONT + ', monospace'; return; }
      document.fonts.load(TEXT_PX + 'px ' + FONT).then(function (found) {
        if (!found.length || font !== 'monospace') return;
        font = FONT + ', monospace';
        ctx.font = TEXT_PX + 'px ' + font;
        charW = ctx.measureText('0').width;
        draw();
      }, function () { /* Ersatzschrift bleibt */ });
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
      if (mode === 'play' && e.button === 0 && !onLink(e)) { held = true; jump(); }
    });
    /* iOS: ohne preventDefault erscheinen beim langen Drücken Lupe und Textauswahl */
    cv.addEventListener('touchstart', function (e) {
      if (mode === 'play' && e.cancelable) e.preventDefault();
    }, { passive: false });
    function letGo() { held = false; }
    window.addEventListener('pointerup', letGo);
    window.addEventListener('pointercancel', letGo);
    window.addEventListener('blur', letGo);
    cv.addEventListener('keyup', letGo);
    document.addEventListener('contextmenu', function (e) { if (mode === 'play' && !onLink(e)) e.preventDefault(); });
    document.addEventListener('click', function (e) {
      if (mode === 'over' && !onLink(e)) restart();
    });
    cv.addEventListener('keydown', function (e) {
      if (e.code === 'Escape' && mode !== 'auto') { toAuto(); return; }
      if (e.code !== 'Space' && e.code !== 'ArrowUp' && e.code !== 'Enter') return;
      e.preventDefault();
      if (e.repeat) return;
      if (mode === 'auto') start();
      else if (mode === 'play') { held = true; jump(); }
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

    cv.setAttribute('aria-label', 'Mini-Game: Ein Pixel-Schaf jagt einen Schmetterling. Tippen oder Leertaste startet das Spiel und lässt das Schaf über Hindernisse und Lücken springen, gedrückt halten lässt es länger fliegen.');
    cv.style.webkitTapHighlightColor = 'transparent';
    noSelect(cv, true);
    if (scoreEl) noSelect(scoreEl.parentNode, true);

    fit();
    seed();
    extend(Math.ceil(W / COL_W) + 8);
    butterfly(0);
    showScore();
    readInk();
    loadFont();
    window.addEventListener('load', loadFont); /* falls das Stylesheet der Schrift später kommt */
    requestAnimationFrame(frame);
  }

  function boot() {
    var cv = document.querySelector('canvas[data-footer-game]');
    if (cv && cv.getContext) init(cv);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
