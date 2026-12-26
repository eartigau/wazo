"""
Où est l'oiseau dans chaque photo : le cadre des vignettes et la photo choisie
pour représenter chaque espèce.

Chaque photo du site est regardée une fois (image de 1200 pixels de la Macaulay
Library) par le détecteur d'oiseaux et d'yeux de patchnames : place de l'oiseau,
netteté, forme de la photo. Le résultat va dans la base ebird-db, où
vignette() et ranger() le prennent. Une photo qui n'a pas été regardée est
cadrée au centre.

    python generer_tout.py cadrer        les nouvelles photos
    python cadrer.py NUMERO ...          regarder de nouveau celles-ci
"""

import io
import os
import sys
import urllib.request
from concurrent.futures import ProcessPoolExecutor, as_completed

import donnees

URL = 'https://cdn.download.ams.birds.cornell.edu/api/v2/asset/{ml}/1200'
#: un flou plus petit (en pixels) vient de l'accentuation, il n'ajoute rien
FLOU_MINIMUM = 0.8
#: combien de photos entre deux écritures dans la base
LOT = 150


#: la forme des vignettes (largeur / hauteur), et la part que l'oiseau y prend au plus
FORME = 4 / 3
PART_LARGEUR, PART_HAUTEUR = 0.68, 0.72
#: une vignette montre au moins cette part de la largeur de la photo (un oiseau
#: au loin n'est pas agrandi jusqu'au flou)
LARGEUR_MINIMUM = 0.30
#: deux photos dont les valeurs sont dans ce rapport montrent l'oiseau aussi bien
A_PEU_PRES = 0.95


# ---------------------------------------------------------------------------
# Pour les pages
# ---------------------------------------------------------------------------

def vignette(ml):
    """la partie de la photo que montre sa vignette : [gauche, haut, largeur,
    hauteur], en fractions de la photo ; None si la photo n'a pas été regardée"""
    vu = donnees.cadres().get(ml)
    if not vu:
        return None
    rapport = vu['rapport']
    # (une vignette de la largeur de la photo a pour hauteur rapport / FORME)
    plus_large = min(1.0, FORME / rapport)
    if not vu['boite']:
        largeur, x, y = plus_large, 0.5, 0.5
    else:
        x0, y0, x1, y1 = vu['boite']
        largeur = max((x1 - x0) / PART_LARGEUR, (y1 - y0) / PART_HAUTEUR * FORME / rapport, LARGEUR_MINIMUM)
        largeur = min(largeur, plus_large)
        x, y = (x0 + x1) / 2, (y0 + y1) / 2
    hauteur = largeur * rapport / FORME
    if vu['boite'] and y1 - y0 > 0.94 * hauteur:
        y = y0 - 0.06 * hauteur + hauteur / 2       # trop haut pour la vignette : on garde la tête
    gauche = min(max(x - largeur / 2, 0.0), 1 - largeur)
    haut = min(max(y - hauteur / 2, 0.0), 1 - hauteur)
    return [round(v, 4) for v in (gauche, haut, largeur, hauteur)]


def rapport(ml):
    """largeur / hauteur de la photo (3:2 si on ne le sait pas)"""
    vu = donnees.cadres().get(ml)
    return round(vu['rapport'], 3) if vu else 1.5


def valeur(ml):
    """à quel point cette photo montre bien l'oiseau (0 à 1) : grand et net,
    l'oeil visible, entier"""
    vu = donnees.cadres().get(ml)
    if not vu or not vu['boite']:
        return 0.0
    x0, y0, x1, y1 = vu['boite']
    bords = (x0 < 0.005) + (y0 < 0.005) + (x1 > 0.995) + (y1 > 0.995)
    finesse = vu['finesse'] or 0
    return finesse / (finesse + 300) * (0.3 + 0.7 * (vu['oeil'] or 0)) * vu['oiseau'] * 0.7 ** bords


def ranger(photos):
    """ces photos d'une espèce, celle qui la représente en tête : la favorite la
    plus récente, sinon celle qui montre le mieux l'oiseau (la plus récente de
    celles qui le montrent à peu près aussi bien) ; les autres gardent leur ordre"""
    if len(photos) < 2:
        return list(photos)
    bonnes = [p for p in photos if p.get('curation_status') == 'best']
    if not bonnes:
        valeurs = [valeur(p['ml_catalog_number']) for p in photos]
        bonnes = [p for p, v in zip(photos, valeurs) if v >= A_PEU_PRES * max(valeurs)]
    premiere = max(bonnes, key=lambda p: p.get('date_raw') or '')
    return [premiere] + [p for p in photos if p is not premiere]


# ---------------------------------------------------------------------------
# Regarder les photos
# ---------------------------------------------------------------------------

def choisir(candidats):
    """l'oiseau de la photo parmi eyes.candidates() : le plus sûr et le plus
    grand ; {'box', 'bird', 'eye', 'size'} ou None"""
    boites = {}
    for c in candidats:
        boite = boites.setdefault(c['box'], dict(c))
        boite['eye'] = max(boite['eye'], c['eye'])
    return max(boites.values(), key=lambda b: b['bird'] ** 2 * b['eye'] * b['size'] ** 0.5, default=None)


def regarder(ml):
    """(ml, ce que la base garde de cette photo), ou (ml, l'erreur)"""
    try:
        import cv2
        import numpy as np
        from PIL import Image
        from patchnames import eyes
        cv2.setNumThreads(1)
        demande = urllib.request.Request(URL.format(ml=ml), headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(demande, timeout=60) as reponse:
            image = Image.open(io.BytesIO(reponse.read())).convert('RGB')
        largeur, hauteur = image.size
        vu = {'rapport': largeur / hauteur, 'boite': None}
        oiseau = choisir(eyes.candidates(image, pieces=False))
        if oiseau:
            x0, y0, x1, y1 = (min(1.0, max(0.0, v)) for v in oiseau['box'])
            gris = np.asarray(image.convert('L')).astype(np.float32)
            gris = gris[int(y0 * hauteur):int(y1 * hauteur) + 1, int(x0 * largeur):int(x1 * largeur) + 1]
            flou = eyes._blur(gris) if min(gris.shape) >= 8 else 10.0
            longueur = max((x1 - x0) * largeur, (y1 - y0) * hauteur)
            vu.update(boite=(x0, y0, x1, y1), oiseau=oiseau['bird'], oeil=oiseau['eye'],
                      finesse=longueur / max(flou, FLOU_MINIMUM))
        return ml, vu
    except Exception as erreur:
        return ml, f'{type(erreur).__name__}: {erreur}'


def cadrer(numeros=None):
    """regarder les photos qui ne l'ont pas encore été (ou celles-ci)"""
    ebirddb = donnees.base()
    try:
        from patchnames import eyes  # noqa: F401 (seulement voir s'il est là)
    except ImportError:
        print("⚠️ patchnames n'est pas installé ici : les nouvelles vignettes seront cadrées au centre")
        return
    if numeros is None:
        vues = ebirddb.cadres()
        statuts = ebirddb.curation()
        numeros = [ml for ml, m in ebirddb.medias().items()
                   if m['status'] == 'image' and ml not in vues and statuts.get(ml) != 'reject']
    if not numeros:
        print('   ✅ Toutes les photos ont déjà été regardées')
        return
    print(f"   🔎 {len(numeros)} photos à regarder (l'oiseau y est cherché une fois pour toutes)")
    lot, fait, rates = {}, 0, []
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) * 2 // 3)) as pool:
        taches = [pool.submit(regarder, ml) for ml in numeros]
        for tache in as_completed(taches):
            ml, vu = tache.result()
            fait += 1
            if isinstance(vu, str):
                rates.append((ml, vu))
            else:
                lot[ml] = vu
            if len(lot) >= LOT:
                ebirddb.noter_cadres(lot)
                lot = {}
                print(f'      {fait} / {len(numeros)}', flush=True)
    if lot:
        ebirddb.noter_cadres(lot)
    donnees.cadres.cache_clear()
    print(f'   ✅ {fait - len(rates)} photos regardées')
    for ml, erreur in rates[:10]:
        print(f'   ⚠️ {ml} : {erreur}')
    if len(rates) > 10:
        print(f'   ⚠️ et {len(rates) - 10} autres ; elles seront redemandées la prochaine fois')


if __name__ == '__main__':
    cadrer(sys.argv[1:] or None)
