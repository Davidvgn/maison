/* ================================================================
   Page des parents : donner une tâche ponctuelle (ponctuel.html).
   On choisit une tâche (parmi celles déjà données, dans la liste des tâches de la maison,
   ou une nouvelle), un ou plusieurs jours (calendrier), un ou plusieurs enfants.
   Données : /extra/<jour>/<enfant>_<id> = "1|libellé" (voir sync.js, chores-core.js).
   Chaque tâche donnée est gardée, comme un article des courses, pour la redonner vite :
   /config/ponctuel/<id> = "1|libellé" (1 = avant l'écran la dernière fois), la plus récente d'abord.
   La tâche apparaît le jour dit dans « En plus aujourd'hui » chez l'enfant et sur la tablette.
   Une tâche déjà donnée ce jour-là (ou déjà dans sa journée) peut être redonnée, après
   confirmation : l'enfant la voit à part (« 2e fois aujourd'hui »), même s'il a fait la première.
   JavaScript ancien (ES5).
   ================================================================ */
(function(){
  "use strict";

  var S = window.Sync, H = window.Shop, C = window.Chores, K = window.CHILDREN || {};
  var KIDS = ["jeremy", "liam", "nina"];

  function $(id){ return document.getElementById(id); }
  function el(tag, cls, text){
    var e = document.createElement(tag);
    if(cls) e.className = cls;
    if(text != null) e.textContent = text;
    return e;
  }
  function qs(name){
    var m = new RegExp("[?&]" + name + "=([^&]*)").exec(location.search);
    if(!m) return null;
    try{ return decodeURIComponent(m[1]); }catch(e){ return null; }
  }
  function go(href){ location.href = href; }
  function link(text, href){
    var a = el("a", null, text); a.href = href;
    a.onclick = function(e){ if(e && e.preventDefault) e.preventDefault(); go(href); };
    return a;
  }
  function btn(text, cls, fn){
    var b = el("button", "btn" + (cls ? " " + cls : ""), text); b.type = "button"; b.onclick = fn;
    return b;
  }
  function has(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function cap(s){ s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  function kidName(k){ return (K[k] && K[k].name) || cap(k); }

  var backRaw = qs("back") || "";
  var back = /^[A-Za-z0-9_.\-]+\.html(\?[A-Za-z0-9_=&:%.\-]*)?$/.test(backRaw) ? backRaw : "index.html";
  $("back").onclick = function(){ go(back); };

  // ---- Qui a le droit d'être ici ? ----
  var gate = $("gate"), app = $("app");
  function stop(parts){
    var m = el("div", "msg");
    for(var i = 0; i < parts.length; i++) m.appendChild(typeof parts[i] === "string" ? document.createTextNode(parts[i]) : parts[i]);
    gate.innerHTML = ""; gate.appendChild(m); app.style.display = "none";
  }
  if(!S || !H || !C){
    stop([window.LOAD_FAILED ? "La page n'a pas pu se charger entièrement : recharge-la." : "La synchronisation n'a pas pu démarrer."]);
    return;
  }
  // Tablette marquée « partagée avec les enfants » mais code parent pas chargé : la page reste fermée
  var marked = false;
  try{ marked = !!localStorage.getItem("maison:partage"); }catch(eMark){}
  if(marked && !window.ParentLock){ stop(["La page n'a pas pu se charger entièrement : recharge-la."]); return; }
  if(!S.enabled){
    stop([window.LOAD_FAILED ? "La page n'a pas pu se charger entièrement : recharge-la." : "La synchronisation n'est pas configurée sur ce site."]);
    return;
  }
  if(!S.account()){ stop(["Cet appareil n'est pas connecté. ", link("Connecter cet appareil", "connexion.html")]); return; }
  if(!H.isParent()){ stop(["Cette page est réservée aux parents."]); return; }
  gate.innerHTML = "";
  app.style.display = "block";

  // ---- État de l'écran ----
  var today = new Date(), todayStr = C.ymd(today), startedAt = Date.now();
  var ui = {dates: {}, kids: {}, month: new Date(today.getFullYear(), today.getMonth(), 1), showLib: false, confirm: null, dayTouched: false,
            again: null, againAt: 0, renaming: null, renameText: ""};
  ui.dates[todayStr] = 1;
  var flashText = "", flashTimer = null, confirmTimer = null, armedAt = 0, addAt = 0, pruned = false, seeded = false, againTimer = null;

  function flash(text){
    flashText = text;
    if(flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(function(){ flashText = ""; flashTimer = null; renderStatus(); }, 6000);
    renderStatus();
  }
  function renderStatus(){
    var s = flashText || H.status(), box = $("status");
    box.className = s ? "msg show" : "msg";
    box.textContent = s || "";
  }

  // ---- Dates ----
  function parseDay(str){ var p = str.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDaysTo(d, n){ return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function dayText(str){
    var d = parseDay(str), name = C.DAY_NAMES[d.getDay()] + " " + d.getDate() + " " + C.MONTHS[d.getMonth()];
    if(str === todayStr) return "Aujourd'hui · " + name;
    if(str === C.ymd(addDaysTo(today, 1))) return "Demain · " + name;
    return cap(name);
  }
  function shortDay(str){ var d = parseDay(str); return C.DAY_NAMES[d.getDay()].slice(0, 3) + " " + d.getDate() + "/" + (d.getMonth() + 1); }
  function nextDow(dow){
    for(var i = 0; i < 7; i++){ var d = addDaysTo(today, i); if(d.getDay() === dow) return C.ymd(d); }
    return todayStr;
  }
  function pickedDays(){ var out = [], k; for(k in ui.dates){ if(has(ui.dates, k)) out.push(k); } out.sort(); return out; }
  function pickedKids(){ return KIDS.filter(function(k){ return ui.kids[k]; }); }

  // ---- Tâches : la liste de la maison + celles déjà données ----
  var libCache = null;
  function library(){
    if(libCache) return libCache;
    var seen = {}, all = [], i, d, tm, groups = [];
    for(i = 0; i < 14; i++){
      d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 12, 0, 0);
      tm = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12, 0, 0);
      KIDS.forEach(function(k){
        if(!K[k]) return;
        C.buildTasks(K[k], d, tm).forEach(function(t){
          var label = t.raw || t.label;   // libellé tel qu'écrit (ceux des réglages sont échappés pour l'affichage)
          if(t.block === "maison" || t.block === "ponctuel") return;
          if(/manager|retour de|Vérifier la fenêtre de/i.test(label)) return;   // tâches propres au duo Jérémy / Liam
          if(seen[label]) return;
          seen[label] = 1;
          all.push({label: label, block: t.block});
        });
      });
    }
    C.BLOCKS.forEach(function(b){
      var items = all.filter(function(x){ return x.block === b.key; });
      if(items.length) groups.push({title: b.emoji + " " + b.title, items: items});
    });
    libCache = groups;
    return groups;
  }
  // Tâches ponctuelles dans la base : jour -> id -> {id, label, must, kids}
  function entries(){
    var days = S.groups("extra"), res = {}, i, g, k, m, v, p, e, day;
    for(i = 0; i < days.length; i++){
      day = days[i];
      if(!/^\d\d\d\d-\d\d-\d\d$/.test(day)) continue;
      g = S.getGroup("extra", day);
      for(k in g){
        if(!has(g, k)) continue;
        m = /^(jeremy|liam|nina)_([a-z0-9]+)$/.exec(k);
        if(!m) continue;
        v = String(g[k]); p = v.indexOf("|");
        if(!res[day]) res[day] = {};
        e = res[day][m[2]];
        if(!e) e = res[day][m[2]] = {id: m[2], label: p === 1 ? v.slice(2) : v, must: !(p === 1 && v.charAt(0) === "0"), kids: []};
        e.kids.push(m[1]);
      }
    }
    return res;
  }
  // ---- Les tâches ponctuelles gardées (comme le catalogue des courses) ----
  function saved(){   // [{id, label, must}], la plus récente d'abord
    var g = S.getGroup("config", "ponctuel"), out = [], k, v, p;
    for(k in g){
      if(!has(g, k) || k === MARK_ID) continue;   // la marque de la reprise n'est pas une tâche
      v = String(g[k]); p = v.indexOf("|");
      if(p === 1 && v.length > 2) out.push({id: k, label: v.slice(2), must: v.charAt(0) !== "0"});
    }
    out.sort(function(a, b){ return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0); });
    return out;
  }
  function findSaved(label){
    var n = H.norm(label), all = saved(), i;
    for(i = 0; i < all.length; i++){ if(H.norm(all[i].label) === n) return all[i]; }
    return null;
  }
  // Une tâche donnée passe (ou repasse) en tête de la liste gardée, avec le choix « avant l'écran » de cette fois-ci
  function remember(label, must){
    if(!S.known("config")) return;
    var old = findSaved(label);
    if(old) S.setConfig("ponctuel", old.id, null);
    S.setConfig("ponctuel", newId(), (must ? "1" : "0") + "|" + label);
  }
  // Première ouverture après la mise à jour : les tâches données ces 15 derniers jours rejoignent la liste gardée.
  // Une seule fois pour toute la famille : une marque est posée dans la base (et sur l'appareil), et la reprise ne se fait
  // que si la liste gardée est vide dans la base (pas seulement dans la copie de l'appareil). Une tâche supprimée
  // ou renommée de la liste ne revient donc jamais, depuis aucun appareil.
  // Pour chaque tâche, c'est la dernière fois qu'elle a été donnée qui compte (sa place en tête, son « avant l'écran »).
  var SEED_K = "maison:ponctuel:reprise", MARK_ID = "repris";
  function seed(){
    if(seeded || !S.fresh("config") || !S.fresh("extra")) return;
    seeded = true;
    if(has(S.getGroup("config", "ponctuel"), MARK_ID)) return;   // déjà faite, ici ou sur un autre appareil
    var local = false;
    try{ local = !!localStorage.getItem(SEED_K); localStorage.setItem(SEED_K, "1"); }catch(e0){ local = true; }
    var empty = !saved().length;
    S.setConfig("ponctuel", MARK_ID, "0|reprise faite");
    if(local || !empty) return;
    var res = entries(), list = [], d, id, i, e, have = {};
    for(d in res){ if(has(res, d)){ for(id in res[d]){ if(has(res[d], id)) list.push(res[d][id]); } } }
    list.sort(function(a, b){ return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0); });   // la dernière donnée d'abord (l'identifiant commence par l'heure)
    for(i = 0; i < list.length; i++){
      e = list[i];
      if(have[H.norm(e.label)]) continue;
      have[H.norm(e.label)] = 1;
      S.setConfig("ponctuel", e.id, (e.must ? "1" : "0") + "|" + e.label);
    }
  }
  function keys(o){ var out = [], k; for(k in o){ if(has(o, k)) out.push(k); } return out; }

  function pastLabels(){   // les plus récentes d'abord (jour le plus récent, puis dernier créé)
    var res = entries(), seen = {}, out = [], days = [], d, i, ids, id, j;
    for(d in res){ if(has(res, d)) days.push(d); }
    days.sort().reverse();
    for(i = 0; i < days.length; i++){
      ids = [];
      for(id in res[days[i]]){ if(has(res[days[i]], id)) ids.push(id); }
      ids.sort().reverse();
      for(j = 0; j < ids.length; j++){
        var l = res[days[i]][ids[j]].label;
        if(!seen[l]){ seen[l] = 1; out.push(l); }
      }
    }
    return out;
  }
  var MAXLEN = 80;
  function cleanLabel(t){
    var s = String(t).replace(/[|<>\r\n\t]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    return cap(s);   // la longueur est contrôlée par add(), jamais coupée en silence
  }
  function pick(label){
    $("label").value = label;
    var s = findSaved(label);
    if(s) $("must").checked = s.must;   // comme la dernière fois qu'elle a été donnée
    ui.showLib = false;
    resetAgain();
    renderSugg(); renderLib();
  }

  // ---- 1 · La tâche ----
  function renderSugg(){
    var box = $("sugg"), v = H.norm($("label").value).replace(/^\s+|\s+$/g, ""), list = [], seen = {};
    box.innerHTML = "";
    function add(label){ var n = H.norm(label); if(!seen[n]){ seen[n] = 1; list.push(label); } }
    if(v){
      saved().forEach(function(s){ if(H.norm(s.label).indexOf(v) !== -1) add(s.label); });
      pastLabels().forEach(function(l){ if(H.norm(l).indexOf(v) !== -1) add(l); });
      library().forEach(function(g){ g.items.forEach(function(x){ if(H.norm(x.label).indexOf(v) !== -1) add(x.label); }); });
    } else {
      saved().slice(0, 8).forEach(function(s){ add(s.label); });
      if(list.length < 8) pastLabels().forEach(function(l){ if(list.length < 8) add(l); });
    }
    if(!list.length) return;
    box.appendChild(el("div", "sec", v ? "Ça ressemble à" : "Déjà données"));
    var wrap = el("div", "chips");
    list.slice(0, v ? 8 : 8).forEach(function(l){ wrap.appendChild(btn(l, "chip", function(){ pick(l); })); });
    box.appendChild(wrap);
  }
  function renderLib(){
    var box = $("lib");
    box.innerHTML = "";
    $("libBtn").textContent = ui.showLib ? "Fermer la liste" : "📋 Choisir dans la liste des tâches";
    if(!ui.showLib) return;
    var scroll = el("div", "libbox"), mine = saved();
    if(mine.length){
      scroll.appendChild(el("div", "sec", "⭐ Déjà données (" + mine.length + ")"));
      mine.forEach(function(s){
        var r = el("div", "libitem", s.label);
        r.onclick = function(){ pick(s.label); };
        scroll.appendChild(r);
      });
    }
    library().forEach(function(g){
      scroll.appendChild(el("div", "sec", g.title));
      g.items.forEach(function(x){
        var r = el("div", "libitem", x.label);
        r.onclick = function(){ pick(x.label); };
        scroll.appendChild(r);
      });
    });
    box.appendChild(scroll);
  }

  // ---- 2 · Le jour (calendrier) ----
  function toggleDay(str){
    if(str < todayStr) return;
    if(!ui.dayTouched){ ui.dayTouched = true; ui.dates = {}; }   // « Aujourd'hui » n'était qu'un choix par défaut : le premier jour choisi le remplace
    if(ui.dates[str]) delete ui.dates[str]; else ui.dates[str] = 1;
    renderQuick(); renderCal(); renderPicked();
  }
  function renderQuick(){
    var box = $("quick"); box.innerHTML = "";
    var seenQ = {};
    [["Aujourd'hui", todayStr], ["Demain", C.ymd(addDaysTo(today, 1))], ["Samedi", nextDow(6)], ["Dimanche", nextDow(0)]].forEach(function(q){
      if(seenQ[q[1]]) return;   // le samedi, « Samedi » serait « Aujourd'hui » : une seule puce par jour
      seenQ[q[1]] = 1;
      var on = !!ui.dates[q[1]];
      box.appendChild(btn(q[0], "chip" + (on ? " on" : ""), function(){
        var d = parseDay(q[1]); ui.month = new Date(d.getFullYear(), d.getMonth(), 1);
        toggleDay(q[1]);
      }));
    });
  }
  function renderCal(){
    var box = $("cal"); box.innerHTML = "";
    var y = ui.month.getFullYear(), mo = ui.month.getMonth();
    var head = el("div", "cal-head");
    var prev = btn("◀", "sm ghost", function(){ ui.month = new Date(y, mo - 1, 1); renderCal(); });
    var curMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    if(ui.month.getTime() <= curMonth.getTime()) prev.disabled = true;
    var nextBtn = btn("▶", "sm ghost", function(){ ui.month = new Date(y, mo + 1, 1); renderCal(); });
    if(ui.month.getTime() >= new Date(today.getFullYear(), today.getMonth() + 6, 1).getTime()) nextBtn.disabled = true;
    head.appendChild(prev);
    head.appendChild(el("div", "cal-title", cap(C.MONTHS[mo]) + " " + y));
    head.appendChild(nextBtn);
    box.appendChild(head);
    var grid = el("div", "cal-grid"), i;
    ["L", "M", "M", "J", "V", "S", "D"].forEach(function(n){ grid.appendChild(el("div", "cal-dow", n)); });
    var first = new Date(y, mo, 1), offset = (first.getDay() + 6) % 7, count = new Date(y, mo + 1, 0).getDate();
    for(i = 0; i < offset; i++) grid.appendChild(el("div", "cal-empty", ""));
    for(i = 1; i <= count; i++){
      (function(day){
        var str = C.ymd(new Date(y, mo, day)), past = str < todayStr;
        var cell = el("button", "cal-day" + (ui.dates[str] ? " sel" : "") + (str === todayStr ? " today" : ""), String(day));
        cell.type = "button"; cell.disabled = past;
        cell.onclick = function(){ toggleDay(str); };
        grid.appendChild(cell);
      })(i);
    }
    box.appendChild(grid);
  }
  function renderPicked(){
    var d = pickedDays();
    $("picked").textContent = d.length ? "Jours choisis : " + d.map(shortDay).join(", ") : "Aucun jour choisi : appuie sur un jour du calendrier.";
  }

  // ---- 3 · Les enfants ----
  function renderWho(){
    var box = $("who"); box.innerHTML = "";
    KIDS.forEach(function(k){
      var b = btn(kidName(k), "chip kid" + (ui.kids[k] ? " on" : ""), function(){ if(ui.kids[k]) delete ui.kids[k]; else ui.kids[k] = 1; renderWho(); });
      if(ui.kids[k] && K[k] && K[k].color){ b.style.background = K[k].color; b.style.borderColor = K[k].color; }
      box.appendChild(b);
    });
    var all = pickedKids().length === KIDS.length;
    box.appendChild(btn("Les 3", "chip" + (all ? " on" : ""), function(){
      if(all) ui.kids = {}; else KIDS.forEach(function(k){ ui.kids[k] = 1; });
      renderWho();
    }));
  }

  // ---- Ajout ----
  function newId(){ return Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  // Paires (jour, enfant) écrites par cette page puis retirées : elles ne comptent pas dans la vérification
  var removed = {};
  function checkSaved(pairs, id){
    setTimeout(function(){
      var live = pairs.filter(function(p){ return !removed[p[0] + "/" + p[1] + "_" + id]; }), ok = false, i;
      if(!live.length) return;   // tout a été retiré entre-temps : rien à vérifier
      for(i = 0; i < live.length && !ok; i++){ if(has(S.getGroup("extra", live[i][0]), live[i][1] + "_" + id)) ok = true; }
      if(!ok) flash("La base n'a pas gardé la tâche (règle /extra pas publiée ?). Réessaie, ou préviens-moi.");
    }, 5000);
  }
  // Ce que cet enfant a déjà ce jour-là, par libellé (sans majuscules ni accents) :
  // "journee" (sa journée habituelle) ou "ponctuel" (tâche ponctuelle déjà donnée)
  function haveOn(day, kid){
    var set = {}, d = parseDay(day), noon = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
    var next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12, 0, 0), res = entries(), id, e;
    if(K[kid]){ C.buildTasks(K[kid], noon, next).forEach(function(t){ set[H.norm(t.raw || t.label)] = "journee"; }); }
    if(res[day]){ for(id in res[day]){ if(has(res[day], id)){ e = res[day][id]; if(e.kids.indexOf(kid) !== -1) set[H.norm(e.label)] = "ponctuel"; } } }
    return set;
  }
  function dayChanged(){ return C.ymd(new Date()) !== todayStr; }
  // « Redonner quand même » : le premier appui avertit, le second (dans les 10 s, pour la même tâche) ajoute
  function resetAgain(){
    ui.again = null;
    if(againTimer){ clearTimeout(againTimer); againTimer = null; }
    var b = $("add"); if(b){ b.textContent = "Ajouter la tâche"; b.className = "btn ok big"; }
  }
  function add(){
    var n = Date.now();
    if(n - addAt < 1500) return;   // double appui
    if(dayChanged()){ flash("Un nouveau jour a commencé : la page se recharge."); setTimeout(function(){ location.reload(); }, 900); return; }
    var label = cleanLabel($("label").value), days = pickedDays(), kids = pickedKids();
    if(!S.known("extra")){
      flash(Date.now() - startedAt > 8000 ? "Impossible d'enregistrer : pas de réseau, ou règle /extra pas publiée (FIREBASE.md, étape 6)." : "La liste n'est pas encore chargée : réessaie dans un instant.");
      return;
    }
    if(!label){ flash("Écris la tâche, ou choisis-la dans la liste."); return; }
    if(label.length > MAXLEN){ flash("Tâche trop longue (" + MAXLEN + " signes au plus, là " + label.length + ") : raccourcis-la."); return; }
    if(!days.length){ flash("Choisis au moins un jour dans le calendrier."); return; }
    if(!kids.length){ flash("Choisis au moins un enfant."); return; }
    // Déjà donnée ce jour-là, ou déjà dans sa journée : on le dit, et on la redonne seulement après un second appui
    var pairs = [], again = [], norm = H.norm(label), sig;
    days.forEach(function(d){
      kids.forEach(function(k){
        var had = haveOn(d, k)[norm];
        pairs.push([d, k]);
        if(had) again.push(kidName(k) + " " + shortDay(d) + (had === "journee" ? " (dans sa journée)" : ""));
      });
    });
    sig = norm + "|" + days.join(",") + "|" + kids.join(",");
    if(again.length && !(ui.again === sig && n - ui.againAt > 700)){
      resetAgain();
      ui.again = sig; ui.againAt = n;
      flash("Déjà donnée : " + again.join(", ") + ". Appuie encore sur « Redonner » pour la donner une fois de plus : l'enfant la verra à part, même s'il a déjà fait la première.");
      var b = $("add"); b.textContent = "Redonner quand même"; b.className = "btn big warnbtn";
      againTimer = setTimeout(resetAgain, 10000);
      return;
    }
    resetAgain();
    addAt = n;
    var must = $("must").checked, id = newId(), value = (must ? "1" : "0") + "|" + label;
    pairs.forEach(function(p){ S.setExtra(p[0], p[1] + "_" + id, value); });
    checkSaved(pairs, id);
    remember(label, must);
    var who = [], when = [];
    pairs.forEach(function(p){ if(who.indexOf(kidName(p[1])) === -1) who.push(kidName(p[1])); if(when.indexOf(shortDay(p[0])) === -1) when.push(shortDay(p[0])); });
    flash("✓ « " + label + " » " + (again.length ? "redonnée" : "ajoutée") + " pour " + who.join(", ") + " · " + when.join(", "));
    $("label").value = "";
    renderSugg(); renderUpcoming(); renderSaved();
  }

  // ---- À venir ----
  function twoTap(key, fn){
    var n = Date.now();
    if(ui.confirm === key){
      if(n - armedAt < 700) return;
      ui.confirm = null; if(confirmTimer){ clearTimeout(confirmTimer); confirmTimer = null; }
      fn(); renderUpcoming(); renderSaved();
      return;
    }
    ui.confirm = key; armedAt = n;
    if(confirmTimer) clearTimeout(confirmTimer);
    confirmTimer = setTimeout(function(){ ui.confirm = null; confirmTimer = null; renderUpcoming(); if(!renaming()) renderSaved(); }, 5000);
    renderUpcoming(); renderSaved();
  }
  function renderUpcoming(){
    var box = $("upcoming"), res = entries(), days = [], d, i;
    box.innerHTML = "";
    box.appendChild(el("h2", null, "📅 Déjà données (à venir)"));
    if(!S.known("extra")){
      box.appendChild(el("div", "empty", Date.now() - startedAt > 8000
        ? "Impossible de charger les tâches pour l'instant (pas de réseau, ou règle à publier). Réessaie dans un moment."
        : "Chargement…"));
      return;
    }
    for(d in res){ if(has(res, d) && d >= todayStr) days.push(d); }
    days.sort();
    if(!days.length){ box.appendChild(el("div", "empty", "Aucune tâche ponctuelle à venir.")); return; }
    days.forEach(function(day){
      box.appendChild(el("div", "sec", dayText(day)));
      var ids = [], id, count = {};
      for(id in res[day]){ if(has(res[day], id)) ids.push(id); }
      ids.sort();
      ids.forEach(function(idv){ var nl = H.norm(res[day][idv].label); count[nl] = (count[nl] || 0) + 1; });
      ids.forEach(function(idv){
        var e = res[day][idv], row = el("div", "row"), nm = el("div", "nm", e.label), at = C.givenAt(idv);
        e.kids.sort(function(a, b){ return KIDS.indexOf(a) - KIDS.indexOf(b); });
        nm.appendChild(el("small", null, e.kids.map(kidName).join(", ") + (e.must ? "" : " · facultative") +
          (count[H.norm(e.label)] > 1 && at ? " · donnée à " + at : "")));   // la même tâche plusieurs fois ce jour-là
        row.appendChild(nm);
        var key = day + "|" + idv, armed = ui.confirm === key;
        var x = el("button", "x" + (armed ? " armed" : ""), armed ? "Retirer ?" : "✕"); x.type = "button";
        x.onclick = function(){ twoTap(key, function(){ e.kids.forEach(function(k){ removed[day + "/" + k + "_" + idv] = 1; S.setExtra(day, k + "_" + idv, null); }); }); };
        row.appendChild(x);
        box.appendChild(row);
      });
    });
    var more = el("div", "sh-sub");
    more.appendChild(document.createTextNode("Pour rendre une de ces tâches récurrente (tous les jours, certains jours de la semaine…) : ✎ dans "));
    more.appendChild(link("⚙️ Réglages › ⭐ Tâches ponctuelles à venir", "reglages.html?back=ponctuel.html"));
    box.appendChild(more);
  }
  // Les jours passés depuis plus de 62 jours sont effacés : le bilan du mois d'avant les compte jusqu'à la fin du mois suivant.
  // Jamais sur la tablette partagée (la page s'ouvre sous le verrou : un enfant qui avance la date ne doit rien effacer),
  // seulement d'après la base, et jamais à moins de 62 jours du jour le plus récent (appareil dont la date est en avance).
  function prune(){
    if(pruned || marked || !S.fresh("extra")) return;
    // « aujourd'hui » vu par les serveurs de Google (jeton de connexion), pas par l'appareil, dont la date peut être en avance
    var real = S.serverTime ? S.serverTime() : 0;
    if(!real) return;
    pruned = true;
    var ref = new Date(Math.min(Date.now(), real)), limit = C.ymd(addDaysTo(ref, -62));
    S.groups("extra").forEach(function(d){ if(/^\d\d\d\d-\d\d-\d\d$/.test(d) && d < limit) S.clearExtra(d); });
  }


  // ---- Les tâches gardées : renommer, supprimer (comme « Tous les articles » des courses) ----
  function renaming(){ var a = document.activeElement; return !!(a && $("savedList").contains(a)); }
  function renderSaved(){
    var box = $("savedList"), all = saved();
    $("savedTitle").textContent = "🗂️ Tâches gardées" + (all.length ? " (" + all.length + ")" : "") + " : renommer, supprimer";
    box.innerHTML = "";
    if(!S.known("config")){
      box.appendChild(el("div", "empty", Date.now() - startedAt > 8000 ? "Impossible de charger la liste (pas de réseau, ou règle /config à publier)." : "Chargement…"));
      return;
    }
    if(!all.length){ box.appendChild(el("div", "empty", "La liste se remplit toute seule : chaque tâche donnée y est gardée.")); return; }
    box.appendChild(el("div", "sh-sub", "Chaque tâche donnée est gardée ici, la dernière donnée en haut, pour la redonner d'un appui (« Déjà données »)."));
    all.forEach(function(s){
      var row = el("div", "row"), nm = el("div", "nm", s.label);
      nm.appendChild(el("small", null, s.must ? "avant l'écran" : "facultative"));
      row.appendChild(nm);
      row.appendChild(btn("✎", "sm ghost", function(){ ui.renaming = ui.renaming === s.id ? null : s.id; ui.renameText = s.label; renderSaved(); }));
      var key = "del:" + s.id, armed = ui.confirm === key;
      var x = el("button", "x" + (armed ? " armed" : ""), armed ? "Supprimer ?" : "🗑"); x.type = "button";
      x.onclick = function(){ twoTap(key, function(){ S.setConfig("ponctuel", s.id, null); }); };
      row.appendChild(x);
      box.appendChild(row);
      if(ui.renaming !== s.id) return;
      var f = el("div", "inline"), inp = el("input");
      inp.type = "text"; inp.maxLength = MAXLEN; inp.value = ui.renameText; inp.setAttribute("autocomplete", "off");
      inp.oninput = function(){ ui.renameText = inp.value; };
      f.appendChild(inp);
      f.appendChild(btn("Enregistrer", "ok", function(){
        var l = cleanLabel(ui.renameText), other = findSaved(l);
        if(!l){ flash("Écris la tâche."); return; }
        if(l.length > MAXLEN){ flash("Tâche trop longue (" + MAXLEN + " signes au plus) : raccourcis-la."); return; }
        if(other && other.id !== s.id){ flash("« " + l + " » est déjà dans la liste."); return; }
        S.setConfig("ponctuel", s.id, (s.must ? "1" : "0") + "|" + l);
        ui.renaming = null; renderSaved(); renderSugg();
      }));
      f.appendChild(btn("Annuler", "ghost", function(){ ui.renaming = null; renderSaved(); }));
      box.appendChild(f);
    });
  }

  function render(){
    renderStatus();
    renderSugg(); renderLib(); renderQuick(); renderCal(); renderPicked(); renderWho();
    renderUpcoming(); renderSaved();
  }
  var libSig = "";
  function onChange(){
    renderStatus();
    prune();
    seed();
    var cs = C.confSig();
    if(cs !== libSig){ libSig = cs; libCache = null; if(ui.showLib) renderLib(); }   // les tâches de chaque enfant ont pu changer (réglages)
    renderUpcoming();   // ces trois-là ne touchent pas au champ en cours de saisie
    renderSugg();
    if(!renaming()) renderSaved();
  }

  $("label").oninput = function(){ resetAgain(); renderSugg(); };
  $("libBtn").onclick = function(){ ui.showLib = !ui.showLib; renderLib(); };
  $("add").onclick = add;

  S.watch([], [], onChange, ["extra", "config"]);
  render();
  // page restée ouverte la nuit : « aujourd'hui » doit changer (on ne recharge pas sous les doigts de quelqu'un qui écrit)
  function reloadIfNewDay(){ if(dayChanged() && !$("label").value){ location.reload(); } }
  document.addEventListener("visibilitychange", function(){ if(!document.hidden) reloadIfNewDay(); });
  setInterval(function(){ reloadIfNewDay(); renderStatus(); if(!S.known("extra")) renderUpcoming(); if(!S.known("config") && !renaming()) renderSaved(); }, 3000);
})();
