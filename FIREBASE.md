# Synchronisation entre appareils (Firebase)

Les coches faites sur un téléphone apparaissent sur la tablette et sur les autres appareils, et inversement, en direct. Sans réseau, la coche reste sur l'appareil et part dès que la connexion revient.

Tant que `firebase-config.js` est vide, chaque appareil garde ses coches pour lui, comme avant. Seule différence : le premier chargement après la mise à jour efface les coches en cours (nouveaux identifiants de tâches). **Pousse la mise à jour un soir de semaine**, une fois les coches du jour faites.

## Ce qui est public, ce qui ne l'est pas

| Élément | Où il est | Public ? |
|---|---|---|
| Code du site, `firebase-config.js` (clé API web + adresse de la base) | Dépôt GitHub | Oui, et c'est prévu : ces deux valeurs disent *où* est la base, elles n'ouvrent rien |
| `database.rules.json` (qui a le droit de lire/écrire quoi) | Dépôt GitHub | Oui : la sécurité ne repose pas sur le secret des règles |
| Mots de passe des comptes | Nulle part : tapés une fois sur chaque appareil et envoyés à Google, le site ne les enregistre pas (refuse si le navigateur propose de les mémoriser) | Non |
| Jeton de connexion de chaque appareil | Stockage local de l'appareil | Non |
| Les coches (qui a fait quoi, à quelle heure) | Base Firebase, lisible seulement par les comptes autorisés | Non |
| Liste des comptes autorisés (`members`) | Base Firebase, modifiable seulement depuis la console | Non |

Le jeton de connexion est rangé dans le stockage du site `davidvgn.github.io`, partagé par tous les sites GitHub Pages de ce compte : n'active pas GitHub Pages sur un autre dépôt du compte qui chargerait des scripts extérieurs.

À ne **jamais** mettre dans le dépôt : un mot de passe, la « clé secrète de base de données » (Paramètres > Comptes de service) ou un fichier de compte de service. Le site n'en a pas besoin.

Qui peut faire quoi, avec les règles de `database.rules.json` :

- un compte enfant lit et coche **seulement ses propres coches** (Liam ne peut ni voir ni cocher celles de Nina) ; il peut en revanche lire l'état de la maison, la liste de courses et les tâches ponctuelles données par les parents (celles de tous les enfants, mais il n'en coche que les siennes) ;
- le compte `famille` (tablette + téléphone du parent) lit et coche pour les trois ;
- n'importe quel autre compte, même créé par un inconnu avec la clé publique, n'a accès à **rien** : il n'est pas dans `members` ;
- personne, même un compte autorisé, ne peut modifier `members` depuis le site ;
- une coche ne peut contenir qu'une date et une heure (`2026-10-10 18:42`), à un emplacement de forme prévue ;
- les réglages des parents (`/config` : sport et tâches de chaque enfant, journées sans écran) sont lisibles par tous les comptes autorisés (les pages des enfants en ont besoin), écrits par le compte `famille` seulement ; l'argent de poche et les bilans de la semaine et du mois (`/bilan`) ne sont lisibles et modifiables que par le compte `famille` ;
- l'état de la maison (lave-vaisselle, sèche-linge, étendage) est lisible par les comptes autorisés ; seuls les parents peuvent lancer une machine ; un enfant ne peut que **valider l'étape en cours** (la base n'accepte que la valeur du déclencheur actuel : impossible d'écrire une date truquée, de rouvrir une étape ancienne, ou de valider pour un frère ou une sœur) et jamais l'effacer. Un enfant peut en revanche fermer une étape partagée (ex. « vider le lave-vaisselle ») pour tout le monde, ce qui est voulu : le premier qui le fait.

## Mise en place (une fois, environ 20 minutes, depuis un ordinateur)

### 1. Créer le projet
[console.firebase.google.com](https://console.firebase.google.com) > **Créer un projet** > un nom (ex. `maison-vignon`).
Désactive **Google Analytics** et **Gemini dans Firebase** (inutiles ici). Ne rattache **jamais** de compte de facturation : c'est ce qui garantit la gratuité (voir « Gratuit » plus bas).

### 2. Créer la base
Menu **Databases & Storage** (anciennement *Créer*) > **Realtime Database** > **Créer une base de données**.
- Emplacement : **Belgique (europe-west1)** — il ne peut plus être changé ensuite.
- Règles de départ : **mode verrouillé** (surtout pas le mode test, qui ouvre la base à tout le monde pendant 30 jours).

Note l'adresse affichée en haut de l'onglet **Données** : `https://…europe-west1.firebasedatabase.app`.

### 3. Activer la connexion par e-mail
**Security > Authentication** > **Commencer** > onglet **Sign-in method** > **Adresse e-mail/Mot de passe** > activer (pas le « lien par e-mail ») > Enregistrer.

Puis onglet **Settings** > **User actions** :
- **décoche « Enable create (sign-up) »** si l'option est là : plus personne ne pourra se créer de compte avec la clé publique (même sans ça, un tel compte n'aurait accès à rien) ;
- vérifie que **Email enumeration protection** est cochée.

### 4. Créer les 4 comptes
**Authentication > Users > Ajouter un utilisateur**, quatre fois :

| Compte | Pour quel appareil | E-mail (exemple) |
|---|---|---|
| jeremy | téléphone de Jérémy | `ton.adresse+jeremy@gmail.com` |
| liam | téléphone de Liam | `ton.adresse+liam@gmail.com` |
| nina | téléphone de Nina | `ton.adresse+nina@gmail.com` |
| famille | tablette de la cuisine + ton téléphone | `ton.adresse+famille@gmail.com` |

- L'astuce `+prénom` donne 4 adresses valides qui arrivent toutes dans ta boîte (utile pour un mot de passe oublié). Aucune n'est écrite dans le dépôt.
- Mots de passe : **longs, obligatoirement** (16 caractères ou 4 mots au hasard). Ils ne sont tapés qu'une fois par appareil, et la clé publique permet à n'importe qui d'essayer de les deviner : les adresses, elles, se devinent facilement.
- Note l'**UID** de chaque compte (colonne « UID utilisateur »).

Un compte `famille` partagé entre la tablette et ton téléphone suffit. Si tu préfères pouvoir couper la tablette seule, crée un 5ᵉ compte `tablette` et donne-lui aussi le rôle `famille` à l'étape 5.

### 5. Donner les droits (`members`)
**Realtime Database > Données** > survole la racine > **+** :
- clé `members`, puis dedans une entrée par compte : clé = l'**UID**, valeur = `jeremy`, `liam`, `nina` ou `famille` (en minuscules, sans guillemets dans le champ valeur, type chaîne).

Résultat attendu :
```
members
  ├─ Xy12…(UID de Jérémy) : "jeremy"
  ├─ Ab34…(UID de Liam)   : "liam"
  ├─ Cd56…(UID de Nina)   : "nina"
  └─ Ef78…(UID famille)   : "famille"
```

### 6. Coller les règles
**Realtime Database > Règles** > remplace tout par le contenu de [`database.rules.json`](database.rules.json) > **Publier**.
À refaire chaque fois que ce fichier change (quand la maison ou les courses ont été ajoutées, par exemple), **avant** de mettre le site en ligne : le site ne casse pas si les règles sont en avance, il se contente de garder les tâches habituelles tant que la base ne répond pas. Si c'est l'inverse (site en ligne, règles pas publiées), la page des courses affiche « Impossible de charger la liste » : publie les règles. Si seule la règle des précisions (`/shop/note`) manque, la liste s'affiche normalement mais une précision saisie disparaît environ une seconde plus tard, sans message : publie aussi les règles.

Vérifie-les avec le **Rules Playground** (bouton dans l'éditeur de règles, « Authentifié » + UID) :

| Type | Emplacement | Compte | Données | Attendu |
|---|---|---|---|---|
| lecture | `/done/2026-10-10/jeremy` | UID de Jérémy | | ✅ autorisé |
| lecture | `/done/2026-10-10/liam` | UID de Jérémy | | ❌ refusé |
| écriture | `/done/2026-10-10/jeremy/matin_Fairemonlit` | UID de Jérémy | `"2026-10-10 18:42"` | ✅ autorisé |
| écriture | `/done/2026-10-10/jeremy/matin_Fairemonlit` | UID de Jérémy | `"n'importe quoi"` | ❌ refusé |
| écriture | `/done/2026-10-10/nina/matin_Fairemonlit` | UID de Jérémy | `"2026-10-10 18:42"` | ❌ refusé |
| lecture | `/done/2026-10-10` | UID famille | | ✅ autorisé |
| lecture | `/done/2026-10-10` | non authentifié | | ❌ refusé |
| écriture | `/members/<ton UID>` | UID famille | `"famille"` | ❌ refusé |
| écriture | `/house/dishwasher/launched` | UID famille | `"2026-10-10 20:05"` | ✅ autorisé |
| écriture | `/house/dishwasher/launched` | UID de Liam | `"2026-10-10 20:05"` | ❌ refusé |
| écriture | `/house/dishwasher/emptied` (après un `launched` de `"2026-10-10 20:05"`) | UID de Liam | `"2026-10-10 20:05"` | ✅ autorisé |
| écriture | `/house/dishwasher/emptied` | UID de Liam | `"2000-01-01 00:00"` (autre valeur) | ❌ refusé |
| suppression | `/house/dishwasher/emptied` | UID de Liam | | ❌ refusé |
| écriture | `/house/rack/nina` | UID de Liam | (même valeur que `hung`) | ❌ refusé |
| lecture | `/house` | UID de Liam | | ✅ autorisé |
| lecture | `/house` | non authentifié | | ❌ refusé |
| écriture | `/shop/items/beurre` | UID de Liam | `"Beurre|frais"` | ❌ refusé |
| écriture | `/shop/need/beurre` (article présent dans `items`) | UID de Liam | `"2|liam|0"` | ✅ autorisé |
| écriture | `/shop/need/beurre` (déjà demandé) | UID de Liam | `"9|liam|0"` | ❌ refusé |
| suppression | `/shop/need/beurre` | UID de Liam | | ❌ refusé |
| écriture | `/shop/need/beurre` | UID de Liam | `"2|nina|0"` (au nom d'un autre) | ❌ refusé |
| écriture | `/shop/need/beurre` | UID de Liam | `"25|liam|0"` (plus de 20) | ❌ refusé |
| écriture | `/shop/inbox/abc1` | UID de Liam | `"Chips|liam"` | ✅ autorisé |
| suppression | `/shop/inbox` (tout le groupe) | UID de Liam | | ❌ refusé |
| suppression | `/shop/inbox` | UID famille | | ✅ autorisé |
| écriture | `/shop/note/brosseadents` | UID famille | `"Jérémy"` | ✅ autorisé |
| écriture | `/shop/note/brosseadents` | UID de Liam | `"Jérémy"` | ❌ refusé |
| écriture | `/extra/2026-11-07/liam_abc1` | UID famille | `"1|Ranger le garage"` | ✅ autorisé |
| écriture | `/extra/2026-11-07/liam_abc1` | UID de Liam | `"1|Ranger le garage"` | ❌ refusé |
| écriture | `/extra/2026-11-07/liam_abc1` | UID famille | `"1|<b>x"` (balise) | ❌ refusé |
| lecture | `/extra` | UID de Liam | | ✅ autorisé |
| lecture | `/extra` | non authentifié | | ❌ refusé |
| lecture | `/shop` | UID de Liam | | ✅ autorisé |
| lecture | `/shop` | non authentifié | | ❌ refusé |
| écriture | `/config/ecran/20261115liam` | UID famille | `"dispute à table"` | ✅ autorisé |
| écriture | `/config/ecran/20261115liam` | UID de Liam | `"dispute à table"` | ❌ refusé |
| écriture | `/config/ecran/2026-11-15liam` | UID famille | `"dispute à table"` | ❌ refusé |
| écriture | `/config/liam/sport` | UID famille | `"{\"reps\":4}"` | ✅ autorisé |
| écriture | `/config/liam/sport` | UID de Liam | `"{\"reps\":1}"` | ❌ refusé |
| écriture | `/config/liam/autre` | UID famille | `"x"` | ❌ refusé |
| écriture | `/config/ponctuel/abc1` | UID famille | `"1|Ranger le garage"` | ✅ autorisé |
| écriture | `/config/ponctuel/abc1` | UID de Liam | `"1|Ranger le garage"` | ❌ refusé |
| écriture | `/config/ponctuel/abc1` | UID famille | `"Ranger le garage"` (sans `1|`) | ❌ refusé |
| lecture | `/config` | UID de Liam | | ✅ autorisé |
| écriture | `/bilan/argent/liam` | UID famille | `"8|semaine"` | ✅ autorisé |
| écriture | `/bilan/argent/liam` | UID famille | `"10|mois|0.1"` (prix d'une tâche oubliée) | ✅ autorisé |
| écriture | `/bilan/argent/liam` | UID famille | `"10|mois|dix"` | ❌ refusé |
| écriture | `/bilan/argent/liam` | UID famille | `"huit euros"` | ❌ refusé |
| lecture | `/bilan` | UID famille | | ✅ autorisé |
| lecture | `/bilan` | UID de Liam | | ❌ refusé |
| écriture | `/bilan/2026-W46/liam` | UID famille | `"{\"x\":1}"` | ✅ autorisé |
| écriture | `/bilan/2026-W46/liam` | UID de Liam | `"{}"` | ❌ refusé |
| écriture | `/bilan/2026-11/liam` (le mois) | UID famille | `"{\"x\":1}"` | ✅ autorisé |
| écriture | `/bilan/2026-1/liam` | UID famille | `"{}"` | ❌ refusé |
| écriture | `/bilan/semaine/liam` | UID famille | `"{}"` | ❌ refusé |

### 7. Récupérer la clé API web
**⚙️ Paramètres du projet > Général > Vos applications > icône Web `</>`** > surnom `maison` (ne coche pas Firebase Hosting) > **Enregistrer**.
Dans le bloc de code affiché, copie la valeur de `apiKey` (commence par `AIza…`). Ignore le reste : le site n'utilise pas le kit Firebase.

### 8. Restreindre la clé (recommandé)
[console.cloud.google.com](https://console.cloud.google.com) > ton projet > **API et services > Identifiants** > la clé « Browser key (auto created by Firebase) » :
- **Restrictions relatives aux applications** : *Sites Web*, deux lignes :
  - `https://davidvgn.github.io/*` (le site)
  - `https://<id-du-projet>.firebaseapp.com/*` (la page Firebase qui sert aux e-mails « mot de passe oublié » ; l'id du projet est dans Paramètres du projet > Général)
- **Restrictions relatives aux API** : garder seulement **Identity Toolkit API** et **Token Service API**.

Ça ne remplace pas les règles (un script peut imiter un site), mais ça coupe l'usage de la clé ailleurs. Si quelque chose est mal réglé ici, la page de connexion le dit (« Clé API refusée »), et les appareils déjà connectés affichent dans l'heure « ⚙️ Réglage Firebase à revoir » : ils ne sont pas déconnectés, leurs coches attendent sur l'appareil. Après cette étape, teste la réinitialisation une fois : Authentication > Users > ⋮ sur un compte > **Réinitialiser le mot de passe**, puis ouvre le lien reçu par e-mail et choisis un nouveau mot de passe (le site lui-même n'a pas de bouton « mot de passe oublié »).

### 9. Remplir `firebase-config.js`
```js
window.FIREBASE_CONFIG = {
  apiKey: "AIza…",
  databaseURL: "https://…europe-west1.firebasedatabase.app"
};
```
Commit, push : GitHub Pages met le site à jour en une ou deux minutes.

### 10. Connecter chaque appareil
Sur chaque appareil : ouvrir la page de la maison > en bas, **🔐 Connexion de cet appareil** > e-mail + mot de passe du compte.

- **Tablette Android** (et téléphones Android) : ouvre la page dans Chrome et connecte-toi (pastille rouge « 🔒 Connecter la tablette » en haut). Pour avoir l'app : menu ⋮ > **Installer l'application** (selon la version de Chrome : « Ajouter à l'écran d'accueil » > Installer). L'icône « Maison » ouvre la page de l'appareil en plein écran (la vue tablette pour un parent, sa journée pour un enfant) ; un appui long sur l'icône propose « En magasin » et « Préparer » (liste de courses). La connexion faite dans Chrome vaut pour l'app installée (même navigateur) ; si l'app affiche « pas connecté », reconnecte depuis l'app. Un raccourci fait avant l'app continue de marcher, et s'ouvre lui aussi sans réseau.
- **iPhone/iPad** : mets la page de l'enfant en **icône d'écran d'accueil** (Partager > Sur l'écran d'accueil) et fais la connexion **depuis cette icône** (bandeau jaune « Appareil pas connecté » > Connecter). L'icône a son propre stockage, séparé de Safari, et elle échappe au ménage automatique de Safari : dans un simple onglet Safari, une page pas ouverte pendant plus d'une semaine perd sa connexion, et il faut la refaire.
- Si le navigateur propose d'enregistrer le mot de passe : **Jamais**, surtout sur la tablette et les téléphones des enfants.
- Tablette et téléphones des parents (toi, Stéphanie) : compte `famille`. Une fois connecté, l'appareil ouvre `tablet.html` (la vue tablette) : les trois enfants, l'heure de chaque coche, la maison, les courses et les tâches ponctuelles. Sur un appareil connecté, la page d'accueil `index.html` renvoie d'elle-même vers la page de l'appareil : la vue tablette pour le compte `famille`, la journée de l'enfant pour son téléphone (`index.html?tout=1` affiche quand même la liste complète des pages, avec le lien « Connexion de cet appareil »).
- Les coches faites sur un appareil avant sa connexion sont envoyées à la base au moment où il se connecte.

## La maison : lave-vaisselle, sèche-linge, étendage

Sur la page de la tablette (et sur ton téléphone, connecté en compte `famille`), trois tuiles de machines apparaissent sur l'accueil, suivies des tuiles « 🛒 Courses » et « ⭐ Tâche ponctuelle » ; les boutons « 📊 Bilan » et « ⚙️ Réglages » sont sur leur ligne de titre (« 🏡 La maison », voir plus bas). Sur la tablette, elles sont au-dessus des cartes des enfants ; sur le téléphone, en dessous, et toute la page défile (sur la vue d'un enfant aussi : l'en-tête s'en va avec, alors que la tablette le garde fixe et fait défiler la liste seule).

| Tuile | Les parents appuient | Les enfants voient | Quand ça disparaît |
|---|---|---|---|
| 🍽️ Lave-vaisselle | **▶ Lancer** | « Vider le lave-vaisselle » (ne bloque l'écran que s'il a été lancé un jour précédent, hors mercredi et week-end) | un enfant appuie sur la tâche (ou toi sur **✓ Vidé**) : elle disparaît chez tous |
| 🧺 Sèche-linge | **▶ Lancer** | « Sortir les serviettes du sèche-linge », puis « Plier les serviettes et les torchons, et les ranger » (facultatifs, ne comptent pas pour l'écran) | chaque étape est validée par le premier enfant qui la fait (ou par toi : **✓ Sorties**, **✓ Rangées**) |
| 👕 Étendage | **▶ J'ai étendu du linge** | « Récupérer mon linge sec sur l'étendage et le ranger », pour chaque enfant (ne bloque pas l'écran) | chaque enfant la coche pour lui ; la tuile montre qui a fini |

- **↺ Annuler** corrige un appui par erreur (il clôt l'étape en cours : la base le refuse si quelqu'un a relancé entre-temps) ; **✓ Vidé / Sorties / Rangées** valide l'étape à la place des enfants.
- Un deuxième appui sur la même tuile moins de 1,5 seconde après le premier est ignoré, même s'il porte sur un autre de ses boutons (« Annuler » juste après « ▶ Lancer » : réappuie une seconde plus tard). « ▶ J'ai étendu du linge » est masqué tant qu'un enfant n'a pas récupéré le sien.
- Un « ▶ Lancer » ou « ▶ J'ai étendu du linge » resté plus de 10 minutes en attente (appareil sans réseau) n'est pas rejoué : il rouvrirait une étape déjà faite.
- La durée d'un cycle n'est pas connue : les tâches apparaissent dès l'appui sur « ▶ Lancer », avec l'heure. Les enfants attendent que la machine soit arrêtée.
- Si tu oublies d'appuyer sur « ▶ Lancer », les enfants ne voient rien : c'est le bouton qui déclenche la tâche (elle remplace l'ancienne tâche fixe « Vider le lave-vaisselle »).
- Tant que l'appareil n'est pas connecté, ou que les nouvelles règles ne sont pas publiées, les pages gardent l'ancienne tâche fixe.
- Les tâches de la maison ne comptent pas dans la barre de progression des enfants, sauf « Vider le lave-vaisselle » quand il bloque l'écran (lancé un jour précédent, hors mercredi et week-end) : elle compte alors comme une tâche à faire, et la barre n'atteint 100 % qu'une fois le lave-vaisselle vidé.
- Un enfant qui utilise la tablette (connectée en `famille`) peut aussi appuyer sur les boutons, y compris « Annuler » : c'est à surveiller.

## Les courses

Une liste partagée, par rayon, pour les parents ; les enfants peuvent y **ajouter** sans toucher à la liste finale.

| Qui | Où | Ce que ça permet |
|---|---|---|
| Parents (compte `famille`) | `courses.html` (tuile « 🛒 Courses » sur la page tablette) | deux vues sur la même liste (voir plus bas) : **📝 Préparer** (ajouter, quantités, retirer, classer les propositions des enfants, créer, renommer, ranger, supprimer des articles) et **🛒 En magasin** (ce qui reste à prendre ; un appui = pris, la ligne disparaît) ; « Terminer les courses » retire de la liste ce qui est pris |
| Enfants | `liste.html` (lien « 🛒 Ajouter à la liste de courses » sur leur page) | chercher un article du catalogue et l'ajouter avec une quantité ; voir ce qui est déjà demandé (et par qui, tant que la ligne n'est pas prise) sans pouvoir le changer ; une ligne déjà prise au magasin est indiquée « déjà pris au magasin » ; proposer « autre chose » en texte libre |

- **Tout le monde alimente la même liste** : les parents depuis « Préparer » (recherche, « ➕ Créer » si l'article n'existe pas), les enfants depuis `liste.html`. Une ligne ajoutée par un enfant porte « demandé par … » ; celles des parents n'ont pas d'étiquette chez les parents, et s'affichent « déjà demandé par les parents » chez les enfants : les deux parents ont le même rôle `famille` (chacun son compte), l'application note « les parents » sans dire lequel des deux. Pour savoir qui a ajouté quoi, il faudrait deux rôles distincts (une modification des règles).
- **Les deux vues** :
  - **📝 Préparer** montre toute la liste, y compris les lignes déjà prises (en vert et barrées, « ✓ pris »). On n'y prend rien : on y règle les quantités et on retire les articles dont on n'a plus besoin. Le bouton affiche « 💬 n » quand des propositions d'enfants attendent d'être classées.
  - **🛒 En magasin** ne montre que ce qui reste à prendre, rangé par rayon, en gros. Un appui sur une ligne la marque prise : elle disparaît et un bandeau « ↩ Annuler » reste 6 secondes. Le bouton « ✓ Ce que j'ai pris (n) · voir ou remettre », tout en haut de la liste, déplie les articles déjà pris ; un appui sur l'un d'eux le remet dans la liste (utile après une erreur, sans défiler).
  - Le « pris » est partagé : une ligne prise par un parent disparaît aussi chez l'autre, en direct tant que l'écran est allumé et le réseau bon. Jusqu'à 20 s d'écart sur un appareil qui ne garde pas la connexion en direct ; si la connexion tombe sans prévenir, jusqu'à 2 minutes sans mise à jour (le bandeau « Pas de réseau » vient ensuite).
  - Quand quelqu'un fait « + » sur une ligne déjà prise, elle revient dans « En magasin » avec **seulement ce qui manque** : 3 pris puis « + » = 1 à prendre (la vue n'écrit « ×… » qu'à partir de 2 ; la page des parents annonce « 3 déjà pris, il en reste 1 à prendre » quelques secondes, aussi quand on classe une proposition d'enfant sur une ligne prise). Les 3 déjà pris restent acquis.
  - Sans réseau au magasin, l'app s'ouvre quand même (voir « Sans réseau » plus bas) : elle affiche la dernière liste reçue par le téléphone, et le bandeau « 📴 Pas de réseau · liste à jour à 10:42 » dit de quand elle date. Pour partir avec la toute dernière liste, ouvre-la une fois à la maison avant de partir. Les « pris » partent au retour du réseau, app ouverte ; si elle a été fermée entre-temps, ils partent à sa prochaine ouverture avec du réseau.
  - La vue choisie est gardée sur chaque appareil. `courses.html?mode=magasin` ouvre directement « En magasin » (utile pour un raccourci sur l'écran d'accueil du téléphone).
  - Un double appui est ignoré (la ligne suivante qui prend la place sous le doigt n'est pas prise par erreur).
  - Le « pris » est une valeur de la base comme le reste : aucune règle supplémentaire.
  - « Terminer les courses » retire les lignes prises **telles que l'appareil les voit à cet instant**. Si l'autre parent vient de remettre une ligne dans « À prendre » pendant ce temps (quelques secondes, ou plus si l'un de vous est hors réseau), elle part avec les autres : il suffit de la rajouter.
  - Sur la tablette de la cuisine (compte `famille`), un enfant qui ouvre la tuile « 🛒 Courses » a les mêmes droits qu'un parent : prendre, retirer, vider. La limite « ajouter sans toucher à la liste finale » ne vaut que pour les téléphones des enfants (comptes `jeremy`, `liam`, `nina`) ; c'est à surveiller, comme pour la maison.
- **Précision** (texte libre, jusqu'à 60 caractères, parents seulement) : elle s'attache à une **ligne de la liste**, pas à l'article. Exemple : « Brosse à dents » avec la précision « Jérémy » cette semaine, « Nina » la semaine prochaine. Dans « Préparer », un appui sur le nom d'une ligne ouvre la précision (« ＋ précision » quand il n'y en a pas) ; le champ « Précision » à côté de la recherche la remplit au moment de l'ajout, et un deuxième ajout du même article la complète (« Jérémy, Nina », quantité 2). Elle s'affiche en gras sous le nom dans « En magasin » et chez les enfants, et disparaît avec la ligne (« Terminer », ✕, « Vider »). Quand une ligne déjà prise revient dans « À prendre » (« + »), sa précision est effacée : elle parlait de ce qui est déjà dans le chariot. Une précision trop longue (plus de 60 caractères une fois complétée) est refusée avec un message, jamais coupée. Données : `/shop/note/<id>`.
- Les noms d'articles prennent une majuscule en première lettre à la création et au renommage ; la recherche ne distingue ni majuscules, ni accents, ni trait d'union (« lave vitre » trouve « Lave-vitre », « coca cola » trouve « Coca-Cola », « lave vaisselle » trouve « Sel lave-vaisselle ») ; c'est une suite continue de lettres, donc « lave vaisselle » ne trouve pas « Lave-vitre ».
- Le catalogue se remplit au fur et à mesure : quand tu cherches un article qui n'existe pas, « ➕ Créer » te demande son rayon.
- Les rayons sont communs aux quatre magasins (Leclerc, Intermarché, Super U, Carrefour) ; l'ordre est fixe, défini dans `shop.js` (`SECTIONS`).
- Un enfant ne peut créer que la demande d'un article **déjà dans le catalogue**, à son nom, non prise, de 1 à 20 ; pas de modification ni de suppression. Les propositions libres arrivent dans « Propositions des enfants » chez les parents (3 propositions ou plus : bouton « Tout ignorer »).
- Les parents vont jusqu'à 99 par article. Le « + » d'un parent sur une ligne demandée par un enfant ajoute une unité (voir plus haut si la ligne était déjà prise) ; la ligne garde « demandé par … ».
- Deux parents qui touchent la même ligne au même moment, ou un parent qui prend un article hors réseau au magasin pendant que l'autre change sa quantité : la dernière action gagne (pas de fusion des quantités). Sans importance en pratique, mais ne compte pas sur un décompte exact dans ce cas.
- Tout compte connecté peut lire la liste, les propositions et les précisions (la page des enfants n'affiche que leurs propres propositions, mais la précision de chaque ligne déjà demandée) : n'y écris rien que les enfants ne doivent pas voir.
- Un enfant « mal intentionné » peut inonder la boîte de propositions (la base ne limite pas leur nombre). La page des parents n'en affiche que 50 à la fois et « Tout ignorer » (en haut) les vide d'un geste ; il ne peut rien casser d'autre (limites ci-dessus). Si ça arrive, c'est une conversation à avoir, pas un souci technique.
- « Vider toute la liste à acheter » et « Tout ignorer » mis en file sans réseau ne sont pas rejoués s'ils attendent plus de 10 minutes (ils effaceraient ce que les autres ont ajouté entre-temps) : la liste réapparaît, il suffit de refaire le geste.
- Les noms d'articles sont limités à 40 caractères ; le caractère `|` y est remplacé par une espace.
- Sans réseau, la page garde sa liste et les actions partent au retour du réseau (à la prochaine ouverture de l'app avec du réseau, si elle a été fermée entre-temps).
- Pas de photos : le stockage de fichiers de Firebase est payant depuis février 2026.
- Le compte de ta femme : même procédure que les autres (étape 4), avec le rôle `famille` dans `members` (étape 5).

## Les tâches ponctuelles

Pour donner une tâche en plus à un ou plusieurs enfants, un jour précis (« ranger le garage samedi »), sans toucher aux tâches de tous les jours.

- **Où** : `ponctuel.html` (tuile « ⭐ Tâche ponctuelle » sur la page tablette, ou lien en bas de la page d'accueil), compte `famille` seulement.
- **Comment** : 1) tu écris la tâche, ou tu la reprends d'un appui parmi celles déjà données (« Déjà données », sous le champ), ou dans la liste des tâches de la maison (« 📋 Choisir dans la liste ») ; 2) tu choisis un ou plusieurs jours (Aujourd'hui, Demain, Samedi, Dimanche, ou n'importe quel jour du calendrier, jusqu'à six mois) ; 3) tu choisis Jérémy, Liam, Nina ou « Les 3 » ; 4) tu coches « Doit être faite avant l'écran » ou non (facultative) ; 5) « Ajouter la tâche ».
- **Chez l'enfant et sur la tablette** : le jour dit, un bloc « ⭐ En plus aujourd'hui » apparaît en tête de la journée de chaque enfant concerné (juste après « 🏡 Pour la maison » quand une machine est en cours). Il se coche comme le reste. Si elle est « avant l'écran », elle bloque le feu rouge tant qu'elle n'est pas faite, comme une tâche normale (même le mercredi et le week-end).
- **Retirer** : « À venir » en bas de la page liste ce qui est prévu ; ✕ (deux appuis) retire la tâche pour tous les enfants et le jour concernés.
- **La rendre récurrente** (tous les jours, certains jours de la semaine…) : ⚙️ Réglages › ⭐ Tâches ponctuelles à venir › ✎ (voir « Les réglages » ; lien en bas de « À venir »).
- **Données** : `/extra/<jour>/<enfant>_<id>` = `"1|libellé"` (1 = avant l'écran, 0 = facultative) ; la coche de l'enfant est une coche ordinaire (`/done/<jour>/<enfant>/ponctuel_<id>`). Seuls les parents écrivent dans `/extra` ; tous les comptes connectés peuvent le lire. Les jours passés depuis plus de 62 jours (15 jours avant le 03/12/2026) sont effacés par la page des parents quand elle s'ouvre sur un téléphone de parent (jamais sur la tablette partagée ; « aujourd'hui » vu par les serveurs de Google, pas par la date du téléphone) : le bilan du mois d'avant les compte ainsi jusqu'à la fin du mois suivant.
- Le libellé fait 80 caractères au plus (la page refuse un libellé plus long au lieu de le couper) et ne peut pas contenir `<`, `>` ni `|` (remplacés par une espace) ; `&` est permis et affiché tel quel sur les pages des enfants.
- **Tâches gardées** : chaque tâche donnée est gardée, comme un article des courses, la dernière donnée en tête : elle revient dans « Déjà données » (avec le choix « avant l'écran » de la dernière fois), même une fois son jour effacé (62 jours). « 🗂️ Tâches gardées » permet de les renommer ou de les supprimer (deux appuis) ; ça ne touche pas aux tâches déjà données. À la première ouverture de cette version avec réseau (liste encore vide dans la base), les tâches données ces 15 derniers jours rejoignent la liste, chacune avec la dernière fois où elle a été donnée ; une seule fois pour toute la famille (une marque `repris` est posée dans la base) : une tâche supprimée de la liste ne revient pas, depuis aucun appareil. Données : `/config/ponctuel/<id>` = `"1|libellé"`, écrit par les parents, lisible par tous les comptes connectés.
- **Redonner une tâche** déjà donnée ce jour-là (ex. sécher la vaisselle une deuxième fois), ou déjà dans la journée habituelle de l'enfant : la page le dit (« Déjà donnée : Liam dim 15/11… ») et le bouton devient « Redonner quand même » ; un second appui (dans les 10 s) la donne une fois de plus. C'est une nouvelle tâche, avec sa propre coche : l'enfant la voit à part, « 2e fois aujourd'hui · demandée à 18:40 » (« demandée hier à 21:05 » si elle a été donnée la veille), même s'il a déjà fait la première (« En plus de celle de ma journée » si elle était dans sa journée). Elle bloque l'écran comme les autres si elle est « avant l'écran ». L'avertissement voit aussi les tâches ponctuelles données depuis les réglages qui attendent encore le réseau sur l'appareil.
- Le calendrier choisit « Aujourd'hui » par défaut ; le premier jour que tu touches remplace ce choix par défaut.
- Retirer une tâche que l'enfant a déjà cochée laisse sa coche dans la base (sans effet visible, comme les autres coches).
- Si la règle `/extra` n'est pas publiée, la page reste sur « Chargement… » puis affiche « Impossible de charger les tâches » et refuse d'ajouter (« règle /extra pas publiée ») ; si la règle manque après coup, une tâche ajoutée disparaît au bout de quelques secondes avec un message : publie les règles (étape 6).
- Une tâche ponctuelle n'apparaît que sur un appareil connecté (comme tout ce qui est partagé).

## Les réglages (parents)

Pour changer le programme des enfants sans mise à jour du site : `reglages.html` (bouton « ⚙️ Réglages » de la ligne « 🏡 La maison », sur la page tablette), compte `famille` seulement ; sur la tablette de la cuisine, derrière le code parent (voir « Code parent »).

- **📵 Journée sans écran** : un ou plusieurs jours (aujourd'hui, demain, samedi, dimanche, ou un autre jour), un ou plusieurs enfants, un motif facultatif. Ce jour-là, le feu de l'enfant reste rouge toute la journée (« 📵 Pas d'écran aujourd'hui · Décision des parents : motif »), même si toutes ses tâches sont faites, sur son téléphone comme sur la tablette. ✕ (deux appuis) rend les écrans. Les jours passés depuis plus de 15 jours sont effacés quand la page s'ouvre sur un téléphone de parent (jamais sur la tablette partagée). « Aujourd'hui » est alors celui des serveurs de Google (lu dans le jeton de connexion), pas la date du téléphone : un appareil dont la date est en avance n'efface rien d'actuel.
- **💰 Argent de poche** : un montant par enfant, par semaine ou par mois, et le prix d'une tâche oubliée (« € par tâche oubliée » ; vide : pas de retenue). Il sert au bilan (voir plus bas) : par mois, le bilan se règle une fois par mois ; par semaine, chaque semaine.
- **La page** : un menu en tête mène à chaque partie : 📋 Les tâches, ⭐ Tâches ponctuelles à venir, 🏋️ Le sport, 📵 Journée sans écran, 💰 Argent de poche, 📱 Cet appareil.
- **📋 Les tâches** : toutes les tâches de la maison sur une liste, par moment de la journée, une ligne par tâche avec ses jours et les enfants qui l'ont (pastilles J, L, N ; « Toute la maison » ou un enfant, pour filtrer). Les enfants qui ont exactement le même réglage sont sur la même ligne ; sinon (autre précision, autres jours), la tâche a une ligne par réglage.
  - ✎ change tout, pour les tâches communes aux trois (faire mon lit, douche, ménage…) comme pour celles d'un enfant : nom, précision, emoji, pour qui, quand (tous les jours, certains jours de la semaine, une fois le week-end, jours d'école seulement, veille d'un jour d'école seulement), moment de la journée, facultative. Décocher un enfant la lui retire ; « Retirer cette tâche » (deux appuis) l'enlève à tous.
  - Une tâche modifiée garde ses coches, même mise un jour où une autre a la même coche (le ménage du mercredi mis aussi le week-end, ou l'inverse : la tâche « 1 fois ce week-end » garde les siennes, jours passés compris ; de même pour les deux Febreze de Nina, celui du mercredi et celui du week-end). Changée de moment de la journée, elle reste à son ancien moment jusqu'à hier (le bilan la compte encore les jours d'avant) et passe au nouveau dès aujourd'hui, avec une nouvelle coche (celle du jour repart à zéro). Un enfant ajouté sur une tâche : elle compte dans son bilan à partir de ce jour ; s'il l'avait déjà sur une autre ligne (autre précision, par exemple), il garde son début et ses coches. Une tâche retirée compte encore dans le bilan des jours d'avant son retrait (hier) ; une tâche « 1 fois le week-end » retirée un dimanche finit le vendredi : elle ne compte plus pour ce week-end. Remise le jour même, elle reprend comme avant (ses tâches ponctuelles du même nom : voir plus bas) ; remise plus tard, elle compte de nouveau à partir de ce jour, et les jours d'avant son retrait restent comptés.
  - « En rentrant de l'école » : seulement les jours d'école, pour toute tâche de ce moment (même une tâche commune modifiée).
  - « 📅 Certains jours précis » (en modifiant une tâche) : elle devient une tâche ponctuelle. Elle quitte la journée habituelle dès aujourd'hui et n'apparaît plus que les jours choisis, dans « ⭐ En plus aujourd'hui » ; si aujourd'hui est choisi et qu'elle était déjà dans la journée de l'enfant, elle y reste aujourd'hui. Elle rejoint les tâches gardées de la page Tâche ponctuelle.
  - Pas de tâche en double : un enfant ne reçoit jamais la tâche ponctuelle un jour où il a déjà une tâche de ce nom, à n'importe quel moment de la journée (une autre de ses tâches, ou une tâche ponctuelle déjà donnée ce jour-là) ; il la reçoit les autres jours choisis, et la page dit qui l'avait déjà et quels jours (« Pas lun 30/11 pour Jérémy : déjà une tâche de ce nom ce jour-là »). Un enfant coché dans « Pour qui » qui n'est pas sur la ligne modifiée garde toutes ses tâches : rien ne lui est retiré, même s'il a la même tâche sur une autre ligne. Même règle pour une tâche ponctuelle modifiée (⭐ Tâches ponctuelles à venir) : celle déjà donnée reste (sauf renommée comme une autre de ses tâches de ce jour-là), un jour ou un enfant ajouté suit la règle ; le « ✓ » ne cite que les enfants et les jours où elle est encore donnée (« « Ranger ma chambre » retirée pour Liam : il a déjà une tâche de ce nom ces jours-là » quand elle ne l'est plus nulle part ; ce message nomme aussi un enfant ajouté qui ne l'avait pas : elle ne lui est simplement pas donnée).
  - « ➕ Nouvelle tâche » : tous les jours, ou certains jours de la semaine. Pour un jour précis seulement : ⭐ Tâche ponctuelle.
  - Une tâche récurrente qui commence pour un enfant (nouvelle tâche, enfant ajouté sur une tâche, tâche changée de moment de la journée, tâche ponctuelle devenue récurrente) part de demain s'il a déjà une tâche de ce nom aujourd'hui, à n'importe quel moment de la journée (lundi pour une tâche « 1 fois le week-end » enregistrée un samedi : ce week-end compte déjà). Ses tâches ponctuelles du même nom des jours suivants, les jours où la tâche récurrente tombe, sont retirées (sinon il l'aurait deux fois ces jours-là), sauf une tâche ponctuelle redonnée exprès (« Redonner quand même » de la page Tâche ponctuelle) un jour où il avait déjà cette tâche récurrente-là (une tâche du même nom à un autre moment de la journée ne la protège pas) ; la page dit lesquelles sont retirées. De même, une tâche modifiée sur place (jours, nom, jours d'école ou veille décochés, « 1 fois le week-end » passée à tous les jours) retire ses tâches ponctuelles du même nom les jours où il ne l'avait pas déjà sous ce nom ; un enfant remis le jour même sur une tâche (après un retrait, ou après son passage en tâche ponctuelle avec 📅 Certains jours précis) perd ses tâches ponctuelles du même nom des jours où elle tombe : celles du passage, mais aussi une tâche ponctuelle redonnée exprès avant le retrait ; la page les cite, redonne-la si besoin. Aujourd'hui n'est jamais touché : une tâche modifiée sur place ou remise le jour même qui se met à tomber aujourd'hui, alors que l'enfant a déjà une tâche ponctuelle de ce nom aujourd'hui, est là deux fois aujourd'hui (une seule à partir de demain) ; si une suffit, retire la tâche ponctuelle d'aujourd'hui dans ⭐ Tâches ponctuelles à venir (✎, décoche aujourd'hui).
  - Restent à part : le circuit de sport (on choisit seulement pour qui ; ses jours et ses temps sont dans 🏋️ Le sport) et le lave-vaisselle (tuile de la maison, pas dans la liste). Deux tâches du même nom au même moment de la journée sont refusées si leurs jours se croisent (le Febreze de Nina, le mercredi et une fois le week-end, est accepté). Une tâche du même nom qui finit aujourd'hui (passée en tâche ponctuelle aujourd'hui en restant dans la journée) n'empêche rien : la nouvelle est acceptée et commence demain.
  - Un formulaire resté ouvert pendant que l'autre parent change ou retire la même tâche n'enregistre rien : « Cette tâche vient d'être modifiée ou retirée sur un autre appareil… » (il suffit de la rouvrir et de refaire).
  - Chaque enfant a une liste de 8000 signes au plus dans la base : une tâche retirée depuis plus de 60 jours s'efface de la liste (une tâche commune retirée y reste, réduite à l'essentiel, sinon celle de départ reviendrait). Un enregistrement qui ferait grossir une liste au-delà de 7900 signes est refusé (« Trop de tâches enregistrées… ») ; un enregistrement qui ne la fait pas grossir passe toujours. Une tâche modifiée y prend 100 à 200 signes : de quoi modifier la plupart des tâches d'un enfant (toutes, une fois : environ 7300 signes), pas toutes plusieurs fois en deux mois.
- **⭐ Tâches ponctuelles à venir** (aujourd'hui et après) : ✎ pour en changer les jours, les enfants ou le nom, ou pour la rendre récurrente (« Tous les jours », des jours de la semaine ou « 1 fois le week-end », puis le moment de la journée). Devenue récurrente, ses dates après aujourd'hui sont retirées ; celle d'aujourd'hui reste, et la tâche récurrente prend la suite (dès demain pour l'enfant qui l'avait aujourd'hui, ou qui a déjà une tâche de ce nom aujourd'hui, à n'importe quel moment de la journée ; un samedi, une tâche « 1 fois le week-end » part alors du lundi, puisque ce week-end compte déjà) ; ses autres tâches ponctuelles du même nom, les jours où la tâche récurrente tombe, sont retirées aussi. ✕ (deux appuis) la retire, aujourd'hui et à venir.
- **Enregistrer des tâches** (📋 Les tâches, ⭐ Tâches ponctuelles à venir), pour un ou plusieurs enfants : tout part d'un coup dans la file d'envoi gardée sur l'appareil, les tâches ponctuelles de chaque enfant juste après ses réglages : quitter la page tout de suite (retour, appli fermée, code parent) ne perd rien, la page suivante finit l'envoi. Tant qu'elles attendent sur l'appareil, ces tâches ponctuelles s'y voient déjà partout (⭐ Tâches ponctuelles à venir, journée de l'enfant, avertissement « Déjà donnée » de la page Tâche ponctuelle). Restée ouverte, la page dit « Enregistrement… », puis « ✓ … » une fois tout parti ; si tout n'est pas parti au bout de 15 s (réseau lent ou coupé) : « ⏳ … enregistré sur cet appareil, part au retour du réseau », puis le résultat quand c'est parti. Si l'autre parent avait changé entre-temps les tâches d'un enfant, rien ne change pour cet enfant (ni sa tâche récurrente, ni ses tâches ponctuelles) et la page le dit (« ⚠️ Pas enregistré… » si c'est une autre page qui a fini l'envoi) ; les autres enfants sont enregistrés. Cas rare : la réponse de la base s'est perdue pendant l'envoi (réseau coupé à ce moment-là), puis l'autre parent a changé le même enfant avant le nouvel essai ; ses réglages sont peut-être enregistrés, ses tâches ponctuelles non : la page dit « Peut-être enregistré à moitié : vérifie « … » de … » (en haut : « ⚠️ Peut-être enregistré à moitié… »).
- **🏋️ Le sport**, un enfant à la fois : tours du circuit ; pour chaque exercice (abdos, biceps, squats, épaules), « En répétitions » ou « Au temps » (5 à 600 s), le matériel et une remarque ; pause entre deux exercices et entre deux tours (pour le chrono) ; planches (nombre, durée, pause) ; jumping jacks (séries, nombre, pause) ; jours où le sport est obligatoire (les autres jours, il est facultatif). Dès qu'un exercice est au temps, la page sport de l'enfant affiche « ▶ Lancer le circuit » : le chrono enchaîne les exercices, les pauses et les tours, et coche chaque tour ; un exercice resté en répétitions attend « ✓ C'est fait ». Sans exercice au temps, la page reste comme avant. « Terminé » ne coche que le circuit de sport du jour (pas une autre tâche avec un lien passée au moment Sport, comme le brossage des dents). Ouverte, la page sport se recharge d'elle-même quand le sport change (sauf pendant un chrono). « Revenir au réglage de départ » (deux appuis) efface le sport de l'enfant.
- **À savoir pour faire évoluer le site** : `children.js` (tâches propres à chaque enfant, sport) et `CATALOG` dans `chores-core.js` (tâches communes) donnent les valeurs de départ. Dès que les tâches d'un enfant ont été enregistrées une fois, sa liste dans la base fait foi pour ses tâches à lui : modifier ensuite `children.js` ne change plus rien pour elles. Une tâche commune modifiée pour un enfant ne suit plus le code ; les autres le suivent. Chaque tâche commune a un repère fixe (`r` dans `CATALOG`) : ne jamais le changer, les tâches modifiées le visent. Les tâches masquées avec la page d'avant le 29/11 (`/config/<enfant>/cachees`) restent masquées ; remettre l'enfant sur la tâche la lui redonne (une entrée de sa liste la remplace). La page n'écrit plus `cachees`, elle le lit seulement.
- Données : `/config/<enfant>/sport`, `/config/<enfant>/taches` (ses tâches à lui et les tâches communes modifiées pour lui, entrées avec `r` ; une tâche retirée garde son dernier jour `f` ; une tâche commune retirée puis remise, ou changée de moment, a plusieurs entrées avec le même `r`, à dates qui ne se chevauchent pas), `/config/<enfant>/cachees` (lu seulement ; texte JSON, format décrit en tête de `chores-core.js`) ; les tâches ponctuelles données depuis les réglages vont, comme celles de la page Tâche ponctuelle, dans `/extra` et `/config/ponctuel` ; `/config/ecran/<AAAAMMJJ><enfant>` = motif ; `/bilan/argent/<enfant>` = `"10|semaine|0.1"` ou `"40|mois|0.2"` (montant, période, prix d'une tâche oubliée ; sans prix, pas de retenue). Les réglages sont lisibles par tous les comptes connectés (les pages des enfants en ont besoin, motif d'une journée sans écran compris) : n'y écris rien que les enfants ne doivent pas voir.
- **Après une mise à jour du site** : recharger la tablette et toute page de l'app restée ouverte (téléphones compris) avant de toucher aux réglages. Une page restée sur l'ancienne version effacerait, en enregistrant, ce que la nouvelle sait écrire (tâches communes modifiées, dates ; depuis le 03/12, le prix d'une tâche oubliée et l'argent au mois, si on y retape un montant), son bilan proposerait de régler à la semaine un enfant payé au mois, et la tablette pourrait montrer une tâche en double jusqu'à minuit.
- **Il faut du réseau** pour modifier un réglage : la page attend l'état de la base avant d'enregistrer (« Mise à jour depuis la base… »), pour ne pas écraser ce que l'autre parent vient de changer. Deux parents en même temps : pour le sport, seuls les champs changés sur cet appareil sont enregistrés ; pour l'argent de poche, le montant, sa période et le prix d'une tâche oubliée vont ensemble : un enfant changé ici est enregistré tel qu'affiché, sauf si l'autre parent a changé le même enfant entre-temps (rien n'est enregistré, la page le dit). La page prévient quand l'autre a changé quelque chose pendant qu'on modifie.
- Un réglage (sport, tâches, argent de poche) ou une décision du bilan n'est écrit que si la base a encore la valeur que la page avait lue : enregistré pendant une coupure puis envoyé plus tard, il est abandonné si l'autre parent a changé la même chose entre-temps (« ⚠️ Pas enregistré, changé sur un autre appareil entre-temps : le sport de Liam… », qui reste affiché jusqu'à « OK », même si c'est une autre page qui a fait l'envoi ; la vue tablette affiche alors « ⚠️ Un changement n'a pas été enregistré »). Si la réponse de la base s'était perdue pendant le premier envoi, le changement est peut-être enregistré quand même : « ⚠️ Peut-être enregistré (réponse perdue, puis changé sur un autre appareil) : le sport de Liam… » (pour des tâches, « à moitié » : voir « Enregistrer des tâches ») ; vérifie la valeur. La vue tablette et le bilan disent « pas enregistré » même dans ce cas : pour un réglage, le détail est dans ⚙️ Réglages ; au bilan, refaire la décision ne casse rien (ce qui est déjà noté s'y voit). Deux changements rapides au même endroit depuis le même appareil ne se gênent pas.
- Règles à publier (étape 6) avant de mettre cette version en ligne : sinon la page affiche « Impossible de charger les réglages » et un réglage enregistré disparaît au bout de quelques secondes.
- Ne se règle pas ici (il faut une mise à jour du site) : les règles de la maison, les heures (19 h, coucher), les rayons des courses, le lave-vaisselle (tuile de la maison). Aucune règle de la base n'a changé pour la page des tâches (29/11).
- **Règles changées le 03/12/2026** (prix d'une tâche oubliée, bilan du mois) : les publier (étape 6) avant de mettre le site en ligne. Sinon, un prix enregistré et un mois noté réglé disparaissent quelques secondes plus tard, sans message. Les nouvelles règles acceptent tout ce qu'écrit l'ancienne version : les publier d'abord ne casse rien.

## Code parent (tablette de la cuisine)

La tablette est connectée en compte `famille` : sans précaution, un enfant pourrait y ouvrir les réglages (lever sa journée sans écran), le bilan (se pardonner, annuler sa retenue) ou les tâches ponctuelles (retirer la sienne). D'où un code parent, sur la tablette seulement.

- **Mise en place, une fois, sur la tablette** : ⚙️ Réglages > encadré « 📱 Cet appareil » > « C'est la tablette de la cuisine : demander un code » > un code à 4 chiffres, deux fois > Enregistrer. Pas sur vos téléphones (ils ne demandent rien).
- Ensuite, sur la tablette, les pages Réglages, Bilan et Tâche ponctuelle s'ouvrent derrière un pavé « 🔒 Code parent », à chaque ouverture. La page se reverrouille après 2 minutes sans toucher l'écran, quand l'écran s'éteint ou qu'on passe à une autre app (« 🔒 Verrouiller maintenant » le fait tout de suite). Changer l'heure de la tablette ne déverrouille rien. 5 codes faux : 30 secondes d'attente, même en quittant et rouvrant la page.
- Si le code parent ne s'est pas chargé (réseau coupé en plein chargement), ces pages restent fermées sur la tablette : « recharge-la ».
- Le code reste sur la tablette (son empreinte, pas le code lui-même) : rien dans la base, rien à publier. Changer le code ou l'enlever : même encadré ; le code actuel est demandé d'abord.
- **Code oublié** : sur la tablette, Chrome > Paramètres > Paramètres des sites > `davidvgn.github.io` > Effacer les données, puis reconnecter la tablette (étape 10) et remettre un code. Une simple déconnexion ne l'efface pas.
- C'est une barrière contre un enfant qui tapote, pas contre quelqu'un qui fouillerait le navigateur avec des outils de développeur. Les courses, les machines et la page de connexion restent ouvertes sur la tablette, comme avant (« à surveiller »).

## Le bilan de la semaine et du mois (parents)

Qui a fait quoi, et surtout ce qui n'a pas été fait, avec la retenue sur l'argent de poche : `bilan.html` (bouton « 📊 Bilan » de la ligne « 🏡 La maison », sur la page tablette, ou appui long sur l'icône de l'app), compte `famille` seulement. Les enfants ne le voient pas sur leur téléphone ; sur la tablette de la cuisine, le code parent le protège (voir plus haut).

- **La semaine** : du lundi au dimanche. Par défaut, la dernière semaine finie (le lundi, celle qui vient de se terminer) ; ◀ ▶ pour en changer. La semaine en cours ne montre que les jours finis.
- **Pour chaque enfant** : les tâches obligatoires faites sur le total, celles qui n'ont pas été faites (jour par jour), les facultatives faites, et une bande « jour par jour » (lun 22/24…, WE pour les tâches « 1 fois ce week-end »).
- **Comptent** : les tâches obligatoires des jours finis (y compris celles qui ne bloquent pas l'écran, comme celles du soir), les tâches ponctuelles « avant l'écran », et une seule fois chaque tâche « 1 fois ce week-end », quand le dimanche est fini. **Ne comptent pas** : les facultatives, les tâches de la maison (lave-vaisselle, sèche-linge, étendage : elles vont au premier qui les fait), le jour en cours.
- **Retenue, un prix par tâche oubliée** (décision du 03/12/2026, à la place du prorata) : chaque tâche obligatoire pas faite retire le prix choisi pour l'enfant dans ⚙️ Réglages › 💰 Argent de poche, jamais plus que l'argent de la période. Exemple : 0,20 € par tâche oubliée, 7 tâches pas faites dans le mois : 1,40 € de retenue, 20,10 € donnés sur 21,50 €. Prix vide : pas de retenue (le bilan le dit, avec un lien vers les réglages) ; 0 : pas de retenue non plus. Sans argent de poche renseigné, le bilan s'affiche sans retenue.
- **Argent de poche par semaine** : le bilan se règle chaque semaine (« ✓ Noter comme réglé » en bas de la semaine).
- **Argent de poche par mois** : le bilan se règle une fois par mois, sur le montant du mois (jamais une part de semaine) : onglets « 📅 Semaine » et « 🗓️ Mois » en haut de la page, dès qu'un enfant est payé au mois. Le mois (◀ ▶ ; par défaut, le dernier mois fini) donne, pour chaque enfant payé au mois, les tâches faites et pas faites du mois, la retenue (tâches pas faites des jours du mois × prix, jamais plus que le montant du mois), l'argent à donner, « Pas de retenue ce mois », puis une ligne par semaine (« Voir » ouvre la semaine) et, le mois fini, « ✓ Noter comme réglé ». Une tâche « 1 fois le week-end » compte dans le mois de son dimanche ; une semaine à cheval sur deux mois compte ses jours dans chacun. Dans la semaine, la carte d'un enfant payé au mois dit ce que la semaine retire de l'argent de chaque mois qu'elle touche (au plus l'argent du mois ; le compte exact est dans le mois), sauf pour un mois « Pas de retenue ce mois » ou déjà réglé : elle le dit à la place (et ne propose pas « Pas de retenue cette semaine » quand les mois de ses tâches pas faites sont tous sans retenue) ; elle mène au mois (« 🗓️ Novembre : à régler » ; rien pour un mois pas encore commencé) ; les décisions (pardonner, ne pas compter un jour, « Pas de retenue cette semaine ») se prennent toujours dans la semaine et valent pour le mois.
- **Déjà réglé à la semaine** : une semaine notée réglée à la semaine (avant le passage au mois, ou depuis une page d'avant le 03/12) n'est pas retirée du mois. Le mois affiche « ⚠️ Déjà donné à la semaine : … », la ligne de la semaine « réglée à la semaine », et la semaine « ⚠️ Réglée à la semaine » : à déduire de ce que tu donnes. Une semaine à cheval sur deux mois compte pour chacun au prorata de ses jours, une seule fois en tout : semaine du 26 octobre au 1er novembre réglée 4,92 €, 4,22 € pour octobre (6 jours sur 7) et 0,70 € pour novembre (1 jour sur 7) ; la semaine donne la part de chaque mois. Le réglé du mois garde l'argent du mois tel que le bilan le calcule, pas ce que tu as donné après cette déduction. À l'inverse, la semaine d'un enfant repassé à la semaine dit si un de ses mois a déjà été réglé au mois : ses jours y sont compris, rien à redonner pour eux, même si le bouton propose l'argent de la semaine.
- **Punition éventuelle** : « Pardonner » une tâche (elle compte comme faite) ; « Ne pas compter ce jour » (deux appuis : absent, malade ; le jour sort du calcul, tâches et total ; un appui sur le jour barré le recompte) ; « Pas de retenue cette semaine » (et « Pas de retenue ce mois » pour un enfant payé au mois).
- **« ✓ Noter comme réglé »** garde le montant donné et la date, pour la semaine ou pour le mois. Si le bilan change ensuite (un pardon, un jour retiré), la page le dit ; pas pour une semaine réglée avant le 03/12/2026 (ancien calcul, au prorata), qui reste telle quelle.
- Les boutons (pardonner, ne pas compter, pas de retenue, réglé) n'apparaissent qu'une fois les décisions reçues de la base, à l'ouverture comme au retour sur la page : une décision prise sur l'autre téléphone n'est jamais écrasée.
- **Limites** : le calcul se fait avec les réglages actuels. Une tâche ajoutée dans les réglages (ou un enfant ajouté sur une tâche) ne compte qu'à partir de ce jour-là, ou du lendemain s'il avait déjà une tâche de ce nom ce jour-là ; une tâche retirée compte encore pour les jours d'avant son retrait, une tâche changée de moment de la journée aussi, à son ancien moment (une tâche masquée avec la page d'avant le 29/11, elle, ne compte plus, même pour les semaines passées) ; une tâche « 1 fois le week-end » retirée un dimanche ne compte plus pour ce week-end. Une tâche retirée depuis plus de 60 jours sort des réglages : les semaines d'il y a plus de deux mois peuvent ne plus la compter comme avant. Les autres changements valent aussi pour les jours déjà passés de la semaine affichée : un nom, des jours changés, « jours d'école » ou « facultative » cochés ou décochés, les jours où le sport est obligatoire. Mieux vaut donc faire ces changements après le bilan de la semaine, ou pardonner ce qu'ils ajoutent. Les tâches ponctuelles ne sont gardées que deux mois (62 jours ; 15 jours avant le 03/12/2026) : au-delà, elles sortent du bilan ; le mois d'avant reste donc juste jusqu'à la fin du mois suivant. Le bilan de novembre 2026 ne compte pas celles que l'ancienne règle a déjà effacées (avant le 18/11 environ, si un parent a ouvert la page Tâche ponctuelle fin novembre). Une tâche commune renommée dans le code (mise à jour du site) perd ses coches d'avant pour la base : le bilan la verrait non faite les jours d'avant le changement (à pardonner).
- Les coches sont lues dans la base à l'ouverture de la page : il faut du réseau.
- Données : `/bilan/<AAAA-Wnn>/<enfant>` (texte JSON : pardons `p`, jours non comptés `j`, pas de retenue `x`, réglé `ok`) et, pour un enfant payé au mois, `/bilan/<AAAA-MM>/<enfant>` (pas de retenue `x`, réglé `ok`) ; un réglé garde la date `t`, l'argent donné `a`, la retenue `r`, les tâches pas faites `n` et obligatoires `q`, et `c` (`"prix"` : réglé au prix par tâche, depuis le 03/12/2026). Lisible et modifiable par le compte `famille` seulement.

## Sans réseau (au magasin)

Chaque appareil garde une copie du site (`sw.js`) : sans réseau, l'app s'ouvre quand même, avec les dernières données reçues.

- **Quand la copie est faite** : à la première ouverture avec réseau après la mise en ligne de cette version, toutes les pages d'un coup (pas seulement celle qu'on ouvre). Rien à faire de plus.
- **Avec réseau, rien ne change** : les pages viennent du site, donc toujours la dernière version.
- **La copie change d'un bloc** : tous les fichiers sont retéléchargés (requêtes légères : presque rien ne transite quand rien n'a changé) et ne remplacent la copie que si tous sont arrivés ; sinon l'ancienne copie reste entière, et on réessaie à la prochaine ouverture avec réseau. Cette revérification se fait au plus toutes les 10 minutes, à l'ouverture d'une page avec réseau : après une mise à jour du site, la copie la suit donc au plus tard à la première ouverture avec réseau qui vient 10 minutes après.
- **Une page et ses scripts viennent du même endroit** (tout du site, ou tout de la copie) : après une mise à jour du site, jamais une page neuve avec un script ancien. Si le réseau lâche en plein chargement, un bandeau rouge « La page n'a pas pu se charger entièrement · Recharger · Accueil » s'affiche, sur toutes les pages ; la page réessaie aussi toute seule au bout d'une minute, ou au retour à l'écran. Pendant les 3 minutes qui suivent un tel échec, les pages s'ouvrent depuis la copie (le réseau sert la page mais pas ses scripts : inutile de réessayer tout de suite).
- **Réseau qui ne répond pas** (une barre au fond du magasin) : au bout de 4 s, la copie sert ; pendant les 30 s qui suivent, elle sert tout de suite.
- **Les données** : la page montre ce que l'appareil a reçu en dernier (liste de courses, coches, tâches ponctuelles). Ce qu'on coche sans réseau reste sur l'appareil et part au retour du réseau, app ouverte (sinon à sa prochaine ouverture avec du réseau) ; le bandeau dit combien de changements attendent. Pour partir au magasin avec la dernière liste, ouvre-la une fois à la maison.
- **Android** (téléphones, tablette) : Chrome, app installée ou simple raccourci. **iPhone/iPad** : l'icône d'écran d'accueil marche aussi. Un très vieil appareil qui ne sait pas garder de copie garde le comportement d'avant : la page déjà ouverte marche sans réseau, mais ne se rouvre pas sans.
- Avant la toute première ouverture avec réseau de cette version, rien n'est gardé : sans réseau, le navigateur affiche sa propre page d'erreur. Une page qui n'a pas pu être gardée (première ouverture coupée en route) affiche « 📴 Pas de réseau : cette page n'est pas encore gardée sur cet appareil » ; elle le sera à la prochaine ouverture avec réseau.
- Rien à régler dans Firebase pour ça (aucune règle).
- **Fichier ajouté au site** : l'ajouter à la liste `FILES` de `sw.js`, sinon il n'est jamais gardé. **Fichier retiré du site** : le retirer aussi de `FILES`, sinon la copie ne se met plus jamais à jour (un fichier introuvable fait échouer toute la revérification).
- Dépannage (copie à effacer) : Chrome > Paramètres > Paramètres des sites > `davidvgn.github.io` > Effacer les données. Ça déconnecte aussi l'appareil : il faudra le reconnecter.

## Au quotidien

- Rien à faire. Un bandeau n'apparaît que s'il y a un souci : appareil pas connecté, pas de réseau (avec le nombre de coches en attente), accès refusé.
- Après une mise à jour du site : recharger la tablette et les pages de l'app restées ouvertes avant de toucher aux réglages (voir « Les réglages »).
- Une tâche « 1 fois ce week-end » cochée samedi n'apparaît plus dimanche. Cochée dimanche, elle reste visible (cochée) jusqu'au soir.
- Pour ajouter une tâche « 1 fois ce week-end » dans `children.js` : `scope:"weekend"` sur la tâche, dans `morningExtra`, `sportExtra` ou `eveningExtra` (pas `afterSchoolExtra`, réservé aux jours d'école). Elle n'apparaît alors que samedi et dimanche.
- Les étapes intérieures des pages Sport et « Comment faire » (tours cochés, étapes du guide) restent sur l'appareil ; seule la tâche finale est partagée.

## Téléphone perdu, ou couper un appareil

1. **Tout de suite** : Realtime Database > Données > `members` > supprime la ligne de son UID. L'appareil perd l'accès à la requête suivante.
2. **Ensuite** : Authentication > Users > ce compte > **Supprimer le compte** (pas seulement le désactiver : un compte réactivé pourrait redonner l'accès à l'appareil perdu).
3. Crée un nouveau compte (étape 4 : il aura un **nouvel UID**), ajoute ce nouvel UID dans `members` (étape 5), et connecte le nouvel appareil.

Avec un compte `famille` partagé, l'étape 1 coupe aussi la tablette (et ton téléphone) : reconnecte-les avec le nouveau compte. C'est la raison d'être de l'option « 5ᵉ compte `tablette` » de l'étape 4.

## Gratuit, et ça le reste

- Le projet reste sur le plan **Spark** (gratuit) tant qu'aucun compte de facturation n'y est rattaché. Sans moyen de paiement, Google ne peut rien facturer : si une limite est dépassée, le service s'arrête jusqu'au mois suivant, c'est tout.
- Limites Spark : 1 Go stocké, 10 Go téléchargés par mois, 100 connexions ouvertes en même temps. La maison en utilise une infime partie : quelques dizaines de Ko par jour, et quatre à cinq connexions ouvertes par appareil allumé (le jour, le week-end si besoin, la maison, les tâches ponctuelles et les réglages), plus une pour la liste de courses tant que sa page est ouverte.
- À ne pas activer : Cloud Storage, Cloud Functions, App Hosting, passage au plan Blaze. Rien de tout ça n'est utile ici.
- Seul risque théorique : quelqu'un qui bombarderait l'adresse de la base pourrait épuiser le quota du mois (même les requêtes refusées comptent). Conséquence : synchro coupée jusqu'au mois suivant, les coches restent sur les appareils. Jamais de facture.

## Tester en local

`firebase-config.js` accepte deux réglages réservés aux tests (`authBase`, `tokenBase`) pour pointer vers un faux serveur. Ne pas les remplir en production.
