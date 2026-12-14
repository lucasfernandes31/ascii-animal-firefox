# ASCII Animals New Tab â€” version Firefox

Portage pour Firefox de l'extension Chrome
[Ascii-Animals-extension](https://github.com/Pawan-webdeveloper/Ascii-Animals-extension)
de Pawan-webdeveloper (licence MIT, voir `LICENSE`).

Elle remplace la page Â« Nouvel onglet Â» par des animaux en pixels et en ASCII qui
dÃ©rivent autour d'une barre de recherche : papillons, koÃ¯, mÃ©duses, libellules,
grenouilles, grues, crabes, et trois animaux propres Ã  cette version : les tortues
de mer, les lucioles et les dragons. Les raccourcis clavier et les rÃ©glages (*Tweaks*) sont ceux de
la version Chrome ; l'interface a Ã©tÃ© simplifiÃ©e : barre de recherche classique et
menu burger (â˜°) en haut Ã  gauche, avec trois colonnes : les animaux, le fond de
l'animal affichÃ© (forÃªt, prairie, Ã©tang ou fond marin) et les widgets Ã  afficher en
bas Ã  gauche.

Firefox 140 ou plus rÃ©cent est requis.

## Installation

### Essai rapide (temporaire)

1. Ouvrir `about:debugging#/runtime/this-firefox`.
2. Cliquer sur **Charger un module complÃ©mentaire temporaireâ€¦**.
3. Choisir le fichier `manifest.json` de ce dossier.
4. Ouvrir un nouvel onglet.

L'extension disparaÃ®t Ã  la fermeture de Firefox.

### Installation permanente

Firefox (version normale) n'installe durablement que les extensions signÃ©es par
Mozilla. La signature est gratuite et ne publie rien :

1. Se connecter sur <https://addons.mozilla.org/developers/> avec un compte Firefox.
2. Soumettre un nouveau module (*Submit a New Add-on*) et choisir la distribution
   **par vous-mÃªme** (*On your own*) : l'extension est signÃ©e mais n'apparaÃ®t pas
   dans le catalogue public.
3. Envoyer le fichier `ascii-animals-firefox-1.8.4.zip`.
4. Une fois la validation automatique terminÃ©e (en gÃ©nÃ©ral quelques minutes),
   tÃ©lÃ©charger le fichier `.xpi` signÃ©.
5. Le glisser dans une fenÃªtre Firefox, ou passer par `about:addons` â†’ roue dentÃ©e â†’
   **Installer un module depuis un fichierâ€¦**.

Avec Firefox Developer Edition ou Nightly, on peut aussi passer
`xpinstall.signatures.required` Ã  `false` dans `about:config` et installer le `.zip`
renommÃ© en `.xpi`, sans signature.

Au premier nouvel onglet, Firefox signale qu'une extension a modifiÃ© la page :
choisir de conserver les modifications. Le rÃ©glage se trouve ensuite dans
*ParamÃ¨tres â†’ Accueil â†’ Nouveaux onglets*.

## Utilisation

| Touche | Action |
| --- | --- |
| `1` â€“ `9`, `0` | Changer d'animal (`0` : dragons) |
| `/` | Aller dans la barre de recherche |
| `EntrÃ©e` | Rechercher (moteur par dÃ©faut de Firefox) ou ouvrir l'adresse tapÃ©e |
| `Ã‰chap` | Fermer le menu â˜° ou le panneau Tweaks |
| `â†“` sur le bouton â˜°, puis `â†‘` `â†“` `DÃ©but` `Fin` et `EntrÃ©e` | Choisir un animal au clavier ; `â†’` et `â†` passent d'une colonne Ã  l'autre (animaux, fonds, widgets) |

Un clic dans le vide nourrit les koÃ¯ ou fait fuir les autres animaux. Les dragons,
eux, ne fuient pas : un clic sur un dragon lui fait cracher du feu, et de temps en
temps ils soufflent quelques Ã©tincelles par les naseaux. Au-dessus de la forÃªt, le
feu embrase l'arbre oÃ¹ il retombe et parfois quelques voisins : ils brÃ»lent peu Ã 
peu, fument, puis restent en cendres (jusqu'au prochain onglet). Sur le fond marin,
les dragons soufflent des bulles au lieu du feu. Comme dans
Chrome, Firefox place le curseur dans la barre d'adresse Ã  l'ouverture d'un onglet :
appuyer sur `/` ou cliquer sur la barre de recherche de la page.

## Widgets

CochÃ©s dans la colonne Â« Widgets Â» du menu â˜°, ils s'empilent en bas Ã  gauche (sur
une deuxiÃ¨me colonne s'ils manquent de place). Ils se masquent quand la fenÃªtre est
trop petite (moins de 700 px de large ou 460 px de haut).

| Widget | Contenu |
| --- | --- |
| DCAM.PA | Amundi PEA Monde (MSCI World) : cours, variation, graphique sur 1 jour, 1 semaine, 1 mois ou 1 an ; survoler le graphique donne le cours Ã  cette date |
| WPEA.PA | iShares MSCI World Swap PEA : la mÃªme chose |
| Weather | MÃ©tÃ©o d'une ville au choix : tempÃ©rature, ciel, ressenti, vent, maximales et minimales, et les 3 jours suivants |
| Calendar | Le mois en cours avec les numÃ©ros de semaine ; `â€¹` `â€º` changent de mois, un clic sur le titre revient Ã  aujourd'hui |
| Notes | Un bloc-notes, enregistrÃ© Ã  chaque frappe et partagÃ© entre les onglets ouverts |

Les cours viennent de Yahoo Finance : ceux d'Euronext peuvent avoir environ
15 minutes de retard. Ils sont actualisÃ©s chaque minute pendant la sÃ©ance, toutes les
10 minutes sinon, et seulement quand l'onglet est visible. La mÃ©tÃ©o vient
d'Open-Meteo et s'actualise tous les quarts d'heure.

## Ce qui change par rapport Ã  la version Chrome

| Chrome | Firefox |
| --- | --- |
| API `chrome.*` | API `browser.*` (Ã  promesses) |
| Favicons via l'URL interne `/_favicon/` et la permission `favicon` | Favicons fournis directement par `topSites.get({ includeFavicon: true })` ; un globe s'affiche pour les sites sans favicon |
| RÃ©glages synchronisÃ©s avec le compte Google | RÃ©glages synchronisÃ©s avec le compte Firefox (`storage.sync`) |
| Curseurs stylÃ©s avec `::-webkit-slider-*` | Curseurs stylÃ©s avec `::-moz-range-*` |
| Barre de recherche en verre dÃ©poli sur deux lignes, raccourcis Ã  l'intÃ©rieur | Barre de recherche classique, opaque, sur une ligne ; raccourcis en dessous |
| 7 animaux | 10 : tortues de mer (touche `8`), lucioles (touche `9`) et dragons (touche `0`) en plus |
| Raccourcis : le titre s'il fait 22 caractÃ¨res au plus, sinon l'adresse (`mail.google.com`) | Le nom du site tirÃ© du titre (Â« Gmail Â», Â« YouTube Â»), sans compteur ni adresse e-mail |
| Barre des 7 animaux en haut au centre, avec une pastille de couleur | Menu burger compact en haut Ã  gauche, avec une petite icÃ´ne pixel de chaque animal, dessinÃ©e par le mÃªme code que la scÃ¨ne |
| Verre : flou + distorsion SVG (`url(#glass-warp)`) dans `backdrop-filter` | Verre (bouton et panneau Tweaks) : flou seulement. Firefox ignore tout le `backdrop-filter` quand il contient ce filtre SVG |
| Â« Show top sites Â» dÃ©sactivÃ© : la rangÃ©e restait visible (`display: flex` l'emportait sur `hidden`) | La rangÃ©e est bien masquÃ©e |
| Fond uni | Fonds au choix dans le mÃªme menu (forÃªt, prairie, Ã©tang, fond marin, ou aucun), retenus pour chaque animal |
| â€” | Widgets en bas Ã  gauche : cours de DCAM.PA et WPEA.PA, mÃ©tÃ©o, calendrier, notes |
| â€” | Manifest : identifiant `gecko` et dÃ©claration de collecte de donnÃ©es (aucune, sauf la ville de la mÃ©tÃ©o, avec accord), exigÃ©s par addons.mozilla.org |

Les Â« sites les plus visitÃ©s Â» sont ceux que Firefox juge assez frÃ©quentÃ©s
(plusieurs visites rÃ©centes) : sur un profil neuf, la rangÃ©e reste vide au dÃ©but.

## ConfidentialitÃ©

Aucun pistage : polices et code sont inclus dans l'extension. Les rÃ©glages sont
stockÃ©s par Firefox et l'historique sert seulement Ã  afficher les raccourcis,
localement.

Les widgets ne font de requÃªtes que s'ils sont activÃ©s :

- DCAM.PA et WPEA.PA demandent le cours Ã  Yahoo Finance (`query1.finance.yahoo.com`).
  Seul le code du fonds est envoyÃ©, sans cookie.
- Weather envoie la ville choisie Ã  Open-Meteo, puis ses coordonnÃ©es pour obtenir les
  prÃ©visions. Firefox demande votre accord avant le premier envoi : c'est une donnÃ©e
  de localisation.
- Calendar et Notes ne font aucune requÃªte. Les notes restent dans le navigateur
  (`storage.local`).

## Licence

Code sous licence MIT (Â© 2026 Pawan-webdeveloper). Polices Geist et Geist Mono
Â© Vercel, sous licence SIL Open Font License 1.1 (`fonts/OFL.txt`).
