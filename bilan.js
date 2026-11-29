/* ================================================================
   Page des parents : le bilan de la semaine (bilan.html), compte « famille » seulement.
   Pour chaque enfant, du lundi au dimanche : les tâches obligatoires faites et surtout
   celles qui ne l'ont pas été, jour par jour, et la retenue sur l'argent de poche, au
   prorata : chaque tâche non faite retire (argent de poche de la semaine ÷ nombre de
   tâches obligatoires de la semaine). « Punition éventuelle » : les parents peuvent
   pardonner une tâche, ne pas compter un jour (absent, malade), ou ne pas faire de
   retenue cette semaine ; puis noter le bilan comme réglé.
   Comptent : les tâches obligatoires de la journée (pas les facultatives), les tâches
   ponctuelles « avant l'écran », une seule fois les tâches « 1 fois ce week-end ».
   Ne comptent pas : les tâches de la maison (lave-vaisselle, sèche-linge, étendage :
   elles vont au premier qui les fait), les jours pas finis (aujourd'hui, à venir).
   Le calcul se fait avec les réglages actuels ; une tâche ajoutée dans les réglages ne
   compte qu'à partir du jour de son ajout, une tâche retirée compte encore pour les jours
   d'avant son retrait (date de fin, voir chores-core.js).
   Données : coches lues dans /done/<jour> et /done/WE-<semaine> (lecture seule) ;
             argent de poche : /bilan/argent/<enfant> = "10|semaine" ou "40|mois" ;
             décisions : /bilan/<AAAA-Wnn>/<enfant> = JSON {p:[pardons], j:[jours non comptés],
             x:1 (pas de retenue), ok:{t, a, r, n, q} (réglé : quand, argent donné, retenue, non faites, obligatoires)}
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
  // Changements abandonnés (l'autre parent avait changé la même chose entre-temps), même relevés sur une autre page.
  // Ils restent sur l'appareil jusqu'à « OK » (pas effacés à l'ouverture : la page peut s'ouvrir sous le code parent).
  function showLost(){
    var keep = function(p){ return /^bilan\/\d\d\d\d-W/.test(p); };
    var shown = S.pendingConflicts ? S.pendingConflicts().filter(keep) : [];
    alertBox.innerHTML = "";
    if(!shown.length){ alertBox.style.display = "none"; return; }
    alertBox.style.display = "block";
    alertBox.appendChild(document.createTextNode("⚠️ Pas enregistré, changé sur un autre téléphone entre-temps : " + shown.map(S.describe).join(", ") + ". Vérifie et refais si besoin. "));
    // « OK » n'efface que ce qui était affiché (un conflit relevé entre-temps reste à voir)
    alertBox.appendChild(btn("OK", "sm", function(){ S.takeConflicts(function(p){ return shown.indexOf(p) !== -1; }); showLost(); }));
  }


  // ---- La semaine affichée (du lundi au dimanche) ----
  var now = C.now(), todayStr = C.ymd(now);
  function noon(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0); }
  function addDays(d, n){ return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12, 0, 0); }
  function mondayOf(d){ var x = noon(d); return addDays(x, -((x.getDay() + 6) % 7)); }
  var thisMonday = mondayOf(now);
  // par défaut : la dernière semaine finie (le lundi, celle qui vient de se terminer)
  var ui = {start: addDays(thisMonday, -7), data: null, err: null, loading: false, req: 0, confirm: null, open: {}};
  var asked = qs("semaine");
  if(asked && /^\d\d\d\d-\d\d-\d\d$/.test(asked)){ var p0 = asked.split("-"); ui.start = mondayOf(new Date(+p0[0], +p0[1] - 1, +p0[2])); }
  if(ui.start > thisMonday) ui.start = thisMonday;

  function weekDays(){ var out = [], i; for(i = 0; i < 7; i++) out.push(addDays(ui.start, i)); return out; }
  function weekKey(){ return C.weekendKey(ui.start).slice(3); }        // « 2026-W46 » : rangement des décisions
  function weKey(){ return C.weekendKey(addDays(ui.start, 5)); }        // « WE-2026-W46 » : coches des tâches du week-end
  function weekText(){
    var a = ui.start, b = addDays(ui.start, 6);
    var from = a.getDate() + (a.getMonth() !== b.getMonth() ? " " + C.MONTHS[a.getMonth()] : "");
    return "Semaine du " + from + " au " + b.getDate() + " " + C.MONTHS[b.getMonth()] + (b.getFullYear() !== now.getFullYear() ? " " + b.getFullYear() : "");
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

  // ---- Les coches de la semaine, lues dans la base (jours finis seulement) ----
  function load(){
    var id = ++ui.req, paths = [], data = {}, left;
    ui.data = null; ui.err = null; ui.loading = true;
    weekDays().forEach(function(d){ if(finished(d)) paths.push(C.ymd(d)); });
    if(finished(addDays(ui.start, 6))) paths.push(weKey());   // tâches « 1 fois ce week-end » : comptées une fois le dimanche fini
    left = paths.length;
    render();
    if(!left){ ui.loading = false; ui.data = {}; render(); return; }
    paths.forEach(function(p){
      S.read("done/" + p, function(err, j){
        if(id !== ui.req) return;   // une autre semaine a été demandée entre-temps
        if(err && !ui.err) ui.err = err;
        data[p] = (j && typeof j === "object") ? j : {};
        if(--left === 0){ ui.loading = false; ui.data = ui.err ? null : data; render(); }
      });
    });
  }

  // ---- Décisions des parents pour cette semaine (pardons, jours non comptés, pas de retenue, réglé) ----
  function decisions(kid){
    var raw = S.getGroup("bilan", weekKey())[kid], d = null;
    try{ d = raw ? JSON.parse(String(raw)) : null; }catch(e){ d = null; }
    d = (d && typeof d === "object") ? d : {};
    return {p: (d.p instanceof Array) ? d.p.slice() : [], j: (d.j instanceof Array) ? d.j.slice() : [], x: !!d.x,
            ok: (d.ok && typeof d.ok === "object") ? d.ok : null};
  }
  // Au moment de l'appui (pas seulement au dessin) : les décisions doivent venir de la base, pas de la copie de l'appareil
  function canWrite(){
    if(S.fresh("bilan") && S.known("config") && S.known("extra")) return true;
    flash("Mise à jour depuis la base… réessaie dans un instant.");
    render();
    return false;
  }
  // Écrit les décisions d'un enfant pour la semaine ; false (rien d'écrit) si la base n'est pas encore là.
  // L'écriture ne part que si la base a encore la valeur lue ici (sinon elle est abandonnée et la page le dit).
  function saveDecisions(kid, d){
    if(!canWrite()) return false;
    var o = {}, base = S.getGroup("bilan", weekKey())[kid];
    if(d.p.length) o.p = d.p;
    if(d.j.length) o.j = d.j;
    if(d.x) o.x = 1;
    if(d.ok) o.ok = d.ok;
    var txt = JSON.stringify(o);
    S.setBilan(weekKey(), kid, txt === "{}" ? null : txt, base == null ? null : base);
    return true;
  }
  function toggleIn(list, v){ var i = list.indexOf(v); if(i === -1) list.push(v); else list.splice(i, 1); }

  // ---- Argent de poche ----
  function money(kid){
    var v = S.getGroup("bilan", "argent")[kid], m = /^(\d+(?:\.\d\d?)?)\|(semaine|mois)$/.exec(String(v || ""));
    if(!m) return null;
    var a = parseFloat(m[1]);
    return {amount: a, per: m[2], weekly: Math.round((m[2] === "mois" ? a * 12 / 52 : a) * 100) / 100};
  }

  // ---- Le calcul ----
  function compute(kid){
    var dec = decisions(kid), data = ui.data || {}, days = weekDays(), we = {}, weOpt = {};
    var res = {days: [], missed: [], forgiven: [], skipped: [], req: 0, done: 0, opt: 0, dec: dec, we: null};
    days.forEach(function(d){
      var ds = C.ymd(d), info = {d: d, ymd: ds, req: 0, done: 0, state: ""};
      res.days.push(info);
      if(!finished(d)){ info.state = ds === todayStr ? "today" : "future"; return; }
      if(dec.j.indexOf(ds) !== -1){ info.state = "skip"; res.skipped.push(ds); return; }
      var got = (data[ds] && data[ds][kid]) || {};
      C.buildTasks(K[kid], d, addDays(d, 1)).concat(C.extraTasks(kid, d)).forEach(function(t){
        if(t.block === "maison" || t.house || t.id === "avant19_Viderlelavevaisselle") return;   // tâches de la maison : au premier qui les fait
        if(t.optional && t.scope === "weekend"){ weOpt[t.id] = 1; return; }                     // facultative du week-end : sa coche est dans la période du week-end
        if(t.optional){ if(got[t.id]) res.opt++; return; }
        if(t.scope === "weekend"){ if(!we[t.id]) we[t.id] = t; return; }                    // comptée une seule fois, plus bas
        info.req++;
        if(got[t.id]){ info.done++; return; }
        var key = ds + "/" + t.id;
        if(dec.p.indexOf(key) !== -1){ info.done++; res.forgiven.push({key: key, day: ds, t: t}); return; }
        res.missed.push({key: key, day: ds, t: t});
      });
      info.state = info.done === info.req ? "full" : "miss";
      res.req += info.req; res.done += info.done;
    });
    // « 1 fois ce week-end » : une seule fois, quand le dimanche est fini et que le week-end n'est pas écarté
    var sat = C.ymd(days[5]), sun = C.ymd(days[6]);
    if(finished(days[6]) && !(dec.j.indexOf(sat) !== -1 && dec.j.indexOf(sun) !== -1)){
      var gw = (data[weKey()] && data[weKey()][kid]) || {}, w = {req: 0, done: 0};
      keys(weOpt).forEach(function(id){ if(gw[id]) res.opt++; });
      keys(we).forEach(function(id){
        var t = we[id], key = "WE/" + id;
        w.req++;
        if(gw[id]){ w.done++; return; }
        if(dec.p.indexOf(key) !== -1){ w.done++; res.forgiven.push({key: key, day: "WE", t: t}); return; }
        res.missed.push({key: key, day: "WE", t: t});
      });
      res.we = w; res.req += w.req; res.done += w.done;
    }
    var m = money(kid);
    res.money = m;
    res.perTask = (m && res.req) ? m.weekly / res.req : 0;
    res.cut = (m && res.req && !dec.x) ? Math.round(m.weekly * res.missed.length / res.req * 100) / 100 : 0;
    res.give = m ? Math.round((m.weekly - res.cut) * 100) / 100 : 0;
    return res;
  }

  // ---- Affichage ----
  function renderWeek(){
    var box = $("week");
    box.innerHTML = "";
    box.appendChild(btn("◀", "sm ghost", function(){ ui.start = addDays(ui.start, -7); ui.confirm = null; load(); }));
    var t = el("div", "t", weekText());
    if(ui.start.getTime() === thisMonday.getTime()) t.appendChild(el("small", null, " (en cours)"));
    box.appendChild(t);
    var nx = btn("▶", "sm ghost", function(){ ui.start = addDays(ui.start, 7); ui.confirm = null; load(); });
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
  function renderKid(kid, box){
    var cfg = K[kid], r = compute(kid), dec = r.dec;
    var card = el("div", "kidcard"), head = el("div", "kh"), body = el("div", "kb");
    head.style.background = cfg.gradient || "#34415c";
    head.appendChild(el("div", "nm", cfg.name));
    if(r.req) head.appendChild(el("div", "pct", Math.round(r.done * 100 / r.req) + " % fait"));
    card.appendChild(head);
    card.appendChild(body);
    box.appendChild(card);

    if(!r.req){
      body.appendChild(el("div", "empty", ui.start.getTime() === thisMonday.getTime() ? "Aucun jour fini cette semaine pour l'instant." : "Aucune tâche à compter cette semaine."));
    } else {
      var sum = el("div", "sum");
      var cell = function(n, text, cls){ var c = el("div", "c" + (cls ? " " + cls : "")); c.appendChild(el("b", null, String(n))); c.appendChild(el("span", null, text)); sum.appendChild(c); };
      cell(r.done - r.forgiven.length + " / " + r.req, "obligatoires faites", "ok");
      cell(r.missed.length, r.missed.length > 1 ? "pas faites" : "pas faite", r.missed.length ? "bad" : "");
      if(r.forgiven.length) cell(r.forgiven.length, r.forgiven.length > 1 ? "pardonnées" : "pardonnée", "");
      if(r.opt) cell(r.opt, r.opt > 1 ? "facultatives faites" : "facultative faite", "ok");
      body.appendChild(sum);
    }

    // Argent de poche et retenue
    var ml;
    if(!S.known("bilan")) ml = el("div", "money-line none", "Chargement de l'argent de poche…");
    else if(!r.money){
      ml = el("div", "money-line none");
      ml.appendChild(document.createTextNode("Argent de poche pas renseigné : la retenue ne se calcule pas. "));
      ml.appendChild(link("Le mettre dans ⚙️ Réglages", "reglages.html?back=bilan.html"));
    } else if(dec.x){
      ml = el("div", "money-line ok", "Pas de retenue cette semaine · argent de poche : " + euros(r.money.weekly) + (r.money.per === "mois" ? " (part de la semaine sur " + euros(r.money.amount) + " par mois)" : ""));
    } else if(!r.missed.length){
      ml = el("div", "money-line ok", r.req ? "Tout est fait : pas de retenue · argent de poche : " + euros(r.money.weekly) : "Argent de poche : " + euros(r.money.weekly));
    } else {
      ml = el("div", "money-line");
      ml.appendChild(el("b", null, "Retenue : " + euros(r.cut)));
      ml.appendChild(document.createTextNode(" · " + plural(r.missed.length, "tâche pas faite", "tâches pas faites") + " sur " + r.req +
        " obligatoires (" + euros(r.money.weekly) + " × " + r.missed.length + " ÷ " + r.req + ")"));
      ml.appendChild(el("br"));
      ml.appendChild(document.createTextNode("Argent de poche : " + euros(r.give) + " au lieu de " + euros(r.money.weekly) +
        (r.money.per === "mois" ? " (part de la semaine sur " + euros(r.money.amount) + " par mois)" : "")));
    }
    body.appendChild(ml);
    if(r.money && r.req && (r.missed.length || dec.x)){
      body.appendChild(btn(dec.x ? "Remettre la retenue" : "Pas de retenue cette semaine", "sm ghost", function(){
        var d = decisions(kid); d.x = !d.x; if(saveDecisions(kid, d)) render();
      }));
    }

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
      r.missed.forEach(function(m){ if(!byDay[m.day]){ byDay[m.day] = []; order.push(m.day); } byDay[m.day].push(m); });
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
        byDay[day].forEach(function(m){
          body.appendChild(taskRow(m, "miss", "Pardonner", function(){ var d = decisions(kid); if(d.p.indexOf(m.key) === -1) d.p.push(m.key); if(saveDecisions(kid, d)) render(); }));
        });
      });
    }
    // Pardonnées
    if(r.forgiven.length){
      var open = !!ui.open[kid];
      body.appendChild(btn((open ? "▲ " : "▼ ") + "Pardonnées (" + r.forgiven.length + ")", "ghost wide", function(){ ui.open[kid] = !open; render(); }));
      if(open){
        r.forgiven.forEach(function(m){
          var row = taskRow(m, "forgiven", "Annuler", function(){ var d = decisions(kid); toggleIn(d.p, m.key); if(saveDecisions(kid, d)) render(); });
          row.querySelector(".nm").appendChild(el("small", null, dayLabel(m.day)));
          body.appendChild(row);
        });
      }
    }

    // Réglé
    if(r.money && r.req && finished(addDays(ui.start, 6))){
      if(dec.ok){
        var s = el("div", "settled", "✓ Réglé le " + String(dec.ok.t || "").slice(8, 10) + "/" + String(dec.ok.t || "").slice(5, 7) + " à " + String(dec.ok.t || "").slice(11, 16) +
          " : " + euros(+dec.ok.a || 0) + " d'argent de poche" + ((+dec.ok.r) ? " (retenue " + euros(+dec.ok.r) + ")" : ""));
        body.appendChild(s);
        if(Math.round((+dec.ok.a || 0) * 100) !== Math.round(r.give * 100)) body.appendChild(el("div", "sh-sub", "Le bilan a changé depuis : il donnerait maintenant " + euros(r.give) + "."));
        var ukey = "unsettle:" + kid, uarmed = ui.confirm === ukey;
        body.appendChild(btn(uarmed ? "Appuie encore pour annuler le réglage" : "Annuler le réglage", "sm ghost", function(){
          twoTap(ukey, function(){ var d = decisions(kid); d.ok = null; saveDecisions(kid, d); });
        }));
      } else {
        body.appendChild(btn("✓ Noter comme réglé : " + euros(r.give), "ok", function(){
          var d = decisions(kid), n = new Date();
          d.ok = {t: C.ymd(n) + " " + C.pad2(n.getHours()) + ":" + C.pad2(n.getMinutes()), a: r.give, r: r.cut, n: r.missed.length, q: r.req};
          if(!saveDecisions(kid, d)) return;
          flash("✓ Bilan de " + cfg.name + " réglé : " + euros(r.give) + ".");
          render();
        }));
      }
    }
  }
  function render(){
    ui.waitShown = false;
    renderStatus();
    renderWeek();
    var box = $("kids");
    box.innerHTML = "";
    if(ui.loading){ box.appendChild(el("div", "empty", "Chargement des coches de la semaine…")); return; }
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
        ? "Impossible de charger les réglages et les décisions de la semaine (pas de réseau, ou règles de la base à publier : FIREBASE.md, étape 6)."
        : "Chargement des réglages…"));
      return;
    }
    KIDS.forEach(function(k){ if(K[k]) renderKid(k, box); });
    $("foot").textContent = "Comptent les tâches obligatoires des jours finis, et une seule fois les tâches « 1 fois ce week-end » quand le dimanche est fini. " +
      "Ne comptent pas : les facultatives, les tâches de la maison (lave-vaisselle, sèche-linge, étendage), aujourd'hui. " +
      "Le calcul se fait avec les réglages actuels ; une tâche ajoutée dans les réglages ne compte qu'à partir de son ajout, une tâche retirée compte encore pour les jours d'avant. " +
      "Les tâches ponctuelles ne sont gardées que 15 jours : au-delà, elles ne comptent plus.";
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
