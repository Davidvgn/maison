/* ================================================================
   Hors réseau : le site garde une copie de ses pages sur l'appareil.
   - Avec réseau : chaque page et chaque script viennent du site, comme
     avant (toujours la dernière version), et la copie se met à jour au passage.
   - Sans réseau, ou réseau qui ne répond pas en 4 s (magasin) : la copie sert.
     Les coches et la liste de courses ont déjà leur propre copie (sync.js) :
     la page s'ouvre avec la dernière liste reçue, et ce qui est coché part
     au retour du réseau.
   - Seuls les fichiers du site sont gardés : jamais la base Firebase, la
     connexion, la météo ni les vacances (autres adresses, jamais touchées).
   - Après une première ouverture avec réseau, TOUTES les pages sont gardées
     (pas seulement celle qu'on a ouverte).
   Fichier ajouté au site : l'ajouter aussi à FILES ci-dessous.
   JavaScript ancien (ES5), comme le reste du site.
   ================================================================ */
var CACHE = "maison-1";
var FILES = [
  "index.html", "tablet.html", "jeremy.html", "liam.html", "nina.html",
  "courses.html", "liste.html", "ponctuel.html", "sport.html", "guide.html", "connexion.html", "reglages.html", "bilan.html",
  "children.js", "firebase-config.js", "sync.js", "chores-core.js", "chores.js", "house.js",
  "shop.js", "courses.js", "liste.js", "ponctuel.js", "sport.js", "guide.js", "reglages.js", "bilan.js",
  "chores.css", "shop.css", "ponctuel.css", "parents.css",
  "manifest.webmanifest", "icone-180.png", "icone-192.png", "icone-512.png", "icone-maskable-512.png"
];
var WAIT = 4000;        // le réseau a 4 s pour répondre, ensuite la copie sert
var QUIET = 30000;      // après un échec, la copie sert directement pendant 30 s (pas 4 s d'attente par fichier)
var REFRESH = 600000;   // la copie complète est revérifiée au plus toutes les 10 min, quand le réseau répond
var lastFail = 0, lastRefresh = 0;
var BASE = self.registration.scope;   // https://davidvgn.github.io/maison/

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
    }));
  });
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
// Réseau, avec un délai : une réponse arrivée trop tard met quand même la copie à jour
function fromNetwork(req){
  return new Promise(function(resolve, reject){
    var late = false;
    var timer = setTimeout(function(){ late = true; reject(new Error("délai dépassé")); }, WAIT);
    fetch(req).then(function(resp){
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

function answer(e){
  var req = e.request;
  var offline = (self.navigator && self.navigator.onLine === false) || (Date.now() - lastFail < QUIET);
  if(offline){
    return fromCache(req).then(function(hit){
      return hit || fromNetwork(req).then(null, function(){ return noCopy(req); });
    });
  }
  return fromNetwork(req).then(function(resp){
    if(req.mode === "navigate" && Date.now() - lastRefresh > REFRESH) e.waitUntil(refreshAll());
    return resp;
  }, function(){
    lastFail = Date.now();
    return fromCache(req).then(function(hit){ return hit || noCopy(req); });
  });
}

self.addEventListener("fetch", function(e){
  var req = e.request;
  if(req.method !== "GET") return;
  if(req.url.indexOf(BASE) !== 0) return;              // Firebase, connexion, météo, vacances : jamais touchés
  if(keyOf(req.url) === keyOf(BASE + "sw.js")) return;  // le navigateur vérifie lui-même ce fichier
  e.respondWith(answer(e));
});
