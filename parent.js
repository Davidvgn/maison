/* ================================================================
   Code parent sur un appareil partagé avec les enfants (la tablette de la cuisine,
   connectée en compte « famille »). Sur un tel appareil, les pages des parents
   (réglages, bilan de la semaine, tâche ponctuelle) s'ouvrent derrière un code
   à 4 chiffres. Les téléphones des parents, non marqués, ne demandent rien.
   - L'appareil est marqué « partagé » et le code choisi depuis la page des réglages
     (encadré « 📱 Cet appareil »). Le code reste sur l'appareil, sous forme
     d'empreinte (jamais le code lui-même) ; rien dans la base.
   - Une fois le code tapé : 2 minutes pour passer d'une page des parents à l'autre ;
     la page se reverrouille après 2 minutes sans toucher l'écran.
   - 5 codes faux : 30 secondes d'attente.
   C'est une barrière contre un enfant qui tapote, pas contre quelqu'un qui fouille
   le navigateur avec des outils de développeur.
   Code oublié : effacer les données du site sur la tablette (FIREBASE.md), puis la reconnecter.
   JavaScript ancien (ES5).
   ================================================================ */
(function(){
  "use strict";

  var LOCK_K = "maison:partage", OK_K = "maison:parent:ok", IDLE = 120000, LEN = 4;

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
  function now(){ return new Date().getTime(); }
  function unlockedAt(){ try{ return parseInt(sessionStorage.getItem(OK_K) || "0", 10) || 0; }catch(e){ return 0; } }
  function unlocked(){ return now() - unlockedAt() < IDLE; }
  function touch(){ try{ sessionStorage.setItem(OK_K, String(now())); }catch(e){} }
  function setCode(code){
    if(!/^\d{4}$/.test(String(code))) return false;
    var salt = now().toString(36) + Math.floor(Math.random() * 1e9).toString(36);
    try{
      localStorage.setItem(LOCK_K, JSON.stringify({s: salt, h: print(salt, String(code))}));
      touch();
      return shared();
    }catch(e){ return false; }
  }
  function clear(){ try{ localStorage.removeItem(LOCK_K); }catch(e){} }
  function check(code){ var v = read(); return !!(v && print(v.s, String(code)) === v.h); }

  // ---- L'écran du code (par-dessus la page, qui ne se voit pas tant que le code n'est pas tapé) ----
  var box = null, typed = "", fails = 0, waitUntil = 0, msgEl = null, dotsEl = null;
  function el(tag, css, text){ var e = document.createElement(tag); if(css) e.style.cssText = css; if(text != null) e.textContent = text; return e; }
  function renderDots(){
    if(!dotsEl) return;
    var s = "", i;
    for(i = 0; i < LEN; i++) s += i < typed.length ? "●" : "○";
    dotsEl.textContent = s;
  }
  function say(text, bad){ if(msgEl){ msgEl.textContent = text || ""; msgEl.style.color = bad ? "#ff8a80" : "#cfd8e6"; } }
  function press(d){
    if(now() < waitUntil){ say("Trop d'essais : attends " + Math.ceil((waitUntil - now()) / 1000) + " s.", true); return; }
    if(typed.length >= LEN) return;
    typed += d; renderDots();
    if(typed.length < LEN) return;
    if(check(typed)){ fails = 0; typed = ""; touch(); hide(); return; }
    fails++;
    typed = "";
    setTimeout(renderDots, 250);
    if(fails >= 5){ waitUntil = now() + 30000; fails = 0; say("Code faux. Trop d'essais : attends 30 s.", true); }
    else say("Code faux.", true);
  }
  function back(){ var b = /[?&]back=([A-Za-z0-9_.\-]+\.html)/.exec(location.search); location.href = b ? b[1] : "tablet.html"; }
  function show(){
    if(box) return;
    typed = "";
    box = el("div", "position:fixed;left:0;top:0;right:0;bottom:0;z-index:1000;background:#1b2433;color:#fff;display:flex;flex-direction:column;" +
      "align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,Roboto,Helvetica,Arial,sans-serif;" +
      "-webkit-user-select:none;user-select:none;");
    box.appendChild(el("div", "font-size:1.6rem;font-weight:800;margin-bottom:6px;", "🔒 Code parent"));
    box.appendChild(el("div", "font-size:.95rem;color:#cfd8e6;margin-bottom:16px;text-align:center;max-width:320px;", "Cette page est réservée aux parents."));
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
        if(k === "←"){ b.style.fontSize = "1rem"; b.textContent = "Retour"; b.onclick = back; }
        else if(k === "⌫") b.onclick = function(){ typed = typed.slice(0, -1); renderDots(); };
        else b.onclick = function(){ press(k); };
        pad.appendChild(b);
      })(keys[i]);
    }
    box.appendChild(pad);
    box.appendChild(el("div", "font-size:.8rem;color:#8a96ab;margin-top:14px;text-align:center;max-width:320px;line-height:1.35;",
      "Code oublié : il s'efface avec les données du site sur cet appareil (paramètres du navigateur) ; il faudra ensuite reconnecter l'appareil."));
    renderDots();
    (document.body || document.documentElement).appendChild(box);
  }
  function hide(){ if(box && box.parentNode) box.parentNode.removeChild(box); box = null; msgEl = null; dotsEl = null; }
  function lockNow(){ try{ sessionStorage.removeItem(OK_K); }catch(e){} if(shared()) show(); }

  // ---- Garde : au chargement, puis après 2 minutes sans toucher l'écran ----
  function guard(){ if(shared() && !unlocked()) show(); }
  var lastTouch = 0;
  function activity(){
    if(box) return;
    var n = now();
    if(n - lastTouch < 5000) return;   // pas une écriture à chaque toucher
    lastTouch = n;
    if(shared()) touch();
  }
  try{
    document.addEventListener("touchstart", activity, true);
    document.addEventListener("mousedown", activity, true);
    document.addEventListener("keydown", activity, true);
    document.addEventListener("visibilitychange", function(){ if(!document.hidden) guard(); });
  }catch(e){}
  setInterval(guard, 10000);
  guard();

  window.ParentLock = {shared: shared, setCode: setCode, clear: clear, lockNow: lockNow, check: check};
})();
