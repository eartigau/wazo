"""
Ce que les pages montrent : les cartes d'espèce des grilles et la page par photo.

Partout la même chose : une espèce est {'sci', 'fr', 'en', 'iucn', 'photos'},
ses photos dans l'ordre où la page par photo les montre, la première étant celle
de sa carte (voir cadrer.ranger).
"""

import json

import cadrer

#: les photos des cartes de toutes les pages faites jusqu'ici (cadrer.faire_vignettes)
vignettes = set()


def grouper(photos, iucn=None):
    """les photos d'une galerie par espèce, dans l'ordre où elles apparaissent"""
    especes = {}
    for photo in photos:
        sci = photo.get('scientific_name', '')
        espece = especes.setdefault(sci, {
            'sci': sci, 'fr': photo.get('common_name_fr', ''), 'en': photo.get('common_name_en', ''),
            'iucn': (iucn or {}).get(sci, ''), 'photos': []})
        espece['photos'].append(photo)
    for espece in especes.values():
        espece['photos'] = cadrer.ranger(espece['photos'])
    return list(especes.values())


def carte(espece, lang, groupe=None, par_lieu=False):
    """ce que la grille (gallery-common.js) demande pour une espèce : son nom
    dans la langue de la page, l'autre nom (pour la recherche), sa photo et le
    cadre de la vignette, le nombre de photos, le groupe (famille ou statut) ;
    par_lieu : la même chose pour chaque lieu, pour le filtre de la carte"""
    def photo(photos):
        ml = photos[0]['ml_catalog_number']
        return {'ml': ml, 'c': cadrer.vignette(ml), 'n': len(photos)}

    une = {'sci': espece['sci'], 'nom': espece[lang], 'autre': espece['en' if lang == 'fr' else 'fr'],
           **photo(espece['photos'])}
    vignettes.add(une['ml'])
    if groupe is not None:
        une['g'] = groupe
    if par_lieu:
        lieux = {}
        for p in espece['photos']:
            lieux.setdefault(p.get('location') or '', []).append(p)
        une['lieux'] = {lieu: photo(cadrer.ranger(photos)) for lieu, photos in lieux.items() if lieu}
    return une


def ecrire_page_par_photo(env, nom, titre_fr, titre_en, especes, retour):
    """la page par photo d'une galerie, {nom}_feed_fr.html et _en.html, et ses
    données, {nom}_feed_data.json : une seule fois pour les deux langues, et les
    lieux une seule fois pour toutes leurs photos ; retour : la page de la grille,
    sans langue ni extension"""
    lieux, numeros = [], {}
    donnees = []
    for espece in especes:
        photos = []
        for p in espece['photos']:
            lieu = (p.get('location') or '', p.get('location_full_fr') or '', p.get('location_full_en') or '',
                    p.get('latitude') or None, p.get('longitude') or None)
            if lieu not in numeros:
                numeros[lieu] = len(lieux)
                lieux.append(lieu)
            ml = p['ml_catalog_number']
            photos.append({'ml': ml, 'r': cadrer.rapport(ml), 'c': cadrer.vignette(ml), 'l': numeros[lieu],
                           'd': p.get('date_raw') or '', 's': p.get('checklist_id') or ''})
        donnees.append({'sci': espece['sci'], 'fr': espece['fr'], 'en': espece['en'],
                        'iucn': espece.get('iucn') or '', 'photos': photos})

    fichier = f'{nom}_feed_data.json'
    with open(fichier, 'w', encoding='utf-8') as f:
        json.dump({'lieux': lieux, 'especes': donnees}, f, ensure_ascii=False, separators=(',', ':'))
    modele = env.get_template('gallery_feed_template.html')
    for lang, titre in (('fr', titre_fr), ('en', titre_en)):
        with open(f'{nom}_feed_{lang}.html', 'w', encoding='utf-8') as f:
            f.write(modele.render(lang=lang, titre=titre, retour=f'{retour}_{lang}.html', donnees=fichier))
