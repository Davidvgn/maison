# maison

Les pages de la maison : la journée de chaque enfant (Jérémy, Liam, Nina), la tablette de la cuisine, les exercices de sport et les guides « comment faire ».

- Site : https://davidvgn.github.io/maison/
- Coches partagées entre les téléphones et la tablette grâce à Firebase : mise en place et sécurité dans [FIREBASE.md](FIREBASE.md).
- Réglages des enfants (tâches, jours, sport) : `children.js` donne les valeurs de départ ; les parents les changent sans mise à jour du site dans `reglages.html` (journée sans écran, argent de poche, sport, tâches propres à chaque enfant, tâches communes masquées), rangés dans la base sous `/config`. Liste des tâches et calendrier : `chores-core.js`.
- Code en JavaScript ancien (ES5) pour tourner sur n'importe quel navigateur, même vieux (tablette de la cuisine : Android).
- L'état de la maison (lave-vaisselle, sèche-linge, étendage) est dans `house.js`.
- Les tâches ponctuelles données par les parents (un jour précis, un ou plusieurs enfants) : `ponctuel.html` ; elles s'affichent via `chores-core.js` (`extraTasks`). Chaque tâche donnée est gardée pour la redonner vite (`/config/ponctuel`) ; une tâche redonnée le même jour se voit à part chez l'enfant (« 2e fois aujourd'hui »).
- La liste de courses : `shop.js` (données), `courses.html` (parents : vues « Préparer » et « En magasin »), `liste.html` (enfants).
- Le bilan de la semaine (parents) : `bilan.html` / `bilan.js` : ce qui n'a pas été fait, jour par jour, et la retenue sur l'argent de poche au prorata (pardons, jours non comptés, réglé), rangés dans la base sous `/bilan`.
- Code parent sur la tablette de la cuisine (partagée avec les enfants) : `parent.js`, chargé par les pages des parents (réglages, bilan, tâche ponctuelle) ; le code se choisit dans les réglages et reste sur l'appareil.
- Hors réseau : `sw.js` garde une copie du site sur chaque appareil (liste des fichiers gardés dans `FILES`) ; `manifest.webmanifest` et les `icone-*.png` en font une app à installer (Android : Chrome > Installer l'application). Détails dans [FIREBASE.md](FIREBASE.md), « Sans réseau ».
