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


@functools.lru_cache(maxsize=None)
def vignettes():
    """ce qui est réglé à la main dans la page admin : la photo qui représente une
    espèce et le cadre d'une vignette ; vide sans la base ebird-db"""
    try:
        return base().vignettes()
    except SystemExit:
        return {}


def photos():
    """toutes les photos des listes, rejetées comprises, dans l'ordre de l'export"""
    db = base().connecter()
    try:
        return [dict(r) for r in db.execute(
            'SELECT m.ml, o.nom, o.latin, COALESCE(t.ordre, o.ordre) AS ordre, l.jour, p.nom AS lieu, c.statut, t.nom_en, t.famille '
            'FROM obs_medias m JOIN medias d USING (ml) JOIN observations o USING (rang) '
            'JOIN listes l ON l.sid = o.sid JOIN lieux p USING (lieu) LEFT JOIN curation c USING (ml) '
            "LEFT JOIN v_taxonomie t ON t.code = o.espece WHERE d.type = 'image' "
            'ORDER BY m.rang, m.position')]
    finally:
        db.close()


def codes():
    """le code eBird de chaque espèce des listes, {nom latin: code}"""
    db = base().connecter()
    try:
        return {r['latin']: r['espece'] for r in db.execute('SELECT latin, espece FROM v_lifelist')}
    finally:
        db.close()
