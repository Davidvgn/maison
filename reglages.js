/* ================================================================
   Page des parents : les réglages (reglages.html), compte « famille » seulement.
   - Journée sans écran : un ou plusieurs jours, un ou plusieurs enfants, un motif ;
     l'écran est interdit toute la journée, même si toutes les tâches sont faites.
   - Argent de poche de chaque enfant (pour le bilan de la semaine).
   - Pour chaque enfant : son sport (tours, répétitions, durées, matériel, jours où il
     est obligatoire), ses tâches à lui (ajouter, renommer, retirer, jours, facultative),
     et les tâches communes masquées pour lui.
   Données (voir sync.js, chores-core.js, database.rules.json) :
     /config/ecran/<AAAAMMJJ><enfant> = "motif"
     /config/<enfant>/sport | taches | cachees = JSON (format décrit dans chores-core.js)
     /bilan/argent/<enfant> = "10|semaine" ou "40|mois"
   Sans réglage enregistré, children.js fait foi ; « Revenir au réglage de départ » efface le réglage.
   JavaScript ancien (ES5).
   ================================================================ */
(function(){
  "use strict";

  var S = window.Sync, H = window.Shop, C = window.Chores, K = window.CHILDREN || {};
  var KIDS = ["jeremy", "liam", "nina"];
  var WEEK = [[1, "L"], [2, "M"], [3, "M"], [4, "J"], [5, "V"], [6, "S"], [0, "D"]];   // lundi d'abord
  var DAY_SHORT = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
  var BLOCK_NAMES = {matin: "☀️ Le matin", rentrant: "🏠 En rentrant de l'école", apprendre: "📖 Apprendre et lire",
                     menage: "🧹 Ménage chambre", sport: "💪 Sport", avant19: "🚿 Avant 19 h", soir: "🌙 Le soir"};
  var EXO_NAMES = {abdos: "Abdos", biceps: "Biceps", squats: "Squats", epaules: "Épaules"};
  var NUM_NAMES = {rounds: "tours", reps: "répétitions", plankSets: "nombre de planches", plankSec: "durée de la planche",
                   plankPause: "pause de la planche", jjSets: "séries de jumping jacks", jjReps: "jumping jacks par série",
                   jjPause: "pause des jumping jacks"};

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
  if(!S || !H || !C || !C.kidCfg){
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
  function showLost(){
    var keep = function(p){ return /^config\//.test(p) || /^bilan\/argent\//.test(p); };
    var shown = S.pendingConflicts ? S.pendingConflicts().filter(keep) : [];
    alertBox.innerHTML = "";
    if(!shown.length){ alertBox.style.display = "none"; return; }
    alertBox.style.display = "block";
    alertBox.appendChild(document.createTextNode("⚠️ Pas enregistré, changé sur un autre appareil entre-temps : " + shown.map(S.describe).join(", ") + ". Vérifie et refais si besoin. "));
    // « OK » n'efface que ce qui était affiché (un conflit relevé entre-temps reste à voir)
    alertBox.appendChild(btn("OK", "sm", function(){ S.takeConflicts(function(p){ return shown.indexOf(p) !== -1; }); showLost(); }));
  }


  // ---- État de l'écran ----
  var today = new Date(), todayStr = C.ymd(today);
  var KID_K = "maison:reglages:kid";
  var ui = {kid: "jeremy", banDays: {}, banKids: {}, banMotif: "", banTouched: false, confirm: null,
            money: null, sport: null, sportKid: null, edit: null, form: null, code: null};
  try{ var savedKid = localStorage.getItem(KID_K); if(savedKid && K[savedKid]) ui.kid = savedKid; }catch(e0){}
  if(qs("kid") && K[qs("kid")]) ui.kid = qs("kid");
  ui.banDays[todayStr] = 1;   // « Aujourd'hui » par défaut ; le premier jour touché remplace ce choix
  var flashText = "", flashTimer = null, confirmTimer = null, armedAt = 0, pendingRender = false, pruned = false;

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
  function dayText(str){
    var d = parseDay(str), name = C.DAY_NAMES[d.getDay()] + " " + d.getDate() + " " + C.MONTHS[d.getMonth()];
    if(str === todayStr) return "Aujourd'hui · " + name;
    if(str === C.ymd(addDaysTo(today, 1))) return "Demain · " + name;
    return cap(name);
  }
  function shortDay(str){ var d = parseDay(str); return DAY_SHORT[d.getDay()] + " " + d.getDate() + "/" + (d.getMonth() + 1); }
  function nextDow(dow){
    for(var i = 0; i < 7; i++){ var d = addDaysTo(today, i); if(d.getDay() === dow) return C.ymd(d); }
    return todayStr;
  }
  function keys(o){ var out = [], k; for(k in o){ if(has(o, k)) out.push(k); } return out; }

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
    [["Aujourd'hui", todayStr], ["Demain", C.ymd(addDaysTo(today, 1))], ["Samedi", nextDow(6)], ["Dimanche", nextDow(0)]].forEach(function(q){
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
  function moneyOf(kid){
    var v = S.getGroup("bilan", "argent")[kid], m = /^(\d+(?:\.\d{1,2})?)\|(semaine|mois)$/.exec(String(v || ""));
    return m ? {amount: m[1].replace(".", ","), per: m[2]} : {amount: "", per: "semaine"};
  }
  function moneyRaw(){ var g = S.getGroup("bilan", "argent"); return KIDS.map(function(k){ return g[k] || ""; }).join("#"); }
  function renderMoney(){
    var box = $("money");
    box.innerHTML = "";
    box.appendChild(el("h2", null, "💰 Argent de poche"));
    box.appendChild(el("div", "sh-sub", "Sert au bilan de la semaine : chaque tâche obligatoire non faite retire sa part, soit l'argent de poche de la semaine divisé par le nombre de tâches obligatoires de la semaine."));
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
    });
    box.appendChild(btn("Enregistrer l'argent de poche", "ok", saveMoney));
  }
  function saveMoney(){
    if(!ui.money || !needFresh("bilan")) return;
    var bad = [], cur = S.getGroup("bilan", "argent"), out = {}, changed = 0, moved = [];
    // Le montant et la période vont ensemble : pour un enfant changé ici, on écrit ce qui est affiché, et seulement si
    // personne n'a changé cet enfant depuis l'ouverture du formulaire (sinon on ne devine pas : on le dit).
    KIDS.forEach(function(k){
      var m = ui.money[k], s = ui.moneyStart[k];
      if(m.amount === s.amount && m.per === s.per){ out[k] = undefined; return; }
      if((has(cur, k) ? cur[k] : null) !== ui.moneyBase[k]){ moved.push(kidName(k)); return; }
      var a = String(m.amount == null ? "" : m.amount).replace(/\s+/g, "").replace(/€$/, "").replace(",", ".");
      if(a === "" || /^0+([.]0*)?$/.test(a)){ out[k] = null; return; }
      var n = Math.round(parseFloat(a) * 100) / 100;
      if(!/^\d+([.]\d*)?$/.test(a) || isNaN(n) || n > 500){ bad.push(kidName(k)); return; }
      out[k] = String(n) + "|" + (m.per === "mois" ? "mois" : "semaine");
    });
    if(moved.length){
      flash("L'argent de poche de " + moved.join(", ") + " vient d'être changé sur un autre appareil : rien n'a été enregistré. Vérifie les montants et refais-le.");
      ui.money = null; render(); return;
    }
    if(bad.length){ flash("Montant à revoir pour " + bad.join(", ") + " (un nombre entre 0 et 500, ex. 7,50) : rien n'a été enregistré."); return; }
    KIDS.forEach(function(k){
      if(out[k] === undefined) return;
      if(out[k] === null){ if(has(cur, k)){ S.setBilan("argent", k, null, ui.moneyBase[k]); changed++; } }
      else if(cur[k] !== out[k]){ S.setBilan("argent", k, out[k], ui.moneyBase[k]); changed++; }
    });
    flash(changed ? "✓ Argent de poche enregistré." : "Rien n'a changé.");
    ui.money = null;
    render();
  }


  // =============== Choix de l'enfant ===============
  function renderKidbar(){
    var box = $("kidbar");
    box.innerHTML = "";
    box.appendChild(el("span", "lbl", "Réglages de :"));
    KIDS.forEach(function(k){
      var b = btn(kidName(k), "chip kid" + (ui.kid === k ? " on" : ""), function(){ setKid(k); });
      if(ui.kid === k && K[k] && K[k].color){ b.style.background = K[k].color; b.style.borderColor = K[k].color; }
      box.appendChild(b);
    });
  }
  function setKid(k){
    if(ui.kid === k) return;
    ui.kid = k; ui.sport = null; ui.edit = null; ui.form = null; ui.confirm = null;
    try{ localStorage.setItem(KID_K, k); }catch(e){}
    render();
  }

  // =============== 🏋️ Sport ===============
  function sportValues(kid){
    var c = C.kidCfg(K[kid]), s = c.sport || {}, out = {w: {}, n: {}}, k;
    for(k in C.SPORT_NUM){ if(has(C.SPORT_NUM, k)) out[k] = s[k] != null ? String(s[k]) : ""; }
    C.EXOS.forEach(function(x){ out.w[x] = (c.sportWeights || {})[x] || ""; out.n[x] = (c.sportNotes || {})[x] || ""; });
    out.days = (c.sportDays || [3, 0]).slice();
    return out;
  }
  function preview(f){
    return f.rounds + " tours × " + f.reps + " de chaque exercice · planche " + f.plankSets + " × " + f.plankSec + " s · " +
           f.jjSets + " × " + f.jjReps + " jumping jacks";
  }
  function sportRaw(kid){ return S.getGroup("config", kid).sport || ""; }
  function sameSport(a, b){ return JSON.stringify(a) === JSON.stringify(b); }
  function renderSport(){
    var box = $("sport"), kid = ui.kid;
    box.innerHTML = "";
    box.appendChild(el("h2", null, "🏋️ Sport de " + kidName(kid)));
    if(!S.fresh("config")){ loading(box, "les réglages"); return; }
    // le formulaire suit la base tant qu'il n'a pas été touché ; touché, on prévient si l'autre parent a changé le sport
    if(!ui.sport || ui.sportKid !== kid || (ui.sportSrc !== sportRaw(kid) && sameSport(ui.sport, ui.sportStart))){
      ui.sport = sportValues(kid); ui.sportStart = sportValues(kid); ui.sportKid = kid; ui.sportSrc = sportRaw(kid);
    }
    var f = ui.sport, pv = el("div", "preview", preview(f));
    if(ui.sportSrc !== sportRaw(kid)) box.appendChild(el("div", "msg", "Le sport de " + kidName(kid) + " vient d'être changé sur un autre appareil : seuls les champs que tu as modifiés ici seront enregistrés."));
    box.appendChild(pv);
    var nums = el("div", "nums");
    [["rounds", "Tours du circuit", ""], ["reps", "Répétitions de chaque exercice", ""],
     ["plankSets", "Planches", ""], ["plankSec", "Durée d'une planche", "s"], ["plankPause", "Pause entre les planches", "s"],
     ["jjSets", "Séries de jumping jacks", ""], ["jjReps", "Jumping jacks par série", ""], ["jjPause", "Pause entre les séries", "s"]].forEach(function(p){
      var key = p[0], r = C.SPORT_NUM[key], cell = el("label", "num"), row = el("span", "v");
      cell.appendChild(el("span", "l", p[1]));
      var i = el("input"); i.type = "number"; i.min = String(r[0]); i.max = String(r[1]); i.step = "1";
      i.setAttribute("inputmode", "numeric");
      i.value = f[key];
      i.oninput = function(){ f[key] = i.value; pv.textContent = preview(f); };
      row.appendChild(i);
      if(p[2]) row.appendChild(el("span", "u", p[2]));
      cell.appendChild(row);
      nums.appendChild(cell);
    });
    box.appendChild(nums);
    box.appendChild(el("div", "sec", "Matériel et remarques"));
    C.EXOS.forEach(function(x){
      var l = el("div", "exo-line");
      l.appendChild(el("b", null, EXO_NAMES[x]));
      var w = textInput(f.w[x], "Sans poids", function(v){ f.w[x] = v; }); w.maxLength = 40;
      var n = textInput(f.n[x], "Remarque, facultatif", function(v){ f.n[x] = v; }); n.maxLength = 120;
      l.appendChild(w); l.appendChild(n);
      box.appendChild(l);
    });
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
    var f = ui.sport, start = ui.sportStart, out, bad = [], k, v, r;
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
    if(bad.length){ flash("À revoir : " + bad.join(", ") + "."); return; }
    C.EXOS.forEach(function(x){
      if(f.w[x] !== start.w[x]) out.w[x] = f.w[x];
      if(f.n[x] !== start.n[x]) out.n[x] = f.n[x];
      out.w[x] = clean(out.w[x], 40); out.n[x] = clean(out.n[x], 120);
    });
    if(!sameSport(f.days.slice().sort(weekOrder), start.days.slice().sort(weekOrder))) out.days = f.days.slice();
    out.days = out.days.slice().sort(weekOrder);
    S.setConfig(ui.kid, "sport", JSON.stringify(out), sportRaw(ui.kid) || null);
    flash("✓ Sport de " + kidName(ui.kid) + " enregistré : " + preview(out) + ".");
    ui.sport = null;
    render();
  }

  // =============== 📋 Ses tâches à lui ===============
  function copyTask(x){
    return {k: x.k, b: x.b, e: x.e || "", l: x.l, n: x.n || "", d: x.d ? x.d.slice() : null, s: !!x.s, we: !!x.we, o: !!x.o, c: x.c || ""};
  }
  function ownList(kid){ return (C.kidCfg(K[kid]).own || []).map(copyTask); }
  function pack(x){
    var o = {k: x.k, b: x.b, l: x.l};
    if(x.e) o.e = x.e;
    if(x.n) o.n = x.n;
    if(x.d) o.d = x.d;
    if(x.s) o.s = 1;
    if(x.we) o.we = 1;
    if(x.o) o.o = 1;
    if(x.c) o.c = x.c;
    return o;
  }
  // Tâches communes de cet enfant (sans ses tâches à lui), sur les 14 prochains jours
  function commonTasks(kid){
    var seen = {}, out = [], i, d, tm;
    for(i = 0; i < 14; i++){
      d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 12, 0, 0);
      tm = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12, 0, 0);
      C.buildTasks(K[kid], d, tm, {noOwn: true, keepHidden: true}).forEach(function(t){
        if(t.id === "avant19_Viderlelavevaisselle" || seen[t.id]) return;   // remplacée par la tuile du lave-vaisselle
        seen[t.id] = 1;
        out.push({id: t.id, block: t.block, emoji: t.emoji, label: t.label});
      });
    }
    return out;
  }
  function newKey(kid, block, label, list, skip){
    var base = (C.taskKey(label) || "tache").slice(0, 37), k = base, n = 2, used = {}, common = {};
    list.forEach(function(x, i){ if(i !== skip && x.b === block) used[x.k] = 1; });
    commonTasks(kid).forEach(function(t){ common[t.id] = 1; });
    common.avant19_Viderlelavevaisselle = 1;   // réservée à l'ancienne tâche fixe du lave-vaisselle (pages sans la tuile)
    while(used[k] || common[block + "_" + k]){ k = base + n; n++; }
    return k;
  }
  function when(x){
    var parts = [];
    if(x.we) parts.push("1 fois le week-end");
    else if(x.d && x.d.length && x.d.length < 7) parts.push(x.d.slice().sort(weekOrder).map(function(d){ return DAY_SHORT[d]; }).join(", "));
    else if(!x.s) parts.push("tous les jours");
    if(x.s) parts.push("jours d'école");
    if(x.o) parts.push("facultative");
    return cap(parts.join(" · "));
  }
  // Une tâche se retrouve par son moment, sa clé et son rang parmi celles qui ont la même clé, pas par sa place dans
  // la liste (l'autre parent a pu ajouter ou retirer une tâche entre-temps). Deux tâches peuvent avoir la même clé :
  // le Febreze de Nina, le mercredi et une fois le week-end (même coche, jamais le même jour).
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
  function sameRef(a, b){ return !!(a && b && a.b === b.b && a.k === b.k && (a.n || 0) === (b.n || 0)); }
  function editing(ref){ return !!(ui.edit && ui.edit !== "new" && sameRef(ui.edit, ref)); }
  // Jours où la tâche peut tomber (0 = dimanche) : deux tâches du même nom au même moment ne se gênent pas si leurs jours ne se croisent pas
  function daysOf(x){ return x.we ? [6, 0] : (x.d && x.d.length ? x.d : [0, 1, 2, 3, 4, 5, 6]); }
  function overlap(a, b){
    var da = daysOf(a), db = daysOf(b), i;
    for(i = 0; i < da.length; i++){ if(db.indexOf(da[i]) !== -1) return true; }
    return false;
  }
  function openForm(x, ref){
    ui.edit = x === "new" ? "new" : ref;
    ui.form = x === "new" ? {k: "", b: "soir", e: "", l: "", n: "", d: null, s: false, we: false, o: false, c: ""} : copyTask(x);
    ui.confirm = null;
    render();
    try{ var f = $("tLabel"); if(f) f.focus(); }catch(e){}
  }
  function closeForm(){ ui.edit = null; ui.form = null; }
  function taskForm(){
    var f = ui.form, box = el("div", "inline");
    box.appendChild(el("div", "sec", ui.edit === "new" ? "Nouvelle tâche pour " + kidName(ui.kid) : "Modifier la tâche"));
    var lab = textInput(f.l, "La tâche (ex. Mettre la table)", function(v){ f.l = v; }); lab.maxLength = 80; lab.id = "tLabel";
    box.appendChild(lab);
    var note = textInput(f.n, "Précision, facultatif (ex. Avec Nina)", function(v){ f.n = v; }); note.maxLength = 120;
    box.appendChild(note);
    var emo = textInput(f.e, "Emoji, facultatif (ex. 🍽️)", function(v){ f.e = v; }); emo.maxLength = 8;
    box.appendChild(emo);
    var wl = el("div", "fl");
    wl.appendChild(el("span", null, "Moment :"));
    var sel = el("select");
    C.OWN_BLOCKS.forEach(function(b){ var o = el("option", null, BLOCK_NAMES[b]); o.value = b; if(f.b === b) o.selected = true; sel.appendChild(o); });
    sel.onchange = function(){ f.b = sel.value; };
    wl.appendChild(sel);
    box.appendChild(wl);
    box.appendChild(el("div", "sec", "Jours"));
    var days = el("div", "chips"), every = !f.d || !f.d.length || f.d.length === 7;
    days.appendChild(btn("Tous les jours", "chip" + (every && !f.we ? " on" : ""), function(){ f.d = null; f.we = false; render(); }));
    WEEK.forEach(function(d){
      var on = !every && !f.we && f.d.indexOf(d[0]) !== -1;
      days.appendChild(btn(d[1], "chip day" + (on ? " on" : ""), function(){
        if(!f.d || f.we || f.d.length === 7) f.d = [];
        f.we = false;
        var i = f.d.indexOf(d[0]);
        if(i === -1) f.d.push(d[0]); else f.d.splice(i, 1);
        if(!f.d.length) f.d = null;
        render();
      }));
    });
    box.appendChild(days);
    function check(text, prop, after){
      var l = el("label", "check-line"), c = el("input"); c.type = "checkbox"; c.checked = !!f[prop];
      c.onchange = function(){ f[prop] = c.checked; if(after) after(c.checked); };
      l.appendChild(c); l.appendChild(document.createTextNode(text));
      return l;
    }
    box.appendChild(check("Une seule fois le week-end (samedi ou dimanche)", "we", function(on){ if(on) f.d = null; render(); }));
    box.appendChild(check("Seulement les jours d'école", "s"));
    box.appendChild(check("Facultative (ne bloque pas l'écran, ne compte pas dans le bilan)", "o"));
    box.appendChild(btn("Enregistrer", "ok", saveTask));
    box.appendChild(btn("Annuler", "ghost", function(){ closeForm(); render(); }));
    return box;
  }
  function saveTask(){
    if(!needFresh("config")) return;
    var f = ui.form, kid = ui.kid, list = ownList(kid), label = H.cap(clean(f.l, 80)), norm = H.norm(label), i;
    var isNew = ui.edit === "new", idx = isNew ? -1 : findTask(list, ui.edit);
    if(!f) return;
    if(!isNew && idx === -1){ closeForm(); flash("Cette tâche vient d'être modifiée ou retirée sur un autre appareil : rien n'a été changé."); render(); return; }
    if(!label){ flash("Écris la tâche."); return; }
    var t = {k: f.k, b: f.b, e: clean(f.e, 8), l: label, n: clean(f.n, 120),
             d: (f.we || !f.d || !f.d.length || f.d.length === 7) ? null : f.d.slice().sort(weekOrder),
             s: !!f.s, we: !!f.we, o: !!f.o, c: f.c || ""};
    // même nom au même moment de la journée, les mêmes jours : c'est un doublon (deux tâches du même nom à des jours
    // différents restent possibles, comme le Febreze de Nina le mercredi et une fois le week-end)
    for(i = 0; i < list.length; i++){
      if(i !== idx && list[i].b === t.b && H.norm(list[i].l) === norm && overlap(list[i], t)){ flash(kidName(kid) + " a déjà « " + label + " » à ce moment de la journée, ces jours-là."); return; }
    }
    var common = commonTasks(kid);
    for(i = 0; i < common.length; i++){
      if(common[i].block === t.b && H.norm(common[i].label) === norm){ flash("« " + label + " » est déjà une tâche commune à ce moment de la journée."); return; }
    }
    if(isNew){
      t.k = newKey(kid, t.b, label, list, -1);
      t.c = todayStr;   // le bilan ne la compte qu'à partir d'aujourd'hui
      list.push(t);
    } else {
      // même clé : les coches restent. Un autre moment de la journée, c'est une autre tâche pour la base :
      // nouvelle clé, et le bilan ne la compte qu'à partir d'aujourd'hui (les coches d'avant sont sous l'ancienne)
      if(list[idx].b !== t.b){ t.k = newKey(kid, t.b, label, list, idx); t.c = todayStr; }
      list[idx] = t;
    }
    var json = JSON.stringify(list.map(pack));
    if(json.length > 7500){ flash("Trop de tâches pour " + kidName(kid) + " : retire-en d'abord une."); return; }
    S.setConfig(kid, "taches", json, S.getGroup("config", kid).taches || null);
    flash("✓ « " + label + " » enregistrée pour " + kidName(kid) + ".");
    closeForm();
    render();
  }
  function removeTask(ref){
    if(!needFresh("config")) return;
    var kid = ui.kid, list = ownList(kid), i = findTask(list, ref), x = i === -1 ? null : list[i];
    if(!x){ flash("Cette tâche vient d'être modifiée ou retirée sur un autre appareil."); return; }
    list.splice(i, 1);
    S.setConfig(kid, "taches", JSON.stringify(list.map(pack)), S.getGroup("config", kid).taches || null);
    flash("« " + x.l + " » retirée des tâches de " + kidName(kid) + ".");
    if(ui.edit && ui.edit !== "new") closeForm();   // les rangs ont pu bouger : on ne garde pas un formulaire ouvert sur une autre tâche
  }
  function renderTasks(){
    var box = $("tasks"), kid = ui.kid;
    box.innerHTML = "";
    var h = el("h2", null, "📋 Les tâches de " + kidName(kid));
    box.appendChild(h);
    if(!S.known("config")){ loading(box, "les réglages"); return; }
    var list = ownList(kid);
    h.appendChild(el("span", "n", String(list.length)));
    box.appendChild(el("div", "sh-sub", "Les tâches propres à " + kidName(kid) + ", en plus des tâches communes aux trois. Une tâche renommée garde ses coches du jour."));
    C.OWN_BLOCKS.forEach(function(b){
      var idx = [];
      list.forEach(function(x, i){ if(x.b === b) idx.push(i); });
      if(!idx.length) return;
      box.appendChild(el("div", "sec", BLOCK_NAMES[b]));
      idx.forEach(function(i){
        var x = list[i], ref = refOf(list, i), row = el("div", "row" + (x.o ? " opt" : ""));
        var nm = el("div", "nm", (x.e ? x.e + " " : "") + x.l);
        nm.appendChild(el("small", null, when(x)));
        if(x.n) nm.appendChild(el("small", null, x.n));
        row.appendChild(nm);
        row.appendChild(btn("✎", "sm ghost", function(){ openForm(x, ref); }));
        var key = "rm:" + kid + ":" + x.b + ":" + x.k + ":" + ref.n, armed = ui.confirm === key;
        var rm = el("button", "x" + (armed ? " armed" : ""), armed ? "Retirer ?" : "✕"); rm.type = "button";
        rm.onclick = function(){ twoTap(key, function(){ removeTask(ref); }); };
        row.appendChild(rm);
        box.appendChild(row);
        if(editing(ref) && ui.form) box.appendChild(taskForm());
      });
    });
    if(!list.length) box.appendChild(el("div", "empty", "Aucune tâche propre à " + kidName(kid) + " pour l'instant."));
    if(ui.edit && ui.edit !== "new" && findTask(list, ui.edit) === -1) closeForm();   // retirée sur l'autre appareil pendant qu'on la modifiait
    if(ui.edit === "new" && ui.form) box.appendChild(taskForm());
    else box.appendChild(btn("➕ Ajouter une tâche à " + kidName(kid), "ok wide", function(){ openForm("new"); }));
    if(has(S.getGroup("config", kid), "taches")){
      var key = "tasksreset:" + kid, armed = ui.confirm === key;
      box.appendChild(btn(armed ? "Appuie encore pour revenir aux tâches de départ" : "Revenir aux tâches de départ", "ghost", function(){
        if(!needFresh("config")) return;
        twoTap(key, function(){ S.setConfig(kid, "taches", null, S.getGroup("config", kid).taches || null); closeForm(); flash("Tâches de " + kidName(kid) + " : celles de départ."); });
      }));
    }
  }

  // =============== 🙈 Tâches communes masquées ===============
  function hiddenOf(kid){ return (C.kidCfg(K[kid]).hidden || []).slice(); }
  function toggleHidden(kid, id, on){
    if(!needFresh("config")) return;
    var h = hiddenOf(kid).filter(function(x){ return x !== id; });
    if(on) h.push(id);
    S.setConfig(kid, "cachees", h.length ? JSON.stringify(h) : null, S.getGroup("config", kid).cachees || null);
    render();
  }
  function renderCommon(){
    var box = $("common"), kid = ui.kid, hid = hiddenOf(kid);
    $("commonTitle").textContent = "🙈 Tâches communes masquées pour " + kidName(kid) + (hid.length ? " (" + hid.length + ")" : "");
    box.innerHTML = "";
    if(!S.known("config")){ loading(box, "les réglages"); return; }
    box.appendChild(el("div", "sh-sub", "Les tâches communes aux trois ne se modifient pas ici : on peut seulement les masquer pour " + kidName(kid) + ". Masquée, une tâche ne s'affiche plus et ne compte plus dans le bilan."));
    var all = commonTasks(kid);
    C.BLOCKS.forEach(function(b){
      var rows = all.filter(function(t){ return t.block === b.key; });
      if(!rows.length) return;
      box.appendChild(el("div", "sec", b.emoji + " " + b.title));
      rows.forEach(function(t){
        var off = hid.indexOf(t.id) !== -1, row = el("div", "row" + (off ? " off" : ""));
        row.appendChild(el("div", "nm", t.emoji + " " + t.label));
        row.appendChild(btn(off ? "Remettre" : "Masquer", "sm " + (off ? "ok" : "ghost"), function(){ toggleHidden(kid, t.id, !off); }));
        box.appendChild(row);
      });
    });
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
    renderBan(); renderMoney(); renderKidbar(); renderSport(); renderTasks(); renderCommon(); renderDevice();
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

  S.watch([], [], onChange, ["config", "bilan"]);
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
