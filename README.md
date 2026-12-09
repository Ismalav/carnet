# 📓 Carnet

Un espace de notes façon Notion, **gratuit, local et sans cloud** : application PC (Windows) + application Android, synchronisées entre elles.

## Fonctionnalités

**Pages**
- Pages et sous-pages à l'infini, arborescence dans la barre latérale (glisser-déposer pour réorganiser)
- Icône emoji, couverture (dégradés, couleurs ou image), polices (défaut / serif / mono), petit texte, pleine largeur, verrouillage
- Favoris, corbeille (restaurer / supprimer définitivement), duplication, « Déplacer vers… »
- Modèles : notes de réunion, journal, projet, liste de courses, suivi de tâches, lectures

**Éditeur de blocs** (menu `/`)
- Titres 1 à 6, titres repliables, listes à puces / numérotées / de tâches, listes repliables, citations, blocs de code avec coloration, séparateurs, tableaux, images, vidéos, audio, fichiers, emojis
- Mise en forme : gras, italique, souligné, barré, code, couleurs de texte et de fond, liens
- Glisser-déposer des blocs, annuler / rétablir
- Sous-pages et bases de données directement depuis `/`, mentions de pages avec `@`
- Import / export Markdown

**Bases de données**
- Propriétés : texte, nombre (formats €, $, %), sélection, sélection multiple, statut, date (avec date de fin), case à cocher, URL, e-mail, téléphone, date de création, dernière modification
- Vues : **Tableau**, **Kanban**, **Liste**, **Galerie**, **Calendrier** (plusieurs vues par base)
- Filtres, tris, propriétés masquées, colonnes redimensionnables, recherche dans la base
- Chaque ligne est une page complète (aperçu latéral ou pleine page)
- Export CSV

**Agenda, rappels et rappel rapide**
- Calendrier avec événements, répétitions (chaque jour, semaine, mois…) et rappels avant l'heure
- Notifications **maison** (pas celles de Windows) : petite carte en bas à droite avec son, boutons *Ouvrir*, *Dans 10 min*, *OK*
- Sur Android : vraies notifications du téléphone, même app fermée
- **Rappel rapide** (`Ctrl Alt R` partout sur le PC, `Ctrl J` dans l'app, raccourci sur l'icône Android) : « appeler maman à 18h », « dans 20 min », « demain 9h »…

**Suivi de colis**
- Page *Colis* : colle un numéro, le transporteur est reconnu (La Poste, Colissimo, Chronopost, Asendia, DHL, UPS, Amazon…)
- Suivi automatique via [17TRACK](https://api.17track.net) (clé gratuite, 200 numéros) ou l'API La Poste (compte Pro)
- Dès qu'une date de livraison est connue, un événement « 📦 Livraison » avec rappel est ajouté à l'agenda

**Synchro et PC**
- Connexion du téléphone en **scannant un QR code** affiché par le PC
- Démarrage avec Windows (discret, dans la zone de notification) — désactivable dans les paramètres
- **Sauvegardes automatiques** du fichier maître (au démarrage, toutes les 6 h, à la fermeture) ; si le fichier est abîmé, Carnet repart tout seul de la dernière sauvegarde lisible

**Divers** : recherche globale (`Ctrl K`) dans les titres et le contenu, thème clair / sombre / système, raccourcis (`Ctrl N`, `Ctrl \`), sauvegarde / restauration complète.

## Comment marche la synchro

```
 Téléphone (APK)  ◄── Wi-Fi local ──►  PC (app Carnet = serveur)
   copie locale                         copie locale + fichier maître
```

- L'app PC fait tourner un petit serveur (port **4848**) protégé par un **code d'appairage**.
- Chaque appareil garde **une copie complète** de tes données et fonctionne **hors-ligne**.
- Les modifications sont fusionnées automatiquement (technologie CRDT Yjs, la même famille que les éditeurs collaboratifs) : tu peux modifier sur le téléphone dans le métro et sur le PC en même temps, tout se rejoint à la reconnexion.
- Pour synchroniser **hors de chez toi**, installe [Tailscale](https://tailscale.com) (gratuit) sur le PC et le téléphone, puis utilise l'adresse Tailscale du PC (`100.x.x.x:4848`).

Données sur le PC : `%APPDATA%\Carnet\data\workspace.bin`. Sauvegardes automatiques dans `backups\` : les 20 plus récentes + une par jour sur 30 jours (Paramètres → *Ordinateur* → *Ouvrir le dossier des sauvegardes*).

## Installer

- **PC** : `release\Carnet Setup <version>.exe` (installeur) ou `release\Carnet <version>.exe` (portable, sans installation).
- **Android** : copie `release\Carnet.apk` sur le téléphone et ouvre-le (autorise « Installer des applis inconnues »).

Premier lancement :
1. Windows demande d'autoriser Carnet sur le réseau → coche **Réseaux privés**.
2. Sur le PC : clic droit sur l'icône Carnet près de l'horloge → **QR code pour connecter le téléphone**.
3. Sur le téléphone : **Me connecter à mon PC** → **Scanner le QR code** (ou entre l'adresse `192.168.x.x:4848` et le code à la main).

Fermer la fenêtre PC laisse Carnet actif dans la zone de notification (près de l'horloge) pour que la synchro continue. Clic droit sur l'icône → Quitter pour l'arrêter.

## Mises à jour

`npm run release` augmente le numéro de version, compile le PC et l'APK, puis les publie dans `release\` avec un fichier `version.json`.
- **PC** : au lancement (puis toutes les 30 min), Carnet compare sa version à `release\version.json`. Si elle est plus récente, un bandeau propose **Mettre à jour** : Carnet se ferme, `electron/updater.ps1` copie la nouvelle version (`release\app`) à la place de l'ancienne, puis relance l'app (journal : `%TEMP%\carnet-update.log`).
- **Téléphone** : il demande la dernière version au PC (`/api/version`). Le bouton télécharge l'APK depuis le PC (`/update/carnet.apk`) et ouvre l'installateur Android.

Le dossier surveillé est `%USERPROFILE%\carnet\release`. On peut le changer avec la variable d'environnement `CARNET_UPDATE_DIR`.

## Développement

Prérequis : Node.js. Pour l'APK : JDK 21 et SDK Android (par exemple dans `%USERPROFILE%\android-dev`).

```powershell
npm install
npm run dev          # interface dans le navigateur (http://localhost:5173)
npm run electron     # app PC en mode développement
npm run typecheck    # vérification TypeScript
npm test             # tests automatiques (vitest)
npm run dist:pc      # installeur Windows -> release\

# APK Android
$env:JAVA_HOME = "$env:USERPROFILE\android-dev\jdk21"
$env:ANDROID_HOME = "$env:USERPROFILE\android-dev\sdk"
npm run dist:android # -> android\app\build\outputs\apk\debug\app-debug.apk
```

Serveur seul (ex. sur un Raspberry Pi toujours allumé) : `node electron/server.cjs` (données dans `~/.carnet-server`).

### Structure

| Dossier | Rôle |
| --- | --- |
| `src/store/doc.ts` | Modèle de données (Yjs) : pages, bases, mutations, persistance IndexedDB |
| `src/store/sync.ts` | Client de synchronisation WebSocket (reconnexion automatique) |
| `src/editor/` | Éditeur de blocs (BlockNote) + blocs personnalisés (lien de page, mention) |
| `src/db/` | Bases de données : propriétés, filtres, tris, vues Tableau/Kanban/Liste/Galerie/Calendrier |
| `src/components/` | Barre latérale, page, recherche, corbeille, paramètres |
| `src/lib/` | Rappels, répétitions, analyse du rappel rapide, appairage, suivi de colis |
| `electron/main.cjs` | Application PC (fenêtre, zone de notification, démarrage auto) |
| `electron/notifications.cjs` | Cartes de rappel maison |
| `electron/tracking.cjs` | Appels 17TRACK / La Poste (les clés restent sur le PC) |
| `tests/` | Tests automatiques (`npm test`) |
| `electron/server.cjs` | Serveur de synchro + fichier maître + sauvegardes |
| `android/` | Projet Android généré par Capacitor |
