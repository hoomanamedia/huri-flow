<p align="center"><img src="build/logo.png" width="280" alt="Huri Flow"></p>

<p align="center"><b>Le convertisseur vidéo tout-en-un, fait avec passion en Polynésie.</b></p>

<p align="center"><a href="https://github.com/hoomanamedia/huri-flow/releases/latest"><b>Télécharger Huri Flow</b></a></p>

![Cette vidéo ne s'ouvre pas ? Huri Flow la convertit.](docs/images/presentation.png)

## À quoi ça sert ?

Une vidéo ne s'ouvre pas sur votre téléviseur ? Un fichier est trop lourd pour être envoyé ? Vous voulez garder un seul passage, ou juste le son ? Huri Flow s'en occupe.

- **Convertir** une vidéo pour qu'elle se lise partout
- **Compresser** un fichier trop lourd
- **Découper** un passage et le recadrer
- **Fusionner** plusieurs vidéos en une seule
- **Extraire le son** en MP3, WAV, FLAC et autres
- **Créer un GIF** animé

Tout se passe sur votre ordinateur : aucun fichier n'est envoyé en ligne.

## Comment ça marche ?

1. Déposez vos vidéos, ou un dossier entier, dans la fenêtre.
2. Choisissez un outil en haut, puis le format voulu à droite.
3. Cliquez sur le bouton bleu. Les fichiers arrivent dans `Vidéos/Huri Flow`, et vos originaux ne sont pas modifiés.

## Les outils en images

### Convertir

15 formats vidéo, dont MP4, MOV, MKV, WebM et AVI, avec des réglages prêts pour iPhone, Android, téléviseur, YouTube, TikTok ou DVD. Pendant la conversion, la pellicule passe du négatif à la couleur.

![Trois vidéos en cours de conversion](docs/images/convertir.png)

### Compresser

Indiquez la taille voulue, par exemple 25 Mo pour un e-mail. Huri Flow calcule les réglages.

![Réglage de la taille visée à 25 Mo](docs/images/compresser.png)

### Découper et modifier

Déplacez les deux poignées pour choisir le passage à garder. La même fenêtre permet de pivoter, de recadrer, de changer la vitesse ou le volume et d'incruster des sous-titres.

![Choix du passage à garder dans une vidéo](docs/images/decouper.png)

### Fusionner

Mettez plusieurs vidéos bout à bout, même si leurs formats et leurs dimensions diffèrent.

![Trois vidéos prêtes à être fusionnées](docs/images/fusionner.png)

### Extraire le son

11 formats audio, compressés ou sans perte.

![Choix du format audio](docs/images/audio.png)

### Créer un GIF

Choisissez la largeur et le nombre d'images par seconde.

![Réglages de création d'un GIF](docs/images/gif.png)

## Télécharger

**Windows :** ouvrez la page [Releases](https://github.com/hoomanamedia/huri-flow/releases/latest) et téléchargez `Huri-Flow-1.0.0-Windows.exe`. L'application n'est pas signée : si Windows affiche un avertissement, cliquez sur « Informations complémentaires », puis « Exécuter quand même ».

**macOS (version préliminaire) :** sur la même page, téléchargez `Huri-Flow-1.0.0-macOS-Apple-Silicon.zip` pour un Mac à puce Apple (M1 ou plus récent), ou `Huri-Flow-1.0.0-macOS-Intel.zip` pour un Mac Intel. Ouvrez le ZIP et glissez Huri Flow dans Applications. L'application n'est pas signée : au premier lancement, macOS la bloque. Ouvrez Réglages Système > Confidentialité et sécurité, puis cliquez sur « Ouvrir quand même ». Cette version n'a pas encore été testée sur un vrai Mac : signalez tout problème dans l'onglet [Issues](https://github.com/hoomanamedia/huri-flow/issues).

# Pour les développeurs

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
