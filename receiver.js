/*
 * Nova's Cast receiver for the Nest Hub: a night clock, a board with the week and calendar alerts.
 * Nothing is stored or fetched here: Nova sends everything it shows over the Cast channel NS from the home
 * network, and taps go back the same way. Messages in: {t:"state", mode, rain, weather, days}, {t:"alert", ...},
 * {t:"close", id}. Messages out: {t:"ready"}, {t:"done", id}, {t:"tone", ok}, {t:"rain", a:"stop"},
 * {t:"mode", mode:"night"|"board"|"exit"}.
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
    return "🌧 Lluvia" + (r.until ? " hasta las " + r.until : "");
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
    $("boardDate").textContent = longDate(now);
    var r = rainLine(state.rain);
    $("nightRain").textContent = r; $("nightRain").hidden = !r; $("nightRainStop").hidden = !r;
    $("boardRain").textContent = r; $("boardRain").hidden = !r;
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
      wb.appendChild(el("div", null, (w.today.emoji || "") + " " + (w.today.sky || "")));
      wb.appendChild(el("div", null, "Máx " + w.today.hi + "° · Mín " + w.today.lo + "°"
        + (w.today.rain_pct != null ? " · lluvia " + w.today.rain_pct + "%" : "")));
    }
    var box = $("boardDays");
    box.textContent = "";
    var lines = 0, MAX = 11; // what fits on the Hub's 1024×600 without scrolling
    (state.days || []).forEach(function (d, i) {
      if (lines >= MAX) return;
      var day = el("div", "day" + (i === 0 ? " today" : ""));
      var head = d.label || "";
      if (d.weather) head += "  " + (d.weather.emoji || "") + " " + d.weather.hi + "°/" + d.weather.lo + "°";
      day.appendChild(el("h2", null, head));
      lines++;
      var evs = d.events || [];
      if (!evs.length && i === 0) { day.appendChild(el("div", "none", "Sin eventos")); lines++; }
      var shown = 0;
      evs.forEach(function (e) {
        if (lines >= MAX) return;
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
        lines++; shown++;
      });
      if (shown < evs.length) day.appendChild(el("span", "more", "+" + (evs.length - shown) + " más"));
      if (evs.length || i === 0) box.appendChild(day);
    });
  }

  function applyState(s) {
    state.mode = s.mode === "night" || s.mode === "board" ? s.mode : null;
    state.rain = s.rain || null;
    state.weather = s.weather || null;
    state.days = Array.isArray(s.days) ? s.days : [];
    renderBoard();
    tick();
    show(state.mode);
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
    $("alertTag").textContent = alert.level === "urgent" ? "⚠ URGENTE" : "● IMPORTANTE";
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
  $("alert").addEventListener("pointerdown", done, true);
  $("alert").addEventListener("click", done, true);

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
    else if (m.t === "close" && alert && (!m.id || m.id === alert.id)) hideAlert();
  });
  context.addEventListener(cast.framework.system.EventType.SENDER_CONNECTED, function () { send({ t: "ready" }); });

  var options = new cast.framework.CastReceiverOptions();
  options.customNamespaces = {};
  options.customNamespaces[NS] = cast.framework.system.MessageType.JSON;
  options.disableIdleTimeout = true; // no media here: stay until Nova (or "Hey Google, para") closes it
  options.skipPlayersLoad = true;
  options.touchScreenOptimizedApp = true;
  options.statusText = "Nova";
  context.start(options);

  tick(); drift();
  setInterval(tick, 5000);
  setInterval(drift, 60000);
})();
