# Notes

PWA de prise de notes : de simples fichiers Markdown dans un dossier Google Drive, un éditeur par blocs, et bientôt les tâches dans Google Agenda et le suivi sport.

Stack : TypeScript, [Lit](https://lit.dev), [TipTap](https://tiptap.dev) (sans framework), Vite + `vite-plugin-pwa`.

## Lancer

```bash
npm install
cp .env.example .env.local   # puis remplir VITE_GOOGLE_CLIENT_ID
npm run dev
```

Sans Client ID, l'app fonctionne avec un stockage local au navigateur (IndexedDB).

## Configurer Google (une fois)

1. Dans [Google Cloud Console](https://console.cloud.google.com/), crée un projet.
2. **APIs & Services → Library** : active **Google Drive API** (et **Google Calendar API** pour l'étape 2).
3. **OAuth consent screen** : type *External*, statut *Testing*, ajoute ton adresse Gmail comme *test user*.
4. **Credentials → Create credentials → OAuth client ID** : type *Web application*, origines JavaScript autorisées :
   `http://localhost:5173`, `http://localhost:4173` et l'URL de déploiement.
5. Copie le Client ID dans `.env.local`.

L'app demande le scope `drive` complet pour voir aussi les `.md` créés hors de l'app (Obsidian, Drive pour ordinateur). En mode *Testing*, Google demande de se reconnecter environ tous les 7 jours.

## Stockage

Les notes sont des fichiers `.md` dans le dossier Drive `Notes` (modifiable via `VITE_NOTES_FOLDER`), créé au besoin. Avec Google Drive pour ordinateur sur Windows, ce dossier est un dossier local normal : Obsidian peut l'ouvrir comme coffre. Supprimer une note la met dans la corbeille Drive.
