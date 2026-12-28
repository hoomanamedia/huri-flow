<p align="center"><img src="build/logo.png" width="320" alt="Huri Flow"></p>

Convertisseur vidéo pour Windows et macOS : convertir, compresser, découper, fusionner, extraire le son, créer des GIF. Tout se passe sur votre ordinateur, aucun fichier n'est envoyé en ligne.

## Télécharger

Les versions Windows et macOS sont dans l'onglet **Releases** de ce dépôt.

![Huri Flow pendant une conversion](build/apercu.png)

## Lancer depuis les sources

Il faut Node.js 22 ou plus récent.

    npm install
    npm run ffmpeg      # télécharge FFmpeg pour votre système
    npm start
    npm test            # crée de vraies vidéos, les convertit et relit les résultats

## Construire les installateurs

    npm run dist:win    # sur Windows
    npm run dist:mac    # sur un Mac

Sans certificat payant, Windows SmartScreen et macOS Gatekeeper affichent un avertissement au premier lancement. Pour diffuser l'application, il faut un certificat de signature Windows et un compte Apple Developer.

GitHub construit aussi ces fichiers : pousser une étiquette `v1.0.1` lance les tests, compile les versions Windows et macOS et prépare une release en brouillon.

## Organisation

- `src/formats.js` : formats, codecs et profils. Ajouter un format se fait ici.
- `src/engine.js` : analyse des fichiers et commandes FFmpeg, sans dépendance à Electron.
- `src/main.js`, `src/preload.js` : fenêtre, boîtes de dialogue, lancement des conversions.
- `src/ui/` : interface.

Sous Linux, le FFmpeg statique plante à la lecture des fichiers TS. Pour les tests, pointez `HURI_BIN` vers un dossier contenant les `ffmpeg` et `ffprobe` du système.

## Licence

© 2026 HOOMANA MEDIA - Fait avec passion en Polynésie

GPL-3.0, car l'application est livrée avec FFmpeg compilé avec x264 et x265. H.264, H.265 et AAC sont couverts par des brevets dans certains pays : à vérifier avant une vente.
