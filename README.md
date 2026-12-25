# Galerie Photos eBird v2.0

Générateur de galeries photos bilingues (français/anglais) à partir de vos données eBird.

## Fonctionnalités

- **Liste des espèces** avec recherche instantanée
- **Galeries par voyage** avec dates automatiques
- **Galeries par famille taxonomique** avec icônes
- **Ajouts récents** (3 derniers mois ou 50 dernières photos)
- **Meilleures photos** - galerie des photos marquées "best"
- **Lightbox** avec carte de localisation et navigation
- **Bilingue** français/anglais avec basculement facile
- **Page admin** pour la curation des photos (best/inclus/rejeté)

## Installation

### Prérequis

```bash
pip install jinja2 pyyaml
```

### Données

L'export eBird, la taxonomie, le type des médias (photo ou son) et la curation
sont dans la base privée `ebird-db`, commune avec patchnames ; ce dépôt est
public et n'en contient rien (`donnees.py` fait le lien) :

```bash
pip install --no-deps -e ~/Projets/Oiseaux/ebird-db
ebird-db etat        # l'export est-il à jour ?
ebird-db maj         # prendre un export plus récent
ebird-db taxonomie   # la nomenclature de l'année (fait aussi par maj)
```

Sans cette base, `config.yaml` accepte aussi des chemins de fichiers :
`MyEBirdData.csv` (https://ebird.org/downloadMyData), la taxonomie officielle
(`python mettre_a_jour_taxonomie.py`), `photo_curation.csv` et `media_cache.csv`.

`config.yaml` (inclus) contient tout le reste de la configuration.

## Utilisation

### Première utilisation

```bash
# 1. Vérifier les nouveaux médias (photo ou son)
python generer_tout.py verifier

# 2. Générer toutes les galeries
python generer_tout.py
```

### Curation des photos

La page `admin_photos.html` permet de gérer vos photos :

1. Générez les galeries une première fois
2. Ouvrez `admin_photos.html` dans un navigateur
3. Pour chaque photo, choisissez :
   - ⭐ **Meilleur** : Photo mise en avant (frontispice des voyages/familles, affichée dans la galerie "Meilleures photos")
   - ✓ **Inclus** : Photo normale (défaut)
   - ✗ **Rejeté** : Photo exclue des galeries
4. Cliquez sur "Télécharger photo_curation.csv"
5. Régénérez les galeries : `python generer_tout.py` prend le fichier dans
   `~/Downloads` et le garde dans la base

**Note** : Les photos "best" apparaissent automatiquement dans la galerie "Meilleures photos" (triées par ordre taxonomique) et servent de frontispice pour les voyages et les familles.

### Mises à jour

```bash
ebird-db maj                       # un export plus récent, s'il y en a un
python generer_tout.py verifier    # photo ou son, pour les nouveaux médias
python generer_tout.py             # tout régénérer
python generer_tout.py lifelist    # seulement la lifelist
```

## Configuration

Tous les paramètres sont dans `config.yaml`:

```yaml
# Fichiers source
fichiers:
  donnees_ebird: "ebird-db"
  taxonomie: "ebird-db"
  cache_medias: "ebird-db"
  curation: "ebird-db"

# Site web
site:
  index: "index.html"
  auteur: "Votre Nom"

# Options
generation:
  verifier_medias_en_ligne: false
  limite_photos_defaut: 300

# Voyages
voyages:
  - id: voyage_floride
    nom_fr: "Floride"
    nom_en: "Florida"
    pays: ["US-FL"]
```

## Fichiers générés

- `species_list_fr.html` / `species_list_en.html` - Liste des espèces
- `gallery_recent_fr.html` / `gallery_recent_en.html` - Ajouts récents
- `gallery_best_fr.html` / `gallery_best_en.html` - Meilleures photos
- `voyages_index_fr.html` / `voyages_index_en.html` - Index des voyages
- `familles_index_fr.html` / `familles_index_en.html` - Index des familles
- `voyage_*_fr.html` / `voyage_*_en.html` - Galeries par voyage
- `gallery_*_fr.html` / `gallery_*_en.html` - Galeries par famille
- `lifelist_fr.html` / `lifelist_en.html` - Toutes les observations sur une carte (non liée dans le menu)
- `admin_photos.html` - Page admin (non liée dans le menu)

## Structure des fichiers

```
├── config.yaml              # Configuration centralisée
├── generer_tout.py          # Script principal
├── generate_gallery.py      # Moteur de génération
├── generate_lifelist.py     # Page lifelist
├── donnees.py               # Lecture de la base ebird-db
├── gallery.css              # Styles (thème nature)
├── gallery_template.html    # Template galeries
├── species_list_template.html
├── voyages_index_template.html
├── familles_index_template.html
├── admin_template.html      # Template page admin
├── lifelist_template.html
└── traductions_lieux.csv    # Traductions pays/régions
```

## Cartes (clé CARTO)

Les fonds de carte CARTO exigent une clé API, sinon les tuiles affichent
"API KEY REQUIRED". La clé n'est jamais versionnée :

- Les pages chargent `carto-key.js` (`window.CARTO_KEY = '...';`), ignoré par git.
- En local : créer ce fichier à la main pour voir les cartes.
- En ligne : `.github/workflows/pages.yml` le génère au déploiement à partir du
  secret `CARTO_KEY` du dépôt.
- Changer de clé : mettre à jour `carto-key.js`, puis
  `gh secret set CARTO_KEY --repo eartigau/wazo` et relancer le déploiement.

## Licence

© Étienne Artigau
