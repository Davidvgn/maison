/* ================================================================
   Page des parents : le bilan (bilan.html), compte « famille » seulement.
   Pour chaque enfant, du lundi au dimanche : les tâches obligatoires faites et surtout
   celles qui ne l'ont pas été, jour par jour, et la retenue sur l'argent de poche : chaque
   tâche non faite retire le prix choisi pour l'enfant dans les réglages, jamais plus que
   l'argent de la période (sans prix, pas de retenue). « Punition éventuelle » : les parents
   peuvent pardonner une tâche, ne pas compter un jour (absent, malade), ou ne pas faire de
   retenue cette semaine ; puis noter le bilan comme réglé.
   Argent de poche à la semaine : le bilan se règle chaque semaine. Au mois : il se règle une
   fois par mois (onglet « Mois » : l'argent du mois moins les retenues des jours du mois) ; la
   semaine en montre le détail et garde les décisions (pardons, jours non comptés, pas de retenue).
   Comptent : les tâches obligatoires de la journée (pas les facultatives), les tâches
   ponctuelles « avant l'écran », une seule fois les tâches « 1 fois ce week-end » (dans le mois
   de leur dimanche). Ne comptent pas : les tâches de la maison (lave-vaisselle, sèche-linge,
   étendage : elles vont au premier qui les fait), les jours pas finis (aujourd'hui, à venir).
   Le calcul se fait avec les réglages actuels ; une tâche ajoutée dans les réglages ne
   compte qu'à partir du jour de son ajout, une tâche retirée compte encore pour les jours
   d'avant son retrait (date de fin, voir chores-core.js).
   Données : coches lues dans /done/<jour> et /done/WE-<semaine> (lecture seule) ;
             argent de poche : /bilan/argent/<enfant> = "10|semaine|0.1" ou "40|mois|0.2" (montant, période,
             prix d'une tâche oubliée ; sans ce dernier, pas de retenue) ;
             décisions de la semaine : /bilan/<AAAA-Wnn>/<enfant> = JSON {p:[pardons], j:[jours non comptés],
             x:1 (pas de retenue), ok:{t, a, r, n, q, c} (réglé : quand, argent donné, retenue, non faites, obligatoires ;
             c:"prix" : réglé au prix par tâche, depuis le 03/12/2026 ; sans c, réglé au prorata, jamais comparé au calcul d'aujourd'hui)} ;
             décisions du mois (argent de poche au mois) : /bilan/<AAAA-MM>/<enfant> = JSON {x:1, ok:{t, a, r, n, q, c}}.
             Le mois ne retire pas ce qui a déjà été donné à la semaine : la page le montre (« Déjà donné à la semaine ») ;
             une semaine à cheval sur deux mois y compte pour chacun au prorata de ses jours (une seule fois en tout).
   JavaScript ancien (ES5).
   ================================================================ */
(function(){
  "use strict";

  var S = window.Sync, H = window.Shop, C = window.Chores, K = window.CHILDREN || {};
  var KIDS = ["jeremy", "liam", "nina"];
  var DAY_SHORT = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];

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
  function keys(o){ var out = [], k; for(k in o){ if(has(o, k)) out.push(k); } return out; }
  function euros(n){ return (Math.round(n * 100) / 100).toFixed(2).replace(".", ",") + " €"; }
  function plural(n, one, many){ return n + " " + (n > 1 ? many : one); }
  function cents(n){ return Math.round(n * 100); }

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
  if(!S || !H || !C || !C.kidCfg || !S.read){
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
  // Onglets « Semaine » et « Mois » : seulement quand un enfant a son argent de poche au mois
  var tabsBox = el("div", "tabs");
  $("week").parentNode.insertBefore(tabsBox, $("week"));
  var h1 = document.querySelector(".sh-head h1");
  // Changements abandonnés (l'autre parent avait changé la même chose entre-temps), même relevés sur une autre page.
  // Ils restent sur l'appareil jusqu'à « OK » (pas effacés à l'ouverture : la page peut s'ouvrir sous le code parent).
  function showLost(){
    var keep = function(p){ return /^bilan\/\d\d\d\d-(W|\d)/.test(p); };   // décisions d'une semaine ou d'un mois
    var shown = S.pendingConflicts ? S.pendingConflicts().filter(keep) : [];
    alertBox.innerHTML = "";
    if(!shown.length){ alertBox.style.display = "none"; return; }
    alertBox.style.display = "block";
    alertBox.appendChild(document.createTextNode("⚠️ Pas enregistré, changé sur un autre téléphone entre-temps : " + shown.map(S.describe).join(", ") + ". Vérifie et refais si besoin. "));
    // « OK » n'efface que ce qui était affiché (un conflit relevé entre-temps reste à voir)
    alertBox.appendChild(btn("OK", "sm", function(){ S.takeConflicts(function(p){ return shown.indexOf(p) !== -1; }); showLost(); }));
  }


  // ---- La période affichée : une semaine (du lundi au dimanche), ou un mois (argent de poche au mois) ----
  var now = C.now(), todayStr = C.ymd(now);
  function noon(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0); }
  function addDays(d, n){ return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12, 0, 0); }
  function mondayOf(d){ var x = noon(d); return addDays(x, -((x.getDay() + 6) % 7)); }
  function monthStart(d){ return new Date(d.getFullYear(), d.getMonth(), 1, 12, 0, 0); }
  function monthEnd(m){ return new Date(m.getFullYear(), m.getMonth() + 1, 0, 12, 0, 0); }
  var thisMonday = mondayOf(now), thisMonth = monthStart(now);
  // par défaut : la dernière semaine finie (le lundi, celle qui vient de se terminer), et le dernier mois fini
  var ui = {mode: "week", start: addDays(thisMonday, -7), month: new Date(now.getFullYear(), now.getMonth() - 1, 1, 12, 0, 0),
            data: null, err: null, loading: false, req: 0, confirm: null, open: {}};
  var asked = qs("semaine");
  if(asked && /^\d\d\d\d-\d\d-\d\d$/.test(asked)){ var p0 = asked.split("-"); ui.start = mondayOf(new Date(+p0[0], +p0[1] - 1, +p0[2])); }
  if(ui.start > thisMonday) ui.start = thisMonday;
  var askedM = qs("mois");
  if(askedM && /^\d\d\d\d-\d\d$/.test(askedM)){ var p1 = askedM.split("-"); ui.mode = "month"; ui.month = monthStart(new Date(+p1[0], +p1[1] - 1, 1, 12, 0, 0)); }
  if(ui.month > thisMonth) ui.month = thisMonth;

  function weekDays(){ var out = [], i; for(i = 0; i < 7; i++) out.push(addDays(ui.start, i)); return out; }
  function monthDays(m){ var out = [], d = m; while(d.getMonth() === m.getMonth()){ out.push(d); d = addDays(d, 1); } return out; }
  // Les semaines qui touchent le mois (leurs lundis)
  function weeksOf(m){ var out = [], mon = mondayOf(m), end = monthEnd(m); while(mon <= end){ out.push(mon); mon = addDays(mon, 7); } return out; }
  // Les semaines dont les tâches « 1 fois ce week-end » comptent dans le mois : celles dont le dimanche est dans le mois
  function weekendsOf(m){ return weeksOf(m).filter(function(mon){ return addDays(mon, 6).getMonth() === m.getMonth(); }); }
  function weekKeyOf(d){ return C.weekendKey(d).slice(3); }        // « 2026-W46 » : décisions de la semaine du jour d
  function weekKey(){ return weekKeyOf(ui.start); }
  function weKeyOf(mon){ return C.weekendKey(addDays(mon, 5)); }    // « WE-2026-W46 » : coches des tâches du week-end
  function monthKey(d){ return d.getFullYear() + "-" + C.pad2(d.getMonth() + 1); }   // « 2026-11 » : décisions du mois
  function monthName(m){ return C.MONTHS[m.getMonth()]; }
  function dayNum(d){ return d.getDate() === 1 ? "1er" : String(d.getDate()); }
  function weekTextOf(a){
    var b = addDays(a, 6);
    var from = dayNum(a) + (a.getMonth() !== b.getMonth() ? " " + C.MONTHS[a.getMonth()] : "");
    return "Semaine du " + from + " au " + dayNum(b) + " " + C.MONTHS[b.getMonth()] + (b.getFullYear() !== now.getFullYear() ? " " + b.getFullYear() : "");
  }
  function finished(d){ return C.ymd(d) < todayStr; }

  var flashText = "", flashTimer = null, confirmTimer = null, armedAt = 0;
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
    confirmTimer = setTimeout(function(){ confirmTimer = null; ui.confirm = null; render(); }, 5000);
    render();
  }
  function toTop(){ try{ window.scrollTo(0, 0); }catch(e){} }
  // Depuis une carte : la semaine ou le mois demandé
  function goWeek(mon){ ui.mode = "week"; ui.start = mon > thisMonday ? thisMonday : mon; ui.confirm = null; load(); toTop(); }
  function goMonth(d){ var m = monthStart(d); ui.mode = "month"; ui.month = m > thisMonth ? thisMonth : m; ui.confirm = null; load(); toTop(); }

  // ---- Les coches de la période, lues dans la base (jours finis seulement) ----
  function shownDays(){ return ui.mode === "month" ? monthDays(ui.month) : weekDays(); }
  function shownWeekends(){ return ui.mode === "month" ? weekendsOf(ui.month) : [ui.start]; }
  function load(){
    var id = ++ui.req, paths = [], data = {}, left;
    ui.data = null; ui.err = null; ui.loading = true;
    shownDays().forEach(function(d){ if(finished(d)) paths.push(C.ymd(d)); });
    // tâches « 1 fois ce week-end » : comptées une fois le dimanche fini
    shownWeekends().forEach(function(mon){ if(finished(addDays(mon, 6))) paths.push(weKeyOf(mon)); });
    left = paths.length;
    render();
    if(!left){ ui.loading = false; ui.data = {}; render(); return; }
    paths.forEach(function(p){
      S.read("done/" + p, function(err, j){
        if(id !== ui.req) return;   // une autre période a été demandée entre-temps
        if(err && !ui.err) ui.err = err;
        data[p] = (j && typeof j === "object") ? j : {};
        if(--left === 0){ ui.loading = false; ui.data = ui.err ? null : data; render(); }
      });
    });
  }

  // ---- Décisions des parents, pour une semaine (pardons, jours non comptés, pas de retenue, réglé) ou un mois (pas de retenue, réglé) ----
  function decisionsAt(kid, key){
    var raw = S.getGroup("bilan", key)[kid], d = null;
    try{ d = raw ? JSON.parse(String(raw)) : null; }catch(e){ d = null; }
    d = (d && typeof d === "object") ? d : {};
    return {p: (d.p instanceof Array) ? d.p.slice() : [], j: (d.j instanceof Array) ? d.j.slice() : [], x: !!d.x,
            ok: (d.ok && typeof d.ok === "object") ? d.ok : null};
  }
  function decisions(kid){ return decisionsAt(kid, weekKey()); }
  // Au moment de l'appui (pas seulement au dessin) : les décisions doivent venir de la base, pas de la copie de l'appareil
  function canWrite(){
    if(S.fresh("bilan") && S.known("config") && S.known("extra")) return true;
    flash("Mise à jour depuis la base… réessaie dans un instant.");
    render();
    return false;
  }
  // Écrit les décisions d'un enfant pour une semaine ou un mois ; false (rien d'écrit) si la base n'est pas encore là.
  // L'écriture ne part que si la base a encore la valeur lue ici (sinon elle est abandonnée et la page le dit).
  function saveAt(kid, key, d){
    if(!canWrite()) return false;
    var o = {}, base = S.getGroup("bilan", key)[kid];
    if(d.p.length) o.p = d.p;
    if(d.j.length) o.j = d.j;
    if(d.x) o.x = 1;
    if(d.ok) o.ok = d.ok;
    var txt = JSON.stringify(o);
    S.setBilan(key, kid, txt === "{}" ? null : txt, base == null ? null : base);
    return true;
  }
  function saveDecisions(kid, d){ return saveAt(kid, weekKey(), d); }
  function toggleIn(list, v){ var i = list.indexOf(v); if(i === -1) list.push(v); else list.splice(i, 1); }

  // ---- Argent de poche : montant, période, prix d'une tâche oubliée (null : pas de prix, donc pas de retenue) ----
  function money(kid){
    var v = S.getGroup("bilan", "argent")[kid], m = /^(\d+(?:\.\d\d?)?)\|(semaine|mois)(?:\|(\d+(?:\.\d\d?)?))?$/.exec(String(v || ""));
    if(!m) return null;
    return {amount: parseFloat(m[1]), per: m[2], price: m[3] ? parseFloat(m[3]) : null};
  }
  function monthlyKids(){ return KIDS.filter(function(k){ var m = K[k] ? money(k) : null; return !!(m && m.per === "mois"); }); }
  // Retenue, en centimes, pour n tâches pas faites : le prix choisi par tâche, jamais plus que l'argent de la période
  function cutOf(m, n){ return (m && m.price != null) ? Math.min(n * cents(m.price), cents(m.amount)) : 0; }

  // ---- Le calcul : des jours (la semaine, ou le mois), chacun avec les décisions de sa semaine, et une seule fois les
  //      tâches « 1 fois ce week-end » des semaines de « mondays » (leurs lundis), quand leur dimanche est fini ----
  function tally(kid, days, mondays){
    var data = ui.data || {}, cache = {}, res = {days: [], missed: [], forgiven: [], skipped: [], req: 0, done: 0, opt: 0, wes: []};
    function tasksOf(d){
      var k = C.ymd(d);
      if(!cache[k]) cache[k] = C.buildTasks(K[kid], d, addDays(d, 1)).concat(C.extraTasks(kid, d)).filter(function(t){
        return !(t.block === "maison" || t.house || t.id === "avant19_Viderlelavevaisselle");   // tâches de la maison : au premier qui les fait
      });
      return cache[k];
    }
    days.forEach(function(d){
      var ds = C.ymd(d), wk = weekKeyOf(d), dec = decisionsAt(kid, wk), info = {d: d, ymd: ds, req: 0, done: 0, state: ""};
      res.days.push(info);
      if(!finished(d)){ info.state = ds === todayStr ? "today" : "future"; return; }
      if(dec.j.indexOf(ds) !== -1){ info.state = "skip"; res.skipped.push(ds); return; }
      var got = (data[ds] && data[ds][kid]) || {};
      tasksOf(d).forEach(function(t){
        if(t.scope === "weekend") return;                  // comptée une seule fois, avec son week-end (plus bas)
        if(t.optional){ if(got[t.id]) res.opt++; return; }
        info.req++;
        if(got[t.id]){ info.done++; return; }
        var item = {key: ds + "/" + t.id, day: ds, wk: wk, t: t};
        if(dec.p.indexOf(item.key) !== -1){ info.done++; res.forgiven.push(item); return; }
        res.missed.push(item);
      });
      info.state = info.done === info.req ? "full" : "miss";
      res.req += info.req; res.done += info.done;
    });
    mondays.forEach(function(mon){
      var wk = weekKeyOf(mon), dec = decisionsAt(kid, wk), sat = C.ymd(addDays(mon, 5)), sun = C.ymd(addDays(mon, 6));
      // une seule fois, quand le dimanche est fini et que le week-end n'est pas écarté
      if(!finished(addDays(mon, 6)) || (dec.j.indexOf(sat) !== -1 && dec.j.indexOf(sun) !== -1)) return;
      var we = {}, weOpt = {}, gw = (data[weKeyOf(mon)] && data[weKeyOf(mon)][kid]) || {}, w = {mon: mon, wk: wk, req: 0, done: 0}, i;
      for(i = 0; i < 7; i++){
        if(dec.j.indexOf(C.ymd(addDays(mon, i))) !== -1) continue;
        tasksOf(addDays(mon, i)).forEach(function(t){
          if(t.scope !== "weekend") return;
          if(t.optional){ weOpt[t.id] = 1; return; }         // facultative du week-end : sa coche est dans la période du week-end
          if(!we[t.id]) we[t.id] = t;
        });
      }
      keys(weOpt).forEach(function(id){ if(gw[id]) res.opt++; });
      keys(we).forEach(function(id){
        var item = {key: "WE/" + id, day: "WE", wk: wk, t: we[id]};
        w.req++;
        if(gw[id]){ w.done++; return; }
        if(dec.p.indexOf(item.key) !== -1){ w.done++; res.forgiven.push(item); return; }
        res.missed.push(item);
      });
      res.wes.push(w); res.req += w.req; res.done += w.done;
    });
    return res;
  }
  // La semaine affichée ; retenue et argent donné en centimes (argent de poche à la semaine)
  function computeWeek(kid){
    var r = tally(kid, weekDays(), [ui.start]), dec = decisions(kid), m = money(kid);
    r.dec = dec; r.money = m; r.we = r.wes.length ? r.wes[0] : null;
    r.cut = (m && !dec.x) ? cutOf(m, r.missed.length) : 0;
    r.give = m ? cents(m.amount) - r.cut : 0;
    return r;
  }
  // Le mois affiché (argent de poche au mois) : les tâches des semaines « pas de retenue » ne sont pas retirées
  function computeMonth(kid){
    var r = tally(kid, monthDays(ui.month), weekendsOf(ui.month)), mk = monthKey(ui.month), md = decisionsAt(kid, mk), m = money(kid);
    r.counted = r.missed.filter(function(it){ return !decisionsAt(kid, it.wk).x; });
    r.dec = md; r.money = m; r.key = mk;
    r.cut = (m && !md.x) ? cutOf(m, r.counted.length) : 0;
    r.give = m ? cents(m.amount) - r.cut : 0;
    return r;
  }

  // ---- Affichage ----
  function setTitle(){
    var t = ui.mode === "month" ? "Bilan du mois" : "Bilan de la semaine";
    if(h1) h1.textContent = "📊 " + t;
    document.title = t;
  }
  function renderTabs(){
    tabsBox.innerHTML = "";
    var show = ui.mode === "month" || (S.known("bilan") && monthlyKids().length > 0);
    tabsBox.style.display = show ? "" : "none";
    if(!show) return;
    [["week", "📅 Semaine"], ["month", "🗓️ Mois"]].forEach(function(p){
      tabsBox.appendChild(btn(p[1], ui.mode === p[0] ? "" : "ghost", function(){
        if(ui.mode === p[0]) return;
        ui.mode = p[0]; ui.confirm = null; load();
      }));
    });
  }
  function renderNav(){
    var box = $("week"), t, nx;
    box.innerHTML = "";
    if(ui.mode === "month"){
      box.appendChild(btn("◀", "sm ghost", function(){ ui.month = new Date(ui.month.getFullYear(), ui.month.getMonth() - 1, 1, 12, 0, 0); ui.confirm = null; load(); }));
      t = el("div", "t", cap(monthName(ui.month)) + " " + ui.month.getFullYear());
      if(ui.month.getTime() === thisMonth.getTime()) t.appendChild(el("small", null, " (en cours)"));
      box.appendChild(t);
      nx = btn("▶", "sm ghost", function(){ ui.month = new Date(ui.month.getFullYear(), ui.month.getMonth() + 1, 1, 12, 0, 0); ui.confirm = null; load(); });
      if(ui.month.getTime() >= thisMonth.getTime()) nx.disabled = true;
      box.appendChild(nx);
      return;
    }
    box.appendChild(btn("◀", "sm ghost", function(){ ui.start = addDays(ui.start, -7); ui.confirm = null; load(); }));
    t = el("div", "t", weekTextOf(ui.start));
    if(ui.start.getTime() === thisMonday.getTime()) t.appendChild(el("small", null, " (en cours)"));
    box.appendChild(t);
    nx = btn("▶", "sm ghost", function(){ ui.start = addDays(ui.start, 7); ui.confirm = null; load(); });
    if(ui.start.getTime() >= thisMonday.getTime()) nx.disabled = true;
    box.appendChild(nx);
  }
  function dayLabel(ds){
    if(ds === "WE") return "Le week-end (tâches « 1 fois ce week-end »)";
    var p = ds.split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]);
    return cap(C.DAY_NAMES[d.getDay()]) + " " + d.getDate() + " " + C.MONTHS[d.getMonth()];
  }
  function taskRow(item, cls, label, fn){
    var row = el("div", "row " + cls), nm = el("div", "nm");
    nm.innerHTML = item.t.emoji + " " + item.t.label;   // libellés déjà sans balises (chores-core.js)
    row.appendChild(nm);
    row.appendChild(btn(label, "sm " + (cls === "miss" ? "ghost" : "ok"), fn));
    return row;
  }
  function cardOf(kid, box, r){
    var cfg = K[kid], card = el("div", "kidcard"), head = el("div", "kh"), body = el("div", "kb");
    head.style.background = cfg.gradient || "#34415c";
    head.appendChild(el("div", "nm", cfg.name));
    if(r.req) head.appendChild(el("div", "pct", Math.round(r.done * 100 / r.req) + " % fait"));
    card.appendChild(head);
    card.appendChild(body);
    box.appendChild(card);
    return body;
  }
  function summary(r, body){
    var sum = el("div", "sum");
    var cell = function(n, text, cls){ var c = el("div", "c" + (cls ? " " + cls : "")); c.appendChild(el("b", null, String(n))); c.appendChild(el("span", null, text)); sum.appendChild(c); };
    cell(r.done - r.forgiven.length + " / " + r.req, "obligatoires faites", "ok");
    cell(r.missed.length, r.missed.length > 1 ? "pas faites" : "pas faite", r.missed.length ? "bad" : "");
    if(r.forgiven.length) cell(r.forgiven.length, r.forgiven.length > 1 ? "pardonnées" : "pardonnée", "");
    if(r.opt) cell(r.opt, r.opt > 1 ? "facultatives faites" : "facultative faite", "ok");
    body.appendChild(sum);
  }
  function toSettings(ml){ ml.appendChild(link("Le régler dans ⚙️ Réglages", "reglages.html?back=bilan.html")); return ml; }
  // Argent de poche d'une période qui se règle (la semaine, ou le mois) : n tâches pas faites retirées (sur « all » pas faites),
  // x : pas de retenue pour la période, cut : la retenue en centimes
  function payLine(m, n, all, x, req, month, cut){
    var per = month ? "du mois" : "de la semaine", ml;
    if(m.price == null) return toSettings(el("div", "money-line none", "Argent de poche " + per + " : " + euros(m.amount) + " · pas de prix par tâche oubliée, donc pas de retenue. "));
    if(!m.price) return el("div", "money-line none", "Argent de poche " + per + " : " + euros(m.amount) + " · pas de retenue (0 € par tâche oubliée).");
    if(x) return el("div", "money-line ok", "Pas de retenue " + (month ? "ce mois" : "cette semaine") + " · argent de poche " + per + " : " + euros(m.amount));
    if(!all) return el("div", "money-line ok", (req ? "Tout est fait : pas de retenue · argent" : "Argent") + " de poche " + per + " : " + euros(m.amount));
    if(!n) return el("div", "money-line ok", "Pas de retenue : ses tâches pas faites sont dans des semaines sans retenue · argent de poche " + per + " : " + euros(m.amount));
    ml = el("div", "money-line");
    ml.appendChild(el("b", null, "Retenue : " + euros(cut / 100)));
    ml.appendChild(document.createTextNode(" · " + plural(n, "tâche pas faite", "tâches pas faites") + " × " + euros(m.price) +
      (cut < n * cents(m.price) ? ", plafonnée à l'argent " + per : "") +
      (all > n ? " (" + (all - n > 1 ? (all - n) + " autres, de semaines sans retenue, ne comptent pas" : "1 autre, d'une semaine sans retenue, ne compte pas") + ")" : "")));
    ml.appendChild(el("br"));
    ml.appendChild(document.createTextNode("Argent de poche " + per + " : " + euros((cents(m.amount) - cut) / 100) + " au lieu de " + euros(m.amount)));
    return ml;
  }
  // « de novembre », « d'avril »
  function ofMonth(name){ return (/^[aeiouy]/.test(name) ? "d'" : "de ") + name; }
  // Les mois que touche la semaine affichée (leurs premiers jours)
  function weekMonths(){
    var out = [], seen = {};
    weekDays().forEach(function(d){ var mk = monthKey(d); if(!seen[mk]){ seen[mk] = 1; out.push(monthStart(d)); } });
    return out;
  }
  function monthNameOf(mk){ return C.MONTHS[+mk.slice(5, 7) - 1]; }   // « 2026-11 » : « novembre »
  // Mois d'une tâche pas faite de la semaine affichée : celui de son jour ; « 1 fois ce week-end » : celui du dimanche
  function missMonth(it){ return it.day === "WE" ? monthKey(addDays(ui.start, 6)) : String(it.day).slice(0, 7); }
  // Semaine réglée à la semaine (son lundi « mon ») : ce qui a été donné, en centimes, et la part de chacun de ses mois au
  // prorata de ses jours (le dernier mois prend le reste : les parts font juste le total). null : semaine pas réglée.
  function paidParts(kid, mon){
    var ok = decisionsAt(kid, weekKeyOf(mon)).ok, days = {}, order = [], parts = [], total, left, i, k;
    if(!ok) return null;
    for(i = 0; i < 7; i++){ k = monthKey(addDays(mon, i)); if(!days[k]){ days[k] = 0; order.push(k); } days[k]++; }
    total = cents(+ok.a || 0); left = total;
    order.forEach(function(mk, j){
      var part = j === order.length - 1 ? left : Math.round(total * days[mk] / 7);
      left -= part;
      parts.push({mk: mk, days: days[mk], part: part});
    });
    return {total: total, parts: parts};
  }
  function partOf(pp, mk){ var i; for(i = 0; i < pp.parts.length; i++){ if(pp.parts[i].mk === mk) return pp.parts[i]; } return null; }
  // Semaine d'un enfant payé au mois : ce qu'elle retire de l'argent de chaque mois qu'elle touche (réglé dans l'onglet Mois).
  // Une tâche compte dans le mois de son jour, une tâche « 1 fois ce week-end » dans le mois du dimanche ; jamais plus que l'argent du mois.
  // Un mois « Pas de retenue ce mois » ne retire rien, un mois déjà réglé est dit réglé : la ligne le dit.
  function weekLineMonthly(kid, m, missed, x){
    if(m.price == null) return toSettings(el("div", "money-line none", "Argent de poche au mois (" + euros(m.amount) + ") · pas de prix par tâche oubliée, donc pas de retenue. "));
    if(!m.price) return el("div", "money-line none", "Argent de poche au mois (" + euros(m.amount) + ") · pas de retenue (0 € par tâche oubliée).");
    if(x) return el("div", "money-line ok", "Pas de retenue cette semaine : ses tâches pas faites ne sont pas retirées de l'argent du mois.");
    if(!missed.length) return el("div", "money-line ok", "Rien à retirer de l'argent du mois cette semaine.");
    var per = {}, order = [], ml = el("div", "money-line"), cutting = false;
    missed.forEach(function(it){
      var mk = missMonth(it);
      if(!per[mk]){ per[mk] = 0; order.push(mk); }
      per[mk]++;
    });
    order.forEach(function(mk, i){
      var n = per[mk], cut = cutOf(m, n), md = decisionsAt(kid, mk), name = monthNameOf(mk), nt = plural(n, "tâche pas faite", "tâches pas faites");
      if(i) ml.appendChild(el("br"));
      if(md.ok){ ml.appendChild(document.createTextNode(cap(name) + " déjà réglé, le " + dayMonth(md.ok.t) + " (" + nt + " cette semaine).")); return; }
      if(md.x){ ml.appendChild(document.createTextNode(cap(name) + " : pas de retenue ce mois (" + nt + " cette semaine).")); return; }
      cutting = true;
      ml.appendChild(el("b", null, "À retirer de l'argent " + ofMonth(name) + " : " + euros(cut / 100)));
      ml.appendChild(document.createTextNode(" · " + nt + " × " + euros(m.price) + (cut < n * cents(m.price) ? ", au plus l'argent du mois" : "")));
    });
    if(!cutting) ml.className = "money-line ok";
    return ml;
  }
  // Les mois que touche la semaine affichée : chacun se règle dans l'onglet Mois
  function monthLinks(kid){
    var row = el("div", "fl");
    weekMonths().forEach(function(m0){
      if(m0 > thisMonth) return;   // mois pas commencé (semaine en cours qui finit le mois suivant) : rien à y voir ni à régler
      var over = finished(monthEnd(m0)), ok = decisionsAt(kid, monthKey(m0)).ok;
      var label = "🗓️ " + cap(monthName(m0)) + (over ? (ok ? " : réglé" : " : à régler") : " (en cours)");
      row.appendChild(btn(label, "sm" + (over && !ok ? "" : " ghost"), function(){ goMonth(m0); }));
    });
    return row;
  }
  function dayMonth(t){ return String(t || "").slice(8, 10) + "/" + String(t || "").slice(5, 7); }   // « 2026-12-01 18:30 » : « 01/12 »
  function settledLine(ok){
    return el("div", "settled", "✓ Réglé le " + dayMonth(ok.t) + " à " + String(ok.t || "").slice(11, 16) +
      " : " + euros(+ok.a || 0) + " d'argent de poche" + ((+ok.r) ? " (retenue " + euros(+ok.r) + ")" : ""));
  }
  function stamp(){ var n = new Date(); return C.ymd(n) + " " + C.pad2(n.getHours()) + ":" + C.pad2(n.getMinutes()); }

  function renderKid(kid, box){
    var cfg = K[kid], r = computeWeek(kid), dec = r.dec, m = r.money, monthly = !!(m && m.per === "mois");
    var body = cardOf(kid, box, r);
    if(!r.req) body.appendChild(el("div", "empty", ui.start.getTime() === thisMonday.getTime() ? "Aucun jour fini cette semaine pour l'instant." : "Aucune tâche à compter cette semaine."));
    else summary(r, body);

    // Argent de poche et retenue
    var ml;
    if(!S.known("bilan")) ml = el("div", "money-line none", "Chargement de l'argent de poche…");
    else if(!m){
      ml = el("div", "money-line none");
      ml.appendChild(document.createTextNode("Argent de poche pas renseigné : la retenue ne se calcule pas. "));
      ml.appendChild(link("Le mettre dans ⚙️ Réglages", "reglages.html?back=bilan.html"));
    }
    else if(monthly) ml = weekLineMonthly(kid, m, r.missed, dec.x);
    else ml = payLine(m, r.missed.length, r.missed.length, dec.x, r.req, false, r.cut);
    body.appendChild(ml);
    // payé au mois : « Pas de retenue cette semaine » ne changerait rien quand chaque mois de ses tâches pas faites est déjà sans retenue
    var noEffect = monthly && !dec.x && r.missed.every(function(it){ return decisionsAt(kid, missMonth(it)).x; });
    if(m && m.price && r.req && (r.missed.length || dec.x) && !noEffect){
      body.appendChild(btn(dec.x ? "Remettre la retenue" : "Pas de retenue cette semaine", "sm ghost", function(){
        var d = decisions(kid); d.x = !d.x; if(saveDecisions(kid, d)) render();
      }));
    }
    if(monthly) body.appendChild(monthLinks(kid));

    // Jour par jour
    var strip = el("div", "days");
    r.days.forEach(function(info){
      var txt = DAY_SHORT[info.d.getDay()] + " " + info.d.getDate(), c;
      if(info.state === "future" || info.state === "today"){ c = el("div", "d future", txt + "\n" + (info.state === "today" ? "en cours" : "à venir")); }
      else if(info.state === "skip"){
        c = el("div", "d skip", txt + "\nnon compté");
        c.title = "Appuie pour recompter ce jour";
        c.onclick = function(){ var d = decisions(kid); toggleIn(d.j, info.ymd); if(!saveDecisions(kid, d)) return; flash(dayLabel(info.ymd) + " : compté de nouveau pour " + cfg.name + "."); render(); };
        c.style.cursor = "pointer";
      }
      else c = el("div", "d " + info.state, txt + "\n" + info.done + "/" + info.req);
      c.style.whiteSpace = "pre-line";
      strip.appendChild(c);
    });
    if(r.we) strip.appendChild((function(){ var c = el("div", "d " + (r.we.done === r.we.req ? "full" : "miss"), "WE\n" + r.we.done + "/" + r.we.req); c.style.whiteSpace = "pre-line"; return c; })());
    body.appendChild(strip);

    // Ce qui n'a pas été fait, jour par jour
    if(r.missed.length){
      body.appendChild(el("div", "sec", "Pas fait (" + r.missed.length + ")"));
      var byDay = {}, order = [];
      r.missed.forEach(function(it){ if(!byDay[it.day]){ byDay[it.day] = []; order.push(it.day); } byDay[it.day].push(it); });
      order.forEach(function(day){
        var hd = el("div", "fl");
        hd.appendChild(el("b", null, dayLabel(day) + " · " + byDay[day].length));
        if(day !== "WE"){
          var key = "skip:" + kid + ":" + day, armed = ui.confirm === key;
          hd.appendChild(btn(armed ? "Appuie encore : ne pas compter ce jour" : "Ne pas compter ce jour", "sm ghost", function(){
            twoTap(key, function(){ var d = decisions(kid); if(d.j.indexOf(day) === -1) d.j.push(day); if(saveDecisions(kid, d)) flash(dayLabel(day) + " n'est plus compté pour " + cfg.name + " (appuie sur le jour, plus haut, pour le recompter)."); });
          }));
        }
        body.appendChild(hd);
        byDay[day].forEach(function(it){
          body.appendChild(taskRow(it, "miss", "Pardonner", function(){ var d = decisions(kid); if(d.p.indexOf(it.key) === -1) d.p.push(it.key); if(saveDecisions(kid, d)) render(); }));
        });
      });
    }
    // Pardonnées
    if(r.forgiven.length){
      var open = !!ui.open[kid];
      body.appendChild(btn((open ? "▲ " : "▼ ") + "Pardonnées (" + r.forgiven.length + ")", "ghost wide", function(){ ui.open[kid] = !open; render(); }));
      if(open){
        r.forgiven.forEach(function(it){
          var row = taskRow(it, "forgiven", "Annuler", function(){ var d = decisions(kid); toggleIn(d.p, it.key); if(saveDecisions(kid, d)) render(); });
          row.querySelector(".nm").appendChild(el("small", null, dayLabel(it.day)));
          body.appendChild(row);
        });
      }
    }

    // Réglé (argent de poche à la semaine ; au mois, il se règle dans l'onglet Mois, sauf un réglage de semaine fait avant)
    if(m && r.req && finished(addDays(ui.start, 6)) && (!monthly || dec.ok)){
      if(dec.ok){
        body.appendChild(settledLine(dec.ok));
        // payé au mois : le mois ne retire pas ce qui a été donné à la semaine (réglé avant le passage au mois, ou par une page d'avant le 03/12) ;
        // à cheval sur deux mois : la part de chacun, au prorata de ses jours (la même que dans l'onglet Mois)
        if(monthly){
          var pp = paidParts(kid, ui.start);
          body.appendChild(el("div", "msg", "⚠️ Réglée à la semaine : le bilan du mois n'en tient pas compte. À déduire de ce que tu donnes " +
            (pp.parts.length < 2 ? "pour " + monthNameOf(pp.parts[0].mk) : ": " + pp.parts.map(function(pt){
              return euros(pt.part / 100) + " pour " + monthNameOf(pt.mk) + " (" + plural(pt.days, "jour", "jours") + " sur 7)";
            }).join(", ")) + "."));
        }
        // « c » : réglé au prix par tâche (depuis le 03/12/2026) ; un réglé d'avant (prorata) n'est pas comparé au calcul d'aujourd'hui
        else if(dec.ok.c && Math.round((+dec.ok.a || 0) * 100) !== r.give) body.appendChild(el("div", "sh-sub", "Le bilan a changé depuis : il donnerait maintenant " + euros(r.give / 100) + "."));
        var ukey = "unsettle:" + kid, uarmed = ui.confirm === ukey;
        body.appendChild(btn(uarmed ? "Appuie encore pour annuler le réglage" : "Annuler le réglage", "sm ghost", function(){
          twoTap(ukey, function(){ var d = decisions(kid); d.ok = null; saveDecisions(kid, d); });
        }));
      } else {
        // payé à la semaine, mais un mois de cette semaine déjà réglé au mois (enfant payé au mois avant) : ses jours y sont déjà comptés
        weekMonths().forEach(function(m0){
          var mok = decisionsAt(kid, monthKey(m0)).ok;
          if(mok) body.appendChild(el("div", "msg", "⚠️ " + cap(monthName(m0)) + " déjà réglé au mois, le " + dayMonth(mok.t) + " : les jours " +
            ofMonth(monthName(m0)) + " de cette semaine y sont compris."));
        });
        body.appendChild(btn("✓ Noter comme réglé : " + euros(r.give / 100), "ok", function(){
          var rr = computeWeek(kid), d = decisions(kid);   // le bilan au moment de l'appui
          d.ok = {t: stamp(), a: rr.give / 100, r: rr.cut / 100, n: rr.missed.length, q: rr.req, c: "prix"};
          if(!saveDecisions(kid, d)) return;
          flash("✓ Bilan de " + cfg.name + " réglé : " + euros(rr.give / 100) + ".");
          render();
        }));
      }
    }
  }

  // ---- Le mois : un enfant payé au mois ----
  function renderMonthKid(kid, box){
    var cfg = K[kid], r = computeMonth(kid), m = r.money, md = r.dec, mk = r.key, mo = ui.month, over = finished(monthEnd(mo));
    var body = cardOf(kid, box, r);
    if(!r.req) body.appendChild(el("div", "empty", over ? "Aucune tâche à compter ce mois." : "Aucun jour fini ce mois pour l'instant."));
    else summary(r, body);
    if(!over) body.appendChild(el("div", "sh-sub", "Mois en cours : seuls les jours finis comptent. Il se règle une fois fini."));
    body.appendChild(payLine(m, r.counted.length, r.missed.length, md.x, r.req, true, r.cut));
    if(m.price && r.req && (r.counted.length || md.x)){
      body.appendChild(btn(md.x ? "Remettre la retenue" : "Pas de retenue ce mois", "sm ghost", function(){
        var d = decisionsAt(kid, mk); d.x = !d.x; if(saveAt(kid, mk, d)) render();
      }));
    }
    // Semaines de ce mois déjà réglées à la semaine (avant le passage au mois, ou par une page d'avant le 03/12) : le mois ne les retire pas.
    // Une semaine à cheval sur deux mois compte pour chacun au prorata de ses jours : une seule fois en tout.
    var paid = [], given = 0;
    weeksOf(mo).forEach(function(mon){
      var pp = paidParts(kid, mon), pt = pp && partOf(pp, mk);
      if(pt){ paid.push({mon: mon, pp: pp, pt: pt}); given += pt.part; }
    });
    if(paid.length){
      body.appendChild(el("div", "msg", "⚠️ Déjà donné à la semaine : " + euros(given / 100) + " (" + paid.map(function(w){
        var s = weekTextOf(w.mon).toLowerCase();
        if(w.pt.days < 7) return s + " : " + euros(w.pt.part / 100) + " pour " + (w.pt.days > 1 ? "ses " + w.pt.days + " jours" : "son jour") +
          " en " + monthName(mo) + ", sur " + euros(w.pp.total / 100);
        return paid.length > 1 ? s + " : " + euros(w.pt.part / 100) : s;
      }).join(" ; ") + "). L'argent du mois n'en tient pas compte : à déduire de ce que tu donnes."));
    }

    // Semaine par semaine : le détail, et les décisions (pardonner, ne pas compter un jour, pas de retenue cette semaine)
    body.appendChild(el("div", "sec", "Semaine par semaine"));
    weeksOf(mo).forEach(function(mon){
      var wk = weekKeyOf(mon), dec = decisionsAt(kid, wk), inMonth = [], i, d;
      for(i = 0; i < 7; i++){ d = addDays(mon, i); if(d.getMonth() === mo.getMonth()) inMonth.push(d); }
      var started = finished(inMonth[0]);
      var miss = r.missed.filter(function(it){ return it.wk === wk; }).length;
      var skip = dec.j.filter(function(ds){ return String(ds).slice(0, 7) === mk; }).length;
      var counted = inMonth.filter(function(x){ return finished(x) && dec.j.indexOf(C.ymd(x)) === -1; }).length;   // jours finis et comptés
      var bits = [];
      if(inMonth.length < 7) bits.push(plural(inMonth.length, "jour", "jours") + " en " + monthName(mo));
      if(!started) bits.push("à venir");
      else if(miss) bits.push(plural(miss, "tâche pas faite", "tâches pas faites"));
      else if(counted) bits.push("tout fait");
      if(started && miss && dec.x) bits.push("pas de retenue");
      if(skip) bits.push(plural(skip, "jour non compté", "jours non comptés"));
      var pp = paidParts(kid, mon), pt = pp && partOf(pp, mk);
      if(pp) bits.push("réglée à la semaine : " + euros(pp.total / 100) + (pt && pt.days < 7 ? ", dont " + euros(pt.part / 100) + " pour " + monthName(mo) : ""));
      var row = el("div", "row" + (started && miss && !dec.x ? " miss" : "")), nm = el("div", "nm", weekTextOf(mon));
      nm.appendChild(el("small", null, bits.join(" · ")));
      row.appendChild(nm);
      if(mon <= thisMonday) row.appendChild(btn("Voir", "sm ghost", function(){ goWeek(mon); }));
      body.appendChild(row);
    });

    // Réglé, une fois le mois fini
    if(!over) return;
    if(md.ok){
      body.appendChild(settledLine(md.ok));
      if(Math.round((+md.ok.a || 0) * 100) !== r.give) body.appendChild(el("div", "sh-sub", "Le bilan a changé depuis : il donnerait maintenant " + euros(r.give / 100) + "."));
      var ukey = "unsettleM:" + kid, uarmed = ui.confirm === ukey;
      body.appendChild(btn(uarmed ? "Appuie encore pour annuler le réglage" : "Annuler le réglage", "sm ghost", function(){
        twoTap(ukey, function(){ var dd = decisionsAt(kid, mk); dd.ok = null; saveAt(kid, mk, dd); });
      }));
    } else {
      body.appendChild(btn("✓ Noter comme réglé : " + euros(r.give / 100), "ok", function(){
        var rr = computeMonth(kid), dd = decisionsAt(kid, mk);   // le bilan au moment de l'appui
        dd.ok = {t: stamp(), a: rr.give / 100, r: rr.cut / 100, n: rr.counted.length, q: rr.req, c: "prix"};
        if(!saveAt(kid, mk, dd)) return;
        flash("✓ " + cap(monthName(mo)) + " réglé pour " + cfg.name + " : " + euros(rr.give / 100) + ".");
        render();
      }));
    }
  }
  function renderMonth(box){
    var kids = monthlyKids(), others = KIDS.filter(function(k){ return K[k] && kids.indexOf(k) === -1; });
    if(!kids.length) box.appendChild(el("div", "empty", "Aucun enfant n'a son argent de poche au mois : le bilan se règle à la semaine (📅 Semaine)."));
    kids.forEach(function(k){ renderMonthKid(k, box); });
    if(kids.length && others.length){
      box.appendChild(el("div", "sh-sub", "Pas dans ce bilan du mois : " + others.map(function(k){
        return kidName(k) + (money(k) ? " (argent de poche à la semaine)" : " (pas d'argent de poche)");
      }).join(", ") + "."));
    }
  }

  function render(){
    ui.waitShown = false;
    renderStatus();
    setTitle();
    renderTabs();
    renderNav();
    var box = $("kids"), month = ui.mode === "month";
    box.innerHTML = "";
    if(ui.loading){ box.appendChild(el("div", "empty", month ? "Chargement des coches du mois…" : "Chargement des coches de la semaine…")); return; }
    if(ui.err){
      var msg = {net: "Pas de réseau : le bilan lit les coches dans la base. Réessaie avec du réseau.",
                 denied: "La base refuse la lecture des coches : vérifie que cet appareil est bien connecté en compte « famille ».",
                 out: "Cet appareil n'est plus connecté.", config: "Réglage Firebase à revoir (clé API)."}[ui.err] || "Impossible de lire les coches.";
      box.appendChild(el("div", "msg", msg));
      box.appendChild(btn("Réessayer", "", load));
      return;
    }
    // les décisions déjà prises (/bilan) doivent venir de la base, pas de la copie de l'appareil, avant tout bouton :
    // sinon un pardon noté sur l'autre téléphone serait écrasé (à l'ouverture comme au réveil de la page)
    if(!S.known("config") || !S.known("extra") || !S.fresh("bilan")){
      var w = S.waiting("bilan");   // depuis l'ouverture ou le retour de la page, page visible seulement (sync.js)
      ui.waitShown = true;          // la minuterie redessine tant que ce message est à l'écran
      box.appendChild(el("div", "empty", (w < 0 || w > 8000)
        ? "Impossible de charger les réglages et les décisions (pas de réseau, ou règles de la base à publier : FIREBASE.md, étape 6)."
        : "Chargement des réglages…"));
      return;
    }
    if(month) renderMonth(box);
    else KIDS.forEach(function(k){ if(K[k]) renderKid(k, box); });
    $("foot").textContent = month
      ? "Comptent les tâches obligatoires des jours finis du mois, et une seule fois les tâches « 1 fois ce week-end » dont le dimanche est dans le mois. " +
        "Ne comptent pas : les facultatives, les tâches de la maison (lave-vaisselle, sèche-linge, étendage), aujourd'hui. " +
        "Les tâches pas faites d'une semaine marquée « Pas de retenue cette semaine » ne sont pas retirées. Pardonner une tâche, ne pas compter un jour, pas de retenue une semaine : dans la semaine (« Voir »). " +
        "Le calcul se fait avec les réglages actuels. Les tâches ponctuelles ne sont gardées que deux mois : au-delà, elles ne comptent plus."
      : "Comptent les tâches obligatoires des jours finis, et une seule fois les tâches « 1 fois ce week-end » quand le dimanche est fini. " +
        "Ne comptent pas : les facultatives, les tâches de la maison (lave-vaisselle, sèche-linge, étendage), aujourd'hui. " +
        "Le calcul se fait avec les réglages actuels ; une tâche ajoutée dans les réglages ne compte qu'à partir de son ajout, une tâche retirée compte encore pour les jours d'avant. " +
        "Les tâches ponctuelles ne sont gardées que deux mois : au-delà, elles ne comptent plus.";
  }

  S.watch([], [], function(){
    showLost();
    if(!ui.loading) render(); else renderStatus();
  }, ["config", "extra", "bilan"]);
  // page masquée puis revenue : les boutons disparaissent tout de suite, et reviennent quand la base a répondu
  document.addEventListener("visibilitychange", function(){ if(!ui.loading) render(); });
  C.refreshVac(function(){ if(!ui.loading) render(); });   // vacances scolaires : changent la liste des jours d'école
  load();
  showLost();
  setInterval(function(){
    if(document.hidden) return;
    renderStatus();
    if(!ui.loading && !ui.err && (ui.waitShown || !S.known("config") || !S.known("extra") || !S.fresh("bilan"))) render();   // « Chargement… » puis message d'erreur
  }, 3000);
})();
