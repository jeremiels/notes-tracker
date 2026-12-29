# Notes

PWA de prise de notes : de simples fichiers Markdown dans un dossier Google Drive, un éditeur par blocs, des tâches synchronisées avec Google Agenda, et des suivis sport.

Stack : TypeScript, [Lit](https://lit.dev), [TipTap](https://tiptap.dev) (sans framework), Vite + `vite-plugin-pwa`.

## Lancer

```bash
npm install
cp .env.example .env.local   # puis remplir VITE_GOOGLE_CLIENT_ID
npm run dev
```

Vérifications (les mêmes que la CI sur chaque PR) : `npm run lint` ([oxlint](https://oxc.rs/docs/guide/usage/linter)), `npm run format:check` ([oxfmt](https://oxc.rs/docs/guide/usage/formatter) ; `npm run format` corrige), `npm run typecheck`, `npm test`, `npm run build`.

Google est **optionnel**. Par défaut, les notes restent dans le navigateur, sans compte. Dans **Réglages**, tu peux choisir :

- **Ce navigateur** (par défaut) : IndexedDB, hors ligne, aucun compte.
- **Un dossier sur cet ordinateur** (Chrome/Edge sur PC) : de vrais fichiers `.md`, par exemple ton coffre Obsidian. Les sous-dossiers sont lus, les dossiers cachés (`.obsidian`, `.trash`) ignorés, et une note supprimée part dans `.trash/`.
- **Google Drive** : seulement si un Client ID est configuré.

La copie des tâches vers **Google Agenda** est une case à cocher séparée, désactivée par défaut. L'app ne demande à Google que les autorisations des options activées.

## Déployer sur Cloudflare

L'app est déployée comme **Worker Cloudflare** (`wrangler.jsonc`) : les fichiers de `dist/` sont servis comme fichiers statiques, et le petit script `worker/index.ts` répond à `/api/preview` (aperçu des liens de la Veille) et à `/api/push` (rappels app fermée). C'est gratuit et en HTTPS, ce qu'exige une PWA installable. Aucun compte Google n'est nécessaire : sans Client ID, l'app garde les notes dans le navigateur.

En ligne : https://notes-tracker.jeremie-ls.workers.dev

Mise en place (déjà faite, pour mémoire) : tableau de bord Cloudflare → **Workers & Pages → Create application → Import a repository**, dépôt `notes-tracker`, commande de build `npm run build`, commande de déploiement `npx wrangler deploy`. Le nom du Worker doit rester `notes-tracker`, celui de `wrangler.jsonc`. Ensuite, chaque merge sur `main` redéploie.

Le dépôt fournit le reste : `.node-version` (Node 22 pour le build) et `public/_headers` (cache long pour `/assets/*`, service worker et manifeste toujours revérifiés pour que les mises à jour arrivent, en-têtes de sécurité).

**Installer sur Android** : ouvre l'URL dans Chrome, menu ⋮ → **Installer l'application**. L'app apparaît alors dans la feuille de partage (fichiers `.fit`, liens).

**Rappels app fermée (optionnel, une fois)** : `npm run vapid` affiche une clé (JSON sur une ligne). Ajoute-la comme secret du Worker : `npx wrangler secret put VAPID_PRIVATE_KEY` (colle la ligne), ou tableau de bord → Worker `notes-tracker` → **Settings → Variables and secrets** → type **Secret**, nom `VAPID_PRIVATE_KEY`. Contrairement aux variables `VITE_…`, celle-ci est lue au runtime : pas besoin de rebuild. Le Durable Object `PushScheduler` est créé par le déploiement (`migrations` de `wrangler.jsonc`), rien à créer à la main. Changer de clé désabonne les appareils, qui se réabonnent à la prochaine ouverture de l'app. Pour tester en local : `npx wrangler dev --var "VAPID_PRIVATE_KEY:$(npm run -s vapid)"`.

**Google (optionnel)** : ajoute l'URL du site aux origines JavaScript autorisées du Client ID, puis dans Cloudflare, Worker `notes-tracker` → **Settings → Build → Variables and secrets**, ajoute `VITE_GOOGLE_CLIENT_ID` (et `VITE_NOTES_FOLDER` si besoin), et relance un build. Ces variables sont lues au build : les « Variables and secrets » du runtime ne servent pas ici.

À savoir : les données en mode « Ce navigateur » sont propres à chaque adresse. Une URL d'aperçu ne voit donc pas les notes de l'URL de production.

Tester en local avec le vrai runtime Cloudflare : `npm run cf:dev` (build puis `wrangler dev`, sur `http://localhost:8787`). `npm run deploy` déploie depuis ton poste, si tu es connecté avec `npx wrangler login`.

## Configurer Google (une fois)

1. Dans [Google Cloud Console](https://console.cloud.google.com/), crée un projet.
2. **APIs & Services → Library** : active **Google Drive API** et **Google Calendar API**.
3. **OAuth consent screen** : type _External_, statut _Testing_, ajoute ton adresse Gmail comme _test user_.
4. **Credentials → Create credentials → OAuth client ID** : type _Web application_, origines JavaScript autorisées :
   `http://localhost:5173`, `http://localhost:4173` et l'URL de déploiement.
5. Copie le Client ID dans `.env.local`.

L'app demande le scope `drive` complet pour voir aussi les `.md` créés hors de l'app (Obsidian, Drive pour ordinateur). En mode _Testing_, Google demande de se reconnecter environ tous les 7 jours.

## Adresses des pages

Chaque page a sa propre adresse : les boutons Précédent et Suivant du navigateur, le bouton retour d’Android et le rechargement restent sur la bonne page, et un lien copié rouvre la même chose.

| Page        | Adresse                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------- |
| Accueil     | `/`                                                                                                               |
| Inbox       | `/inbox`                                                                                                          |
| Tâches      | `/taches/aujourdhui`, `/taches/a-venir`, `/taches/sans-date`, `/taches/en-retard` (`/taches` : le dernier onglet) |
| Journal     | `/journal/20-12-2026` (note du jour), `/journal/mois/12-2026` (`/journal` : le dernier onglet)                    |
| Collections | `/habitudes`, `/programmes`, `/sport`, `/evenements`, `/veille`                                                   |
| Réglages    | `/reglages`                                                                                                       |
| Une note    | `/notes/Dossier/Sous-dossier/Titre`                                                                               |

L’espace Pro ajoute `?espace=pro` (sauf aux notes, qui ont leur espace). Le routeur (`src/router.ts`) utilise la Navigation API ; sur un navigateur qui ne l’a pas encore, il passe par l’History API. Le Worker et le service worker répondent `index.html` à toutes ces adresses.

## Liens entre notes

Les liens sont ceux d'Obsidian : `[[Titre de la note]]`, `[[Titre|texte affiché]]`, `[[Titre#Section]]`, `[[Dossier/Titre]]`.

- Tape `[[` dans l'éditeur pour chercher une note ; `]]` transforme aussi le texte en lien. Retour arrière juste après un lien le repasse en texte.
- Un clic ouvre la note. Un lien vers une note qui n'existe pas est en pointillé, et un clic la crée.
- Sous chaque note, **Mentionné dans** liste les notes qui pointent vers elle, avec la ligne du lien.
- Renommer une note met à jour les liens des autres notes, comme Obsidian.

## Tableaux et images

- **Tableaux** : `/` › Tableau insère un tableau de 3 × 3 avec une ligne d'en-tête. Tab passe à la cellule suivante (et ajoute une ligne depuis la dernière). Dans un tableau, `/` propose aussi Ligne en dessous, Colonne à droite, Supprimer la ligne, la colonne ou le tableau. Le fichier garde un tableau Markdown ordinaire (`| a | b |`), celui d'Obsidian et de GitHub.
- **Images** : colle une image (capture d'écran, photo copiée), glisse-la dans la note, ou `/` › Image pour choisir un fichier (sur un téléphone, la galerie ou l'appareil photo). L'image est rangée dans le dossier `attachments/` du dossier de notes, avec un nom horodaté (`attachments/20261220-143005042-photo.png`), et la note contient `![](attachments/…)` : Obsidian l'affiche aussi. 20 Mo au plus par image. Une image du web (`![](https://…)`) s'affiche telle quelle.
- Le dossier `attachments` n'apparaît pas parmi les dossiers de notes. Les images font partie de la sauvegarde `.zip` et de sa restauration. Avec Google Drive, une image vue ou ajoutée est gardée sur l'appareil : elle reste visible hors ligne, et une image ajoutée sans réseau part avec la file d'attente.

## Markdown sans équivalent dans l'éditeur

Le HTML (`<details>`, `<kbd>`, commentaires), les notes de bas de page (`[^1]`), les formules (`$…$`, `$$…$$`), les intégrations Obsidian (`![[photo.png]]`) et ses commentaires (`%%…%%`) s'affichent tels qu'ils sont écrits, et restent intacts dans le fichier quand tu modifies la note.

## Tags et recherche

Les tags sont ceux d'Obsidian : `#projet`, `#sport/vélo` (tag imbriqué), ou la liste `tags: [lecture, roman]` du front matter. Un tag commence au début d'une ligne ou après une espace et contient au moins une lettre (`#2026` n'en est pas un) ; la casse ne compte pas.

- Tape `#` dans l'éditeur pour retrouver un tag existant. Un clic sur un tag filtre les notes.
- La barre latérale liste les tags avec leur nombre de notes ; un clic filtre la liste des notes (`#sport` montre aussi `#sport/vélo`).
- **Ctrl K** cherche aussi dans le texte des notes, sans tenir compte des accents ni de la casse, avec un extrait. Un mot `#tag` dans la recherche ne garde que les notes qui ont ce tag (`#sport sortie`).
- Tout se fait dans l'app, sans serveur : la recherche marche hors ligne.

## Espaces perso et pro

L'app a deux espaces, qu'on bascule en haut de la barre latérale (ou avec Ctrl+K, « Passer à l'espace Pro ») :

- Une note est **pro** si son front matter contient `espace: pro` (`travail` marche aussi), sinon elle est **perso**. Ses tâches la suivent ; les suivis sport restent en perso.
- L'espace actif filtre la liste des notes, les tags, les vues de tâches et leurs compteurs, et l'accueil. La recherche Ctrl+K et les liens `[[…]]` portent sur toutes les notes ; ouvrir une note de l'autre espace bascule dessus.
- Chaque espace a sa couleur (perso en terre cuite, pro en outremer) et son accueil : vélo, pas et régularité en perso ; notes, reprises, tâches et veille dans les deux.
- Sport et Événements sont en perso. La veille a une liste par espace : « Veille » en perso, « Veille pro » (avec `espace: pro`) créée au premier lien collé en pro.
- En haut de l'accueil, le calendrier de la semaine montre les deux espaces (tâches datées, sorties sport, événements) : l'espace actif en plein, l'autre en pointillés. Les flèches changent de semaine.
- Une nouvelle note se crée dans l'espace actif ; la pastille Perso / Pro en haut d'une note la déplace dans l'autre.
- L'espace actif est retenu par appareil.

## Tâches

Une tâche est une case à cocher Markdown dans n'importe quelle note, avec des repères en texte simple, sans émoji :

```md
- [ ] Appeler Anna @20-12-2026 16:00 #travail
- [ ] Pompes ×100 @19-12-2026 #santé
- [ ] Idée sans date
```

- Date : `@JJ-MM-AAAA` (`/` accepté aussi), heure `HH:MM` optionnelle. Une date `@AAAA-MM-JJ` est aussi lue, et réécrite en `@JJ-MM-AAAA` à l'ouverture de la note. Tags : `#tag`.
- Partout dans les fichiers (tâches, Inbox, Veille, suivis sport), les dates s'écrivent `JJ-MM-AAAA`. Seules les propriétés en haut des notes (front matter) gardent `AAAA-MM-JJ`, le format qu'Obsidian exige pour ses propriétés de type date ; l'app les affiche en toutes lettres.
- Les repères à émoji du plugin Obsidian Tasks (`📅` `🔁` `⏰` `✅`) sont encore lus, et réécrits en texte (`@date`, `@règle`, `@rappel`, `@fait`) à l'ouverture de la note. Le plugin Obsidian Tasks ne reconnaît pas ces repères en texte, mais Obsidian les affiche normalement.
- Vues **Aujourd'hui** (en retard + du jour), **À venir**, **Sans date**. Cocher dans une vue modifie le fichier `.md`.

### Tâches récurrentes et rappels

```md
- [ ] Sortir les poubelles @21-12-2026 @tous les lundis @rappel 20:00
- [ ] Yoga @19-12-2026 08:00 @every day
```

- `@` suivi d'une règle en français ou dans l'anglais du plugin Obsidian Tasks : `tous les jours`, `tous les 3 jours`, `chaque semaine`, `tous les lundis`, `lundi et jeudi`, `en semaine`, `tous les 2 mois`, `chaque année` (ou `every day`, `every week on Monday`…). Le menu `/` propose « Tâche récurrente ».
- Cocher une tâche récurrente (dans une vue ou dans la note) ajoute `@fait date` et crée au-dessus la prochaine occurrence. La prochaine date suit la règle à partir de la date de la tâche, sans jamais tomber dans le passé.
- **Rappels** (Réglages, désactivés par défaut) : une notification à l'heure de la tâche, ou quelques minutes avant, ou à l'heure d'un `@rappel HH:MM` (`@rappel JJ-MM-AAAA HH:MM` pour un autre jour). Un clic sur la notification ouvre la note.
- **Même app fermée** (si la clé VAPID est configurée sur le Worker, voir « Déployer ») : l'app s'abonne aux notifications push du navigateur et envoie au Worker **seulement les heures** des rappels des 30 prochains jours, jamais leur texte. À chaque heure, le Worker (un Durable Object et son alarme, `worker/push.ts`) envoie une notification push vide ; le service worker de l'app se réveille, lit sur l'appareil quels rappels sont dus et les affiche. Les minuteries de la page restent actives : le premier des deux affiche le rappel, une seule fois. Sur iPhone, il faut avoir ajouté l'app à l'écran d'accueil. Sans clé, ou en `npm run dev`, les rappels ne sonnent que l'app ouverte, comme avant. Les rappels sont recalculés à chaque ouverture : une tâche ajoutée sur un autre appareil sonne ici après une ouverture de l'app ici.

## Google Agenda

Si l'option est activée dans Réglages, les tâches datées sont copiées dans un agenda dédié **Tâches (Notes)**, créé par l'app (scope `calendar.app.created` : l'app ne voit pas tes autres agendas). Tâche avec heure : évènement de 30 min ; sans heure : journée entière ; tâche cochée : préfixe ✓. Modifier le texte d'une tâche remplace l'évènement.

**Dans l'autre sens** : déplacer un évènement de cet agenda dans Google Agenda (un autre jour, une autre heure, ou en journée entière) déplace la tâche dans sa note à la synchro suivante (`@22-12-2026 09:30`). L'évènement garde la durée que tu lui as donnée. Seuls la date et l'heure reviennent : un titre changé dans l'agenda est remis comme dans la note, et un évènement supprimé est recréé, la note restant la référence. Si la tâche a changé dans la note et l'évènement dans l'agenda entre deux synchros, l'agenda l'emporte. Pour cela, chaque évènement garde (en propriété privée) le début que l'app lui a donné : un début différent veut dire qu'il a été déplacé dans l'agenda.

La synchro se fait au démarrage, quelques secondes après une modification, ou via le bouton en bas de la barre latérale. L'id de l'agenda est gardé dans `.notes-tracker.json` dans le dossier de notes, pour que PC et mobile utilisent le même.

## Habitudes

La page **Habitudes** (dans les deux espaces) est un tracker façon bullet journal : une ligne par habitude, une case par jour du mois. Un clic coche ou décoche le jour ; les jours à venir sont grisés, les flèches changent de mois.

- **Nouvelle habitude** : un nom et, si tu veux, un objectif par semaine ou par mois (par exemple prise de parole, 5 par semaine).
- À droite, le compte de la semaine (du lundi) ou du mois face à l'objectif, sans jugement sur le rythme : il passe en couleur quand l'objectif est atteint, c'est tout.
- Sur l'accueil, la carte **Habitudes** montre la semaine en cours de chaque habitude de l'espace : on coche aujourd'hui (ou un jour passé de la semaine) d'un clic, avec le compte face à l'objectif et ce qui reste à cocher aujourd'hui.
- Une habitude se crée dans l'espace actif. Comme les suivis sport, elle ne figure pas parmi les notes ; un clic sur son nom ouvre son document brut.

Chaque habitude est une note Markdown lisible dans Obsidian, une ligne par jour fait (un commentaire après la date est permis) :

```md
habitude:: 5 par semaine

- 20-12-2026
- 18-12-2026 devant l'équipe
```

L'objectif s'écrit `5 par semaine`, `12 par mois`, `tous les jours`, ou rien.

## Programmes

La page **Programmes** (dans les deux espaces) suit un plan sur plusieurs semaines, découpé en phases : préparer un talk, un semi-marathon, une certification.

- **Nouveau programme** : un nom, le premier jour, un objectif, et si tu veux un plan déjà écrit (collé, ou importé depuis un fichier `.md`). Sans plan, le programme démarre avec quatre semaines vides. La note est rangée dans le dossier `Programmes`.
- Chaque programme montre ses semaines en bande, regroupées par phase et remplies au fil des cases cochées. Un clic sur une semaine affiche ses étapes ; par défaut, c'est la semaine en cours.
- Sur l'accueil, la carte **Cette semaine** montre les étapes de la semaine en cours de chaque programme (la semaine 1 avant le départ), à cocher d'un clic. Seulement des comptes, aucun jugement sur le rythme.
- Le programme reste une note ordinaire, visible parmi les notes : tout le reste du texte (routine, ressources, checklists) y a sa place.

```md
---
modele: programme
debut: 2026-12-22
fin: 2027-03-12
objectif: Donner un talk de 35 minutes au DevFest Nantes
---

## Phase 1 · Fondations

Installer la routine, mesurer ton point de départ.

### Semaine 1 (allégée)

- [ ] Regarder « How to Speak »
- [x] Vidéo point zéro
```

Les semaines sont les titres (ou lignes en gras) qui commencent par `Semaine 3` ou `S3`, leurs dates viennent de `debut` : la semaine 1 commence ce jour-là, la semaine 2 sept jours plus tard. Les phases sont les titres qui commencent par `Phase`. Les cases d'un programme sont des étapes, pas des tâches : elles restent hors des vues Tâches, sauf si elles portent une date (`@15-01-2027`).

## Suivi sport

Un suivi est une note normale qui contient une ligne `suivi::` (l'unité), un objectif par jour optionnel et des entrées datées :

```md
suivi:: reps
objectif:: 100

- 18-12-2026 60
- 18-12-2026 40 le soir
- 17-12-2026 80
```

La vue **Sport** montre pour chaque suivi le total du jour face à l'objectif, un graphique sur 30 jours, les totaux 7 et 30 jours, et un formulaire d'ajout rapide (valeur, commentaire, date). Les entrées d'un même jour s'additionnent ; la virgule décimale est acceptée (`5,2`). Le bouton « Nouveau suivi » crée la note.

### Accueil : vélo, pas et objectif

Le grand bloc de l'accueil montre les km de la semaine (les suivis en `km` dont le nom évoque le vélo : Vélo, VTT, Gravel, Cyclisme… ; à défaut, tous les suivis en km), une fine barre vers l'objectif du **mois** ou de l'**année** (bascule Mois/Année, un clic sur les chiffres change l'objectif), puis les pas du jour avec les 7 derniers jours. Les objectifs sont gardés dans `.notes-tracker.json` du dossier de notes (ou dans le navigateur).

### Activités Suunto (fichiers FIT)

Dans l'app Suunto, exporte une activité au format **.fit**, puis dans la vue Sport clique **Importer .fit** (plusieurs fichiers possibles). Le fichier est lu dans le navigateur, rien n'est envoyé ailleurs. Pour chaque activité, l'app propose un suivi et une valeur selon son unité : `km` (distance), `min` ou `h` (durée), `kcal`, `m` / `D+` (dénivelé), `séances` (1). Tu peux changer le suivi ou la valeur avant d'ajouter. Le commentaire résume l'activité (`Suunto · Course · 5,23 km · 28 min · D+ 42 m · FC 152`).

Sur Android, une fois la PWA **installée** (servie en HTTPS), elle apparaît dans le menu Partager : depuis l'app Suunto, partage le fichier .fit vers « Notes », l'activité s'affiche dans la vue Sport, prête à importer.

### Pas (Health Connect)

Les fichiers .fit d'activité ne contiennent pas le total de pas de la journée. Deux façons de les suivre :

- **Saisie rapide** : un suivi `suivi:: pas` (Nouveau suivi › « Suivi des pas », objectif 10 000/j), avec le formulaire d'ajout de la vue Sport.
- **Import Health Connect** (Android) : si l'app Suunto écrit tes pas dans Health Connect, exporte-les depuis Paramètres › Health Connect › Gérer les données › Sauvegarde et restauration › Exporter (ou programme un export quotidien), puis dans la vue Sport clique **Pas Health Connect** et choisis le fichier `Health Connect.zip`. Le fichier est lu dans le navigateur (SQLite en WebAssembly, chargé seulement à ce moment-là), rien n'est envoyé. Comme plusieurs apps peuvent compter la même marche, tu choisis la source (Suunto par défaut). Une ligne par jour est écrite, avec le commentaire `Health Connect · Suunto` ; réimporter remplace ces lignes sans doublon et garde tes saisies manuelles.

## Inbox (capture rapide)

Pour noter une idée en deux secondes, sans choisir de note ni de dossier :

- **Ordinateur** : `Alt N` (`⌥ N` sur Mac) partout dans l'app ouvre la capture rapide. `Entrée` enregistre, `Maj Entrée` passe à la ligne, `Échap` ferme. Aussi via l'éclair en haut de la barre latérale et Ctrl K › « Capture rapide ». Sous Windows, clic droit sur l'icône de l'app installée dans la barre des tâches › « Capture rapide vers l'Inbox ».
- **Android** (PWA installée) : appui long sur l'icône de l'app › « Capturer » (glisse-le sur l'écran d'accueil pour en faire une icône à part), bouton éclair en bas à droite dans l'app, ou partage d'un texte vers « Notes » depuis n'importe quelle app (un texte avec un lien va toujours dans la Veille).
- Une URL `/?capture` ouvre la capture rapide, `/?capture&text=…` la préremplit (pratique pour une automatisation).

La vue **Inbox** liste les idées, la plus récente en haut. Chacune peut devenir une **note** (première ligne = titre, ouverte tout de suite) ou une **tâche**, ou être supprimée (avec Annuler). Pour une tâche, l'app demande « Pour quand ? » (Aujourd'hui, Demain, Lundi, une date, ou Sans date) puis la range à la fin de la note **Tâches** (`Tâches pro` dans l'espace pro), créée à la première tâche : une note ordinaire, que tu peux déplacer ou réorganiser, avec la date au format `@JJ-MM-AAAA`. L'idée quitte alors l'Inbox. Ce qui est tapé dans la capture rapide est gardé tant que ce n'est pas enregistré.

Les idées sont dans une note Markdown `Inbox` (`Inbox pro` dans l'espace pro), lisible dans Obsidian :

```markdown
inbox::

- 19-12-2026 19:02 Appeler le garage pour les pneus
- 19-12-2026 08:15 Idée d'article : les carnets de terrain
  photos, croquis, une page par sortie
```

## Veille

La vue **Veille** garde les liens à lire ou regarder plus tard : colle un lien d'article, de vidéo ou de podcast dans le champ (ou n'importe où sur la page avec Ctrl V, ou dans la carte Veille de l'accueil), il est enregistré tout de suite. Sur Android, avec la PWA installée, partage un lien vers « Notes » depuis n'importe quelle app.

- Chaque lien a un aperçu (titre, image, description) tiré de ses balises Open Graph quand la page en a. Sans aperçu, le lien reste enregistré avec son adresse ; le bouton ↻ réessaie.
- **À lire / Lus / Tout** ; le signet marque un lien comme lu. L'accueil montre les 4 derniers liens à lire.
- Les liens sont dans une note Markdown `Veille` (ligne `veille::`), lisible dans Obsidian, éditable via « Modifier le document brut » :

```md
veille::

- 19-12-2026 [Titre de l'article](https://exemple.com/article)
  ![](https://exemple.com/og.jpg)
  > Courte description.
- 18-12-2026 https://exemple.com/autre @lu 19-12-2026
```

**Aperçus et CORS.** Un navigateur ne peut pas lire le HTML d'un autre site, donc l'aperçu passe par un serveur. Réglages › _Veille : aperçus des liens_ :

- **Par le serveur de l'app** (par défaut) : `/api/preview?url=…`, servi par Vite en `npm run dev` / `npm run preview`, et par le Worker Cloudflare `worker/index.ts` une fois déployé. Aucun service tiers ; seul le titre, l'image et la description sont renvoyés. Le serveur ne va chercher que des adresses web publiques (ni localhost ni réseau local) et, une fois déployé, accepte 30 aperçus par minute et par visiteur. Sur un hébergement statique sans ce serveur, les liens sont gardés sans aperçu.
- **Par Microlink** : service externe (microlink.io) qui répond aux navigateurs, gratuit pour ~50 liens par jour. Il reçoit l'adresse des liens.
- **Désactivés** : aucune requête.

Les miniatures YouTube ne demandent aucune requête (leur adresse est connue), quel que soit le réglage. Les images sont affichées depuis leur site d'origine, donc pas hors ligne.

## Événements (concerts, festivals…)

La page **Événements** rassemble les concerts, festivals, spectacles, expos et séances de cinéma auxquels tu veux aller. **Ajouter** ouvre un petit formulaire : nom, type, date (et « jusqu’au » pour un festival), lieu, statut, lien vers la billetterie.

Chaque événement est une note normale, créée avec le modèle **Événement** (aussi proposé dans Ctrl K et sur une note vide). Ses infos sont dans le front matter, lisible par Obsidian, et le corps de la note sert aux infos pratiques et aux souvenirs :

```md
---
modele: evenement
type: Festival
date: 2027-08-27
fin: 2027-08-30
lieu: Domaine de Saint-Cloud
statut: Billet pris
lien: https://…
---
```

- Statuts : **Envie**, **Billet pris**, **J'y étais**, **Raté**. Un clic sur le statut le change.
- La page montre les événements **à venir** (par mois, avec « dans 9 jours ») puis les **passés**. Un festival en cours reste dans « à venir ».
- Un événement passé encore en Envie ou Billet pris demande « Tu y étais ? » : Oui le passe en J'y étais, Non en Raté.
- Filtre par type, et un résumé : à venir, billets pris, vus cette année.

## Stockage

Les notes sont des fichiers `.md` dans le dossier Drive `Notes` (modifiable via `VITE_NOTES_FOLDER`), créé au besoin. Avec Google Drive pour ordinateur sur Windows, ce dossier est un dossier local normal : Obsidian peut l'ouvrir comme coffre. Supprimer une note la met dans la corbeille Drive.

**Plusieurs appareils** : quand l'app revient au premier plan (au plus toutes les 30 secondes), elle relit la liste des notes sur Drive et réindexe celles qui ont changé : une tâche ajoutée sur le téléphone apparaît sur le PC dès qu'on y revient. Avant chaque synchro de l'agenda, la liste est relue aussi, pour ne jamais supprimer l'événement d'une tâche créée ailleurs. Une note ouverte prend alors le texte venu de l'autre appareil, sauf si tu es en train d'y écrire.

**Sans réseau** (`src/storage/offline-store.ts`) : chaque note lue est gardée sur l'appareil (IndexedDB), l'app s'ouvre et se lit donc hors ligne après une première ouverture en ligne. Au lancement, une note dont la date de modification sur Drive n'a pas changé est lue dans cette copie, sans téléchargement. Une modification qui n'atteint pas Drive (pas de réseau, Drive indisponible, connexion Google expirée) est gardée sur l'appareil dans une file d'attente, puis envoyée dans l'ordre dès que le réseau revient (ou toutes les minutes, ou d'un clic sur « Hors ligne · N en attente » en bas de la barre latérale). Fermer l'app entre-temps ne perd rien. Si la note a été modifiée sur un autre appareil entre-temps, elle n'est pas écrasée, en ligne non plus : ta version devient une copie « Titre (conflit JJ-MM-AAAA HHhMM) » à côté, et l'éditeur continue dans cette copie. Renommer ou supprimer un dossier attend le réseau. Les stockages navigateur et dossier local, eux, marchent hors ligne sans file.
