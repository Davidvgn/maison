# maison

Les pages de la maison : la journée de chaque enfant (Jérémy, Liam, Nina), la tablette de la cuisine, les exercices de sport et les guides « comment faire ».

- Site : https://davidvgn.github.io/maison/
- Coches partagées entre les téléphones et la tablette grâce à Firebase : mise en place et sécurité dans [FIREBASE.md](FIREBASE.md).
- Réglages des enfants (tâches, jours, sport) : `children.js` et le catalogue des tâches communes (`CATALOG`, `chores-core.js`) donnent les valeurs de départ ; les parents les changent sans mise à jour du site dans `reglages.html` : toutes les tâches de la maison sur une liste (communes aux trois comprises : nom, jours, enfants, moment, facultative, retirer ; une tâche ponctuelle qui devient récurrente et inversement), le sport (exercices du circuit en répétitions ou au temps, avec le chrono de `sport.js`), la journée sans écran, l'argent de poche ; rangés dans la base sous `/config` (l'argent de poche sous `/bilan/argent`). Liste des tâches du jour et calendrier : `chores-core.js`.
- Code en JavaScript ancien (ES5) pour tourner sur n'importe quel navigateur, même vieux (tablette de la cuisine : Android).
- L'état de la maison (lave-vaisselle, sèche-linge, étendage) est dans `house.js`.
- Les tâches ponctuelles données par les parents (un jour précis, un ou plusieurs enfants) : `ponctuel.html` ; elles s'affichent via `chores-core.js` (`extraTasks`). Chaque tâche donnée est gardée pour la redonner vite (`/config/ponctuel`) ; une tâche redonnée le même jour se voit à part chez l'enfant (« 2e fois aujourd'hui »).
- La liste de courses : `shop.js` (données), `courses.html` (parents : vues « Préparer » et « En magasin »), `liste.html` (enfants).
- Le bilan (parents) : `bilan.html` / `bilan.js` : ce qui n'a pas été fait, jour par jour, et la retenue sur l'argent de poche, un prix par tâche oubliée choisi dans les réglages (pardons, jours non comptés, réglé) ; réglé chaque semaine, ou une fois par mois pour un argent de poche au mois ; rangés dans la base sous `/bilan`.
- Code parent sur la tablette de la cuisine (partagée avec les enfants) : `parent.js`, chargé par les pages des parents (réglages, bilan, tâche ponctuelle) ; le code se choisit dans les réglages et reste sur l'appareil.
- Hors réseau : `sw.js` garde une copie du site sur chaque appareil (liste des fichiers gardés dans `FILES`) ; `manifest.webmanifest` et les `icone-*.png` en font une app à installer (Android : Chrome > Installer l'application). Détails dans [FIREBASE.md](FIREBASE.md), « Sans réseau ».
