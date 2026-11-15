/* ================================================================
   Code parent sur un appareil partagé avec les enfants (la tablette de la cuisine,
   connectée en compte « famille »). Sur un tel appareil, les pages des parents
   (réglages, bilan de la semaine, tâche ponctuelle) s'ouvrent derrière un code
   à 4 chiffres. Les téléphones des parents, non marqués, ne demandent rien.
   - L'appareil est marqué « partagé » et le code choisi depuis la page des réglages
     (encadré « 📱 Cet appareil »). Le code reste sur l'appareil, sous forme
     d'empreinte (jamais le code lui-même) ; rien dans la base.
   - Le code est demandé à chaque ouverture d'une de ces pages ; la page se reverrouille
     après 2 minutes sans toucher l'écran. Le temps compté ne dépend pas de l'heure de
     l'appareil (la changer ne déverrouille rien).
   - 5 codes faux : 30 secondes d'attente, même si l'on quitte et rouvre la page.
   - Changer ou enlever le code demande le code actuel (confirm).
   C'est une barrière contre un enfant qui tapote, pas contre quelqu'un qui fouille
   le navigateur avec des outils de développeur.
   Code oublié : effacer les données du site sur la tablette (FIREBASE.md), puis la reconnecter.
   JavaScript ancien (ES5).
   ================================================================ */
(function(){
  "use strict";

  var LOCK_K = "maison:partage", TRIES_K = "maison:parent:essais", IDLE = 120000, LEN = 4, MAX = 5, PAUSE = 30000;

  function read(){
    try{ var v = JSON.parse(localStorage.getItem(LOCK_K) || "null"); return (v && v.s && v.h) ? v : null; }
    catch(e){ return null; }
  }
  // Empreinte FNV-1a sur 32 bits, deux passes (en ES5, sans Math.imul) : de quoi ne pas laisser le code en clair
  function mix(text){
    var h = 2166136261, i;
    for(i = 0; i < text.length; i++){
      h ^= text.charCodeAt(i);
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return h;
  }
  function print(salt, code){ var a = mix(salt + "|" + code); return a.toString(36) + "." + mix(a + "|" + salt + "|" + code).toString(36); }
  function shared(){ return !!read(); }
  function clock(){ return new Date().getTime(); }
  // Temps écoulé depuis l'ouverture de la page, qui ne suit pas l'heure de l'appareil (la changer ne fait rien gagner)
  function tick(){ return (window.performance && performance.now) ? performance.now() : clock(); }
  function check(code){ var v = read(); return !!(v && print(v.s, String(code)) === v.h); }
  function setCode(code){
    if(!/^\d{4}$/.test(String(code))) return false;
    var salt = clock().toString(36) + Math.floor(Math.random() * 1e9).toString(36);
    try{
      localStorage.setItem(LOCK_K, JSON.stringify({s: salt, h: print(salt, String(code))}));
      localStorage.removeItem(TRIES_K);
      return shared();
    }catch(e){ return false; }
  }
  function clear(){ try{ localStorage.removeItem(LOCK_K); localStorage.removeItem(TRIES_K); }catch(e){} }

  // ---- Essais : 5 codes faux, 30 s d'attente, gardés sur l'appareil (quitter la page n'efface rien) ----
  function tries(){
    var t = null;
    try{ t = JSON.parse(localStorage.getItem(TRIES_K) || "null"); }catch(e){}
    t = (t && typeof t === "object") ? t : {n: 0, until: 0};
    // horloge reculée : l'attente ne dépasse jamais 30 s à partir de maintenant (le parent n'est pas bloqué plus longtemps)
    if(t.until && t.until - clock() > PAUSE){ t.until = clock() + PAUSE; saveTries(t); }   // enregistrée : l'attente se décompte vraiment
    return t;
  }
  function saveTries(t){ try{ localStorage.setItem(TRIES_K, JSON.stringify(t)); }catch(e){} }

  // ---- L'écran du code (par-dessus la page, qui ne se voit pas tant que le code n'est pas tapé) ----
  var box = null, typed = "", msgEl = null, dotsEl = null, unlocked = false, lastTouch = tick(), lastWall = clock(), onOk = null, mode = "lock";
  function el(tag, css, text){ var e = document.createElement(tag); if(css) e.style.cssText = css; if(text != null) e.textContent = text; return e; }
  function renderDots(){
    if(!dotsEl) return;
    var s = "", i;
    for(i = 0; i < LEN; i++) s += i < typed.length ? "●" : "○";
    dotsEl.textContent = s;
  }
  function say(text, bad){ if(msgEl){ msgEl.textContent = text || ""; msgEl.style.color = bad ? "#ff8a80" : "#cfd8e6"; } }
  function press(d){
    var t = tries();
    if(t.until && clock() < t.until){ say("Trop d'essais : attends " + Math.ceil((t.until - clock()) / 1000) + " s.", true); return; }
    if(typed.length >= LEN) return;
    typed += d; renderDots();
    if(typed.length < LEN) return;
    if(check(typed)){
      saveTries({n: 0, until: 0});
      typed = "";
      var fn = onOk;
      hide();
      unlocked = true; lastTouch = tick(); lastWall = clock();
      if(fn) fn();
      return;
    }
    typed = "";
    setTimeout(renderDots, 250);
    t.n = (t.n || 0) + 1;
    if(t.n >= MAX){ t = {n: 0, until: clock() + PAUSE}; say("Code faux. Trop d'essais : attends 30 s.", true); }
    else say("Code faux.", true);
    saveTries(t);
  }
  function back(){ var b = /[?&]back=([A-Za-z0-9_.\-]+\.html)/.exec(location.search); location.href = b ? b[1] : "tablet.html"; }
  // text : la phrase sous le titre ; cancel : bouton « Annuler » (confirmation) au lieu de « Retour » (page verrouillée)
  function show(text, cancel){
    if(box) hide();
    mode = cancel ? "confirm" : "lock";
    typed = "";
    box = el("div", "position:fixed;left:0;top:0;right:0;bottom:0;z-index:1000;background:#1b2433;color:#fff;display:flex;flex-direction:column;" +
      "align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,Roboto,Helvetica,Arial,sans-serif;" +
      "-webkit-user-select:none;user-select:none;");
    box.appendChild(el("div", "font-size:1.6rem;font-weight:800;margin-bottom:6px;", "🔒 Code parent"));
    box.appendChild(el("div", "font-size:.95rem;color:#cfd8e6;margin-bottom:16px;text-align:center;max-width:320px;", text || "Cette page est réservée aux parents."));
    dotsEl = el("div", "font-size:2rem;letter-spacing:.4em;margin:4px 0 8px;");
    box.appendChild(dotsEl);
    msgEl = el("div", "min-height:1.4em;font-weight:700;margin-bottom:10px;text-align:center;");
    box.appendChild(msgEl);
    var pad = el("div", "display:flex;flex-wrap:wrap;width:252px;justify-content:center;");
    var keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "←", "0", "⌫"], i;
    for(i = 0; i < keys.length; i++){
      (function(k){
        var b = el("button", "width:72px;height:64px;margin:6px;border:none;border-radius:16px;background:#33415c;color:#fff;font-size:1.5rem;font-weight:800;cursor:pointer;", k);
        b.type = "button";
        if(k === "←"){
          b.style.fontSize = "1rem";
          b.textContent = cancel ? "Annuler" : "Retour";
          b.onclick = cancel ? function(){ onOk = null; hide(); guard(); } : back;   // annuler ne rouvre la page que si elle est encore déverrouillée
        }
        else if(k === "⌫") b.onclick = function(){ typed = typed.slice(0, -1); renderDots(); };
        else b.onclick = function(){ press(k); };
        pad.appendChild(b);
      })(keys[i]);
    }
    box.appendChild(pad);
    box.appendChild(el("div", "font-size:.8rem;color:#8a96ab;margin-top:14px;text-align:center;max-width:320px;line-height:1.35;",
      "Code oublié : il s'efface avec les données du site sur cet appareil (paramètres du navigateur) ; il faudra ensuite reconnecter l'appareil."));
    renderDots();
    var t = tries();
    if(t.until && clock() < t.until) say("Trop d'essais : attends " + Math.ceil((t.until - clock()) / 1000) + " s.", true);
    (document.body || document.documentElement).appendChild(box);
  }
  function hide(){ if(box && box.parentNode) box.parentNode.removeChild(box); box = null; msgEl = null; dotsEl = null; onOk = null; }
  function lock(){ unlocked = false; onOk = null; if(shared()) show(); }
  // Avant un geste sensible (changer ou enlever le code) : le code actuel, même page déverrouillée
  function confirm(text, fn){
    if(!shared()){ fn(); return; }
    show(text, true);
    onOk = fn;
  }

  // ---- Garde : au chargement, quand la page revient à l'écran, et après 2 minutes sans toucher l'écran ----
  // Deux horloges : le temps de la page (qui ne suit pas l'heure de l'appareil) et l'heure, qui ne doit pas reculer.
  function guard(){
    if(!shared()){ unlocked = false; return; }
    if(box && mode === "lock") return;   // un pavé de confirmation laissé en plan devient le verrou
    var wall = clock() - lastWall;
    if(!unlocked || tick() - lastTouch > IDLE || wall > IDLE || wall < 0) lock();
  }
  function activity(){ if(!box && unlocked){ lastTouch = tick(); lastWall = clock(); } }
  try{
    document.addEventListener("touchstart", activity, true);
    document.addEventListener("mousedown", activity, true);
    document.addEventListener("keydown", activity, true);
    // écran éteint ou autre app : la page se reverrouille (le temps de la page peut s'arrêter pendant la veille)
    document.addEventListener("visibilitychange", function(){ if(document.hidden) unlocked = false; else guard(); });
    window.addEventListener("pagehide", function(){ unlocked = false; });
  }catch(e){}
  setInterval(guard, 10000);
  guard();

  window.ParentLock = {shared: shared, setCode: setCode, clear: clear, lockNow: lock, check: check, confirm: confirm};
})();
