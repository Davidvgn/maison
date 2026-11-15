/* ================================================================
   Hors réseau : le site garde une copie de ses pages sur l'appareil.
   - Avec réseau : chaque page et chaque script viennent du site, comme
     avant (toujours la dernière version), et la copie se met à jour au passage.
   - Sans réseau, ou réseau qui ne répond pas en 4 s (magasin) : la copie sert.
     Les coches et la liste de courses ont déjà leur propre copie (sync.js) :
     la page s'ouvre avec la dernière liste reçue, et ce qui est coché part
     au retour du réseau.
   - Une page et ses scripts viennent du même endroit : tout du site, ou tout
     de la copie. Jamais une page neuve avec un script ancien (ou l'inverse)
     après une mise à jour : si le réseau lâche en plein chargement, la page
     propose de recharger (et se rouvre alors depuis la copie).
   - Seuls les fichiers du site sont gardés : jamais la base Firebase, la
     connexion, la météo ni les vacances (autres adresses, jamais touchées).
   - Après une première ouverture avec réseau, TOUTES les pages sont gardées
     (pas seulement celle qu'on a ouverte), et revérifiées au plus toutes les 10 min.
   Fichier ajouté au site : l'ajouter aussi à FILES ci-dessous.
   JavaScript ancien (ES5), comme le reste du site.
   ================================================================ */
var CACHE = "maison-1";
var FILES = [
  "index.html", "tablet.html", "jeremy.html", "liam.html", "nina.html",
  "courses.html", "liste.html", "ponctuel.html", "sport.html", "guide.html", "connexion.html", "reglages.html", "bilan.html",
  "children.js", "firebase-config.js", "sync.js", "chores-core.js", "chores.js", "house.js",
  "shop.js", "courses.js", "liste.js", "ponctuel.js", "sport.js", "guide.js", "reglages.js", "bilan.js", "parent.js",
  "chores.css", "shop.css", "ponctuel.css", "parents.css",
  "manifest.webmanifest", "icone-180.png", "icone-192.png", "icone-512.png", "icone-maskable-512.png"
];
var WAIT = 4000;        // le réseau a 4 s pour répondre, ensuite la copie sert
var LONG = 15000;       // une page venue du site attend ses scripts du site jusqu'à 15 s (pas de mélange de versions)
var QUIET = 30000;      // après un échec, la copie sert directement pendant 30 s (pas 4 s d'attente par fichier)
var REFRESH = 600000;   // la copie complète est revérifiée au plus toutes les 10 min, quand le réseau répond
var lastFail = 0, lastRefresh = 0;
var BASE = self.registration.scope;   // https://davidvgn.github.io/maison/
var MARK = BASE + "__copie-revue";    // heure de la dernière revérification, gardée avec la copie (le service s'arrête souvent)

// Une page = une copie : « liam.html?t=… », « liam.html » et « ./ » (pour index.html) sont rangés ensemble
function keyOf(url){
  var u = new URL(url, BASE), p = u.pathname;
  if(p.charAt(p.length - 1) === "/") p += "index.html";
  return u.origin + p;
}
function storable(resp){ return !!(resp && resp.ok && resp.type === "basic" && !resp.redirected); }

// Revérifie toute la copie : requêtes conditionnelles, presque rien ne transite quand rien n'a changé
function refreshAll(){
  lastRefresh = Date.now();
  return caches.open(CACHE).then(function(cache){
    return Promise.all(FILES.map(function(f){
      var url = new URL(f, BASE).href;
      return fetch(new Request(url, {cache: "no-cache"})).then(function(resp){
        if(storable(resp)) return cache.put(keyOf(url), resp);
      }, function(){});
    })).then(function(){ return cache.put(MARK, new Response(String(Date.now()))); });
  });
}
function maybeRefresh(){
  if(Date.now() - lastRefresh < REFRESH) return Promise.resolve();
  return caches.open(CACHE).then(function(cache){ return cache.match(MARK); })
    .then(function(r){ return r ? r.text() : "0"; })
    .then(function(t){
      var last = parseInt(t, 10) || 0;
      if(Date.now() - last < REFRESH){ lastRefresh = last; return; }
      return refreshAll();
    }).then(null, function(){});
}

self.addEventListener("install", function(e){
  e.waitUntil(refreshAll().then(function(){ return self.skipWaiting(); }));
});
self.addEventListener("activate", function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k.indexOf("maison-") === 0 && k !== CACHE; })
                           .map(function(k){ return caches["delete"](k); }));
  }).then(function(){ return self.clients.claim(); }));
});

function fromCache(req){
  return caches.open(CACHE).then(function(cache){ return cache.match(keyOf(req.url)); });
}
// Ni réseau ni copie (page jamais ouverte sur cet appareil avec réseau)
function noCopy(req){
  if(req.mode !== "navigate") return Response.error();
  return new Response(
    '<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />' +
    '<title>Pas de réseau</title></head><body style="font-family:-apple-system,Roboto,Helvetica,Arial,sans-serif;background:#f4f7fb;color:#23304a;padding:28px 16px;max-width:480px;margin:0 auto">' +
    '<h1 style="font-size:1.4rem">📴 Pas de réseau</h1>' +
    '<p style="font-size:1.05rem;line-height:1.4">Cette page n\'est pas encore gardée sur cet appareil. Ouvre-la une fois avec du réseau : ensuite, elle s\'ouvrira aussi sans.</p>' +
    '<p><a href="index.html" style="color:#2f6fd0;font-weight:800">← Les pages de la maison</a></p></body></html>',
    {status: 200, headers: {"Content-Type": "text/html; charset=utf-8"}});
}
// Réseau, avec un délai : une réponse arrivée trop tard met quand même la copie à jour.
// Une page (navigation) est toujours revérifiée auprès du site (requête conditionnelle, légère) : sans ça, le
// navigateur la sert de son propre cache pendant 10 min (GitHub Pages), même sans réseau, et elle passerait pour
// « venue du site » alors que ses scripts, eux, ne peuvent plus venir du site.
function fromNetwork(req, wait){
  var nav = req.mode === "navigate";
  return new Promise(function(resolve, reject){
    var late = false;
    var timer = setTimeout(function(){ late = true; reject(new Error("délai dépassé")); }, wait);
    fetch(nav ? new Request(req.url, {cache: "no-cache", credentials: "same-origin"}) : req).then(function(resp){
      if(nav && resp.redirected){ clearTimeout(timer); if(!late) resolve(Response.redirect(resp.url, 302)); return; }
      clearTimeout(timer);
      if(storable(resp)){
        var copy = resp.clone();
        caches.open(CACHE).then(function(cache){ return cache.put(keyOf(req.url), copy); }).then(null, function(){});
      }
      if(late) return;
      if(resp.status >= 500) reject(new Error("site indisponible"));   // panne de GitHub Pages : la copie vaut mieux
      else resolve(resp);
    }, function(err){
      clearTimeout(timer);
      if(!late) reject(err);
    });
  });
}

// D'où vient chaque page ouverte : « site » ou « copie ». Ses scripts viennent du même endroit.
var origins = {}, order = [];
function remember(id, from){
  if(!id) return;   // navigateur qui ne donne pas l'identifiant de la page : comportement simple (réseau d'abord)
  if(!origins[id]) order.push(id);
  origins[id] = from;
  while(order.length > 50) delete origins[order.shift()];
}

function answer(e){
  var req = e.request, nav = req.mode === "navigate", from = nav ? null : origins[e.clientId];
  if(from === "copie"){
    return fromCache(req).then(function(hit){
      return hit || fromNetwork(req, WAIT).then(null, function(){ return noCopy(req); });
    });
  }
  if(from === "site"){
    // la page vient du site : ses scripts aussi, ou un échec net (la page dit alors « recharge »), jamais la copie
    return fromNetwork(req, LONG).then(null, function(){ lastFail = Date.now(); return Response.error(); });
  }
  var offline = (self.navigator && self.navigator.onLine === false) || (Date.now() - lastFail < QUIET);
  if(offline){
    return fromCache(req).then(function(hit){
      if(hit){ if(nav) remember(e.resultingClientId, "copie"); return hit; }
      return fromNetwork(req, WAIT).then(function(resp){ if(nav) remember(e.resultingClientId, "site"); return resp; },
                                         function(){ return noCopy(req); });
    });
  }
  return fromNetwork(req, WAIT).then(function(resp){
    if(nav){ remember(e.resultingClientId, "site"); e.waitUntil(maybeRefresh()); }
    return resp;
  }, function(){
    lastFail = Date.now();
    return fromCache(req).then(function(hit){
      if(hit && nav) remember(e.resultingClientId, "copie");
      return hit || noCopy(req);
    });
  });
}

self.addEventListener("fetch", function(e){
  var req = e.request;
  if(req.method !== "GET") return;
  if(req.url.indexOf(BASE) !== 0) return;              // Firebase, connexion, météo, vacances : jamais touchés
  if(keyOf(req.url) === keyOf(BASE + "sw.js")) return;  // le navigateur vérifie lui-même ce fichier
  e.respondWith(answer(e));
});
