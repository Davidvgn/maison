/* ================================================================
   Page des parents : les réglages (reglages.html), compte « famille » seulement.
   - 📋 Les tâches : toutes les tâches de la maison sur une liste, par moment de la journée,
     une ligne par tâche avec ses jours et ses enfants. ✎ change tout : nom, précision, emoji,
     pour qui, quels jours, à quel moment, facultative, retirer ; et passer une tâche récurrente
     en tâche ponctuelle (certains jours précis). Les tâches communes aux trois (CATALOG,
     chores-core.js) se modifient comme les autres : la tâche modifiée garde ses coches.
   - ⭐ Les tâches ponctuelles à venir : les modifier, les rendre récurrentes, les retirer.
   - 🏋️ Le sport de chaque enfant : tours, répétitions ou temps de chaque exercice, pauses,
     planches, jumping jacks, matériel, jours où il est obligatoire (le chrono de sport.js suit).
   - Journée sans écran, argent de poche (bilan), code parent de l'appareil.
   Données (voir sync.js, chores-core.js, database.rules.json) :
     /config/<enfant>/sport | taches = JSON (format décrit dans chores-core.js) ; /config/<enfant>/cachees (page d'avant) : lu, plus écrit
     /extra/<jour>/<enfant>_<id> = "1|libellé" (tâches ponctuelles, comme ponctuel.js)
     /config/ponctuel/<id> = "1|libellé" (tâches gardées pour les redonner, comme ponctuel.js)
     /config/ecran/<AAAAMMJJ><enfant> = "motif"
     /bilan/argent/<enfant> = "10|semaine|0.1" ou "40|mois|0.2" (montant, période, prix d'une tâche oubliée ; sans prix, pas de retenue)
   Une tâche retirée garde une date de fin : elle compte encore dans le bilan des jours d'avant ; remise ou changée de moment,
   elle reçoit une nouvelle entrée et l'ancienne garde ses jours. Un formulaire enregistre seulement si la tâche n'a pas changé
   sur l'autre appareil depuis son ouverture ; un enregistrement met tout dans la file d'envoi d'un coup : les tâches ponctuelles
   de chaque enfant partent juste après ses réglages (même si la page est quittée), et pas si ses réglages sont refusés ; la page
   ne dit « ✓ » qu'une fois tout parti. Pas de doublon : jamais une tâche ponctuelle un jour où l'enfant a déjà une tâche de ce nom,
   une tâche récurrente qui commence part de demain s'il l'a déjà aujourd'hui ; une tâche récurrente qui commence ou qui change remplace
   ses tâches ponctuelles du même nom les jours où elle tombe désormais (pas une tâche ponctuelle redonnée exprès un jour où il l'avait
   déjà) ; rien n'est retiré à un enfant qui n'est pas sur la ligne modifiée.
   JavaScript ancien (ES5).
   ================================================================ */
(function(){
  "use strict";

  var S = window.Sync, H = window.Shop, C = window.Chores, K = window.CHILDREN || {};
  var KIDS = ["jeremy", "liam", "nina"];
  var SHE = {nina: 1};   // pour l'accord des messages (« elle a déjà… »)
  var WEEK = [[1, "L"], [2, "M"], [3, "M"], [4, "J"], [5, "V"], [6, "S"], [0, "D"]];   // lundi d'abord
  var DAY_SHORT = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
  var BLOCK_NAMES = {matin: "☀️ Le matin", rentrant: "🏠 En rentrant de l'école", apprendre: "📖 Apprendre et lire",
                     menage: "🧹 Ménage chambre", sport: "💪 Sport", avant19: "🚿 Avant 19 h", soir: "🌙 Le soir"};
  var EXO_NAMES = {abdos: "Abdos", biceps: "Biceps", squats: "Squats", epaules: "Épaules"};
  var NUM_NAMES = {rounds: "tours", reps: "répétitions", plankSets: "nombre de planches", plankSec: "durée de la planche",
                   plankPause: "pause de la planche", jjSets: "séries de jumping jacks", jjReps: "jumping jacks par série",
                   jjPause: "pause des jumping jacks", exPause: "pause entre deux exercices", roundPause: "pause entre deux tours"};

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
  function clean(t, max){ return String(t == null ? "" : t).replace(/[|<>\r\n\t]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").slice(0, max); }
  function textInput(value, placeholder, oninput){
    var i = el("input"); i.type = "text"; i.value = value || ""; i.placeholder = placeholder || "";
    i.setAttribute("autocomplete", "off");
    i.oninput = function(){ oninput(i.value); };
    return i;
  }
  function weekOrder(a, b){ return (a + 6) % 7 - (b + 6) % 7; }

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
  if(!S || !H || !C || !C.kidCfg || !C.allTasks){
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
  var alertBox = el("div", "msg"); alertBox.style.display = "none";
  app.insertBefore(alertBox, app.firstChild);
  // Changements abandonnés (l'autre parent avait changé la même chose entre-temps), même relevés sur une autre page.
  // Ils restent sur l'appareil jusqu'à « OK » (pas effacés à l'ouverture : la page peut s'ouvrir sous le code parent).
  // Peut-être déjà appliqué (réponse perdue, voir sync.js) : « peut-être enregistré » plutôt que « pas enregistré » ; « à moitié »
  // seulement pour les tâches d'un enfant (ses tâches ponctuelles, qui partent après elles, ne sont pas parties) : le sport et l'argent
  // de poche s'écrivent d'un bloc.
  function showLost(){
    var keep = function(p){ return /^config\//.test(p) || /^bilan\/argent\//.test(p); };
    var shown = S.pendingConflicts ? S.pendingConflicts().filter(keep) : [], txt = [];
    var maybe = shown.filter(function(p){ return S.lostMaybe && S.lostMaybe(p); }), none = shown.filter(function(p){ return maybe.indexOf(p) === -1; });
    var half = maybe.filter(function(p){ return /^config\/[^\/]+\/taches$/.test(p); }), whole = maybe.filter(function(p){ return half.indexOf(p) === -1; });
    alertBox.innerHTML = "";
    if(!shown.length){ alertBox.style.display = "none"; return; }
    alertBox.style.display = "block";
    if(none.length) txt.push("⚠️ Pas enregistré, changé sur un autre appareil entre-temps : " + none.map(S.describe).join(", ") + ".");
    if(half.length) txt.push("⚠️ Peut-être enregistré à moitié (réponse perdue, puis changé sur un autre appareil) : " + half.map(S.describe).join(", ") + ".");
    if(whole.length) txt.push("⚠️ Peut-être enregistré (réponse perdue, puis changé sur un autre appareil) : " + whole.map(S.describe).join(", ") + ".");
    alertBox.appendChild(document.createTextNode(txt.join(" ") + " Vérifie et refais si besoin. "));
    // « OK » n'efface que ce qui était affiché (un conflit relevé entre-temps reste à voir)
    alertBox.appendChild(btn("OK", "sm", function(){ S.takeConflicts(function(p){ return shown.indexOf(p) !== -1; }); showLost(); }));
  }


  // ---- État de l'écran ----
  var today = new Date(), todayStr = C.ymd(today);
  var KID_K = "maison:reglages:kid";
  var ui = {kid: "jeremy", filter: "", banDays: {}, banKids: {}, banMotif: "", banTouched: false, confirm: null,
            money: null, sport: null, sportKid: null, edit: null, form: null, code: null};
  try{ var savedKid = localStorage.getItem(KID_K); if(savedKid && K[savedKid]) ui.kid = savedKid; }catch(e0){}
  if(qs("kid") && K[qs("kid")]) ui.kid = qs("kid");
  ui.banDays[todayStr] = 1;   // « Aujourd'hui » par défaut ; le premier jour touché remplace ce choix
  var flashText = "", flashTimer = null, confirmTimer = null, armedAt = 0, pendingRender = false, pruned = false, savedAt = 0;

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
  // Action à deux appuis (retirer, revenir au départ) : le premier arme, le second (après 0,7 s) exécute ; elle expire après 5 s
  function twoTap(key, fn){
    var n = Date.now();
    if(ui.confirm === key){
      if(n - armedAt < 700) return;
      ui.confirm = null; if(confirmTimer){ clearTimeout(confirmTimer); confirmTimer = null; }
      fn(); render();
      return;
    }
    ui.confirm = key; armedAt = n;
    if(confirmTimer) clearTimeout(confirmTimer);
    confirmTimer = setTimeout(function(){ confirmTimer = null; ui.confirm = null; if(!typing()) render(); else pendingRender = true; }, 5000);
    render();
  }
  // Avant de réécrire un réglage d'après ce qu'on lit : il faut l'état de la base, pas seulement la copie de l'appareil
  // (sinon on écraserait ce que l'autre parent vient de changer)
  var WAIT_MSG = "Mise à jour depuis la base… réessaie dans un instant.";
  // la page attend la base depuis plus de 8 s, page visible (sync.js compte depuis l'ouverture ou le retour de la page)
  function waitLong(root){ var w = S.waiting(root); return w < 0 || w > 8000; }
  function needFresh(root){
    if(S.fresh(root)) return true;
    flash(waitLong(root) ? "Pas de réseau : les réglages se modifient avec du réseau." : WAIT_MSG);
    return false;
  }
  function loading(box, what, root){
    ui.waitShown = true;   // la minuterie redessine tant qu'un « Chargement… » est à l'écran
    box.appendChild(el("div", "empty", waitLong(root || "config")
      ? "Impossible de charger " + what + " pour l'instant (pas de réseau, ou règles de la base à publier : FIREBASE.md, étape 6)."
      : "Chargement…"));
  }

  // ---- Dates ----
  function parseDay(str){ var p = str.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDaysTo(d, n){ return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  var yesterdayStr = C.ymd(addDaysTo(today, -1)), tomorrowStr = C.ymd(addDaysTo(today, 1)), lastDayStr = C.ymd(addDaysTo(today, 183));
  // après-demain : le lundi quand on est samedi (une tâche « 1 fois le week-end » qui partirait de demain, voir startOf)
  var afterTomorrowStr = C.ymd(addDaysTo(today, 2));
  // dernier jour d'une tâche « 1 fois le week-end » retirée aujourd'hui : le vendredi si on est dimanche (elle ne compte plus pour ce week-end)
  var weEndStr = today.getDay() === 0 ? C.ymd(addDaysTo(today, -2)) : yesterdayStr;
  function dayText(str){
    var d = parseDay(str), name = C.DAY_NAMES[d.getDay()] + " " + d.getDate() + " " + C.MONTHS[d.getMonth()];
    if(str === todayStr) return "Aujourd'hui · " + name;
    if(str === tomorrowStr) return "Demain · " + name;
    return cap(name);
  }
  function shortDay(str){ var d = parseDay(str); return DAY_SHORT[d.getDay()] + " " + d.getDate() + "/" + (d.getMonth() + 1); }
  function nextDow(dow){
    for(var i = 0; i < 7; i++){ var d = addDaysTo(today, i); if(d.getDay() === dow) return C.ymd(d); }
    return todayStr;
  }
  function keys(o){ var out = [], k; for(k in o){ if(has(o, k)) out.push(k); } return out; }

  // ---- Menu : aller d'un coup à une partie de la page ----
  function renderMenu(){
    var box = $("menu");
    box.innerHTML = "";
    [["📋 Tâches", "tasks"], ["⭐ Ponctuelles", "oneoffs"], ["🏋️ Sport", "sport"], ["📵 Sans écran", "ban"], ["💰 Argent de poche", "money"], ["📱 Appareil", "device"]].forEach(function(p){
      box.appendChild(btn(p[0], "sm ghost", function(){ var t = $(p[1]); if(t && t.scrollIntoView) t.scrollIntoView(); }));
    });
  }


  // =============== 📋 Les tâches ===============
  // Toutes les tâches de la maison sur une liste, par moment de la journée : une ligne par tâche, avec les enfants qui ont
  // exactement le même réglage (sinon une ligne par réglage). Pour chaque enfant (C.allTasks) : les tâches communes telles
  // qu'au départ ou modifiées pour lui (entrée avec r dans /config/<enfant>/taches), et ses tâches à lui.
  function copyTask(x){
    var o = {k: x.k, b: x.b, e: x.e || "", l: x.l, n: x.n || "", d: x.d ? x.d.slice() : null, s: !!x.s, v: !!x.v, we: !!x.we, o: !!x.o, c: x.c || "", f: x.f || ""};
    if(x.r) o.r = x.r;
    return o;
  }
  function ownList(kid){ return (C.kidCfg(K[kid]).own || []).map(copyTask); }
  function hiddenOf(kid){ return (C.kidCfg(K[kid]).hidden || []).slice(); }
  function pack(x){
    var o = {k: x.k, b: x.b, l: x.l};
    if(x.e) o.e = x.e;
    if(x.n) o.n = x.n;
    if(x.d) o.d = x.d;
    if(x.s) o.s = 1;
    if(x.v) o.v = 1;
    if(x.we) o.we = 1;
    if(x.o) o.o = 1;
    if(x.c) o.c = x.c;
    if(x.f) o.f = x.f;
    if(x.r) o.r = x.r;
    return o;
  }
  function daysSig(x){ return x.we ? "we" : ((x.d && x.d.length && x.d.length < 7) ? x.d.slice().sort(weekOrder).join(",") : "*"); }
  function sigOf(x){ return [x.b, x.e || "", x.l, x.n || "", daysSig(x), x.s ? 1 : 0, x.v ? 1 : 0, x.o ? 1 : 0, x.c && x.c > todayStr ? x.c : ""].join("|"); }
  function when(x){
    var parts = [];
    if(x.we) parts.push("1 fois le week-end");
    else if(x.d && x.d.length && x.d.length < 7) parts.push(x.d.slice().sort(weekOrder).map(function(d){ return DAY_SHORT[d]; }).join(", "));
    else if(!x.s && !x.v) parts.push("tous les jours");
    if(x.s) parts.push("jours d'école");
    if(x.v) parts.push("veille d'un jour d'école");
    if(x.o) parts.push("facultative");
    return cap(parts.join(" · "));
  }
  // Une tâche à lui se retrouve par son moment, sa clé et son rang parmi celles qui ont la même clé (le Febreze de Nina :
  // le mercredi et une fois le week-end, même clé), pas par sa place dans la liste (l'autre parent a pu en changer une).
  function refOf(list, i){
    var n = 0, j;
    for(j = 0; j < i; j++){ if(list[j].b === list[i].b && list[j].k === list[i].k) n++; }
    return {b: list[i].b, k: list[i].k, n: n};
  }
  function findTask(list, ref){
    var n = 0, i;
    if(!ref) return -1;
    for(i = 0; i < list.length; i++){
      if(list[i].b === ref.b && list[i].k === ref.k){ if(n === (ref.n || 0)) return i; n++; }
    }
    return -1;
  }
  function countR(list, r){ var n = 0, i; for(i = 0; i < list.length; i++){ if(list[i].r === r) n++; } return n; }
  // La ligne de cet enfant pour une tâche commune (C.allTasks : son entrée en cours, sinon sa dernière finie, sinon la tâche
  // de départ) ; null s'il ne l'a ni au départ ni dans ses réglages
  function rowFor(kid, r){
    var rows = C.allTasks(K[kid], todayStr), i;
    for(i = 0; i < rows.length; i++){ if(rows[i].item && rows[i].item.r === r) return rows[i]; }
    return null;
  }
  // Jours où la tâche peut tomber (0 = dimanche) : deux tâches du même nom au même moment ne se gênent pas si leurs jours ne se croisent pas
  function daysOf(x){ return x.we ? [6, 0] : (x.d && x.d.length ? x.d : [0, 1, 2, 3, 4, 5, 6]); }
  function overlap(a, b){
    var da = daysOf(a), db = daysOf(b), i;
    for(i = 0; i < da.length; i++){ if(db.indexOf(da[i]) !== -1) return true; }
    return false;
  }

  function taskLines(){
    var lines = [], byKey = {};
    KIDS.forEach(function(kid){
      var own = ownList(kid);
      C.allTasks(K[kid], todayStr).forEach(function(row){
        var x = row.x;
        if(row.hidden || x.f) return;   // pas pour lui (masquée par la page d'avant, ou retirée : au plus tard aujourd'hui)
        var ident = row.item ? "c:" + row.item.r : "o:" + x.b + ":" + x.k, key = ident + "#" + sigOf(x), line = byKey[key];
        if(!line){ line = byKey[key] = {key: key, item: row.item, x: copyTask(x), pos: row.pos, members: []}; lines.push(line); }
        line.members.push({kid: kid, row: row, ref: row.i >= 0 ? refOf(own, row.i) : null});
      });
    });
    lines.sort(function(a, b){ return a.pos - b.pos; });
    return lines;
  }
  function memberOf(line, kid){
    if(!line) return null;
    for(var i = 0; i < line.members.length; i++){ if(line.members[i].kid === kid) return line.members[i]; }
    return null;
  }
  function kidsOf(line){ return line.members.map(function(m){ return m.kid; }).join(","); }
  // La ligne du formulaire relue maintenant (même clé) : null si elle a disparu, ou si ses enfants ne sont plus ceux de l'ouverture
  // du formulaire (l'autre parent l'a modifiée ou retirée entre-temps : on n'écrit rien, sinon on remettrait ce qu'il vient d'enlever)
  function freshLine(f){
    var key = f.line.key, l = taskLines().filter(function(x){ return x.key === key; })[0];
    return (l && kidsOf(l) === f.startKids) ? l : null;
  }
  function kidChips(kids){
    var w = el("span", "kids");
    KIDS.forEach(function(k){
      if(kids.indexOf(k) === -1) return;
      var c = el("span", "kc", kidName(k).charAt(0));
      c.style.background = (K[k] && K[k].color) || "#34415c";
      c.title = kidName(k);
      w.appendChild(c);
    });
    return w;
  }
  function isSport(line){ return !!(line && line.item && line.item.special === "sport"); }

  function renderTasks(){
    var box = $("tasks");
    box.innerHTML = "";
    box.appendChild(el("h2", null, "📋 Les tâches"));
    if(!S.known("config")){ loading(box, "les réglages"); return; }
    box.appendChild(el("div", "sh-sub", "Toutes les tâches de la maison, par moment de la journée, avec les enfants qui les ont. ✎ pour en changer le nom, pour qui, les jours, le moment, ou la passer en tâche ponctuelle (certains jours précis). Une tâche modifiée garde ses coches."));
    var fb = el("div", "chips");
    [["", "Toute la maison"]].concat(KIDS.map(function(k){ return [k, kidName(k)]; })).forEach(function(p){
      var on = ui.filter === p[0], b = btn(p[1], "chip" + (p[0] ? " kid" : "") + (on ? " on" : ""), function(){ ui.filter = p[0]; render(); });
      if(p[0] && on && K[p[0]] && K[p[0]].color){ b.style.background = K[p[0]].color; b.style.borderColor = K[p[0]].color; }
      fb.appendChild(b);
    });
    box.appendChild(fb);
    var lines = taskLines();
    if(ui.edit && ui.edit !== "new" && ui.edit.indexOf("one:") !== 0){
      var still = lines.filter(function(l){ return l.key === ui.edit; }).length;
      if(!still){ closeForm(); flash(MOVED); }   // changée ou retirée sur l'autre appareil pendant qu'on la modifiait
    }
    if(ui.filter) lines = lines.filter(function(l){ return !!memberOf(l, ui.filter) || l.key === ui.edit; });
    C.OWN_BLOCKS.forEach(function(b){
      var rows = lines.filter(function(l){ return l.x.b === b; });
      if(!rows.length) return;
      box.appendChild(el("div", "sec", BLOCK_NAMES[b] + " · " + rows.length));
      rows.forEach(function(line){
        box.appendChild(taskRow(line));
        if(ui.edit === line.key && ui.form) box.appendChild(taskForm());
      });
    });
    if(ui.edit === "new" && ui.form) box.appendChild(taskForm());
    else box.appendChild(btn("➕ Nouvelle tâche (tous les jours, ou certains jours de la semaine)", "ok wide", function(){ openForm(null); }));
    var pl = el("div", "sh-sub");
    pl.appendChild(document.createTextNode("Une tâche pour un jour précis seulement : "));
    pl.appendChild(link("⭐ Tâche ponctuelle", "ponctuel.html?back=reglages.html"));
    box.appendChild(pl);
  }
  function taskRow(line){
    var x = line.x, row = el("div", "row" + (x.o ? " opt" : "")), nm = el("div", "nm", (x.e ? x.e + " " : "") + x.l);
    var info = isSport(line) ? "Tous les jours · obligatoire les jours choisis dans 🏋️ Le sport" : when(x);
    if(x.c && x.c > todayStr) info += " · à partir du " + shortDay(x.c);
    nm.appendChild(el("small", null, info));
    if(x.n && !isSport(line)) nm.appendChild(el("small", null, x.n));
    row.appendChild(nm);
    row.appendChild(kidChips(line.members.map(function(m){ return m.kid; })));
    row.appendChild(btn("✎", "sm ghost", function(){ if(ui.edit === line.key){ closeForm(); render(); } else openForm(line); }));
    return row;
  }

  // ---- Le formulaire (une tâche récurrente, une tâche ponctuelle, ou une nouvelle tâche) ----
  function modeOf(x){ return x.we ? "we" : ((x.d && x.d.length && x.d.length < 7) ? "days" : "every"); }
  function openForm(line){
    var x = line ? line.x : null;
    ui.edit = line ? line.key : "new";
    ui.form = {line: line, one: null, sport: isSport(line), l: x ? x.l : "", n: x ? x.n || "" : "", e: x ? x.e || "" : "", b: x ? x.b : "",
               kids: {}, mode: x ? modeOf(x) : "every", d: x && x.d ? x.d.slice() : [], s: !!(x && x.s), v: !!(x && x.v), o: !!(x && x.o),
               dates: {}, dateTouched: false, startKids: line ? kidsOf(line) : ""};
    if(line) line.members.forEach(function(m){ ui.form.kids[m.kid] = 1; });
    else if(ui.filter) ui.form.kids[ui.filter] = 1;   // liste filtrée sur un enfant : la nouvelle tâche est pour lui
    ui.confirm = null; savedAt = 0;
    render();
    try{ var f = $("tLabel"); if(f) f.focus(); }catch(e){}
  }
  function openOne(e){
    ui.edit = "one:" + e.id;
    ui.form = {line: null, one: e, sport: false, l: e.label, n: "", e: "", b: "", kids: {}, mode: "dates", d: [], s: false, v: false, o: !e.must,
               dates: {}, dateTouched: true, oneSig: oneSig(e)};
    keys(e.kids).forEach(function(k){ ui.form.kids[k] = 1; });
    keys(e.days).forEach(function(d){ if(d >= todayStr) ui.form.dates[d] = 1; });
    ui.confirm = null; savedAt = 0;
    render();
  }
  function closeForm(){ ui.edit = null; ui.form = null; }
  function pickedKids(f){ return KIDS.filter(function(k){ return f.kids[k]; }); }
  function pickedDates(f){ return keys(f.dates).filter(function(d){ return d >= todayStr && d <= lastDayStr; }).sort(); }
  function toggleFormDate(f, str, on){
    if(str < todayStr || str > lastDayStr) return;
    if(!f.dateTouched){ f.dateTouched = true; f.dates = {}; }
    if(on === true) f.dates[str] = 1;
    else if(f.dates[str]) delete f.dates[str];
    else f.dates[str] = 1;
    render();
  }
  function datePicker(box, f){
    var quick = el("div", "chips"), seenQ = {};
    [["Aujourd'hui", todayStr], ["Demain", tomorrowStr], ["Samedi", nextDow(6)], ["Dimanche", nextDow(0)]].forEach(function(q){
      if(seenQ[q[1]]) return;
      seenQ[q[1]] = 1;
      quick.appendChild(btn(q[0], "chip" + (f.dates[q[1]] ? " on" : ""), function(){ toggleFormDate(f, q[1]); }));
    });
    box.appendChild(quick);
    var other = el("div", "fl");
    other.appendChild(el("span", null, "Autre jour :"));
    var date = el("input"); date.type = "date"; date.min = todayStr; date.max = lastDayStr;
    date.onchange = function(){ if(/^\d\d\d\d-\d\d-\d\d$/.test(date.value)) toggleFormDate(f, date.value, true); };
    other.appendChild(date);
    box.appendChild(other);
    var picked = pickedDates(f);
    if(!picked.length){ box.appendChild(el("div", "sh-sub", "Aucun jour choisi.")); return; }
    var chosen = el("div", "chips");
    picked.forEach(function(d){ chosen.appendChild(btn(shortDay(d) + " ✕", "chip on", function(){ toggleFormDate(f, d); })); });
    box.appendChild(chosen);
  }
  function check(f, text, prop, after){
    var l = el("label", "check-line"), c = el("input"); c.type = "checkbox"; c.checked = !!f[prop];
    c.onchange = function(){ f[prop] = c.checked; if(after) after(c.checked); };
    l.appendChild(c); l.appendChild(document.createTextNode(text));
    return l;
  }
  function taskForm(){
    var f = ui.form, box = el("div", "inline"), editing = !!(f.line || f.one);
    box.appendChild(el("div", "sec", f.sport ? "Le circuit de sport : pour qui" : (f.one ? "Modifier la tâche ponctuelle" : (f.line ? "Modifier la tâche" : "Nouvelle tâche"))));
    if(!f.sport){
      var lab = textInput(f.l, "La tâche (ex. Mettre la table)", function(v){ f.l = v; }); lab.maxLength = 80; lab.id = "tLabel";
      box.appendChild(lab);
      if(f.mode !== "dates"){   // une tâche ponctuelle n'a qu'un libellé
        var note = textInput(f.n, "Précision, facultatif (ex. Avec Nina)", function(v){ f.n = v; }); note.maxLength = 120;
        box.appendChild(note);
        var emo = textInput(f.e, "Emoji, facultatif (ex. 🍽️)", function(v){ f.e = v; }); emo.maxLength = 8;
        box.appendChild(emo);
      }
    }
    box.appendChild(el("div", "sec", "Pour qui"));
    var who = el("div", "chips");
    KIDS.forEach(function(k){
      var b = btn(kidName(k), "chip kid" + (f.kids[k] ? " on" : ""), function(){ if(f.kids[k]) delete f.kids[k]; else f.kids[k] = 1; render(); });
      if(f.kids[k] && K[k] && K[k].color){ b.style.background = K[k].color; b.style.borderColor = K[k].color; }
      who.appendChild(b);
    });
    var all = pickedKids(f).length === KIDS.length;
    who.appendChild(btn("Les 3", "chip" + (all ? " on" : ""), function(){
      if(all) f.kids = {}; else KIDS.forEach(function(k){ f.kids[k] = 1; });
      render();
    }));
    box.appendChild(who);
    if(f.sport){
      box.appendChild(el("div", "sh-sub", "Les tours, les temps et les jours où il est obligatoire se règlent dans 🏋️ Le sport, plus bas."));
    } else {
      box.appendChild(el("div", "sec", "Quand"));
      var q = el("div", "chips");
      q.appendChild(btn("Tous les jours", "chip" + (f.mode === "every" ? " on" : ""), function(){ f.mode = "every"; f.d = []; render(); }));
      WEEK.forEach(function(d){
        var on = f.mode === "days" && f.d.indexOf(d[0]) !== -1;
        q.appendChild(btn(d[1], "chip day" + (on ? " on" : ""), function(){
          if(f.mode !== "days"){ f.mode = "days"; f.d = []; }
          var i = f.d.indexOf(d[0]);
          if(i === -1) f.d.push(d[0]); else f.d.splice(i, 1);
          if(!f.d.length || f.d.length === 7){ f.mode = "every"; f.d = []; }
          render();
        }));
      });
      q.appendChild(btn("1 fois le week-end", "chip" + (f.mode === "we" ? " on" : ""), function(){ f.mode = "we"; f.d = []; render(); }));
      if(editing) q.appendChild(btn("📅 Certains jours précis", "chip" + (f.mode === "dates" ? " on" : ""), function(){ f.mode = "dates"; render(); }));
      box.appendChild(q);
      if(f.mode === "dates"){
        datePicker(box, f);
        if(f.line) box.appendChild(el("div", "sh-sub", "Elle devient une tâche ponctuelle : elle quitte sa journée habituelle et n'apparaît que ces jours-là, dans « ⭐ En plus aujourd'hui ». Un enfant qui a déjà une tâche de ce nom un de ces jours-là ne la reçoit pas en plus ce jour-là."));
      } else {
        box.appendChild(check(f, "Seulement les jours d'école", "s", function(){ render(); }));
        box.appendChild(check(f, "Seulement la veille d'un jour d'école", "v", function(){ render(); }));
        var wl = el("div", "fl");
        wl.appendChild(el("span", null, "Moment :"));
        var sel = el("select");
        var o0 = el("option", null, "— Choisis le moment —"); o0.value = ""; sel.appendChild(o0);
        C.OWN_BLOCKS.forEach(function(b){ var o = el("option", null, BLOCK_NAMES[b]); o.value = b; if(f.b === b) o.selected = true; sel.appendChild(o); });
        sel.onchange = function(){ f.b = sel.value; render(); };
        wl.appendChild(sel);
        box.appendChild(wl);
        if(f.b === "soir") box.appendChild(el("div", "sh-sub", "Le soir : sur la tablette, elle s'affiche à 19 h et ne bloque pas l'écran."));
        if(f.b === "rentrant") box.appendChild(el("div", "sh-sub", "En rentrant de l'école : seulement les jours d'école."));
        if(f.one) box.appendChild(el("div", "sh-sub", "Elle devient récurrente : ses dates à venir sont retirées (celle d'aujourd'hui reste) et la tâche récurrente prend la suite."));
      }
      box.appendChild(check(f, f.mode === "dates" ? "Facultative (ne bloque pas l'écran)" : "Facultative (ne bloque pas l'écran, ne compte pas dans le bilan)", "o"));
    }
    box.appendChild(btn("Enregistrer", "ok", saveForm));
    box.appendChild(btn("Annuler", "ghost", function(){ closeForm(); render(); }));
    if(editing && !f.sport){
      var key = "rmline:" + ui.edit, armed = ui.confirm === key;
      box.appendChild(btn(armed ? "Appuie encore : la retirer à tous" : "Retirer cette tâche", "bad", function(){
        if(!needFresh("config") || (f.one && !needFresh("extra"))) return;
        twoTap(key, function(){ if(f.one ? removeOneForm(f) : removeLine(f)){ closeForm(); } });
      }));
    }
    return box;
  }

  // ---- Enregistrer : on calcule d'abord la nouvelle liste de chaque enfant, puis on écrit ce qui a changé ----
  // L'écriture ne part que si la base a encore la liste lue (sinon elle est abandonnée et signalée, voir sync.js).
  // Les tâches masquées de la page d'avant (cachees) ne sont plus écrites : une entrée de sa liste redonne la tâche à l'enfant.
  function states(){
    var out = {};
    KIDS.forEach(function(kid){
      var g = S.getGroup("config", kid), list = ownList(kid);
      out[kid] = {list: list, raw: g.taches || null, start: JSON.stringify(list.map(pack))};
    });
    return out;
  }
  // Le ménage de la liste d'un enfant quand elle est réécrite (la base refuse plus de 8000 signes) : une tâche à lui finie depuis plus
  // de 60 jours est effacée ; une entrée de tâche commune finie depuis plus de 60 jours aussi, si une autre entrée de la même tâche
  // finit plus tard ; sinon elle est réduite à l'essentiel (elle reste : sans elle, la tâche de départ reviendrait)
  function tidy(list){
    var limit = C.ymd(addDaysTo(today, -60)), out = [];
    list.forEach(function(x){
      if(!x.f || x.f >= limit){ out.push(x); return; }
      if(!x.r) return;
      for(var i = 0; i < list.length; i++){ if(list[i] !== x && list[i].r === x.r && (!list[i].f || list[i].f > x.f)) return; }
      out.push({r: x.r, k: x.k, b: x.b, l: x.l, f: x.f});
    });
    return out;
  }
  // Une liste qui grossirait au-delà de 7900 signes est refusée ici (la base en refuse plus de 8000) ; une liste qui ne grossit pas
  // passe toujours. extras (facultatif) : écritures simples de chaque enfant (wExtra : ses tâches ponctuelles, les tâches gardées)
  // mises dans la file avec ses réglages, pour partir juste après eux et pas s'ils sont refusés (voir sync.js) ; seules, comme avant,
  // pour un enfant dont la liste ne change pas. Rend {kids, json, lost, paths} (enfants écrits, leur nouvelle liste, abandons déjà
  // relevés avant l'envoi, chemins de toutes les écritures, voir report), ou null.
  var MAX_LIST = 7900;
  function commit(sts, extras){
    var plans = [], big = null, out = {kids: [], json: {}, lost: S.pendingConflicts ? S.pendingConflicts() : [], paths: []};
    KIDS.forEach(function(kid){
      var s = sts[kid], json;
      if(JSON.stringify(s.list.map(pack)) === s.start) return;   // rien de changé pour lui : sa liste n'est pas réécrite
      json = JSON.stringify(tidy(s.list).map(pack));
      if(json === s.start) return;
      if(json.length > MAX_LIST && json.length > (s.raw ? s.raw.length : 0)) big = big || kid;
      plans.push({kid: kid, s: s, json: json});
    });
    if(big){ flash("Trop de tâches enregistrées pour " + kidName(big) + " : rien n'a été enregistré (les tâches retirées depuis plus de 60 jours s'effacent d'elles-mêmes)."); return null; }
    plans.forEach(function(p){
      S.setConfig(p.kid, "taches", p.json, p.s.raw, extras && extras[p.kid]);
      out.kids.push(p.kid); out.json[p.kid] = p.json; out.paths.push("config/" + p.kid + "/taches");
    });
    if(extras) KIDS.forEach(function(kid){
      (extras[kid] || []).forEach(function(w){ out.paths.push(w.p); if(out.kids.indexOf(kid) === -1) writeNow(w); });
    });
    savedAt = Date.now();
    return out;
  }
  // Écriture simple d'une tâche ponctuelle, au format de la file d'envoi (chemin, valeur) ; writeNow la met dans la file seule
  function wExtra(day, key, v){ return {p: "extra/" + day + "/" + key, v: v}; }
  function writeNow(w){
    var s = w.p.split("/");
    if(s[0] === "extra") S.setExtra(s[1], s[2], w.v); else S.setConfig(s[1], s[2], w.v);   // config/ponctuel/<id> : tâche gardée
  }
  // Clé de coche libre pour une tâche à lui (ni une autre de ses tâches de ce moment, ni une tâche commune de ce moment)
  function newKey(kid, block, label, list, skip){
    var base = (C.taskKey(label) || "tache").slice(0, 37), k = base, n = 2, used = {};
    list.forEach(function(x, i){ if(i !== skip && x.b === block) used[x.k] = 1; });
    C.allTasks(K[kid], todayStr).forEach(function(r){ if(r.i < 0 && r.x.b === block) used[r.x.k] = 1; });
    if(block === "avant19") used.Viderlelavevaisselle = 1;   // réservée à la tâche du lave-vaisselle (pages sans la tuile)
    while(used[k]){ k = base + n; n++; }
    return k;
  }
  // Même nom au même moment de la journée, des jours qui se croisent, pour cet enfant : un doublon, refusé. Une tâche qui finit
  // aujourd'hui (passée en tâche ponctuelle en restant dans sa journée) n'en est pas un : la nouvelle part de demain (startOf).
  function duplicate(kid, x, line){
    var norm = H.norm(x.l), rows = C.allTasks(K[kid], todayStr), m = memberOf(line, kid), i, r;
    for(i = 0; i < rows.length; i++){
      r = rows[i];
      if(r.hidden || (r.x.f && r.x.f <= todayStr) || r.x.b !== x.b || H.norm(r.x.l) !== norm || !overlap(r.x, x)) continue;
      if(line && line.item && r.item && r.item.r === line.item.r) continue;   // la même tâche commune (une ligne par enfant)
      if(m && !line.item && r.i >= 0 && r.i === m.row.i) continue;            // la sienne, celle qu'on modifie
      return true;
    }
    return false;
  }
  function fields(f){
    return {e: clean(f.e, 8), l: H.cap(clean(f.l, 80)), n: clean(f.n, 120), b: f.b,
            d: f.mode === "days" && f.d.length && f.d.length < 7 ? f.d.slice().sort(weekOrder) : null,
            s: !!f.s, v: !!f.v, we: f.mode === "we", o: !!f.o};
  }
  function sameAs(a, b){
    return a.b === b.b && (a.e || "") === (b.e || "") && a.l === b.l && (a.n || "") === (b.n || "") && daysSig(a) === daysSig(b) &&
           !!a.s === !!b.s && !!a.v === !!b.v && !!a.o === !!b.o;
  }
  // ---- Une tâche de ce nom, un jour donné (n : sans majuscules ni accents, comme H.norm et duplicate) ----
  // Sa journée habituelle ce jour-là (str : AAAA-MM-JJ), d'après list (sa liste au format des réglages, telle qu'elle sera une fois
  // le changement fait), ou d'après la base sans list
  function dayWith(kid, list, str){
    var d = parseDay(str), cfg = K[kid], c, k;
    if(list){
      c = C.kidCfg(K[kid]); cfg = {};
      for(k in c){ if(has(c, k)) cfg[k] = c[k]; }
      cfg.own = list; cfg.ownFromConf = true;
    }
    return C.buildTasks(cfg, d, addDaysTo(d, 1));
  }
  // Une tâche ponctuelle de ce nom ce jour-là, autre que celle d'identifiant skip (celles de la file d'envoi comprises, voir sync.js)
  function oneOffOn(kid, n, str, skip){
    var g = S.getGroup("extra", str), k, v;
    for(k in g){
      if(!has(g, k) || k.indexOf(kid + "_") !== 0 || (skip && k === kid + "_" + skip)) continue;
      v = String(g[k]);
      if(H.norm(v.indexOf("|") === 1 ? v.slice(2) : v) === n) return true;
    }
    return false;
  }
  // Une tâche de ce nom ce jour-là, à n'importe quel moment de la journée : une tâche ponctuelle, ou une tâche de sa journée
  function nameOn(kid, n, list, str, skip){
    return oneOffOn(kid, n, str, skip) || dayWith(kid, list, str).some(function(t){ return H.norm(t.raw || t.label) === n; });
  }
  // Premier jour d'une nouvelle entrée x de cet enfant (list : sa liste une fois le changement fait, sans x) : aujourd'hui ; demain
  // s'il a déjà une tâche de ce nom aujourd'hui, à n'importe quel moment (une tâche qui finit ce soir, une autre de ses tâches, une
  // tâche ponctuelle), ou s'il a déjà aujourd'hui la tâche qui devient récurrente (had, même renommée), et qu'elle tomberait aujourd'hui ;
  // lundi pour une tâche « 1 fois le week-end » quand on est samedi (demain, dimanche, c'est le même week-end, déjà couvert)
  function startOf(kid, x, list, had){
    x.c = todayStr;
    if(C.entryOnDay(K[kid], x, today) && (had || nameOn(kid, H.norm(x.l), list, todayStr))) x.c = (x.we && today.getDay() === 6) ? afterTomorrowStr : tomorrowStr;
    return x.c;
  }
  // La tâche récurrente de cet enfant commence ou change (x : son entrée une fois le changement fait, son début déjà fixé ; old : son
  // entrée d'avant, null s'il ne l'avait pas ; une entrée finie ne tombe plus après son dernier jour) : ses tâches ponctuelles du même
  // nom après aujourd'hui, les jours où x tombe désormais, sont retirées avec ses réglages (sinon deux fois ces jours-là), sauf un jour
  // où old tombait déjà sous ce nom : il avait déjà la tâche récurrente ce jour-là, la tâche ponctuelle lui a été redonnée exprès
  // (« Redonner quand même »). Nouvelle tâche, enfant ajouté, ponctuelle devenue récurrente : old null. Modifiée sur place : seulement les
  // jours qu'elle gagne sous ce nom ; remise le jour même après son passage en tâche ponctuelle (old finie) : les tâches ponctuelles de ce
  // passage. skip : une tâche ponctuelle retirée à part. rm : les jours vraiment retirés, par enfant (pour le dire)
  function replaceLater(kid, x, old, extras, rm, skip){
    var n = H.norm(x.l), was = !!old && H.norm(old.l) === n;
    S.groups("extra").forEach(function(d){
      if(!/^\d\d\d\d-\d\d-\d\d$/.test(d) || d <= todayStr) return;
      var g = S.getGroup("extra", d), k, v, on = null;
      for(k in g){
        if(!has(g, k) || k.indexOf(kid + "_") !== 0 || (skip && k === kid + "_" + skip)) continue;
        v = String(g[k]);
        if(H.norm(v.indexOf("|") === 1 ? v.slice(2) : v) !== n) continue;
        if(on === null) on = C.entryOnDay(K[kid], x, parseDay(d)) && !(was && C.entryOnDay(K[kid], old, parseDay(d)));
        if(!on) return;
        (extras[kid] = extras[kid] || []).push(wExtra(d, k, null));
        rm[kid] = rm[kid] || [];
        if(rm[kid].indexOf(d) === -1) rm[kid].push(d);
      }
    });
  }
  // Dernier jour d'une tâche retirée aujourd'hui : hier (elle n'apparaît plus dès aujourd'hui), le vendredi pour une tâche
  // « 1 fois le week-end » retirée un dimanche (elle ne compte plus pour ce week-end)
  function endDay(x){ return x.we ? weEndStr : yesterdayStr; }
  // L'entrée i de la liste finit le jour fDate (elle compte encore dans le bilan avant) ; commencée après ce jour, elle n'a rien
  // à garder et part, sauf l'entrée d'une tâche commune que l'enfant a au départ, si c'est la seule (sinon celle de départ reviendrait)
  function endEntry(list, i, fDate, r, hasDef){
    var x = list[i];
    if(x.f && x.f <= fDate) return;   // déjà finie avant
    if(x.c && x.c > fDate && !(r && hasDef && countR(list, r) === 1)){ list.splice(i, 1); return; }
    x.f = fDate;
  }
  // La tâche de la ligne finit pour cet enfant (m : sa place sur la ligne, relue juste avant), le jour fDate ou, sans fDate, endDay :
  // seule son entrée en cours finit, celles d'avant gardent leurs jours
  function endFor(s, kid, line, m, fDate){
    var x;
    if(line.item){
      if(m.row.i >= 0){ endEntry(s.list, m.row.i, fDate || endDay(m.row.x), line.item.r, !!C.catDefault(line.item, C.kidCfg(K[kid]))); return true; }
      x = copyTask(m.row.x); x.r = line.item.r; x.f = fDate || endDay(x);   // la tâche de départ finit : une entrée le dit
      s.list.push(x);
      return true;
    }
    var idx = findTask(s.list, m.ref);
    if(idx === -1) return false;
    endEntry(s.list, idx, fDate || endDay(s.list[idx]), null, false);
    return true;
  }
  var MOVED = "Cette tâche vient d'être modifiée ou retirée sur un autre appareil : rien n'a été changé. Vérifie et refais si besoin.";
  function moved(){ flash(MOVED); closeForm(); render(); }

  // Une tâche commune pour cet enfant. want : il la garde ou la reçoit ; m : il était sur la ligne modifiée ; extras, rm : voir replaceLater.
  // Qu'il l'ait déjà se lit sur sa ligne à lui (rowFor), même sur une autre ligne (autre précision) : il garde alors son début et sa
  // clé de coche. Retirée hier (ou vendredi, voir endDay), ou passée en tâche ponctuelle aujourd'hui, elle est rouverte : ses jours
  // d'avant restent comptés, et les tâches ponctuelles du même nom des jours où elle tombe partent (replaceLater, avec son entrée finie).
  function saveCommon(s, kid, item, x0, want, m, extras, rm){
    if(!want){ if(m) endFor(s, kid, {item: item}, m); return; }
    var def = C.catDefault(item, C.kidCfg(K[kid])), row = rowFor(kid, item.r), ended;
    var cur = (row && !row.hidden && (!row.x.f || row.x.f >= endDay(row.x))) ? row : null;
    var nx = {r: item.r, k: "", b: x0.b, e: x0.e, l: x0.l, n: x0.n, d: x0.d, s: x0.s, v: x0.v, we: x0.we, o: x0.o, c: "", f: ""};
    if(cur && cur.x.b === x0.b){   // il l'a à ce moment : modifiée sur place (même début, mêmes coches)
      nx.k = cur.x.k; nx.c = cur.x.c || "";
      replaceLater(kid, nx, cur.x, extras, rm);
      if(cur.i < 0){ if(!sameAs(nx, def)) s.list.push(nx); return; }   // tâche de départ : une entrée seulement si elle change
      // revenue à celle de départ : l'entrée s'efface (jamais si la tâche de départ est masquée par la page d'avant, ni s'il en a d'autres)
      if(def && !nx.c && nx.k === def.k && sameAs(nx, def) && countR(s.list, item.r) === 1 && hiddenOf(kid).indexOf(def.b + "_" + def.k) === -1) s.list.splice(cur.i, 1);
      else s.list[cur.i] = nx;
      return;
    }
    if(cur){   // il l'a à un autre moment : elle y finit (ses jours d'avant restent), une nouvelle entrée part d'aujourd'hui
      if(cur.i >= 0) endEntry(s.list, cur.i, endDay(cur.x), item.r, !!def);
      else { ended = copyTask(cur.x); ended.r = item.r; ended.f = endDay(ended); s.list.push(ended); }
    }
    // enfant ajouté (ou remis, ou tâche changée de moment) : à partir d'aujourd'hui, de demain s'il a déjà ce nom aujourd'hui
    nx.k = x0.b === item.b ? (def ? def.k : C.taskKey(x0.l)) : newKey(kid, x0.b, x0.l, s.list, -1);
    startOf(kid, nx, s.list);
    replaceLater(kid, nx, cur ? cur.x : null, extras, rm);
    s.list.push(nx);
  }
  // Tâche récurrente modifiée, ou nouvelle (line null) ; line : relue juste avant (freshLine)
  function saveLine(f, line){
    var x0 = fields(f), kids = pickedKids(f), sts = states(), names = [], lost = false, dup = null, extras = {}, rm = {}, plan;
    KIDS.forEach(function(kid){
      if(lost || dup) return;
      var s = sts[kid], want = kids.indexOf(kid) !== -1, m = memberOf(line, kid);
      if(want && duplicate(kid, x0, line)){ dup = kid; return; }
      if(line && line.item){   // tâche commune
        saveCommon(s, kid, line.item, x0, want, m, extras, rm);
        if(want) names.push(kid);
        return;
      }
      // tâche à lui (ou nouvelle tâche) ; prev : son entrée d'avant le changement (voir replaceLater)
      var idx = m ? findTask(s.list, m.ref) : -1, base, nx, prev = idx >= 0 ? copyTask(s.list[idx]) : null;
      if(m && idx === -1){ lost = true; return; }
      if(want){
        nx = {k: "", b: x0.b, e: x0.e, l: x0.l, n: x0.n, d: x0.d, s: x0.s, v: x0.v, we: x0.we, o: x0.o, c: "", f: ""};
        if(idx >= 0 && s.list[idx].b === x0.b){   // même moment : modifiée sur place (même début, mêmes coches)
          nx.k = prev.k; nx.c = prev.c || "";
          replaceLater(kid, nx, prev, extras, rm);
          s.list[idx] = nx;
        } else if(idx >= 0){   // autre moment : l'ancienne finit (elle compte encore avant), une nouvelle part d'aujourd'hui (nouvelle coche)
          endEntry(s.list, idx, endDay(s.list[idx]), null, false);
          nx.k = newKey(kid, x0.b, x0.l, s.list, -1);
          startOf(kid, nx, s.list);
          replaceLater(kid, nx, prev, extras, rm);
          s.list.push(nx);
        } else {   // nouvelle tâche, ou enfant ajouté : même clé que chez les autres enfants, si elle est libre chez lui
          base = line ? line.x.k : "";
          nx.k = (base && newKey(kid, x0.b, base, s.list, -1) === base) ? base : newKey(kid, x0.b, x0.l, s.list, -1);
          startOf(kid, nx, s.list);
          replaceLater(kid, nx, null, extras, rm);
          s.list.push(nx);
        }
        names.push(kid);
      } else if(m) endFor(s, kid, line, m);
    });
    if(lost){ moved(); return false; }
    if(dup){ flash(kidName(dup) + " a déjà « " + x0.l + " » à ce moment de la journée, ces jours-là."); return false; }
    if(!(plan = commit(sts, extras))) return false;
    flash("Enregistrement…");
    report(plan, x0.l, function(refused, any){
      var ok = names.filter(function(k){ return !refused[k]; });
      return any ? "✓ « " + x0.l + " » enregistrée" + (ok.length ? " pour " + ok.map(kidName).join(", ") : "") + "." + replacedText(rm, ok) : "";
    });
    return true;
  }
  // Le circuit de sport : seulement pour qui (le reste dans 🏋️ Le sport). Remis : rouvert s'il vient d'être retiré (hier), sinon
  // une nouvelle entrée à partir d'aujourd'hui (les jours d'avant le retrait restent comptés) ; dans les deux cas, ses tâches
  // ponctuelles du même nom des jours où il tombe partent (replaceLater)
  function saveSportKids(f, line){
    var kids = pickedKids(f), sts = states(), item = line.item, extras = {}, rm = {}, plan;
    KIDS.forEach(function(kid){
      var s = sts[kid], m = memberOf(line, kid), want = kids.indexOf(kid) !== -1, row, nx;
      if(want && !m){
        row = rowFor(kid, item.r);
        if(row && row.i >= 0 && row.x.f && row.x.f >= endDay(row.x)){
          s.list[row.i].f = "";
          replaceLater(kid, s.list[row.i], row.x, extras, rm);
          return;
        }
        nx = copyTask(C.catDefault(item, C.kidCfg(K[kid]))); nx.r = item.r;
        startOf(kid, nx, s.list);
        replaceLater(kid, nx, null, extras, rm);
        s.list.push(nx);
      } else if(!want && m) endFor(s, kid, line, m);
    });
    if(!(plan = commit(sts, extras))) return false;
    flash("Enregistrement…");
    report(plan, item.l, function(refused, any){
      var ok = kids.filter(function(k){ return !refused[k]; });
      return any ? "✓ Circuit de sport : " + (ok.length ? ok.map(kidName).join(", ") : "plus personne") + "." + replacedText(rm, ok) : "";
    });
    return true;
  }
  // Retirer une tâche récurrente à tous ses enfants (elle compte encore dans le bilan des jours d'avant)
  function removeLine(f){
    var line = freshLine(f), sts, lost = false, plan;
    if(!line){ flash(MOVED); return true; }
    sts = states();
    line.members.forEach(function(m){ if(!endFor(sts[m.kid], m.kid, line, m)) lost = true; });
    if(lost){ flash(MOVED); return true; }
    if(!(plan = commit(sts))) return false;
    flash("Enregistrement…");
    report(plan, line.x.l, function(refused, any){
      var ok = line.members.filter(function(m){ return !refused[m.kid]; });
      return any && ok.length ? "« " + line.x.l + " » retirée pour " + ok.map(function(m){ return kidName(m.kid); }).join(", ") + "." : "";
    });
    return true;
  }

  // ---- Les tâches ponctuelles (comme ponctuel.js) ----
  var MARK_ID = "repris";   // marque de la reprise des tâches gardées (ponctuel.js), pas une tâche
  function newId(){ return Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  // Une tâche donnée passe (ou repasse) en tête des tâches gardées, avec son « avant l'écran » de cette fois-ci : les écritures à faire
  function keptWrites(label, must){
    var g = S.getGroup("config", "ponctuel"), n = H.norm(label), k, v, out = [];
    for(k in g){
      if(!has(g, k) || k === MARK_ID) continue;
      v = String(g[k]);
      if(v.indexOf("|") === 1 && H.norm(v.slice(2)) === n) out.push({p: "config/ponctuel/" + k, v: null});
    }
    out.push({p: "config/ponctuel/" + newId(), v: (must ? "1" : "0") + "|" + label});
    return out;
  }
  // Tâches ponctuelles d'aujourd'hui et à venir, une par identifiant : {id, label, must, days:{jour:[enfants]}, kids:{enfant:1}}
  function oneOffs(){
    var out = [], byId = {};
    S.groups("extra").forEach(function(day){
      if(!/^\d\d\d\d-\d\d-\d\d$/.test(day) || day < todayStr) return;
      var g = S.getGroup("extra", day), k, m, v, p, e;
      for(k in g){
        if(!has(g, k)) continue;
        m = /^(jeremy|liam|nina)_([a-z0-9]+)$/.exec(k);
        if(!m) continue;
        v = String(g[k]); p = v.indexOf("|");
        e = byId[m[2]];
        if(!e){ e = byId[m[2]] = {id: m[2], label: p === 1 ? v.slice(2) : v, must: !(p === 1 && v.charAt(0) === "0"), days: {}, kids: {}}; out.push(e); }
        (e.days[day] = e.days[day] || []).push(m[1]);
        e.kids[m[1]] = 1;
      }
    });
    out.sort(function(a, b){
      var da = keys(a.days).sort()[0], db = keys(b.days).sort()[0];
      return da < db ? -1 : (da > db ? 1 : (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)));
    });
    return out;
  }
  // Empreinte d'une tâche ponctuelle (nom, avant l'écran, jours et enfants) : a-t-elle changé depuis l'ouverture du formulaire ?
  function oneSig(e){
    return e.label + "|" + (e.must ? 1 : 0) + "|" + keys(e.days).sort().map(function(d){ return d + ":" + e.days[d].slice().sort().join(","); }).join(";");
  }
  // La tâche ponctuelle du formulaire relue maintenant : null si elle a disparu ou changé sur l'autre appareil entre-temps
  function freshOne(f){
    var id = f.one.id, e = oneOffs().filter(function(x){ return x.id === id; })[0];
    return (e && oneSig(e) === f.oneSig) ? e : null;
  }
  function renderOneOffs(){
    var box = $("oneoffs");
    box.innerHTML = "";
    box.appendChild(el("h2", null, "⭐ Tâches ponctuelles à venir"));
    if(!S.known("extra")){ loading(box, "les tâches ponctuelles", "extra"); return; }
    var all = oneOffs();
    if(ui.edit && ui.edit.indexOf("one:") === 0 && !all.filter(function(e){ return "one:" + e.id === ui.edit; }).length){ closeForm(); flash(MOVED); }
    var list = all.filter(function(e){ return !ui.filter || e.kids[ui.filter] || "one:" + e.id === ui.edit; });
    if(!list.length) box.appendChild(el("div", "empty", "Aucune tâche ponctuelle à venir" + (ui.filter ? " pour " + kidName(ui.filter) : "") + "."));
    else box.appendChild(el("div", "sh-sub", "✎ pour en changer les jours ou les enfants, ou la rendre récurrente (tous les jours, certains jours de la semaine…)."));
    list.forEach(function(e){
      var row = el("div", "row" + (e.must ? "" : " opt")), nm = el("div", "nm", "⭐ " + e.label);
      nm.appendChild(el("small", null, keys(e.days).sort().map(shortDay).join(", ") + (e.must ? " · avant l'écran" : " · facultative")));
      row.appendChild(nm);
      row.appendChild(kidChips(keys(e.kids)));
      row.appendChild(btn("✎", "sm ghost", function(){ if(ui.edit === "one:" + e.id){ closeForm(); render(); } else openOne(e); }));
      var key = "one:" + e.id + ":rm", armed = ui.confirm === key;
      var x = el("button", "x" + (armed ? " armed" : ""), armed ? "Retirer ?" : "✕"); x.type = "button";
      x.onclick = function(){ if(!needFresh("extra")) return; twoTap(key, function(){ removeOne(e); if(ui.edit === "one:" + e.id) closeForm(); }); };
      row.appendChild(x);
      box.appendChild(row);
      if(ui.edit === "one:" + e.id && ui.form) box.appendChild(taskForm());
    });
    var pl = el("div", "sh-sub");
    pl.appendChild(document.createTextNode("Donner une tâche pour un jour : "));
    pl.appendChild(link("⭐ Tâche ponctuelle", "ponctuel.html?back=reglages.html"));
    box.appendChild(pl);
  }
  // Retirer une tâche ponctuelle d'aujourd'hui et des jours à venir, pour tous ses enfants
  function removeOne(e){
    keys(e.days).forEach(function(d){ if(d >= todayStr) e.days[d].forEach(function(k){ S.setExtra(d, k + "_" + e.id, null); }); });
    flash("« " + e.label + " » retirée (aujourd'hui et à venir).");
    return true;
  }
  function removeOneForm(f){
    var e = freshOne(f);
    if(!e){ flash(MOVED); return true; }
    return removeOne(e);
  }
  // Un enregistrement des tâches est déjà tout dans la file d'envoi gardée sur l'appareil (les réglages de chaque enfant, puis ses
  // tâches ponctuelles, voir commit) : la page peut être quittée tout de suite, rien ne se perd. Restée ouverte, elle ne donne le
  // résultat qu'une fois tout parti (plan.paths) ; au bout de 15 s, elle dit que c'est enregistré sur l'appareil et part au retour du
  // réseau, puis le résultat quand c'est parti. ok(refused, any) : le texte « ✓ … », vide si rien n'a été enregistré ; refused[enfant] :
  // 1 si l'autre parent avait changé ses tâches entre-temps (rien n'a changé pour lui), "maybe" si ses réglages étaient peut-être déjà
  // appliqués (réponse perdue, voir sync.js) ; any : au moins un enfant écrit n'a pas été laissé de côté (ou aucun à écrire).
  // Un enregistrement qui suit prend la suite : c'est lui qui donne le résultat.
  var reports = 0;
  function report(plan, label, ok){
    var t0 = Date.now(), gen = ++reports, said = false;
    (function wait(){
      if(gen !== reports) return;
      if(S.pendingAny ? S.pendingAny(plan.paths) : S.pendingCount() > 0){
        if(!said && Date.now() - t0 > 15000){ said = true; flash("⏳ « " + label + " » : enregistré sur cet appareil, part au retour du réseau (la page peut être quittée)."); }
        setTimeout(wait, said ? 1000 : 100);
        return;
      }
      var lost = S.pendingConflicts ? S.pendingConflicts() : [], refused = {}, head;
      plan.kids.forEach(function(kid){
        var p = "config/" + kid + "/taches";
        // abandon relevé pendant l'envoi ; déjà relevé avant (pas encore vu) : seulement si la base n'a pas la nouvelle liste
        if(lost.indexOf(p) !== -1 && (plan.lost.indexOf(p) === -1 || S.getGroup("config", kid).taches !== plan.json[kid])) refused[kid] = (S.lostMaybe && S.lostMaybe(p)) ? "maybe" : 1;
      });
      head = ok(refused, !plan.kids.length || plan.kids.some(function(k){ return !refused[k]; }));
      if(!head && !KIDS.some(function(k){ return refused[k] === "maybe"; })) head = "« " + label + " » : rien n'a été enregistré.";
      flash((head + refusedText(refused, label)).replace(/^\s+/, ""));
    })();
  }
  // « Rien n'a changé pour Nina : ses tâches venaient d'être changées sur un autre appareil. » ; ses réglages peut-être déjà appliqués
  // et ses tâches ponctuelles pas écrites (réponse perdue) : « Peut-être enregistré à moitié : vérifie « Nettoyer la table » de Jérémy. »
  function refusedText(refused, label){
    var no = KIDS.filter(function(k){ return refused[k] === 1; }).map(kidName), half = KIDS.filter(function(k){ return refused[k] === "maybe"; }).map(kidName), out = "";
    if(no.length) out += " Rien n'a changé pour " + no.join(", ") + " : " + (no.length > 1 ? "leurs" : "ses") + " tâches venaient d'être changées sur un autre appareil.";
    if(half.length) out += " Peut-être enregistré à moitié : vérifie « " + label + " » de " + half.join(", ") + ".";
    return out;
  }
  function dayWord(d){ return d === todayStr ? "aujourd'hui" : shortDay(d); }
  // « Pas aujourd'hui pour Liam, Nina ; pas lun 30/11 pour Jérémy : déjà une tâche de ce nom ce jour-là. »
  // had : les jours, par enfant ; only (facultatif) : seulement ces enfants
  function alreadyText(had, only){
    var groups = [], by = {}, n = 0;
    KIDS.forEach(function(k){
      if(!had[k] || !had[k].length || (only && only.indexOf(k) === -1)) return;
      var ds = had[k].slice().sort(), key = ds.join(",");
      if(!by[key]){ by[key] = {days: ds, kids: []}; groups.push(by[key]); n += ds.length; }
      by[key].kids.push(kidName(k));
    });
    if(!groups.length) return "";
    return " " + groups.map(function(g, i){ return (i ? "pas " : "Pas ") + g.days.map(dayWord).join(", ") + " pour " + g.kids.join(", "); }).join(" ; ") +
           " : déjà une tâche de ce nom " + (n > 1 ? "ces jours-là." : "ce jour-là.");
  }
  // « Tâche ponctuelle du même nom retirée, la tâche récurrente la remplace : Jérémy lun 30/11. » (rm : les jours, par enfant, voir replaceLater)
  function replacedText(rm, only){
    var parts = [], n = 0;
    KIDS.forEach(function(k){
      if(!rm[k] || !rm[k].length || (only && only.indexOf(k) === -1)) return;
      parts.push(kidName(k) + " " + rm[k].slice().sort().map(shortDay).join(", "));
      n += rm[k].length;
    });
    if(!parts.length) return "";
    return (n > 1 ? " Tâches ponctuelles du même nom retirées, la tâche récurrente les remplace : " : " Tâche ponctuelle du même nom retirée, la tâche récurrente la remplace : ") +
           parts.join(" ; ") + ".";
  }
  // « Liam, Nina · ven 4/12, sam 5/12 » ; jours différents : « Liam · ven 4/12 ; Nina · sam 5/12 » (given : les jours, par enfant)
  function givenText(given){
    var groups = [], by = {};
    KIDS.forEach(function(k){
      if(!given[k] || !given[k].length) return;
      var ds = given[k].slice().sort(), key = ds.join(",");
      if(!by[key]){ by[key] = {days: ds, kids: []}; groups.push(by[key]); }
      by[key].kids.push(kidName(k));
    });
    return groups.map(function(g){ return g.kids.join(", ") + " · " + g.days.map(shortDay).join(", "); }).join(" ; ");
  }
  // Tâche ponctuelle modifiée (jours, enfants, libellé, avant l'écran) : même identifiant, donc les coches d'aujourd'hui restent.
  // Jamais un jour où l'enfant a déjà une tâche de ce nom (sa journée, une autre tâche ponctuelle), comme la conversion ; celle qui est
  // déjà donnée reste (sauf renommée comme une autre de ses tâches de ce jour-là), ou part, comme le dit le formulaire. Le « ✓ » ne cite
  // que les enfants et les jours où elle est encore donnée ; plus donnée nulle part : « … retirée pour Liam : il a déjà une tâche… ».
  function saveOne(f, e){
    var label = H.cap(clean(f.l, 80)), kids = pickedKids(f), days = pickedDates(f), must = !f.o, value = (must ? "1" : "0") + "|" + label;
    var keep = {}, n = H.norm(label), renamed = H.norm(e.label) !== n, had = {}, given = {}, ws = [];
    days.forEach(function(d){ kids.forEach(function(k){ keep[d + "/" + k] = 1; }); });
    keys(e.days).forEach(function(d){
      if(d < todayStr) return;
      e.days[d].forEach(function(k){ if(!keep[d + "/" + k]) ws.push(wExtra(d, k + "_" + e.id, null)); });
    });
    days.forEach(function(d){
      kids.forEach(function(k){
        var mine = (e.days[d] || []).indexOf(k) !== -1;
        if((!mine || renamed) && nameOn(k, n, null, d, e.id)){
          (had[k] = had[k] || []).push(d);
          if(mine) ws.push(wExtra(d, k + "_" + e.id, null));
          return;
        }
        (given[k] = given[k] || []).push(d);
        ws.push(wExtra(d, k + "_" + e.id, value));
      });
    });
    ws = ws.concat(keptWrites(label, must));
    ws.forEach(writeNow);
    savedAt = Date.now();
    flash("Enregistrement…");
    report({kids: [], json: {}, lost: [], paths: ws.map(function(w){ return w.p; })}, label, function(){
      var out = givenText(given), gone = KIDS.filter(function(k){ return had[k] && had[k].length; });
      if(out) return "✓ « " + label + " » : " + out + "." + alreadyText(had);
      return "« " + label + " » retirée pour " + gone.map(kidName).join(", ") + " : " +
             (gone.length > 1 ? "ils ont" : (SHE[gone[0]] ? "elle a" : "il a")) + " déjà une tâche de ce nom " + (days.length > 1 ? "ces jours-là." : "ce jour-là.");
    });
    return true;
  }
  // Tâche ponctuelle → récurrente : ses dates après aujourd'hui sont retirées (pour tous ses enfants) ; celle d'aujourd'hui reste, et la
  // récurrente part de demain pour un enfant qui l'a aujourd'hui ou qui a déjà ce nom aujourd'hui (une autre tâche ponctuelle, une tâche
  // de sa journée, à n'importe quel moment), si elle tombait aujourd'hui ; ses autres tâches ponctuelles du même nom, les jours où la
  // récurrente tombe, sont retirées aussi (replaceLater). Les dates retirées d'un enfant partent avec ses réglages (commit).
  function oneToRecurring(f, e){
    var x0 = fields(f), kids = pickedKids(f), sts = states(), dup = null, todayKids = e.days[todayStr] || [], plan, extras = {}, rm = {};
    kids.forEach(function(kid){
      if(dup) return;
      if(duplicate(kid, x0, null)){ dup = kid; return; }
      var s = sts[kid], x = {k: newKey(kid, x0.b, x0.l, s.list, -1), b: x0.b, e: x0.e, l: x0.l, n: x0.n, d: x0.d, s: x0.s, v: x0.v, we: x0.we, o: x0.o, c: "", f: ""};
      startOf(kid, x, s.list, todayKids.indexOf(kid) !== -1);
      replaceLater(kid, x, null, extras, rm, e.id);
      s.list.push(x);
    });
    if(dup){ flash(kidName(dup) + " a déjà « " + x0.l + " » à ce moment de la journée, ces jours-là."); return false; }
    keys(e.days).forEach(function(d){ if(d > todayStr) e.days[d].forEach(function(k){ (extras[k] = extras[k] || []).push(wExtra(d, k + "_" + e.id, null)); }); });
    if(!(plan = commit(sts, extras))) return false;
    flash("Enregistrement…");
    report(plan, x0.l, function(refused){
      var ok = kids.filter(function(k){ return !refused[k]; });
      return ok.length ? "✓ « " + x0.l + " » est maintenant récurrente pour " + ok.map(kidName).join(", ") + " (" + when(x0).toLowerCase() + ")." + replacedText(rm, ok) : "";
    });
    return true;
  }
  // Tâche récurrente → ponctuelle : elle quitte la journée habituelle des enfants de la ligne (hier), sauf aujourd'hui si aujourd'hui est
  // choisi et qu'elle y était déjà (elle finit ce soir). Jamais de tâche ponctuelle un jour où l'enfant a déjà une tâche de ce nom, une fois
  // le changement fait, à n'importe quel moment de la journée (sa tâche gardée aujourd'hui, une autre de ses tâches, une tâche ponctuelle
  // déjà donnée ce jour-là) : un enfant coché qui n'est pas sur la ligne garde toutes ses tâches (rien ne lui est retiré) et reçoit la
  // ponctuelle les autres jours choisis ; la page dit qui l'avait déjà et quels jours. Elle rejoint les tâches gardées. Les tâches
  // ponctuelles d'un enfant partent avec ses réglages (commit).
  function lineToDates(f, line){
    var label = H.cap(clean(f.l, 80)), kids = pickedKids(f), days = pickedDates(f), must = !f.o, value = (must ? "1" : "0") + "|" + label;
    var sts = states(), id = newId(), stay = {}, had = {}, lost = false, n = H.norm(label), extras = {}, kept, plan;
    // aujourd'hui choisi et la tâche y est déjà : elle finit ce soir au lieu d'hier, et reste dans sa journée aujourd'hui
    function keepToday(kid, x){ return days.indexOf(todayStr) !== -1 && kids.indexOf(kid) !== -1 && C.entryOnDay(K[kid], x, today); }
    line.members.forEach(function(m){
      var kt = keepToday(m.kid, m.row.x);
      if(!endFor(sts[m.kid], m.kid, line, m, kt ? todayStr : null)) lost = true;
      if(kt) stay[m.kid] = 1;
    });
    if(lost){ moved(); return false; }
    // les tâches gardées partent avec chaque enfant coché : la première écriture qui passe les écrit, les suivantes réécrivent la même chose
    kept = keptWrites(label, must);
    kids.forEach(function(k){
      extras[k] = [];
      days.forEach(function(d){
        if(d === todayStr && stay[k]) return;   // sa tâche reste dans sa journée aujourd'hui
        if(nameOn(k, n, sts[k].list, d)) (had[k] = had[k] || []).push(d);
        else extras[k].push(wExtra(d, k + "_" + id, value));
      });
      extras[k] = extras[k].concat(kept);
    });
    if(!(plan = commit(sts, extras))) return false;
    flash("Enregistrement…");
    report(plan, label, function(refused){
      var ok = kids.filter(function(k){ return !refused[k]; }), stayed = ok.filter(function(k){ return stay[k]; });
      return ok.length ? "✓ « " + label + " » : tâche ponctuelle pour " + ok.map(kidName).join(", ") + " · " + days.map(shortDay).join(", ") + "." +
             (stayed.length ? " Aujourd'hui, elle reste dans la journée de " + stayed.map(kidName).join(", ") + "." : "") + alreadyText(had, ok) : "";
    });
    return true;
  }
  function saveForm(){
    var f = ui.form, ok = false, line = null, one = null;
    if(!f || Date.now() - savedAt < 1500) return;   // double appui
    if(!needFresh("config")) return;
    if((f.one || f.mode === "dates") && !needFresh("extra")) return;
    // relues maintenant : la ligne, ou la tâche ponctuelle, a pu changer sur l'autre appareil depuis l'ouverture du formulaire
    if(f.line && !(line = freshLine(f))){ moved(); return; }
    if(f.one && !(one = freshOne(f))){ moved(); return; }
    if(f.sport) ok = saveSportKids(f, line);
    else {
      var label = H.cap(clean(f.l, 80));
      if(!label){ flash("Écris la tâche."); return; }
      if(!pickedKids(f).length){ flash(f.line || f.one ? "Choisis au moins un enfant (ou « Retirer cette tâche »)." : "Choisis au moins un enfant."); return; }
      if(f.mode === "dates"){
        if(!pickedDates(f).length){ flash("Choisis au moins un jour."); return; }
        ok = one ? saveOne(f, one) : lineToDates(f, line);
      } else {
        if(!f.b){ flash("Choisis le moment de la journée."); return; }
        ok = one ? oneToRecurring(f, one) : saveLine(f, line);
      }
    }
    if(ok){ savedAt = Date.now(); closeForm(); render(); }
  }


  // =============== 📵 Journée sans écran ===============
  function bans(){   // jour -> [{kid, motif, key}]
    var g = S.getGroup("config", "ecran"), out = {}, k, m, day, v;
    for(k in g){
      if(!has(g, k)) continue;
      m = /^(\d\d\d\d)(\d\d)(\d\d)(jeremy|liam|nina)$/.exec(k);
      if(!m) continue;
      day = m[1] + "-" + m[2] + "-" + m[3]; v = String(g[k]);
      (out[day] = out[day] || []).push({kid: m[4], motif: v === C.NO_BAN ? "" : v, key: k});
    }
    return out;
  }
  function toggleBanDay(str, on){
    if(str < todayStr) return;
    if(!ui.banTouched){ ui.banTouched = true; ui.banDays = {}; }
    if(on === true) ui.banDays[str] = 1;
    else if(ui.banDays[str]) delete ui.banDays[str];
    else ui.banDays[str] = 1;
    render();
  }
  function renderBan(){
    var box = $("ban"), i;
    box.innerHTML = "";
    box.appendChild(el("h2", null, "📵 Journée sans écran"));
    box.appendChild(el("div", "sh-sub", "Pas d'écran de toute la journée, même si toutes les tâches sont faites : le feu de l'enfant reste rouge, avec le motif."));
    var quick = el("div", "chips"), seenQ = {};
    [["Aujourd'hui", todayStr], ["Demain", tomorrowStr], ["Samedi", nextDow(6)], ["Dimanche", nextDow(0)]].forEach(function(q){
      if(seenQ[q[1]]) return;
      seenQ[q[1]] = 1;
      quick.appendChild(btn(q[0], "chip" + (ui.banDays[q[1]] ? " on" : ""), function(){ toggleBanDay(q[1]); }));
    });
    box.appendChild(quick);
    var other = el("div", "fl");
    other.appendChild(el("span", null, "Autre jour :"));
    var date = el("input"); date.type = "date"; date.min = todayStr;
    date.onchange = function(){ if(/^\d\d\d\d-\d\d-\d\d$/.test(date.value) && date.value >= todayStr) toggleBanDay(date.value, true); };
    other.appendChild(date);
    box.appendChild(other);
    var picked = keys(ui.banDays).sort();
    box.appendChild(el("div", "sh-sub", picked.length ? "Jours choisis : " + picked.map(shortDay).join(", ") : "Aucun jour choisi."));
    var who = el("div", "chips");
    KIDS.forEach(function(k){
      var b = btn(kidName(k), "chip kid" + (ui.banKids[k] ? " on" : ""), function(){ if(ui.banKids[k]) delete ui.banKids[k]; else ui.banKids[k] = 1; render(); });
      if(ui.banKids[k] && K[k] && K[k].color){ b.style.background = K[k].color; b.style.borderColor = K[k].color; }
      who.appendChild(b);
    });
    var all = KIDS.filter(function(k){ return ui.banKids[k]; }).length === KIDS.length;
    who.appendChild(btn("Les 3", "chip" + (all ? " on" : ""), function(){
      if(all) ui.banKids = {}; else KIDS.forEach(function(k){ ui.banKids[k] = 1; });
      render();
    }));
    box.appendChild(who);
    var motif = textInput(ui.banMotif, "Motif, facultatif (ex. dispute à table)", function(v){ ui.banMotif = v; });
    motif.maxLength = 60;
    box.appendChild(motif);
    box.appendChild(btn("📵 Interdire les écrans", "bad big", addBan));

    box.appendChild(el("div", "sec", "Prévues"));
    if(!S.known("config")){ loading(box, "les réglages"); return; }
    var list = bans(), days = keys(list).filter(function(d){ return d >= todayStr; }).sort();
    if(!days.length){ box.appendChild(el("div", "empty", "Aucune journée sans écran prévue.")); return; }
    for(i = 0; i < days.length; i++){
      (function(day){
        box.appendChild(el("div", "sec", dayText(day)));
        list[day].sort(function(a, b){ return KIDS.indexOf(a.kid) - KIDS.indexOf(b.kid); });
        list[day].forEach(function(e){
          var row = el("div", "row"), nm = el("div", "nm", "📵 " + kidName(e.kid));
          nm.appendChild(el("small", null, e.motif ? "Motif : " + e.motif : "Sans motif"));
          row.appendChild(nm);
          var key = "ban:" + e.key, armed = ui.confirm === key;
          var x = el("button", "x" + (armed ? " armed" : ""), armed ? "Retirer ?" : "✕"); x.type = "button";
          x.onclick = function(){ twoTap(key, function(){ S.setConfig("ecran", e.key, null); flash("Écrans de nouveau permis pour " + kidName(e.kid) + " · " + shortDay(day) + "."); }); };
          row.appendChild(x);
          box.appendChild(row);
        });
      })(days[i]);
    }
  }
  function addBan(){
    if(!S.known("config")){ flash(waitLong("config") ? "Impossible d'enregistrer : pas de réseau, ou règle /config pas publiée (FIREBASE.md, étape 6)." : "Les réglages ne sont pas encore chargés : réessaie dans un instant."); return; }
    var days = keys(ui.banDays).filter(function(d){ return d >= todayStr; }).sort(), kids = KIDS.filter(function(k){ return ui.banKids[k]; });
    var motif = clean(ui.banMotif, 60);
    if(!days.length){ flash("Choisis au moins un jour."); return; }
    if(!kids.length){ flash("Choisis au moins un enfant."); return; }
    days.forEach(function(d){ kids.forEach(function(k){ S.setConfig("ecran", d.replace(/-/g, "") + k, motif || C.NO_BAN); }); });
    flash("✓ Pas d'écran pour " + kids.map(kidName).join(", ") + " · " + days.map(shortDay).join(", ") + (motif ? " (" + motif + ")" : "") + ".");
    ui.banMotif = ""; ui.banKids = {}; ui.banDays = {}; ui.banDays[todayStr] = 1; ui.banTouched = false;
    render();
  }
  // Les journées sans écran passées depuis plus de 15 jours sont effacées (elles ne servent plus à rien).
  // Jamais sur la tablette partagée (la page s'ouvre sous le verrou : un enfant qui avance la date ne doit rien effacer),
  // seulement d'après la base, et jamais à moins de 15 jours de la plus récente (appareil dont la date est en avance).
  function prune(){
    if(pruned || marked || !S.fresh("config")) return;
    // « aujourd'hui » vu par les serveurs de Google (jeton de connexion), pas par l'appareil, dont la date peut être en avance
    var real = S.serverTime ? S.serverTime() : 0;
    if(!real) return;
    pruned = true;
    var ref = new Date(Math.min(Date.now(), real)), limit = C.ymd(addDaysTo(ref, -15)).replace(/-/g, ""), g = S.getGroup("config", "ecran"), k;
    for(k in g){ if(has(g, k) && /^\d{8}/.test(k) && k.slice(0, 8) < limit) S.setConfig("ecran", k, null); }
  }


  // =============== 💰 Argent de poche ===============
  // "21.5|mois|0.2" : montant, période, prix d'une tâche oubliée (absent : pas de retenue)
  function moneyOf(kid){
    var v = S.getGroup("bilan", "argent")[kid], m = /^(\d+(?:\.\d{1,2})?)\|(semaine|mois)(?:\|(\d+(?:\.\d{1,2})?))?$/.exec(String(v || ""));
    return m ? {amount: m[1].replace(".", ","), per: m[2], price: m[3] ? m[3].replace(".", ",") : ""} : {amount: "", per: "semaine", price: ""};
  }
  function moneyRaw(){ var g = S.getGroup("bilan", "argent"); return KIDS.map(function(k){ return g[k] || ""; }).join("#"); }
  function renderMoney(){
    var box = $("money");
    box.innerHTML = "";
    box.appendChild(el("h2", null, "💰 Argent de poche"));
    box.appendChild(el("div", "sh-sub", "Sert au bilan : chaque tâche obligatoire pas faite retire le prix choisi pour l'enfant (vide : pas de retenue), jamais plus que l'argent de la période. Argent de poche par mois : le bilan se règle une fois par mois ; par semaine, chaque semaine."));
    // le formulaire part de la base (pas de la copie de l'appareil, peut-être ancienne)
    if(!S.fresh("bilan")){ loading(box, "l'argent de poche", "bilan"); return; }
    // pas encore touché : il suit la base (l'autre parent a pu changer un montant)
    if(!ui.money || (!ui.moneyDirty && ui.moneySrc !== moneyRaw())){
      ui.money = {}; ui.moneyStart = {}; ui.moneyBase = {}; ui.moneySrc = moneyRaw(); ui.moneyDirty = false;
      var g0 = S.getGroup("bilan", "argent");
      KIDS.forEach(function(k){ ui.money[k] = moneyOf(k); ui.moneyStart[k] = moneyOf(k); ui.moneyBase[k] = has(g0, k) ? g0[k] : null; });
    }
    if(ui.moneyDirty && ui.moneySrc !== moneyRaw()) box.appendChild(el("div", "msg", "L'argent de poche vient d'être changé sur un autre appareil. Seuls les enfants que tu as modifiés ici seront enregistrés, et pas si l'autre parent a changé le même enfant : vérifie avant d'enregistrer."));
    KIDS.forEach(function(k){
      var line = el("div", "money"), m = ui.money[k];
      line.appendChild(el("b", null, kidName(k)));
      // champ texte (clavier numérique) : « 7,50 » avec une virgule est accepté partout, ce qu'un champ « nombre » ne garantit pas
      var inp = el("input"); inp.type = "text"; inp.maxLength = 7; inp.placeholder = "0"; inp.className = "amount";
      inp.setAttribute("inputmode", "decimal"); inp.setAttribute("autocomplete", "off");
      inp.value = m.amount;
      inp.oninput = function(){ m.amount = inp.value; ui.moneyDirty = true; };
      line.appendChild(inp);
      line.appendChild(el("span", null, "€"));
      var sel = el("select");
      [["semaine", "par semaine"], ["mois", "par mois"]].forEach(function(p){
        var o = el("option", null, p[1]); o.value = p[0]; if(m.per === p[0]) o.selected = true; sel.appendChild(o);
      });
      sel.onchange = function(){ m.per = sel.value; ui.moneyDirty = true; };
      line.appendChild(sel);
      box.appendChild(line);
      // prix d'une tâche oubliée, sous le montant
      var line2 = el("div", "money");
      line2.appendChild(el("b", null, ""));
      var pin = el("input"); pin.type = "text"; pin.maxLength = 6; pin.className = "amount price";
      pin.setAttribute("inputmode", "decimal"); pin.setAttribute("autocomplete", "off");
      pin.value = m.price;
      pin.oninput = function(){ m.price = pin.value; ui.moneyDirty = true; };
      line2.appendChild(pin);
      line2.appendChild(el("span", null, "€ par tâche oubliée"));
      box.appendChild(line2);
    });
    box.appendChild(btn("Enregistrer l'argent de poche", "ok", saveMoney));
  }
  function saveMoney(){
    if(!ui.money || !needFresh("bilan")) return;
    var bad = [], badPrice = [], noAmount = [], cur = S.getGroup("bilan", "argent"), out = {}, changed = 0, moved = [];
    // Le montant, la période et le prix d'une tâche oubliée vont ensemble : pour un enfant changé ici, on écrit ce qui est
    // affiché, et seulement si personne n'a changé cet enfant depuis l'ouverture du formulaire (sinon on ne devine pas : on le dit).
    var num = function(v){ return String(v == null ? "" : v).replace(/\s+/g, "").replace(/€$/, "").replace(",", "."); };
    KIDS.forEach(function(k){
      var m = ui.money[k], s = ui.moneyStart[k];
      if(m.amount === s.amount && m.per === s.per && m.price === s.price){ out[k] = undefined; return; }
      if((has(cur, k) ? cur[k] : null) !== ui.moneyBase[k]){ moved.push(kidName(k)); return; }
      var a = num(m.amount), p = num(m.price);
      // montant vide ou 0 : plus d'argent de poche ; un prix tapé sans montant ne s'enregistre pas (on le dit)
      if(a === "" || /^0+([.]0*)?$/.test(a)){
        if(p !== "" && m.price !== s.price){ noAmount.push(kidName(k)); return; }
        out[k] = null; return;
      }
      var n = Math.round(parseFloat(a) * 100) / 100;
      if(!/^\d+([.]\d*)?$/.test(a) || isNaN(n) || n > 500){ bad.push(kidName(k)); return; }
      // prix vide : pas de retenue ; 0 : pas de retenue non plus, mais choisi ; au centime près (0,005 est refusé, pas arrondi)
      var pn = p === "" ? null : parseFloat(p);
      if(p !== "" && (!/^\d+([.]\d{0,2})?$/.test(p) || isNaN(pn) || pn > 500)){ badPrice.push(kidName(k)); return; }
      out[k] = String(n) + "|" + (m.per === "mois" ? "mois" : "semaine") + (pn == null ? "" : "|" + String(pn));
    });
    if(moved.length){
      flash("L'argent de poche de " + moved.join(", ") + " vient d'être changé sur un autre appareil : rien n'a été enregistré. Vérifie les montants et refais-le.");
      ui.money = null; render(); return;
    }
    if(bad.length){ flash("Montant à revoir pour " + bad.join(", ") + " (un nombre entre 0 et 500, ex. 7,50) : rien n'a été enregistré."); return; }
    if(badPrice.length){ flash("Prix par tâche oubliée à revoir pour " + badPrice.join(", ") + " (vide, ou un nombre entre 0 et 500 au centime près, ex. 0,20) : rien n'a été enregistré."); return; }
    if(noAmount.length){ flash("Mets d'abord l'argent de poche de " + noAmount.join(", ") + " : le prix par tâche oubliée ne compte qu'avec un montant. Rien n'a été enregistré."); return; }
    KIDS.forEach(function(k){
      if(out[k] === undefined) return;
      if(out[k] === null){ if(has(cur, k)){ S.setBilan("argent", k, null, ui.moneyBase[k]); changed++; } }
      else if(cur[k] !== out[k]){ S.setBilan("argent", k, out[k], ui.moneyBase[k]); changed++; }
    });
    flash(changed ? "✓ Argent de poche enregistré." : "Rien n'a changé.");
    ui.money = null;
    render();
  }


  // =============== 🏋️ Le sport ===============
  function setKid(k){
    if(ui.kid === k) return;
    ui.kid = k; ui.sport = null; ui.confirm = null;
    try{ localStorage.setItem(KID_K, k); }catch(e){}
    render();
  }
  function sportValues(kid){
    var c = C.kidCfg(K[kid]), s = c.sport || {}, out = {w: {}, n: {}, t: {}, tm: {}}, k;
    for(k in C.SPORT_NUM){ if(has(C.SPORT_NUM, k)) out[k] = s[k] != null ? String(s[k]) : ""; }
    C.EXOS.forEach(function(x){
      var sec = (s.t || {})[x] || 0;
      out.w[x] = (c.sportWeights || {})[x] || ""; out.n[x] = (c.sportNotes || {})[x] || "";
      out.t[x] = sec ? String(sec) : ""; out.tm[x] = sec ? "time" : "rep";
    });
    out.days = (c.sportDays || [3, 0]).slice();
    return out;
  }
  // L'aperçu du circuit, d'après le formulaire (même texte que la tâche du jour de l'enfant)
  function preview(f){
    var sp = {t: {}}, k;
    for(k in C.SPORT_NUM){ if(has(C.SPORT_NUM, k)) sp[k] = parseInt(f[k], 10) || 0; }
    C.EXOS.forEach(function(x){ sp.t[x] = f.tm[x] === "time" ? (parseInt(f.t[x], 10) || 0) : 0; });
    return C.sportText(sp);
  }
  function sportRaw(kid){ return S.getGroup("config", kid).sport || ""; }
  function sameSport(a, b){ return JSON.stringify(a) === JSON.stringify(b); }
  function renderSport(){
    var box = $("sport"), kid = ui.kid;
    box.innerHTML = "";
    box.appendChild(el("h2", null, "🏋️ Le sport"));
    var bar = el("div", "chips");
    KIDS.forEach(function(k){
      var b = btn(kidName(k), "chip kid" + (ui.kid === k ? " on" : ""), function(){ setKid(k); });
      if(ui.kid === k && K[k] && K[k].color){ b.style.background = K[k].color; b.style.borderColor = K[k].color; }
      bar.appendChild(b);
    });
    box.appendChild(bar);
    if(!S.fresh("config")){ loading(box, "les réglages"); return; }
    // le formulaire suit la base tant qu'il n'a pas été touché ; touché, on prévient si l'autre parent a changé le sport
    if(!ui.sport || ui.sportKid !== kid || (ui.sportSrc !== sportRaw(kid) && sameSport(ui.sport, ui.sportStart))){
      ui.sport = sportValues(kid); ui.sportStart = sportValues(kid); ui.sportKid = kid; ui.sportSrc = sportRaw(kid);
    }
    var f = ui.sport, pv = el("div", "preview", preview(f));
    if(ui.sportSrc !== sportRaw(kid)) box.appendChild(el("div", "msg", "Le sport de " + kidName(kid) + " vient d'être changé sur un autre appareil : seuls les champs que tu as modifiés ici seront enregistrés."));
    box.appendChild(pv);
    function nums(list){
      var w = el("div", "nums");
      list.forEach(function(p){
        var key = p[0], r = C.SPORT_NUM[key], cell = el("label", "num"), row = el("span", "v");
        cell.appendChild(el("span", "l", p[1]));
        var i = el("input"); i.type = "number"; i.min = String(r[0]); i.max = String(r[1]); i.step = "1";
        i.setAttribute("inputmode", "numeric");
        i.value = f[key];
        i.oninput = function(){ f[key] = i.value; pv.textContent = preview(f); };
        row.appendChild(i);
        if(p[2]) row.appendChild(el("span", "u", p[2]));
        cell.appendChild(row);
        w.appendChild(cell);
      });
      box.appendChild(w);
    }
    box.appendChild(el("div", "sec", "Le circuit"));
    nums([["rounds", "Tours du circuit", ""], ["reps", "Répétitions (exercices en répétitions)", ""]]);
    box.appendChild(el("div", "sh-sub", "Chaque exercice se fait en répétitions, ou au temps : le chrono de l'enfant enchaîne alors les exercices, les pauses et les tours."));
    C.EXOS.forEach(function(x){
      var l = el("div", "exo-line");
      l.appendChild(el("b", null, EXO_NAMES[x]));
      var sel = el("select");
      [["rep", "En répétitions"], ["time", "Au temps"]].forEach(function(p){ var o = el("option", null, p[1]); o.value = p[0]; if(f.tm[x] === p[0]) o.selected = true; sel.appendChild(o); });
      sel.onchange = function(){ f.tm[x] = sel.value; if(sel.value === "time" && !f.t[x]) f.t[x] = "30"; render(); };
      l.appendChild(sel);
      if(f.tm[x] === "time"){
        var ti = el("input"); ti.type = "number"; ti.min = "5"; ti.max = "600"; ti.step = "5"; ti.setAttribute("inputmode", "numeric");
        ti.value = f.t[x];
        ti.oninput = function(){ f.t[x] = ti.value; pv.textContent = preview(f); };
        l.appendChild(ti);
        l.appendChild(el("span", "u", "s"));
      }
      var w = textInput(f.w[x], "Sans poids", function(v){ f.w[x] = v; }); w.maxLength = 40;
      var n = textInput(f.n[x], "Remarque, facultatif", function(v){ f.n[x] = v; }); n.maxLength = 120;
      l.appendChild(w); l.appendChild(n);
      box.appendChild(l);
    });
    nums([["exPause", "Pause entre deux exercices (au chrono)", "s"], ["roundPause", "Pause entre deux tours (au chrono)", "s"]]);
    box.appendChild(el("div", "sec", "La planche"));
    nums([["plankSets", "Planches", ""], ["plankSec", "Durée d'une planche", "s"], ["plankPause", "Pause entre les planches", "s"]]);
    box.appendChild(el("div", "sec", "Les jumping jacks"));
    nums([["jjSets", "Séries de jumping jacks", ""], ["jjReps", "Jumping jacks par série", ""], ["jjPause", "Pause entre les séries", "s"]]);
    box.appendChild(el("div", "sec", "Sport obligatoire le"));
    var days = el("div", "chips");
    WEEK.forEach(function(d){
      var on = f.days.indexOf(d[0]) !== -1;
      days.appendChild(btn(d[1], "chip day" + (on ? " on" : ""), function(){
        var i = f.days.indexOf(d[0]);
        if(i === -1) f.days.push(d[0]); else f.days.splice(i, 1);
        render();
      }));
    });
    box.appendChild(days);
    box.appendChild(el("div", "sh-sub", f.days.length ? "Les autres jours, le sport est facultatif (« si j'en ai envie »)." : "Facultatif tous les jours."));
    box.appendChild(btn("Enregistrer le sport de " + kidName(kid), "ok", saveSport));
    if(has(S.getGroup("config", kid), "sport")){
      var key = "sportreset:" + kid, armed = ui.confirm === key;
      box.appendChild(btn(armed ? "Appuie encore pour revenir au réglage de départ" : "Revenir au réglage de départ", "ghost", function(){
        if(!needFresh("config")) return;
        twoTap(key, function(){ S.setConfig(kid, "sport", null, sportRaw(kid) || null); ui.sport = null; flash("Sport de " + kidName(kid) + " : réglage de départ."); });
      }));
    }
  }
  function saveSport(){
    var f = ui.sport, start = ui.sportStart, out, bad = [], k, v, r, t = {};
    if(!f || !needFresh("config")) return;
    // on part du sport tel qu'il est dans la base, et on n'y reporte que ce que ce parent a changé ici
    out = sportValues(ui.kid);
    for(k in C.SPORT_NUM){
      if(!has(C.SPORT_NUM, k)) continue;
      if(f[k] === start[k]){ out[k] = parseInt(out[k], 10); continue; }
      r = C.SPORT_NUM[k]; v = /^\s*\d+\s*$/.test(f[k]) ? parseInt(f[k], 10) : NaN;
      if(isNaN(v) || v < r[0] || v > r[1]) bad.push(NUM_NAMES[k] + " (" + r[0] + " à " + r[1] + ")");
      else out[k] = v;
    }
    C.EXOS.forEach(function(x){
      var src = (f.tm[x] !== start.tm[x] || f.t[x] !== start.t[x]) ? f : out;
      if(src.tm[x] !== "time"){ t[x] = 0; return; }
      v = /^\s*\d+\s*$/.test(src.t[x]) ? parseInt(src.t[x], 10) : NaN;
      if(isNaN(v) || v < 5 || v > C.EXO_SEC[1]) bad.push(EXO_NAMES[x].toLowerCase() + " au temps (5 à " + C.EXO_SEC[1] + " s)");
      else t[x] = v;
    });
    if(bad.length){ flash("À revoir : " + bad.join(", ") + "."); return; }
    C.EXOS.forEach(function(x){
      if(f.w[x] !== start.w[x]) out.w[x] = f.w[x];
      if(f.n[x] !== start.n[x]) out.n[x] = f.n[x];
      out.w[x] = clean(out.w[x], 40); out.n[x] = clean(out.n[x], 120);
    });
    out.t = t;
    delete out.tm;
    if(!sameSport(f.days.slice().sort(weekOrder), start.days.slice().sort(weekOrder))) out.days = f.days.slice();
    out.days = out.days.slice().sort(weekOrder);
    S.setConfig(ui.kid, "sport", JSON.stringify(out), sportRaw(ui.kid) || null);
    flash("✓ Sport de " + kidName(ui.kid) + " enregistré : " + C.sportText(out) + ".");
    ui.sport = null;
    render();
  }


  // =============== 📱 Cet appareil : code parent (tablette partagée avec les enfants, voir parent.js) ===============
  function renderDevice(){
    var box = $("device"), L = window.ParentLock;
    box.innerHTML = "";
    box.appendChild(el("h2", null, "📱 Cet appareil"));
    if(!L){ box.appendChild(el("div", "empty", "Le code parent n'a pas pu se charger : recharge la page.")); return; }
    if(!ui.code && L.shared()){
      box.appendChild(el("div", "sh-sub", "🔒 Partagé avec les enfants : sur cet appareil, les réglages, le bilan et les tâches ponctuelles demandent le code parent. Sans toucher l'écran pendant 2 minutes, la page se reverrouille."));
      box.appendChild(btn("🔒 Verrouiller maintenant", "ok", function(){ L.lockNow(); }));
      box.appendChild(btn("Changer le code", "ghost", function(){
        L.confirm("Tape le code actuel pour le changer.", function(){ ui.code = {a: "", b: ""}; render(); });
      }));
      var key = "unshare", armed = ui.confirm === key;
      box.appendChild(btn(armed ? "Appuie encore : plus de code sur cet appareil" : "Ne plus demander de code ici", "ghost", function(){
        twoTap(key, function(){
          L.confirm("Tape le code actuel pour ne plus le demander sur cet appareil.", function(){ L.clear(); flash("Cet appareil ne demande plus de code parent."); render(); });
        });
      }));
      return;
    }
    if(!ui.code){
      box.appendChild(el("div", "sh-sub", "Ici, les pages des parents s'ouvrent sans code. Sur la tablette de la cuisine (partagée avec les enfants), demande un code parent : les enfants ne pourront plus y ouvrir les réglages, le bilan ni les tâches ponctuelles. Pas sur vos téléphones."));
      box.appendChild(btn("C'est la tablette de la cuisine : demander un code", "ok", function(){ ui.code = {a: "", b: ""}; render(); }));
      return;
    }
    var f = el("div", "inline");
    f.appendChild(el("div", "sec", "Code parent à 4 chiffres, gardé sur cet appareil seulement"));
    function codeInput(prop, ph){
      // champ numérique masqué, qui n'est pas un champ « mot de passe » (le navigateur ne propose pas de l'enregistrer)
      var i = el("input"); i.type = "tel"; i.className = "code"; i.maxLength = 4; i.placeholder = ph;
      i.setAttribute("inputmode", "numeric"); i.setAttribute("autocomplete", "off");
      i.value = ui.code[prop];
      i.oninput = function(){ var v = i.value.replace(/\D/g, "").slice(0, 4); ui.code[prop] = v; if(i.value !== v) i.value = v; };
      return i;
    }
    f.appendChild(codeInput("a", "Code"));
    f.appendChild(codeInput("b", "Le même code"));
    f.appendChild(btn("Enregistrer le code", "ok", function(){
      var a = ui.code.a, b = ui.code.b;
      if(!/^\d{4}$/.test(a)){ flash("Le code fait 4 chiffres."); return; }
      if(a !== b){ flash("Les deux codes ne sont pas les mêmes : retape-les."); return; }
      if(!L.setCode(a)){ flash("Cet appareil n'a pas pu garder le code (navigation privée ?)."); return; }
      ui.code = null;
      flash("✓ Code parent enregistré sur cet appareil : il sera demandé pour les réglages, le bilan et les tâches ponctuelles.");
      render();
    }));
    f.appendChild(btn("Annuler", "ghost", function(){ ui.code = null; render(); }));
    box.appendChild(f);
  }

  // ---- Affichage ----
  function typing(){
    var a = document.activeElement;
    return !!(a && a.tagName && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && app.contains(a));
  }
  function render(){
    pendingRender = false;
    ui.waitShown = false;
    renderStatus();
    renderTasks(); renderOneOffs(); renderSport(); renderBan(); renderMoney(); renderDevice();
  }

  function onChange(){
    showLost();
    if(flashText === WAIT_MSG && S.fresh("config") && S.fresh("bilan")){ flashText = ""; }
    renderStatus();
    prune();
    if(typing()){ pendingRender = true; return; }   // on ne redessine pas sous les doigts de quelqu'un qui écrit
    render();
  }
  app.addEventListener("focusout", function(){ if(pendingRender) setTimeout(function(){ if(!typing()) render(); }, 150); });

  S.watch([], [], onChange, ["config", "bilan", "extra"]);
  renderMenu();
  render();
  showLost();
  // page restée ouverte la nuit : « aujourd'hui » doit changer (pas sous les doigts de quelqu'un qui écrit)
  setInterval(function(){
    if(C.ymd(new Date()) !== todayStr && !typing()){ location.reload(); return; }
    if(document.hidden) return;   // page masquée : rien à redessiner (l'attente de la base ne compte qu'à l'écran)
    renderStatus();
    if((ui.waitShown || !S.fresh("config") || !S.fresh("bilan")) && !typing()) render();   // « Chargement… », puis la base, ou le message d'erreur
  }, 3000);
  document.addEventListener("visibilitychange", function(){ if(!typing()) render(); });   // retour : « Chargement… » tant que la base n'a pas répondu
})();
