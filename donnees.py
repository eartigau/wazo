"""
D'où viennent les données du site.

config.yaml dit "ebird-db" : elles sont lues dans la base privée du même nom
(github.com/eartigau/ebird-db, installée avec pip ; `ebird-db --help`), commune
avec patchnames : l'export eBird, la taxonomie, le type des médias (photo ou
son) et la curation (best, include, reject). Aucune de ces données n'est dans
ce dépôt, qui est public. Un chemin de fichier CSV à la place de "ebird-db"
marche encore, au format d'avant.
"""

import csv
import functools
import os

BASE = 'ebird-db'


def base():
    try:
        import ebirddb
    except ImportError:
        raise SystemExit("❌ config.yaml demande la base ebird-db, qui n'est pas installée ici : "
                         'pip install -e ~/Projets/Oiseaux/ebird-db')
    return ebirddb


def existe(source):
    return source == BASE or os.path.exists(source)


def lignes(source, avec_medias=False):
    """les lignes de l'export eBird, en dict (avec_medias : la base ne donne
    que celles qui ont une photo ou un son)"""
    if source == BASE:
        yield from base().lignes(avec_medias=avec_medias)
        return
    with open(source, 'r', encoding='utf-8-sig') as f:
        yield from csv.DictReader(f)


def lignes_taxonomie(source):
    """les lignes de la taxonomie eBird, aux colonnes du fichier officiel"""
    if source == BASE:
        yield from base().lignes_taxonomie()
        return
    with open(source, 'r', encoding='utf-8-sig') as f:
        yield from csv.DictReader(f)


@functools.lru_cache(maxsize=None)
def cadres():
    """où est l'oiseau dans les photos déjà regardées (voir cadrer.py) ; vide
    sans la base ebird-db"""
    try:
        return base().cadres()
    except SystemExit:
        return {}


def especes():
    """ce que toutes les listes disent de chaque espèce : {nom latin: {'code',
    'premiere', 'derniere', 'listes', 'lieu' et 'region' de la première
    observation, 'points': [[latitude, longitude], ...] en dixièmes de degré}}"""
    db = base().connecter()
    try:
        lieux = {r['sid']: r for r in db.execute(
            'SELECT sid, nom, region FROM listes JOIN lieux USING (lieu)')}
        points = {}
        for r in db.execute(
                'SELECT DISTINCT espece, CAST(ROUND(lat * 10) AS INTEGER) AS lat, '
                'CAST(ROUND(lon * 10) AS INTEGER) AS lon FROM v_observations '
                'WHERE espece IS NOT NULL AND lat IS NOT NULL '
                'AND sid NOT IN (SELECT sid FROM listes_exclues)'):
            points.setdefault(r['espece'], []).append([r['lat'], r['lon']])
        trouvees = {}
        for r in db.execute('SELECT latin, espece, cle, premiere, derniere, listes FROM v_lifelist'):
            lieu = lieux[r['cle'].split()[-1]]
            trouvees[r['latin']] = {
                'code': r['espece'], 'premiere': r['premiere'], 'derniere': r['derniere'],
                'listes': r['listes'], 'lieu': lieu['nom'], 'region': lieu['region'],
                'points': points.get(r['espece'], [])}
        return trouvees
    finally:
        db.close()
