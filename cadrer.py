"""
Où est l'oiseau dans chaque photo : le cadre des vignettes et la photo choisie
pour représenter chaque espèce.

Chaque photo du site est regardée une fois (image de 1200 pixels de la Macaulay
Library) par le détecteur d'oiseaux et d'yeux de patchnames : place de l'oiseau,
netteté, forme de la photo. Le résultat va dans la base ebird-db, où
vignette() et ranger() le prennent. Une photo qui n'a pas été regardée est
cadrée au centre.

La Macaulay Library ne sert que des photos entières, et refuse tout pendant un
moment à qui lui en demande trop : les vignettes de toutes les photos du site sont
donc découpées ici une fois pour toutes, dans vignettes/ (faire_vignettes, à
chaque génération, pour celles qui manquent ou dont le cadre a changé).

    python generer_tout.py cadrer        les nouvelles photos
    python cadrer.py NUMERO ...          regarder de nouveau celles-ci
"""

import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed

import donnees

CDN = 'https://cdn.download.ams.birds.cornell.edu/api/v2/asset/{ml}/{taille}'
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

def vignette(ml, a_la_main=True):
    """la partie de la photo que montre sa vignette : [gauche, haut, largeur,
    hauteur], en fractions de la photo ; None si la photo n'a pas été regardée.
    Un cadre réglé dans la page admin passe avant celui d'ici."""
    regle = donnees.vignettes().get(ml) if a_la_main else None
    if regle and regle['cadre']:
        return list(regle['cadre'])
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
    """ces photos d'une espèce, celle qui la représente en tête : la photo choisie
    dans la page admin, sinon la favorite la plus récente, sinon celle qui montre le mieux l'oiseau (la plus récente de
    celles qui le montrent à peu près aussi bien) ; les autres gardent leur ordre"""
    if len(photos) < 2:
        return list(photos)
    choisies = {ml: r['couverture'] for ml, r in donnees.vignettes().items() if r['couverture']}
    choisie = max((p for p in photos if p['ml_catalog_number'] in choisies),
                  key=lambda p: choisies[p['ml_catalog_number']], default=None)
    if choisie:
        return [choisie] + [p for p in photos if p is not choisie]
    bonnes = [p for p in photos if p.get('curation_status') == 'best']
    if not bonnes:
        valeurs = [valeur(p['ml_catalog_number']) for p in photos]
        bonnes = [p for p, v in zip(photos, valeurs) if v >= A_PEU_PRES * max(valeurs)]
    premiere = max(bonnes, key=lambda p: p.get('date_raw') or '')
    return [premiere] + [p for p in photos if p is not premiere]


# ---------------------------------------------------------------------------
# Les vignettes
# ---------------------------------------------------------------------------

#: où elles sont, {ml}.webp, et le cadre de chacune (dans CADRES_FAITS)
DOSSIER = 'vignettes'
CADRES_FAITS = os.path.join(DOSSIER, 'cadres.json')
#: leur taille en pixels : le double de celle d'une carte à l'écran
TAILLE = (480, 360)
QUALITE = 74
#: secondes entre deux demandes à la Macaulay Library (1600 en une minute l'ont fait
#: tout refuser à cette adresse pendant un quart d'heure)
CADENCE = 0.4


def decouper(ml, cadre):
    """(ml, None) une fois vignettes/{ml}.webp écrite, ou (ml, l'erreur)"""
    try:
        gauche, haut, largeur, hauteur = cadre
        # la plus petite photo dont le cadre est assez fin
        part = largeur * min(1.0, rapport(ml))
        taille = next((t for t in (640, 900, 1200) if t * part >= TAILLE[0]), 1800)
        image = telecharger(ml, taille)
        l, h = image.size
        boite = (gauche * l, haut * h, min(l, (gauche + largeur) * l), min(h, (haut + hauteur) * h))
        fichier = os.path.join(DOSSIER, f'{ml}.webp')
        image.resize(TAILLE, 1, box=boite).save(fichier + '.tmp', 'WEBP', quality=QUALITE, method=6)
        os.replace(fichier + '.tmp', fichier)
        return ml, None
    except urllib.error.HTTPError as erreur:
        return ml, erreur.code
    except Exception as erreur:
        return ml, f'{type(erreur).__name__}: {erreur}'


def faire_vignettes(numeros):
    """les vignettes de ces photos, toutes celles du site : celles qui manquent ou
    dont le cadre a changé sont découpées, celles qui ne servent plus sont retirées.
    Une photo sans vignette est montrée d'après la Macaulay Library (voir
    vignette() dans gallery-common.js)."""
    os.makedirs(DOSSIER, exist_ok=True)
    try:
        with open(CADRES_FAITS, encoding='utf-8') as f:
            faits = json.load(f)
    except FileNotFoundError:
        faits = {}
    voulus = {ml: cadre for ml in numeros if (cadre := vignette(ml))}
    la = {nom[:-5] for nom in os.listdir(DOSSIER) if nom.endswith('.webp')}
    for ml in la - voulus.keys():
        os.remove(os.path.join(DOSSIER, f'{ml}.webp'))
    faits = {ml: faits[ml] for ml in la & voulus.keys() if faits.get(ml) == voulus[ml]}
    manquent = [ml for ml in voulus if ml not in faits]
    rates = []

    def noter():
        with open(CADRES_FAITS, 'w', encoding='utf-8') as f:
            f.write('{\n' + ',\n'.join(f'"{ml}": {json.dumps(faits[ml])}' for ml in sorted(faits, key=int)) + '\n}\n')

    if manquent:
        print(f'   ✂️ {len(manquent)} vignettes à découper (environ {len(manquent) * CADENCE / 60:.0f} min)', flush=True)
    with ThreadPoolExecutor(3) as pool:
        for debut in range(0, len(manquent), LOT):
            taches = []
            for ml in manquent[debut:debut + LOT]:
                taches.append(pool.submit(decouper, ml, voulus[ml]))
                time.sleep(CADENCE)
            resultats = [tache.result() for tache in taches]
            faits.update({ml: voulus[ml] for ml, erreur in resultats if not erreur})
            rates += [(ml, erreur) for ml, erreur in resultats if erreur]
            noter()
            if sum(erreur == 403 for _, erreur in resultats) > 5:
                print('   ⚠️ La Macaulay Library refuse pour le moment ; le reste à la prochaine génération')
                break
            if len(manquent) > LOT:
                print(f'      {min(debut + LOT, len(manquent))} / {len(manquent)}', flush=True)
    noter()
    print(f'   ✓ {DOSSIER}/ ({len(faits)} vignettes, {len(la - voulus.keys())} retirées)')
    for ml, erreur in rates[:10]:
        print(f'   ⚠️ {ml} : {erreur}')
    if len(rates) > 10:
        print(f'   ⚠️ et {len(rates) - 10} autres ; elles seront redemandées la prochaine fois')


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


def telecharger(ml, taille):
    """la photo, son grand côté réduit à cette taille"""
    from PIL import Image
    demande = urllib.request.Request(CDN.format(ml=ml, taille=taille), headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(demande, timeout=60) as reponse:
        return Image.open(io.BytesIO(reponse.read())).convert('RGB')


def regarder(ml):
    """(ml, ce que la base garde de cette photo), ou (ml, l'erreur)"""
    try:
        import cv2
        import numpy as np
        from patchnames import eyes
        cv2.setNumThreads(1)
        image = telecharger(ml, 1200)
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
