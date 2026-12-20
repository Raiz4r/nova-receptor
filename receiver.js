/*
 * Nova's Cast receiver for the Nest Hub: a night clock, a board with the week and calendar alerts.
 * Nothing is stored or fetched here: Nova sends everything it shows over the Cast channel NS from the home
 * network, and taps go back the same way. Messages in: {t:"state", mode, rain, weather, days, hasWeek}, {t:"alert", ...},
 * {t:"close", id}, {t:"photo", id, i, n, data} (a photo in base64 pieces, kept in memory only), {t:"photos_end"}. Messages out: {t:"ready"}, {t:"done", id}, {t:"tone", ok}, {t:"rain", a:"stop"},
 * {t:"mode", mode:"night"|"board"|"exit"}, {t:"photos", a:"stop"}, {t:"photo_shown", w, h}, {t:"touch", kind, x, y} (diagnosis: did the Hub pass a touch).
 */
(function () {
  "use strict";
  var NS = "urn:x-cast:com.nova.hub";
  var $ = function (id) { return document.getElementById(id); };
  var state = { mode: null, rain: null, weather: null, days: [] };
  var alert = null; // the alert on screen: {id, level, begin}

  var context = cast.framework.CastReceiverContext.getInstance();
  function send(msg) {
    try { context.sendCustomMessage(NS, undefined, msg); } catch (e) { /* no sender connected */ }
  }

  // ---------- helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function color(c) { return /^#[0-9a-f]{6}$/i.test(c || "") ? c : "#666666"; }
  function pastel(c) { // the person's color, light, as the phone's cards
    var n = parseInt(color(c).slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return "rgba(" + r + "," + g + "," + b + ",0.22)";
  }
  function circles(box, people) {
    (people || []).slice(0, 6).forEach(function (p) {
      var a = el("span", "av", String(p.t || "").slice(0, 3));
      a.style.background = color(p.c);
      box.appendChild(a);
    });
  }
  function hm(d) {
    return new Intl.DateTimeFormat("es-MX", { hour: "numeric", minute: "2-digit", hour12: true }).format(d)
      .replace(/\s?([ap])\.?\s?m\.?/i, "");
  }
  function longDate(d) {
    return new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long" }).format(d);
  }
  function rainLine(r) {
    if (!r || !r.playing) return "";
    return "Lluvia" + (r.until ? " hasta las " + r.until : "");
  }

  // The Hub's fonts have no color emoji (the weather showed as boxes): the gateway's emoji become drawn icons.
  var SVGNS = "http://www.w3.org/2000/svg";
  var SUN = '<circle cx="12" cy="12" r="4.5" fill="#FFC94D"/><g stroke="#FFC94D" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></g>';
  var CLOUD = '<path d="M7 19h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6-1.4A4.6 4.6 0 0 0 7 19z" fill="#D5DEE7"/>';
  var CLOUD_SMALL = '<path d="M9 18h9a3.3 3.3 0 0 0 .3-6.6 4.6 4.6 0 0 0-8.8-1.2A3.9 3.9 0 0 0 9 18z" fill="#D5DEE7"/>';
  var DROPS = '<g stroke="#6FB6FF" stroke-width="2" stroke-linecap="round"><path d="M8 20l-1 2.5M12 20l-1 2.5M16 20l-1 2.5"/></g>';
  var FLAKES = '<g fill="#FFFFFF"><circle cx="8" cy="21.5" r="1.2"/><circle cx="12" cy="22.5" r="1.2"/><circle cx="16" cy="21.5" r="1.2"/></g>';
  var BOLT = '<path d="M12.5 15l-3 4.5h2.5l-1.5 4 4.5-5.5h-2.6l1.6-3z" fill="#FFC94D"/>';
  var FOG = '<g stroke="#C3CDD6" stroke-width="2" stroke-linecap="round"><path d="M4 9h16M6 13h12M4 17h16"/></g>';
  var ICONS = {
    sun: SUN,
    partly: '<g transform="translate(-3 -3) scale(.8)">' + SUN + '</g>' + CLOUD_SMALL,
    cloud: CLOUD,
    fog: FOG,
    showers: '<g transform="translate(-3 -4) scale(.75)">' + SUN + '</g><g transform="translate(0 -3)">' + CLOUD_SMALL + '</g>' + DROPS,
    rain: '<g transform="translate(0 -3)">' + CLOUD + '</g>' + DROPS,
    storm: '<g transform="translate(0 -4)">' + CLOUD + '</g>' + BOLT,
    snow: '<g transform="translate(0 -3)">' + CLOUD + '</g>' + FLAKES,
    warn: '<path d="M12 2.5L1.8 20.5h20.4z" fill="#FFFFFF"/><path d="M12 9v6" stroke="#B71C1C" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="18" r="1.4" fill="#B71C1C"/>',
  };
  var EMOJI_ICON = { "☀": "sun", "🌤": "partly", "⛅": "partly", "🌥": "partly", "☁": "cloud", "🌫": "fog",
    "🌦": "showers", "🌧": "rain", "⛈": "storm", "🌩": "storm", "❄": "snow", "🌨": "snow" };
  function iconKey(emoji) {
    var e = String(emoji || "").replace(/\uFE0F/g, "");
    return EMOJI_ICON[e] || (e ? "cloud" : null);
  }
  function icon(key, size) {
    var s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("width", size); s.setAttribute("height", size);
    s.setAttribute("class", "ic");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[key] || "";
    return s;
  }

  // ---------- screens ----------
  function show(mode) {
    $("night").hidden = mode !== "night";
    $("board").hidden = mode !== "board";
  }

  function tick() {
    var now = new Date();
    $("nightClock").textContent = hm(now);
    $("nightDate").textContent = longDate(now);
    $("boardClock").textContent = hm(now);
    $("photoClock").textContent = hm(now);
    var pd = shortDate(now);
    if ($("photoDate").textContent !== pd) $("photoDate").textContent = pd;
    $("boardDate").textContent = longDate(now);
    var r = rainLine(state.rain);
    ["nightRain", "boardRain"].forEach(function (id) {
      var b = $(id);
      if (b.dataset.t !== r) {
        b.dataset.t = r; b.textContent = "";
        if (r) { b.appendChild(icon("rain", 30)); b.appendChild(el("span", null, r)); }
      }
      b.hidden = !r;
    });
    $("nightRainStop").hidden = !r;
    if (alert) leftTime();
  }
  function drift() { // a few pixels every minute so the night clock never burns in
    var box = $("nightBox");
    box.style.left = (46 + Math.random() * 8) + "%";
    box.style.top = (38 + Math.random() * 10) + "%";
  }

  function renderBoard() {
    var w = state.weather, wb = $("boardWeather");
    wb.textContent = "";
    if (w && w.today) {
      var top = el("div", "wnow");
      var k = iconKey(w.today.emoji);
      if (k) top.appendChild(icon(k, 44));
      top.appendChild(el("span", null, w.today.sky || ""));
      wb.appendChild(top);
      wb.appendChild(el("div", null, "Máx " + w.today.hi + "° · Mín " + w.today.lo + "°"
        + (w.today.rain_pct != null ? " · lluvia " + w.today.rain_pct + "%" : "")));
    }
    // Every day Nova sends (8), each with its events, compact; the list scrolls when it is longer than the screen.
    var box = $("boardDays");
    box.textContent = "";
    (state.days || []).forEach(function (d, i) {
      var day = el("div", "day" + (i === 0 ? " today" : ""));
      var head = el("h2");
      head.appendChild(el("span", null, d.label || ""));
      if (d.weather) {
        var k = iconKey(d.weather.emoji);
        if (k) head.appendChild(icon(k, 26));
        head.appendChild(el("span", "hl", d.weather.hi + "°/" + d.weather.lo + "°"));
      }
      var evs = d.events || [];
      // No week from the phones yet (the mini PC just restarted): not "Sin eventos", which would be wrong.
      if (!evs.length) head.appendChild(el("span", "none", state.hasWeek === false ? "Cargando citas…" : "Sin eventos"));
      day.appendChild(head);
      evs.forEach(function (e) {
        var row = el("div", "ev" + (e.holiday ? " holiday" : ""));
        var c = (e.people && e.people[0] && e.people[0].c) || "#888888";
        row.style.borderLeftColor = color(c);
        row.style.background = pastel(c);
        row.appendChild(el("span", "tm", e.allDay ? "Todo el día" : (e.time || "")));
        row.appendChild(el("span", "ti", e.title || ""));
        if (e.level === "urgent") row.appendChild(el("span", "lv urgent", "URGENTE"));
        else if (e.level === "important") row.appendChild(el("span", "lv important", "!"));
        var ppl = el("span"); circles(ppl, e.people); row.appendChild(ppl);
        day.appendChild(row);
      });
      box.appendChild(day);
    });
    moreHint();
  }
  function moreHint() { // "▼ más días" while part of the week is below the bottom edge
    var box = $("boardDays");
    $("boardMore").hidden = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
  }

  // ---------- photos ----------
  var WD = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  var MO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function shortDate(d) { return WD[d.getDay()] + " " + d.getDate() + " " + MO[d.getMonth()]; } // "dom 20 dic"
  function renderPhotoWeather() { // the temperature now (today's high when there is none) with its icon
    var b = $("photoWx"), w = state.weather;
    b.textContent = "";
    if (!w) return;
    var src = w.now || (w.today ? { emoji: w.today.emoji, temp: w.today.hi } : null);
    if (!src || src.temp == null) return;
    var k = iconKey(src.emoji);
    if (k) b.appendChild(icon(k, 26));
    b.appendChild(el("span", null, src.temp + "°"));
  }

  var pieces = { id: null, parts: [] };
  function photoPiece(m) {
    if (state.mode !== "board") return;
    if (pieces.id !== m.id) pieces = { id: m.id, parts: [] };
    pieces.parts[m.i] = m.data;
    var have = 0;
    for (var k = 0; k < m.n; k++) if (pieces.parts[k]) have++;
    if (have < m.n) return;
    var img = $("photoImg");
    img.onload = function () {
      $("photo").hidden = false;
      requestAnimationFrame(function () { $("photo").classList.add("on"); });
      send({ t: "photo_shown", w: img.naturalWidth, h: img.naturalHeight }); // for nova-media's log (sizes only)
    };
    img.src = "data:image/jpeg;base64," + pieces.parts.join("");
    pieces = { id: null, parts: [] };
  }
  function hidePhoto() {
    $("photo").classList.remove("on");
    setTimeout(function () { if (!$("photo").classList.contains("on")) { $("photo").hidden = true; $("photoImg").removeAttribute("src"); } }, 800);
  }
  function photoTap(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if ($("photo").hidden) return;
    hidePhoto();
    send({ t: "photos", a: "stop" });
  }
  $("photo").addEventListener("pointerdown", photoTap, true);
  $("photo").addEventListener("click", photoTap, true);

  function applyState(s) {
    state.mode = s.mode === "night" || s.mode === "board" ? s.mode : null;
    state.rain = s.rain || null;
    state.weather = s.weather || null;
    renderPhotoWeather();
    state.days = Array.isArray(s.days) ? s.days : [];
    state.hasWeek = s.hasWeek; // false: the calendar has not reached the mini PC yet
    renderBoard();
    tick();
    show(state.mode);
    if (state.mode !== "board") hidePhoto();
  }

  // ---------- alert ----------
  function leftTime() {
    var m = Math.round((alert.begin - Date.now()) / 60000), t;
    if (m >= 60) { var h = Math.floor(m / 60), r = m % 60; t = "en " + h + " h" + (r ? " " + r + " min" : ""); }
    else if (m > 0) t = "en " + m + " min";
    else if (m > -5) t = "ya empezó";
    else t = "empezó hace " + (-m) + " min";
    $("alertLeft").textContent = "· " + t;
  }
  function playTone(level) {
    var a = $(level === "urgent" ? "toneUrgent" : "toneImportant");
    a.volume = 1;
    a.currentTime = 0;
    var p = a.play();
    if (p && p.then) p.then(function () { send({ t: "tone", ok: true }); },
      function (e) { send({ t: "tone", ok: false, err: String(e && e.name) }); });
  }
  function showAlert(a) {
    alert = { id: String(a.id || ""), level: a.level === "urgent" ? "urgent" : "important", begin: Number(a.begin) || Date.now() };
    var box = $("alert");
    box.className = alert.level;
    var tag = $("alertTag"); tag.textContent = "";
    if (alert.level === "urgent") tag.appendChild(icon("warn", 30));
    tag.appendChild(el("span", null, alert.level === "urgent" ? "URGENTE" : "IMPORTANTE"));
    $("alertTitle").textContent = a.title || "";
    $("alertTime").textContent = a.time || "";
    $("alertDone").textContent = "Listo";
    var ppl = $("alertPeople"); ppl.textContent = ""; circles(ppl, a.people); ppl.hidden = !(a.people && a.people.length);
    leftTime();
    box.hidden = false;
    if (a.tone !== false) playTone(alert.level);
  }
  function hideAlert() {
    $("alert").hidden = true;
    $("alert").className = "";
    alert = null;
  }
  function done(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (!alert || alert.closing) return;
    alert.closing = true;
    $("alertDone").textContent = "Listo ✓";
    $("alert").classList.add("bye");
    send({ t: "done", id: alert.id });
    var id = alert.id;
    setTimeout(function () { if (alert && alert.id === id) hideAlert(); }, 400);
  }
  ["pointerdown", "touchstart", "mousedown", "click"].forEach(function (t) {
    $("alert").addEventListener(t, done, { capture: true, passive: false });
  });
  // Every first touch of a gesture is told to Nova (only its kind and the screen part, for the log): this is how we
  // know whether the Hub passes touches to the page at all.
  var lastTouch = 0;
  ["pointerdown", "touchstart", "mousedown"].forEach(function (t) {
    document.addEventListener(t, function (e) {
      var now = Date.now();
      if (now - lastTouch < 300) return;
      lastTouch = now;
      var p = (e.touches && e.touches[0]) || e;
      send({ t: "touch", kind: t, x: Math.round(p.clientX || 0), y: Math.round(p.clientY || 0) });
    }, true);
  });
  $("boardDays").addEventListener("scroll", moreHint, { passive: true });
  tap("boardMore", function () { var b = $("boardDays"); b.scrollBy({ top: b.clientHeight * 0.8, behavior: "smooth" }); });

  // ---------- buttons ----------
  function tap(id, fn) {
    $(id).addEventListener("click", function (e) { e.stopPropagation(); fn(); });
  }
  tap("nightRainStop", function () { send({ t: "rain", a: "stop" }); });
  tap("nightToBoard", function () { send({ t: "mode", mode: "board" }); applyState(Object.assign({}, state, { mode: "board" })); });
  tap("boardToNight", function () { send({ t: "mode", mode: "night" }); applyState(Object.assign({}, state, { mode: "night" })); });
  tap("boardClose", function () { send({ t: "mode", mode: "exit" }); });

  // ---------- Cast ----------
  context.addCustomMessageListener(NS, function (ev) {
    var m = ev.data || {};
    if (typeof m === "string") { try { m = JSON.parse(m); } catch (e) { return; } }
    if (m.t === "state") applyState(m);
    else if (m.t === "alert") showAlert(m);
    else if (m.t === "photo") photoPiece(m);
    else if (m.t === "photos_end") hidePhoto();
    else if (m.t === "close" && alert && (!m.id || m.id === alert.id)) hideAlert();
  });
  context.addEventListener(cast.framework.system.EventType.SENDER_CONNECTED, function () { send({ t: "ready" }); });

  // Touch on a Nest Hub (2026-12-20: taps on "Listo" did nothing): Google's docs put the flag in uiConfig (it was at the
  // top of the options, where it is ignored), and the Hub hands touches to a Cast app only while it has a media
  // session, with its own invisible <touch-controls> layer on top. So: the flag in uiConfig, a hidden
  // <cast-media-player>, a blank 1×1 picture loaded as the media (renewed every 9 min) and that layer hidden.
  var options = new cast.framework.CastReceiverOptions();
  options.customNamespaces = {};
  options.customNamespaces[NS] = cast.framework.system.MessageType.JSON;
  options.disableIdleTimeout = true; // stay until Nova (or "Hey Google, para") closes it
  options.touchScreenOptimizedApp = true;
  var ui = new cast.framework.ui.UiConfig();
  ui.touchScreenOptimizedApp = true;
  options.uiConfig = ui;
  options.statusText = "Nova";
  function hideTouchLayer() {
    var els = document.querySelectorAll("touch-controls");
    for (var i = 0; i < els.length; i++) els[i].style.display = "none";
  }
  new MutationObserver(hideTouchLayer).observe(document.documentElement, { childList: true, subtree: true });
  context.start(options);
  hideTouchLayer();
  function blankMedia() {
    try {
      var req = new cast.framework.messages.LoadRequestData();
      req.media = new cast.framework.messages.MediaInformation();
      req.media.contentId = req.media.contentUrl = new URL("blank.png", location.href).href;
      req.media.contentType = "image/png";
      req.media.streamType = cast.framework.messages.StreamType.NONE;
      req.autoplay = true;
      context.getPlayerManager().load(req).catch(function (e) { send({ t: "touch", kind: "media_error", err: String(e && (e.type || e.reason || e)) }); });
    } catch (e) { send({ t: "touch", kind: "media_error", err: String(e && e.message) }); }
  }
  setTimeout(blankMedia, 1000);
  setInterval(blankMedia, 9 * 60 * 1000);

  tick(); drift();
  setInterval(tick, 5000);
  setInterval(drift, 60000);
})();
