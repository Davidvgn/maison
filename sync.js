/* ================================================================
   Synchronisation des coches entre appareils (Firebase Realtime Database)
   - Sans SDK Firebase : appels REST en XMLHttpRequest + EventSource,
     en JavaScript ancien (ES5) pour le vieil iPad (pas de fetch ni Promise).
   - Aucun mot de passe stocké : l'appareil ne garde que son jeton de
     renouvellement (localStorage de l'appareil, jamais dans le dépôt).
   - Chaque coche est mise en file d'attente sur l'appareil puis envoyée :
     hors connexion, elle part dès que le réseau revient.
   - Sans configuration (firebase-config.js vide) : Sync.enabled = false
     et chores-core.js garde les coches sur l'appareil, comme avant.
   Données : /done/<période>/<enfant>/<tâche> = "AAAA-MM-JJ HH:MM"
             (période = "AAAA-MM-JJ" ou "WE-AAAA-Wnn" pour le week-end)
   Maison  : /house/<machine>/<champ> = "AAAA-MM-JJ HH:MM" (lave-vaisselle, sèche-linge,
             étendage) : état partagé, lisible par tous les comptes (voir house.js)
   Courses : /shop/items/<id> = "Nom|rayon", /shop/need/<id> = "quantité|qui|panier",
             /shop/inbox/<id> = "texte|qui", /shop/note/<id> = "précision" (parents) :
             liste de courses partagée (voir shop.js)
   Ponctuel: /extra/<jour>/<enfant>_<id> = "1|libellé" (1 = à faire avant l'écran, 0 = facultatif) :
             tâche donnée par les parents pour un jour précis (voir ponctuel.js, chores-core.js)
   Réglages: /config/<groupe>/<id> = texte : réglages des parents, lisibles par tous les comptes
             (sport et tâches de chaque enfant, journées sans écran : voir reglages.js, chores-core.js)
   Bilan   : /bilan/<groupe>/<id> = texte : argent de poche et bilans de la semaine ou du mois, parents seulement
             (voir bilan.js)
   Droits  : /members/<uid> = "jeremy" | "liam" | "nina" | "famille"
             (écrit à la main dans la console Firebase, jamais par l'appli)
   ================================================================ */
(function(){
  "use strict";

  var CFG = window.FIREBASE_CONFIG || {};
  var ENABLED = !!(CFG.apiKey && CFG.databaseURL);
  var API_KEY = CFG.apiKey || "";
  var DB = String(CFG.databaseURL || "").replace(/\/+$/, "");
  // authBase / tokenBase : faux serveur de test, pris en compte seulement en local
  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var AUTH_BASE = (LOCAL && CFG.authBase) || "https://identitytoolkit.googleapis.com/v1";
  var TOKEN_BASE = (LOCAL && CFG.tokenBase) || "https://securetoken.googleapis.com/v1";
  var ROLES = ["jeremy", "liam", "nina", "famille"];

  var AUTH_K = "maison:auth", PENDING_K = "maison:pending", CACHE_K = "maison:cache:",
      POLL_K = "maison:poll", EMAIL_K = "maison:lastEmail", SEEN_K = "maison:seen:", LOST_K = "maison:conflits";

  // ---- Petits outils ----
  function load(k){ try{ return JSON.parse(localStorage.getItem(k) || "null"); }catch(e){ return null; } }
  function save(k, v){
    try{ if(v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch(e){ return false; }
  }
  function has(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function copy(v){ return v == null ? null : JSON.parse(JSON.stringify(v)); }
  function indexOf(arr, x){ for(var i = 0; i < arr.length; i++){ if(arr[i] === x) return i; } return -1; }
  function isEmpty(o){ for(var k in o){ if(has(o, k)) return false; } return true; }
  function hidden(){ return !!document.hidden; }

  // Requête HTTP : cb(status, json, texte) — status 0 = réseau injoignable
  function req(method, url, body, type, ms, cb){
    var done = false;
    function end(st, j, t){ if(done) return; done = true; cb(st, j, t || ""); }
    try{
      var x = new XMLHttpRequest();
      x.open(method, url, true);
      x.timeout = ms || 15000;
      if(body != null) x.setRequestHeader("Content-Type", type || "application/json");
      x.onload = function(){
        var j = null, t = x.responseText || "", st = x.status;
        try{ j = t ? JSON.parse(t) : null; }catch(e){ if(st >= 200 && st < 300) st = 0; }   // page HTML d'un portail Wi-Fi : pas la base
        end(st, j, t);
      };
      x.onerror = function(){ end(0, null); };
      x.ontimeout = function(){ end(0, null); };
      x.send(body == null ? null : body);
    }catch(e){ end(0, null); }
  }
  // Code d'erreur Google (« INVALID_LOGIN_CREDENTIALS », « API key not valid… »)
  function errText(j, t){
    var e = j && j.error, out = String((e && (e.message || e)) || t || "");
    if(e && e.status) out += " " + e.status;
    if(e && e.details instanceof Array){ for(var i = 0; i < e.details.length; i++){ if(e.details[i] && e.details[i].reason) out += " " + e.details[i].reason; } }
    return out;
  }

  // ---- Compte de l'appareil ----
  function roleOk(r){ return indexOf(ROLES, r) !== -1; }
  function readAuth(){ var a = ENABLED ? load(AUTH_K) : null; return (a && a.refresh && a.uid) ? a : null; }
  var auth = readAuth();          // {uid, email, refresh, token, exp, role}
  var denied = false, netDown = false, configErr = false, connSince = 0;
  // Jeton refusé par la base : gardé à part (le stockage, relu souvent, contient encore l'ancien)
  var badToken = null;
  function dropToken(){ if(auth && auth.token) badToken = auth.token; }

  // Le stockage fait foi : un autre onglet a pu déconnecter l'appareil ou changer de compte.
  function syncAuth(){
    var s = readAuth();
    if(!s){ if(auth){ auth = null; stopStreams(); notify(); } return; }
    if(!auth || s.uid !== auth.uid || s.role !== auth.role){ location.reload(); return; }
    auth = s;
  }
  function signedIn(){ return !!(ENABLED && auth && roleOk(auth.role)); }
  function canAccess(kid){ return signedIn() && (auth.role === "famille" || auth.role === kid); }

  // Réponses du renouvellement qui veulent dire « ce compte n'a plus accès »
  var REVOKED = /TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|MISSING_REFRESH_TOKEN|INVALID_GRANT_TYPE/;
  // Réglage Firebase à revoir (clé API restreinte, autre projet…) : on garde tout et on réessaie
  var CONFIG = /API key|API_KEY|referer|PERMISSION_DENIED|PROJECT_NUMBER_MISMATCH|CONFIGURATION_NOT_FOUND|are blocked|has not been used|SERVICE_DISABLED/i;

  function forget(){
    auth = null; inflight = null; tree = {}; knownRoots = {};
    save(AUTH_K, null); writeQ([]); pruneCache([]); dropSeen(); save(LOST_K, null);
    stopStreams(); notify();
  }

  // Jeton valide (renouvelé si besoin) : cb(erreur, jeton) — erreur "out", "net" ou "config"
  var waiting = [], refreshing = false;
  function withToken(cb, force){
    syncAuth();
    if(!auth){ cb("out"); return; }
    if(!force && auth.token && auth.token !== badToken && auth.exp - Date.now() > 120000){ cb(null, auth.token); return; }
    waiting.push(cb);
    if(refreshing) return;
    refreshing = true;
    var ref = auth.refresh, uid = auth.uid;
    req("POST", TOKEN_BASE + "/token?key=" + encodeURIComponent(API_KEY),
      "grant_type=refresh_token&refresh_token=" + encodeURIComponent(ref),
      "application/x-www-form-urlencoded", 15000, function(st, j, t){
        refreshing = false;
        var err = null, msg = errText(j, t);
        syncAuth();
        if(!auth || auth.uid !== uid){ err = "out"; }
        else if(st === 200 && j && (j.id_token || j.access_token)){
          auth.token = j.id_token || j.access_token;
          auth.refresh = j.refresh_token || ref;
          auth.exp = Date.now() + (parseInt(j.expires_in, 10) || 3600) * 1000;
          save(AUTH_K, auth);
          netDown = false; configErr = false;
        }
        else if(st >= 400 && st < 500 && REVOKED.test(msg)){
          if(auth.refresh === ref){ err = "out"; forget(); }   // compte désactivé, supprimé ou jeton révoqué
          else err = "net";                                   // un autre onglet a déjà un jeton neuf : on réessaiera avec
        }
        else if((st === 400 || st === 403) && CONFIG.test(msg)){ err = "config"; configErr = true; }
        else { err = "net"; netDown = true; }
        var q = waiting; waiting = [];
        for(var i = 0; i < q.length; i++){ try{ q[i](err, err ? null : auth.token); }catch(e){} }
        if(err) notify();
      });
  }

  // Rôle du compte : cb(erreur, rôle) — erreur "net", "rules" (lecture refusée), "url" (mauvaise adresse)
  function fetchRole(token, uid, cb){
    req("GET", DB + "/members/" + encodeURIComponent(uid) + ".json?auth=" + encodeURIComponent(token), null, null, 15000, function(st, j){
      if(st === 200) cb(null, roleOk(j) ? j : null);
      else if(st === 401 || st === 403) cb("rules");
      else if(st === 0) cb("net");
      else cb("url");
    });
  }

  var AUTH_ERRORS = {
    INVALID_LOGIN_CREDENTIALS: "E-mail ou mot de passe incorrect.",
    INVALID_PASSWORD: "E-mail ou mot de passe incorrect.",
    EMAIL_NOT_FOUND: "E-mail ou mot de passe incorrect.",
    INVALID_EMAIL: "Cette adresse e-mail n'est pas valide.",
    MISSING_PASSWORD: "Il manque le mot de passe.",
    USER_DISABLED: "Ce compte est désactivé dans Firebase.",
    OPERATION_NOT_ALLOWED: "La connexion par e-mail n'est pas activée dans Firebase (FIREBASE.md, étape 3).",
    PASSWORD_LOGIN_DISABLED: "La connexion par e-mail n'est pas activée dans Firebase (FIREBASE.md, étape 3).",
    TOO_MANY_ATTEMPTS_TRY_LATER: "Trop d'essais : réessaie dans quelques minutes."
  };
  var NO_NET = "Pas de réseau : réessaie quand l'appareil est connecté à Internet.";

  // Connexion : cb(messageErreur | null, rôle)
  function signIn(email, password, cb){
    if(!ENABLED){ cb("Firebase n'est pas encore configuré (firebase-config.js)."); return; }
    email = String(email || "").replace(/^\s+|\s+$/g, "");
    req("POST", AUTH_BASE + "/accounts:signInWithPassword?key=" + encodeURIComponent(API_KEY),
      JSON.stringify({email: email, password: String(password || ""), returnSecureToken: true}),
      "application/json", 20000, function(st, j, t){
        if(st === 0){ cb(NO_NET); return; }
        if(st !== 200 || !j || !j.idToken){
          var msg = errText(j, t), code = msg.split(" ")[0];
          if(AUTH_ERRORS[code]) cb(AUTH_ERRORS[code]);
          else if(CONFIG.test(msg)) cb("Clé API refusée : vérifie firebase-config.js et les restrictions de la clé (FIREBASE.md, étapes 7 et 8).");
          else cb("Connexion refusée" + (code ? " (" + code.slice(0, 40) + ")" : "") + ".");
          return;
        }
        var a = {uid: j.localId, email: j.email || email, refresh: j.refreshToken, token: j.idToken,
                 exp: Date.now() + (parseInt(j.expiresIn, 10) || 3600) * 1000, role: null};
        fetchRole(a.token, a.uid, function(err, role){
          if(err === "net"){ cb(NO_NET); return; }
          if(err === "url"){ cb("Adresse de la base incorrecte dans firebase-config.js (FIREBASE.md, étape 9)."); return; }
          if(err === "rules"){ cb("La base refuse la lecture : vérifie que les règles sont publiées (étape 6) et que l'UID du compte est dans members (étape 5)."); return; }
          if(!role){ cb("Ce compte n'est pas encore dans members : ajoute son UID (FIREBASE.md, étape 5)."); return; }
          a.role = role;
          var same = auth && auth.uid === a.uid;
          if(!save(AUTH_K, a)){ cb("Cet appareil n'enregistre rien (navigation privée ?) : ouvre la page en navigation normale."); return; }
          auth = a; denied = false; netDown = false; configErr = false;
          if(!same){ writeQ([]); tree = {}; knownRoots = {}; pruneCache([]); save(LOST_K, null); }
          save(EMAIL_K, a.email);
          restart();
          cb(null, role);
        });
      });
  }

  // Le compte a-t-il toujours ses droits ? (retrait dans members = accès coupé)
  var roleChecking = false;
  function checkRole(again){
    if(roleChecking && !again) return;
    roleChecking = true;
    withToken(function(err, tok){
      if(err){ roleChecking = false; return; }
      fetchRole(tok, auth.uid, function(e2, role){
        if(e2 === "rules" && !again){ dropToken(); checkRole(true); return; }   // jeton expiré ? on retente avec un neuf
        roleChecking = false;
        if(!auth || e2 === "net" || e2 === "url") return;
        if(e2 === "rules" || !role){ denied = true; stopStreams(); notify(); return; }
        if(role !== auth.role){ auth.role = role; save(AUTH_K, auth); denied = false; restart(); return; }
        if(denied){ denied = false; restart(); }
      });
    });
  }

  // ---- File d'attente des coches (le stockage fait foi : plusieurs onglets peuvent la toucher) ----
  function readQ(){ var q = ENABLED ? load(PENDING_K) : null; return (q instanceof Array) ? q : []; }
  function writeQ(q){ pending = q; save(PENDING_K, q.length ? q : null); }
  var pending = readQ(), inflight = null;

  // ---- Coches reçues de la base : tree[période][enfant][tâche] = valeur ----
  var tree = {}, periods = [], watchedKids = [], streams = [], listeners = [];
  // Racines annexes, hors coches du jour : une racine par espace partagé (maison, courses, tâches ponctuelles, réglages, bilan)
  var AUX = {house: 1, shop: 1, extra: 1, config: 1, bilan: 1};
  function isAux(r){ return AUX.hasOwnProperty(r); }
  var knownRoots = {};           // racine annexe déjà reçue au moins une fois (ou lue dans le cache)
  var extraRoots = [];           // racines annexes demandées par la page (ex. ["shop"])
  var remoteSeq = {}, seq = 0;   // chemin -> n° du dernier changement reçu de la base
  var localAt = {};              // chemin -> dernière écriture confirmée par la base {t, v}

  // Heure à laquelle un espace annexe (courses…) était à jour avec la base pour la dernière fois :
  // sans réseau, la page peut dire de quand date ce qu'elle affiche (« liste de 10:42 »)
  var seenSaved = {};
  function markSeen(root){
    var n = Date.now();
    if(seenSaved[root] && n - seenSaved[root] < 20000) return;   // pas une écriture à chaque signe de vie
    seenSaved[root] = n;
    save(SEEN_K + root, n);
  }
  function seenAt(root){ var t = load(SEEN_K + root); return typeof t === "number" ? t : 0; }
  function dropSeen(){
    seenSaved = {};
    try{
      var drop = [], i, k;
      for(i = 0; i < localStorage.length; i++){ k = localStorage.key(i); if(k && k.indexOf(SEEN_K) === 0) drop.push(k); }
      for(i = 0; i < drop.length; i++) localStorage.removeItem(drop[i]);
    }catch(e){}
  }

  function loadCache(p){ var c = load(CACHE_K + p); tree[p] = (c && typeof c === "object") ? c : {}; }
  function saveCache(p){ save(CACHE_K + p, tree[p] || {}); }
  function pruneCache(keep){
    try{
      var drop = [], i, k;
      for(i = 0; i < localStorage.length; i++){
        k = localStorage.key(i);
        if(k && k.indexOf(CACHE_K) === 0 && indexOf(keep, k.slice(CACHE_K.length)) === -1) drop.push(k);
      }
      for(i = 0; i < drop.length; i++) localStorage.removeItem(drop[i]);
    }catch(e){}
  }

  var notifyTimer = null;
  function notify(){
    if(notifyTimer) return;
    notifyTimer = setTimeout(function(){
      notifyTimer = null;
      for(var i = 0; i < listeners.length; i++){ try{ listeners[i](); }catch(e){} }
    }, 60);
  }

  // Ce que l'appareil a écrit et qui n'est pas encore parti, dans l'ordre : chaque écriture de la file, puis celles qui la suivent
  // (then, voir enqueue : les tâches ponctuelles des réglages d'un enfant), comme si elles étaient déjà dans la file à sa suite.
  // Elles se voient ainsi sur l'appareil tant que les réglages ne sont pas partis, et disparaissent avec eux s'ils sont abandonnés.
  var localOf = null, localOps = [];
  function local(){
    if(localOf === pending) return localOps;   // la file est remplacée (jamais modifiée sur place) à chaque changement
    var out = [], i, j, t;
    for(i = 0; i < pending.length; i++){
      out.push(pending[i]);
      t = pending[i].then;
      for(j = 0; t && j < t.length; j++) out.push(t[j]);
    }
    localOf = pending; localOps = out;
    return out;
  }

  // Lecture : ce que l'appareil vient de cocher (file) d'abord, puis la base
  function get(p, kid, task){
    var path = p + "/" + kid + "/" + task, l = local();
    for(var i = l.length - 1; i >= 0; i--){ if(l[i].p === path) return l[i].v; }
    var a = tree[p], b = a && a[kid];
    return (b && has(b, task)) ? b[task] : null;
  }

  // Écriture : mise en file + envoi.
  // base (facultatif) : la valeur lue dans la base au moment où la page a calculé la nouvelle (réglages, bilan) ;
  // l'écriture ne part que si la base a encore cette valeur (voir send), sinon elle est abandonnée et signalée :
  // un réglage fait sans réseau, renvoyé des heures plus tard, n'écrase pas ce que l'autre parent a changé entre-temps.
  // then (facultatif) : écritures simples [{p, v}] qui la suivent (réglages d'un enfant, puis ses tâches ponctuelles). Gardées avec
  // elle dans la file, elles y entrent à sa place quand elle est appliquée, et sont abandonnées avec elle : la page peut être
  // quittée entre-temps, la suivante finit l'envoi. Chacune garde l'id de l'écriture qui l'a apportée (o, voir sent).
  // En attendant, les pages de l'appareil les voient déjà (voir local).
  var PATH_OK = /^[A-Za-z0-9_\-]+(\/[A-Za-z0-9_\-]+)*$/;
  function newId(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function enqueue(path, v, base, then){
    var q = readQ(), out = [], i, cas = base !== undefined, b = base == null ? null : base, alts = null, after = [];
    for(i = 0; i < q.length; i++){
      if(q[i].p !== path){ out.push(q[i]); continue; }
      if(cas && q[i].cas){
        b = q[i].b;   // une écriture déjà en attente : la valeur de départ reste celle de la base, pas la sienne
        // celles qu'on remplace et qui sont déjà parties (réponse pas encore reçue, ou perdue) ont peut-être été appliquées :
        // leurs valeurs sont aussi des départs valables. Pas celles qui ne sont jamais parties (la base ne les a pas).
        alts = (q[i].alts || []).slice();
        if(q[i].s || (inflight && inflight.id === q[i].id)) alts.push(q[i].v == null ? null : q[i].v);
      }
      // celles qui suivaient l'écriture remplacée suivent la nouvelle, avant les siennes (sa valeur contient leur changement)
      if(q[i].then) after = after.concat(q[i].then);
    }
    var op = {p: path, v: v == null ? null : v, t: Date.now(), id: newId()};
    if(cas){ op.cas = 1; op.b = b; if(alts && alts.length) op.alts = alts.slice(-5); }
    for(i = 0; then && i < then.length; i++){
      if(then[i] && PATH_OK.test(String(then[i].p))) after.push({p: then[i].p, v: then[i].v == null ? null : then[i].v, o: op.id});
    }
    if(after.length) op.then = after;
    out.push(op);
    writeQ(out);
    notify();
    flush();
  }
  // Écritures abandonnées parce que la base avait changé entre-temps : gardées sur l'appareil (la page qui envoie la file
  // n'est pas forcément celle où l'on a fait le changement), lues puis effacées par la page qui les affiche.
  // maybe : elle était peut-être déjà appliquée (partie, réponse perdue) ; celles qui la suivaient (then), elles, ne sont pas parties.
  function lostList(){ var l = load(LOST_K); return (l instanceof Array) ? l : []; }
  function noteLost(path, maybe){
    var l = lostList(), i;
    for(i = 0; i < l.length; i++){ if(l[i].p === path){ l.splice(i, 1); break; } }
    l.push(maybe ? {p: path, t: Date.now(), s: 1} : {p: path, t: Date.now()});
    save(LOST_K, l.slice(-20));
  }
  function set(p, kid, task, v){
    if(!canAccess(kid)) return;
    enqueue(p + "/" + kid + "/" + task, v);
  }
  // État de la maison : /house/<machine>/<champ> (la base décide qui a le droit d'écrire quoi)
  function setHouse(machine, field, v){
    if(!signedIn()) return;
    enqueue("house/" + machine + "/" + field, v);
  }
  // Courses : /shop/<groupe>/<id> (la base décide qui a le droit d'écrire quoi)
  function setShop(group, id, v){
    if(!signedIn()) return;
    enqueue("shop/" + group + "/" + id, v);
  }
  // Vider un groupe entier d'un coup (réservé aux parents par les droits)
  function clearShop(group){
    if(!signedIn()) return;
    enqueue("shop/" + group, null);
  }
  // Tâches ponctuelles : /extra/<jour>/<clé> (réservé aux parents par les droits)
  function setExtra(day, key, v){
    if(!signedIn()) return;
    enqueue("extra/" + day + "/" + key, v);
  }
  function clearExtra(day){
    if(!signedIn()) return;
    enqueue("extra/" + day, null);
  }
  // Lecture ponctuelle d'un emplacement, sans flux ni copie sur l'appareil (bilan : coches des jours passés)
  // cb(erreur, données) ; erreur : "out" (pas connecté), "denied" (refusé par la base), "net" (pas de réseau), "config", "path"
  function read(path, cb){
    if(!PATH_OK.test(String(path))){ cb("path"); return; }
    var retried = false;
    function attempt(force){
      withToken(function(err, tok){
        if(err){ cb(err); return; }
        req("GET", DB + "/" + path + ".json?auth=" + encodeURIComponent(tok), null, null, 20000, function(st, j){
          if(st === 200){ netDown = false; cb(null, j); return; }
          if((st === 401 || st === 403) && !retried){ retried = true; dropToken(); attempt(true); return; }   // jeton expiré ? un essai avec un neuf
          if(st === 401 || st === 403){ cb("denied"); return; }
          if(st === 0){ netDown = true; notify(); }
          cb("net");
        });
      }, force);
    }
    attempt(false);
  }
  // Réglages (/config) et bilan (/bilan) : réservés aux parents par les droits de la base
  // then (facultatif) : écritures qui partent juste après celle-ci, et pas si elle est abandonnée (voir enqueue)
  function setConfig(group, id, v, base, then){
    if(!signedIn()) return;
    enqueue("config/" + group + "/" + id, v, base, then);
  }
  function setBilan(group, id, v, base){
    if(!signedIn()) return;
    enqueue("bilan/" + group + "/" + id, v, base);
  }
  // Noms des groupes d'une racine annexe (ex. les jours de /extra), y compris ce que cet appareil vient d'écrire (voir local)
  function groups(root){
    var out = {}, k, i, p, segs, res = [], l = local();
    if(tree[root]){ for(k in tree[root]){ if(has(tree[root], k)) out[k] = 1; } }
    for(i = 0; i < l.length; i++){
      p = l[i].p;
      if(p.indexOf(root + "/") !== 0) continue;
      segs = p.split("/");
      if(segs.length >= 2 && segs[1]) out[segs[1]] = 1;
    }
    for(k in out){ if(has(out, k)) res.push(k); }
    res.sort();
    return res;
  }
  // Tous les éléments d'un groupe (ce que la base a envoyé, avec par-dessus ce que cet appareil vient d'écrire, voir local)
  function getGroup(root, group){
    var out = {}, base = tree[root] && tree[root][group], k, i, pre = root + "/" + group + "/", p, id, l = local();
    if(base){ for(k in base){ if(has(base, k)) out[k] = base[k]; } }
    for(i = 0; i < l.length; i++){
      p = l[i].p;
      if(p === root + "/" + group){ if(l[i].v == null) out = {}; continue; }   // groupe vidé d'un coup
      if(p.indexOf(pre) !== 0) continue;
      id = p.slice(pre.length);
      if(id.indexOf("/") !== -1) continue;
      if(l[i].v == null) delete out[id]; else out[id] = l[i].v;
    }
    return out;
  }

  function treeSet(segs, v){
    var p = segs[0], kid = segs[1], task = segs[2];
    if(!tree[p]){
      if(isAux(p) && load(CACHE_K + p) === null) return;   // racine annexe jamais reçue ici : pas de cache construit à partir d'une seule écriture
      loadCache(p);   // période pas suivie par cette page (sport, guide) : on part du cache enregistré
    }
    if(!tree[p][kid]) tree[p][kid] = {};
    if(v == null){ delete tree[p][kid][task]; if(isEmpty(tree[p][kid])) delete tree[p][kid]; }
    else tree[p][kid][task] = v;
    saveCache(p);
  }

  var retryTimer = null, retryDelay = 3000;
  function scheduleRetry(){
    if(retryTimer) return;
    retryTimer = setTimeout(function(){ retryTimer = null; flush(); }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 60000);
  }
  // Un lancement (ou « étendu ») resté plus de 10 minutes dans la file n'est plus d'actualité : on ne le rejoue pas,
  // il rouvrirait une étape déjà faite par quelqu'un d'autre. Idem pour « vider toute la liste » : rejoué trop tard,
  // il effacerait ce que les autres ont ajouté entre-temps.
  function staleTrigger(op){
    if(!op || !op.t || Date.now() - op.t <= 600000) return false;
    return /^house\/[a-z]+\/(launched|hung)$/.test(op.p) || (op.v == null && /^shop\/(need|inbox|note)$/.test(op.p));
  }
  function flush(){
    if(inflight || !auth) return;
    pending = readQ();
    var kept = [], i;
    for(i = 0; i < pending.length; i++){ if(!staleTrigger(pending[i])) kept.push(pending[i]); }
    if(kept.length !== pending.length){ writeQ(kept); notify(); }
    if(!pending.length) return;
    var h = pending[0];
    inflight = {p: h.p, v: h.v, id: h.id, retried: false, seq: remoteSeq[h.p] || 0, gseq: seq, cas: !!h.cas, b: h.cas ? h.b : undefined, alts: h.alts, s: !!h.s};
    send(inflight);
  }
  // Coche envoyée (ou refusée) : on retire CETTE entrée de la file (si elle n'a pas été remplacée entre-temps).
  // Appliquée, les écritures qui la suivent (then) entrent dans la file à sa place ; remplacée pendant son envoi, c'est
  // l'écriture qui l'a remplacée qui les gardait (celles marquées de son id), elles en sortent pour partir tout de suite.
  // Pas appliquée : les siennes sont abandonnées avec elle.
  function sent(op, applied){
    var q = readQ(), i, j, at = -1, after = [], keep, add = [];
    for(i = 0; i < q.length; i++){ if(q[i].id ? q[i].id === op.id : (q[i].p === op.p && q[i].v === op.v)){ at = i; after = q[i].then || []; q.splice(i, 1); break; } }
    if(applied){
      // la base a maintenant la valeur que cet appareil vient d'écrire : c'est le départ des écritures suivantes au même endroit
      for(i = 0; i < q.length; i++){
        if(q[i].p !== op.p) continue;
        if(q[i].cas){ q[i].b = op.v == null ? null : op.v; delete q[i].alts; }
        if(at === -1 && q[i].then){
          keep = [];
          for(j = 0; j < q[i].then.length; j++){ if(q[i].then[j].o === op.id) after.push(q[i].then[j]); else keep.push(q[i].then[j]); }
          if(keep.length) q[i].then = keep; else delete q[i].then;
        }
      }
      for(i = 0; i < after.length; i++) add.push({p: after[i].p, v: after[i].v == null ? null : after[i].v, t: Date.now(), id: newId()});
      // à sa place (en tête si elle avait été remplacée : elle était partie la première)
      if(add.length) q.splice.apply(q, [at === -1 ? 0 : at, 0].concat(add));
    }
    writeQ(q);
    if(!applied) return;
    // On l'affiche tout de suite, sauf si la base a déjà renvoyé plus récent pour cette tâche pendant l'envoi
    var segs = op.p.split("/");
    if(segs.length === 2){   // groupe entier (ex. shop/inbox), forcément une suppression
      if(op.v == null){
        if(!tree[segs[0]] && isAux(segs[0]) && load(CACHE_K + segs[0]) !== null) loadCache(segs[0]);
        var grp = tree[segs[0]] && tree[segs[0]][segs[1]], gk;
        if(grp){
          // ce que la base a renvoyé depuis l'envoi (ex. la demande d'un enfant postérieure) reste affiché
          for(gk in grp){ if(has(grp, gk) && (remoteSeq[op.p + "/" + gk] || 0) <= (op.gseq || 0)) delete grp[gk]; }
          if(isEmpty(grp)) delete tree[segs[0]][segs[1]];
          saveCache(segs[0]);
        }
      }
    } else if((remoteSeq[op.p] || 0) === op.seq) treeSet(segs, op.v);
    localAt[op.p] = {t: Date.now(), v: op.v};
  }
  function sameValue(a, b){ return (a == null && b == null) || a === b; }
  function inList(v, l){ for(var i = 0; l && i < l.length; i++){ if(sameValue(v, l[i])) return true; } return false; }
  // Une écriture conditionnée part : on le note dans la file (si la réponse se perd, une écriture suivante au même endroit
  // saura que cette valeur a peut-être été appliquée)
  function markSent(id){
    var q = readQ(), i;
    for(i = 0; i < q.length; i++){ if(q[i].id === id){ if(!q[i].s){ q[i].s = 1; writeQ(q); } return; } }
  }
  function send(op){
    withToken(function(err, tok){
      if(inflight !== op) return;
      if(err){ inflight = null; if(err !== "out") scheduleRetry(); notify(); return; }
      var del = op.v == null;
      var root = isAux(op.p.split("/")[0]) ? "/" : "/done/";
      if(op.cas && !op.checked){
        // écriture conditionnée : on relit d'abord la base ; si elle a changé depuis la lecture de la page, on abandonne
        req("GET", DB + root + op.p + ".json?auth=" + encodeURIComponent(tok), null, null, 15000, function(st, j){
          if(inflight !== op) return;
          if(st === 200){
            // la base a déjà exactement cette valeur (réponse d'un envoi précédent perdue, ou même changement fait ailleurs) : c'est fait
            if(sameValue(j, op.v)){ inflight = null; sent(op, true); netDown = false; notify(); flush(); return; }
            if(!sameValue(j, op.b) && !inList(j, op.alts)){
              // déjà partie (elle, ou une écriture qu'elle remplace : alts), la réponse perdue : peut-être appliquée, puis changée ailleurs
              inflight = null; sent(op, false); noteLost(op.p, op.s || !!(op.alts && op.alts.length)); notify(); flush(); return;
            }
            op.checked = true; send(op);
          } else if((st === 401 || st === 403) && !op.retried){
            op.retried = true; dropToken(); send(op);
          } else if(st === 401 || st === 403){
            inflight = null; sent(op, false); notify(); checkRole(); flush();
          } else {
            inflight = null; netDown = true; notify(); scheduleRetry();
          }
        });
        return;
      }
      if(op.cas) markSent(op.id);
      var url = DB + root + op.p + ".json?" + (del ? "" : "print=silent&") + "auth=" + encodeURIComponent(tok);
      req(del ? "DELETE" : "PUT", url, del ? null : JSON.stringify(op.v), "application/json", 15000, function(st){
        if(inflight !== op) return;
        if(st >= 200 && st < 300){
          inflight = null; sent(op, true);
          netDown = false; retryDelay = 3000;
          notify(); flush();
        } else if((st === 400 || st === 401 || st === 403) && !op.retried){
          // jeton expiré ou refus : un seul nouvel essai, avec un jeton neuf
          op.retried = true;
          if(st !== 400) dropToken();
          send(op);
        } else if(st === 400 || st === 401 || st === 403){
          inflight = null; sent(op, false);   // refusé par la base même avec un jeton neuf : inutile d'insister
          notify(); checkRole(); flush();
        } else {
          inflight = null; netDown = true;
          notify(); scheduleRetry();
        }
      });
    });
  }

  // ---- Réception : flux en direct (EventSource), sinon interrogation toutes les 20 s ----
  function touch(path){ remoteSeq[path] = ++seq; }
  function touchNode(p, kidObj, kid){ if(kidObj){ for(var t in kidObj){ if(has(kidObj, t)) touch(p + "/" + kid + "/" + t); } } }
  function applyAt(base, relPath, data, merge){
    var segs = base.slice(), parts = String(relPath || "/").split("/"), i;
    for(i = 0; i < parts.length; i++){ if(parts[i]) segs.push(parts[i]); }
    if(merge && data && typeof data === "object"){
      for(var k in data){ if(has(data, k)) applyAt(segs, k, data[k], false); }
      return;
    }
    if(segs.length >= 3){
      touch(segs.slice(0, 3).join("/"));
      treeSet(segs.slice(0, 3), (data == null || typeof data === "object") ? null : data);
      return;
    }
    var p = segs[0], kid;   // nœud entier remplacé (période, ou période/enfant)
    if(!tree[p]) tree[p] = {};
    if(segs.length === 1){
      for(kid in tree[p]){ if(has(tree[p], kid)) touchNode(p, tree[p][kid], kid); }
      tree[p] = {};
      if(data && typeof data === "object"){
        for(kid in data){ if(has(data, kid) && data[kid] && typeof data[kid] === "object"){ tree[p][kid] = copy(data[kid]); touchNode(p, data[kid], kid); } }
      }
    } else {
      touchNode(p, tree[p][segs[1]], segs[1]);
      if(data && typeof data === "object"){ tree[p][segs[1]] = copy(data); touchNode(p, data, segs[1]); }
      else delete tree[p][segs[1]];
    }
    saveCache(p);
  }
  // Instantané (interrogation) demandé avant une écriture confirmée ensuite : on garde l'écriture
  function keepLocalSince(t0, base){
    var pre = base.join("/") + "/", path, segs, cl;
    for(path in localAt){   // d'abord les groupes vidés d'un coup (ex. shop/need)
      if(has(localAt, path) && localAt[path].t > t0 && path.indexOf(pre) === 0 && localAt[path].v == null){
        segs = path.split("/");
        if(segs.length === 2 && tree[segs[0]] && tree[segs[0]][segs[1]]){ delete tree[segs[0]][segs[1]]; saveCache(segs[0]); }
      }
    }
    for(path in localAt){
      if(has(localAt, path) && localAt[path].t > t0 && path.indexOf(pre) === 0){
        segs = path.split("/");
        if(segs.length === 2) continue;
        cl = segs.length === 3 ? localAt[segs[0] + "/" + segs[1]] : null;
        if(cl && cl.v == null && cl.t >= localAt[path].t) continue;   // écriture plus ancienne que le groupe vidé
        treeSet(segs, localAt[path].v);
      }
    }
  }

  // Appareil où EventSource ne marche pas alors que le réseau marche (ancien iPad) : on s'en souvient 24 h
  function pollRemembered(){ var t = load(POLL_K); return !!(t && Date.now() - t < 86400000); }
  function rememberPoll(on){ save(POLL_K, on ? Date.now() : null); }

  // Un espace annexe (maison, courses) n'a jamais répondu dans cette session et échoue : on retombe sur l'affichage habituel
  function auxFailed(s){
    var r = s.base[0];
    if(!s.gotData && (s.denials >= 1 || s.fails >= 6) && knownRoots[r]){ knownRoots[r] = false; notify(); }
  }
  // Échec « léger » : un espace annexe refusé alors que les coches (flux de période) fonctionnent
  function light(s){
    if(!isAux(s.base[0])) return false;
    for(var i = 0; i < streams.length; i++){ if(!isAux(streams[i].base[0])) return true; }
    return false;
  }

  function Stream(base){
    this.base = base;                       // ["2026-10-10"] ou ["2026-10-10","liam"]
    this.path = isAux(base[0]) ? "/" + base[0] : "/done/" + base.join("/");
    this.es = null; this.timer = null; this.renew = null;
    this.gen = 0; this.fails = 0; this.denials = 0; this.gotData = false; this.lastSeen = 0;
    this.fresh = false;   // a reçu l'état de la base depuis son dernier (re)démarrage (la copie de l'appareil ne compte pas)
    this.waitStart = 0;   // depuis quand ce flux attend la base, page visible (0 = il l'a, ou la page est masquée)
    this.usePoll = !window.EventSource || pollRemembered();
    this.stopped = false; this.cancelled = false;
  }
  Stream.prototype.start = function(){
    var s = this;
    if(s.stopped || s.cancelled) return;
    s.clear();
    // flux relancé : ce qu'on a peut avoir changé dans la base entre-temps (sauf l'interrogation régulière, toutes les 20 s)
    if(!(s.usePoll && s.fresh && Date.now() - s.lastSeen < 30000)) s.fresh = false;
    if(hidden()) return;                    // écran masqué : wake() rouvrira
    if(!s.fresh && !s.waitStart) s.waitStart = Date.now();
    var g = s.gen;                          // tout appel plus récent à start()/clear() rend celui-ci caduc
    withToken(function(err, tok){
      if(s.stopped || g !== s.gen) return;
      if(err){ if(err !== "out"){ s.fails = Math.min(s.fails + 1, 4); s.later(); } return; }
      if(s.usePoll){ s.pollNow(tok, g); return; }
      var es;
      try{ es = new window.EventSource(DB + s.path + ".json?auth=" + encodeURIComponent(tok)); }
      catch(e){ s.usePoll = true; s.pollNow(tok, g); return; }
      s.es = es; s.lastSeen = Date.now();
      function mine(){ if(s.es === es) return true; try{ es.close(); }catch(e){} return false; }
      function onData(merge){
        return function(ev){
          if(!mine()) return;
          s.lastSeen = Date.now();
          var m; try{ m = JSON.parse(ev.data); }catch(e){ return; }
          if(!m) return;
          if(!s.gotData){ s.gotData = true; rememberPoll(false); }
          s.fails = 0; netDown = false; s.fresh = true; s.waitStart = 0;
          if(isAux(s.base[0])){ knownRoots[s.base[0]] = true; markSeen(s.base[0]); }
          applyAt(s.base, m.path, m.data, merge);
          notify();
        };
      }
      es.addEventListener("put", onData(false));
      es.addEventListener("patch", onData(true));
      es.addEventListener("keep-alive", function(){
        if(!mine()) return;
        var late = Date.now() - s.lastSeen >= 65000;
        s.lastSeen = Date.now();
        netDown = false;                    // un flux vivant prouve que le réseau marche
        if(late && s.fresh) notify();       // après une coupure muette, la page repasse « à jour » : elle se redessine
        if(s.gotData && isAux(s.base[0])) markSeen(s.base[0]);   // flux vivant : la copie est à jour
      });
      es.addEventListener("cancel", function(){   // la base ne permet plus de lire : droits retirés ?
        if(!mine()) return;
        if(isAux(s.base[0])){   // seul cet espace annexe est refusé : on réessaie plus tard, sans bannière « accès refusé »
          s.clear(); s.fails++; auxFailed(s); s.later(); notify();
          if(!light(s)) setTimeout(checkRole, 3000);   // page sans coches : on vérifie quand même les droits du compte
          return;
        }
        s.clear(); s.cancelled = true; denied = true; notify();
        setTimeout(checkRole, 3000);
      });
      es.addEventListener("auth_revoked", function(){ if(!mine()) return; dropToken(); s.start(); });
      es.onerror = function(){
        if(!mine()) return;
        s.fresh = false;   // coupure ou reconnexion : on attend de nouveau l'état de la base (renvoyé en entier à la reconnexion)
        if(!s.waitStart) s.waitStart = Date.now();
        if(es.readyState === 2){            // refusé ou fermé pour de bon : on relance nous-mêmes
          s.clear(); s.fails++;
          if(light(s)){        // l'espace annexe seul en erreur : ce n'est pas un problème de jeton ni de droits du compte
            auxFailed(s);
            if(!s.gotData && s.fails >= 3){ s.usePoll = true; s.start(); return; }
            s.later();
            notify();
            return;
          }
          if(isAux(s.base[0])) auxFailed(s);   // page sans flux de période (courses) : l'espace annexe est seul
          if(!isAux(s.base[0]) || s.fails <= 2) dropToken();
          if(!s.gotData && s.fails >= 3){ s.usePoll = true; s.esFailed = true; s.start(); return; }
          if(s.fails >= 2) checkRole();
          s.later();
        }
        notify();
      };
      // Renouvelle le flux avant que le jeton (1 h) n'expire
      var ms = Math.max(60000, (auth ? auth.exp : 0) - Date.now() - 90000);
      s.renew = setTimeout(function(){ s.start(); }, ms);
    });
  };
  Stream.prototype.pollNow = function(tok, g){
    var s = this, t0 = Date.now();
    req("GET", DB + s.path + ".json?auth=" + encodeURIComponent(tok), null, null, 15000, function(st, j){
      if(s.stopped || g !== s.gen) return;
      if(st === 200){
        s.fails = 0; s.gotData = true; s.lastSeen = Date.now(); netDown = false; s.fresh = true; s.waitStart = 0;
        if(s.esFailed && !light(s)){ rememberPoll(true); s.esFailed = false; }   // le réseau marche mais pas EventSource : on s'en souvient
        s.denials = 0;
        // la maison : le flux en direct a pu échouer parce que les droits n'étaient pas encore publiés, pas parce qu'EventSource est cassé : on le retente
        if(isAux(s.base[0]) && window.EventSource && !pollRemembered()) s.usePoll = false;
        if(isAux(s.base[0])){ knownRoots[s.base[0]] = true; markSeen(s.base[0]); }
        applyAt(s.base, "/", j, false); keepLocalSince(t0, s.base);
        if(inflight && (inflight.p + "/").indexOf(s.base.join("/") + "/") === 0){ inflight.seq = remoteSeq[inflight.p] || 0; inflight.gseq = seq; }
        notify();
      }
      else if(st === 401 || st === 403){
        s.esFailed = false;   // un refus de la base prouve que le souci n'est pas EventSource
        s.fresh = false; if(!s.waitStart) s.waitStart = Date.now();
        s.fails++;
        if(isAux(s.base[0])){ s.denials++; auxFailed(s); }
        if(light(s)) notify();
        else { if(!isAux(s.base[0]) || s.fails <= 2) dropToken(); if(s.fails >= 2) checkRole(); }
      }
      else { s.fails++; s.fresh = false; if(!s.waitStart) s.waitStart = Date.now(); if(!light(s)) netDown = true; notify(); }
      s.timer = setTimeout(function(){ s.timer = null; s.start(); }, st === 200 ? 20000 : s.delay());
    });
  };
  Stream.prototype.delay = function(){
    // la maison refusée par la base (droits pas encore publiés) : on ne harcèle pas ; une simple panne réseau garde le rythme normal
    if(isAux(this.base[0]) && this.denials >= 2 && !this.gotData) return 300000;
    return Math.min(5000 * Math.pow(2, this.fails), 60000);
  };
  Stream.prototype.later = function(){
    var s = this;
    s.timer = setTimeout(function(){ s.timer = null; s.start(); }, s.delay());
  };
  Stream.prototype.clear = function(){
    this.gen++;
    if(this.es){ try{ this.es.close(); }catch(e){} this.es = null; }
    if(this.timer){ clearTimeout(this.timer); this.timer = null; }
    if(this.renew){ clearTimeout(this.renew); this.renew = null; }
  };
  Stream.prototype.stop = function(){ this.stopped = true; this.clear(); };
  Stream.prototype.alive = function(){
    return this.usePoll ? !!this.timer : !!((this.es && this.es.readyState !== 2) || this.timer);
  };
  Stream.prototype.live = function(){
    return this.gotData && (this.usePoll ? !!this.timer : !!(this.es && this.es.readyState === 1 && Date.now() - this.lastSeen < 95000));
  };

  // Flux muet (Wi-Fi coupé sans que le navigateur le voie) : la base envoie un signe de vie toutes les 30 s
  var ticks = 0;
  function watchdog(){
    if(hidden()) return;
    ticks++;
    if(denied && signedIn() && ticks % 4 === 0) checkRole();   // droits remis dans la console : on repart tout seul
    for(var i = 0; i < streams.length; i++){
      var s = streams[i];
      if(s.es && Date.now() - s.lastSeen > 95000){   // muet : on rouvre (sans conclure)
        if(!s.waitStart) s.waitStart = s.lastSeen + 65000;   // l'attente a commencé quand le flux s'est tu, pas maintenant
        s.fails = Math.min(s.fails + 1, 4); s.start();
      }
      else if(!s.es && !s.timer && !s.cancelled && !s.stopped && signedIn() && !denied) s.start();      // ni ouvert ni en attente : on relance
    }
  }

  function stopStreams(){
    for(var i = 0; i < streams.length; i++) streams[i].stop();
    streams = [];
  }
  function restart(){
    stopStreams();
    if(!signedIn() || denied){ notify(); return; }
    for(var i = 0; i < periods.length; i++){
      if(auth.role === "famille") streams.push(new Stream([periods[i]]));
      else if(indexOf(watchedKids, auth.role) !== -1) streams.push(new Stream([periods[i], auth.role]));
    }
    if(streams.length) streams.push(new Stream(["house"]));   // la maison suit les pages qui affichent une liste
    for(var x = 0; x < extraRoots.length; x++) streams.push(new Stream([extraRoots[x]]));
    for(var j = 0; j < streams.length; j++) streams[j].start();
    flush();
    notify();
  }

  // Une page déclare ce qu'elle affiche : périodes (jour, week-end) et enfants concernés.
  function watch(ps, kids, onChange, extra){
    if(onChange) listeners.push(onChange);
    if(!ENABLED) return;
    periods = ps.slice();
    watchedKids = kids.slice();
    extraRoots = (extra || []).slice();
    var roots = ["house"].concat(extraRoots), r, a;
    var keepAux = [];
    for(a in AUX){ if(AUX.hasOwnProperty(a)) keepAux.push(a); }
    if(periods.length) pruneCache(periods.concat(keepAux));   // page sans période (courses) : on ne touche pas aux caches des jours
    tree = {};
    for(var i = 0; i < periods.length; i++) loadCache(periods[i]);
    for(r = 0; r < roots.length; r++){
      knownRoots[roots[r]] = load(CACHE_K + roots[r]) !== null;
      loadCache(roots[r]);
    }
    restart();
    checkRole();
  }

  // ---- Écran masqué / rallumé, réseau revenu, autre onglet ----
  function sleep(){ for(var i = 0; i < streams.length; i++){ streams[i].clear(); streams[i].fresh = false; streams[i].waitStart = 0; } }   // au réveil, on attend la base
  function stale(){   // réseau perdu : plus rien n'est « à jour avec la base » tant qu'elle n'a pas répondu de nouveau
    for(var i = 0; i < streams.length; i++){ if(streams[i].fresh){ streams[i].fresh = false; if(!hidden()) streams[i].waitStart = Date.now(); } }
    notify();
  }
  var lastRoleCheck = 0;
  function recheckIfDenied(){
    if(denied && signedIn() && Date.now() - lastRoleCheck > 20000){ lastRoleCheck = Date.now(); checkRole(); }
  }
  function wake(){
    syncAuth();
    if(!signedIn()) return;
    connSince = 0;
    flush();
    if(denied){ recheckIfDenied(); return; }
    var stale = !auth.token || auth.token === badToken || auth.exp - Date.now() < 120000;   // jeton refusé, ou appareil endormi plus d'une heure
    for(var i = 0; i < streams.length; i++){ if(stale || !streams[i].alive()) streams[i].start(); }
  }
  if(ENABLED){
    try{
      // le plan gratuit limite à 100 connexions ouvertes : on ferme les flux quand l'écran est masqué
      document.addEventListener("visibilitychange", function(){ if(hidden()) sleep(); else wake(); });
      window.addEventListener("pagehide", sleep);
      window.addEventListener("pageshow", function(e){ if(e && e.persisted){ location.reload(); return; } wake(); });
      window.addEventListener("offline", stale);
      window.addEventListener("online", function(){
        netDown = false; retryDelay = 3000; flush(); recheckIfDenied();
        if(signedIn() && !denied){ for(var i = 0; i < streams.length; i++) streams[i].start(); }
      });
      window.addEventListener("storage", function(e){
        if(!e || !e.key) return;
        if(e.key === AUTH_K) syncAuth();
        else if(e.key === PENDING_K){ pending = readQ(); notify(); }   // l'onglet qui a coché l'envoie lui-même
      });
    }catch(e){}
    setInterval(watchdog, 30000);
    if(auth && pending.length) setTimeout(flush, 0);   // coches restées en attente (page quittée trop vite)
  }

  // ---- État à afficher : local | out | other | denied | config | offline | connecting | sending | ok ----
  function state(kid){
    var n = pending.length;
    if(!ENABLED) return {k: "local", n: 0};
    if(!auth) return {k: "out", n: n};
    if(kid && !canAccess(kid)) return {k: "other", n: n, role: auth.role};
    if(denied) return {k: "denied", n: n};
    if(configErr) return {k: "config", n: n};
    if(netDown || navigator.onLine === false) return {k: "offline", n: n};
    if(streams.length){
      // On juge la connexion sur les flux principaux ; sur une page qui n'en a pas (courses), sur le flux annexe
      var main = 0, mainLive = 0, auxLive = 0;
      for(var i = 0; i < streams.length; i++){
        if(isAux(streams[i].base[0])){ if(streams[i].live()) auxLive++; }
        else { main++; if(streams[i].live()) mainLive++; }
      }
      var any = main ? mainLive > 0 : auxLive > 0;
      if(!any){
        if(!connSince) connSince = Date.now();
        return {k: Date.now() - connSince > 60000 ? "offline" : "connecting", n: n};
      }
    }
    connSince = 0;
    return {k: n ? "sending" : "ok", n: n};
  }

  window.Sync = {
    enabled: ENABLED,
    signIn: signIn,
    signOut: forget,
    account: function(){ return auth ? {email: auth.email, role: auth.role} : null; },
    lastEmail: function(){ return load(EMAIL_K) || ""; },
    active: canAccess,
    get: get,
    set: set,
    setHouse: setHouse,
    setShop: setShop,
    clearShop: clearShop,
    setExtra: setExtra,
    clearExtra: clearExtra,
    setConfig: setConfig,
    setBilan: setBilan,
    read: read,
    getGroup: getGroup,
    groups: groups,
    houseKnown: function(){ return !!knownRoots.house; },
    known: function(root){ return !!knownRoots[root]; },
    // Reçu de la base depuis l'ouverture ou le réveil de la page (pas seulement la copie de l'appareil) :
    // à attendre avant de réécrire un réglage d'après ce qu'on lit (argent de poche, sport, bilan…)
    fresh: function(root){
      if(netDown || navigator.onLine === false) return false;
      for(var i = 0; i < streams.length; i++){
        var s = streams[i];
        // flux en direct : il faut aussi un signe de vie récent (la base en envoie toutes les 30 s)
        if(s.base[0] === root && s.base.length === 1 && s.fresh && (s.usePoll || Date.now() - s.lastSeen < 65000)) return true;
      }
      return false;
    },
    // Depuis combien de temps la page attend l'état de la base pour cet espace (0 = elle l'a ; -1 = aucun flux)
    waiting: function(root){
      if(this.fresh(root)) return 0;
      for(var i = 0; i < streams.length; i++){
        var s = streams[i];
        if(s.base[0] !== root || s.base.length !== 1) continue;
        if(s.fresh && !s.usePoll) return Date.now() - (s.lastSeen + 65000);   // flux muet depuis plus de 65 s
        return s.waitStart ? Date.now() - s.waitStart : 0;
      }
      return -1;
    },
    // Écritures abandonnées parce que la base avait changé entre-temps : celles que keep(chemin) retient sont rendues
    // (puis effacées de l'appareil), les autres restent pour la page qui les concerne
    takeConflicts: function(keep){
      var l = lostList(), out = [], rest = [], i;
      for(i = 0; i < l.length; i++){ if(!keep || keep(l[i].p)) out.push(l[i].p); else rest.push(l[i]); }
      if(out.length) save(LOST_K, rest.length ? rest : null);
      return out;
    },
    pendingConflicts: function(){ return lostList().map(function(x){ return x.p; }); },
    // Abandonnée alors qu'elle était peut-être déjà appliquée (réponse perdue, puis changée ailleurs) : « peut-être à moitié »
    lostMaybe: function(path){ var l = lostList(), i; for(i = 0; i < l.length; i++){ if(l[i].p === path) return !!l[i].s; } return false; },
    // Une de ces écritures (chemins) attend-elle encore dans la file de l'appareil, elle ou une écriture qui la suit (then) ?
    pendingAny: function(paths){
      var l = local(), i;
      for(i = 0; i < l.length; i++){ if(indexOf(paths, l[i].p) !== -1) return true; }
      return false;
    },
    // Ce qu'une écriture des parents modifiait, dit en clair (« le sport de Liam »)
    describe: function(path){
      var s = String(path).split("/"), kids = window.CHILDREN || {};
      function name(k){ return (kids[k] && kids[k].name) || k; }
      if(s[0] === "config" && s[2] === "sport") return "le sport de " + name(s[1]);
      if(s[0] === "config" && s[2] === "taches") return "les tâches de " + name(s[1]);
      if(s[0] === "config" && s[2] === "cachees") return "les tâches masquées de " + name(s[1]);
      if(s[0] === "bilan" && s[1] === "argent") return "l'argent de poche de " + name(s[2]);
      if(s[0] === "bilan" && /^\d\d\d\d-\d\d$/.test(s[1])) return "le bilan de " + name(s[2]) + " (" + ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"][+s[1].slice(5) - 1] + ")";
      if(s[0] === "bilan") return "le bilan de " + name(s[2]) + " (semaine " + String(s[1]).split("W")[1] + ")";
      return "un réglage";
    },
    // Heure des serveurs de Google, lue dans le jeton de connexion (renouvelé toutes les heures) : 0 si inconnue.
    // Sert à ne pas se fier à la date d'un appareil qui peut être fausse (ménage des anciens jours).
    serverTime: function(){
      try{
        var part = String(auth && auth.token || "").split(".")[1];
        if(!part || !window.atob) return 0;
        part = part.replace(/-/g, "+").replace(/_/g, "/");
        while(part.length % 4) part += "=";
        var iat = JSON.parse(window.atob(part)).iat;
        return (typeof iat === "number" && iat > 1500000000) ? iat * 1000 : 0;
      }catch(e){ return 0; }
    },
    seenAt: seenAt,
    watch: watch,
    state: state,
    // Toutes les périodes suivies ont reçu au moins une fois l'état de la base
    ready: function(){
      var n = 0;
      for(var i = 0; i < streams.length; i++){
        if(isAux(streams[i].base[0])) continue;
        n++;
        if(!streams[i].gotData) return false;
      }
      return n > 0;
    },
    pendingCount: function(){ return pending.length; }
  };
})();
