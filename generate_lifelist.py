#!/usr/bin/env python3
"""
La lifelist : une carte par espèce, où elle a été vue et où elle a été
photographiée.

Tout vient de la base ebird-db (v_lifelist et v_observations, sans les listes
exclues). lifelist_data.json sert aux deux langues ; lifelist.js en fait la
liste, les mini-cartes et la grande carte. Chaque observation n'y est pas :
pour une espèce et un lieu, le nombre de listes, la dernière, et les photos.
"""

import json
from datetime import date, timedelta

from jinja2 import Environment, FileSystemLoader

import donnees
from generate_gallery import (
    charger_traductions_lieux, formater_date, generer_description_groupe_fr,
    nettoyer_nom_lieu, traduire_lieu)

SANS_EXCLUES = 'sid NOT IN (SELECT sid FROM listes_exclues)'


def lire(db, traductions, vedettes):
    """les données de la page : {'lieux', 'pays', 'listes', 'familles', 'especes'}
    (vedettes : {nom latin: photo qui représente l'espèce dans la galerie})"""
    lieux, pays, rang_lieu = [], {}, {}
    for r in db.execute(f'''SELECT * FROM lieux WHERE lat IS NOT NULL
                            AND lieu IN (SELECT lieu FROM listes WHERE {SANS_EXCLUES})'''):
        region, code = r['region'] or '', r['pays'] or ''
        rang_lieu[r['lieu']] = len(lieux)
        lieux.append([nettoyer_nom_lieu(r['nom'] or ''), traduire_lieu(region, traductions, 'fr'),
                      traduire_lieu(region, traductions, 'en'), code, round(r['lat'], 3), round(r['lon'], 3)])
        pays.setdefault(code, [traduire_lieu(code, traductions, lang) for lang in ('fr', 'en')])

    listes, rang_liste = [], {}
    for r in db.execute(f'SELECT sid, jour, lieu FROM listes WHERE {SANS_EXCLUES} ORDER BY jour, heure, sid'):
        if r['lieu'] in rang_lieu:
            rang_liste[r['sid']] = len(listes)
            listes.append([r['sid'], r['jour'], rang_lieu[r['lieu']]])

    # espèce -> lieu -> [rang de la dernière liste, nombre de listes, photos...]
    vues = {}
    for r in db.execute(f'SELECT DISTINCT espece, sid FROM observations WHERE espece IS NOT NULL AND {SANS_EXCLUES}'):
        rang = rang_liste.get(r['sid'])
        if rang is not None:
            ici = vues.setdefault(r['espece'], {}).setdefault(listes[rang][2], [rang, 0])
            ici[0] = max(ici[0], rang)
            ici[1] += 1
    for r in db.execute('''SELECT DISTINCT ml, espece, sid FROM v_photos WHERE type = 'image'
                           AND COALESCE(statut, '') <> 'reject' ORDER BY statut <> 'best', jour DESC, ml'''):
        rang = rang_liste.get(r['sid'])
        if rang is not None and r['espece'] in vues:
            vues[r['espece']][listes[rang][2]].append(int(r['ml']))

    especes, familles, rang_famille = [], [], {}
    toutes = db.execute('''SELECT l.*, t.famille_en FROM v_lifelist l
                           LEFT JOIN v_taxonomie t ON t.code = l.espece ORDER BY l.ordre''').fetchall()
    chronologie = {r['espece']: n for n, r in enumerate(sorted(toutes, key=lambda r: r['cle']), 1)}
    for r in toutes:
        if r['famille'] not in rang_famille:
            rang_famille[r['famille']] = len(familles)
            noms = [x['nom_fr'] for x in toutes if x['famille'] == r['famille']]
            familles.append([r['famille'], generer_description_groupe_fr(noms), r['famille_en'] or ''])
        especes.append([
            r['espece'], r['latin'], r['nom_fr'], r['nom_en'], rang_famille[r['famille']],
            chronologie[r['espece']], rang_liste.get(r['cle'].split()[-1]), r['derniere'], r['listes'],
            int(vedettes.get(r['latin']) or 0), list(vues.get(r['espece'], {}).values())])
    return {'lieux': lieux, 'pays': pays, 'listes': listes, 'familles': familles, 'especes': especes}


def resumer(db, page, traductions):
    """les chiffres de la vue d'ensemble : [(titre fr, titre en, valeur, détail fr,
    détail en), ...], et les nouvelles espèces de chaque année [(année, nombre)]"""
    def un(requete):
        return db.execute(requete).fetchone()

    def nombre(n):
        return f'{n:,}'.replace(',', '\u202f')

    jours = [r[0] for r in db.execute(f'SELECT DISTINCT jour FROM listes WHERE {SANS_EXCLUES} ORDER BY jour')]
    suite = meilleure = (jours[0], 1)
    for avant, jour in zip(jours, jours[1:]):
        lendemain = date.fromisoformat(avant) + timedelta(1) == date.fromisoformat(jour)
        suite = (suite[0], suite[1] + 1) if lendemain else (jour, 1)
        meilleure = max(meilleure, suite, key=lambda s: s[1])
    total, individus = un(f'SELECT COUNT(*), SUM(nombre) FROM observations WHERE espece IS NOT NULL AND {SANS_EXCLUES}')
    jour, n_jour = un(f'''SELECT jour, COUNT(DISTINCT espece) AS n FROM v_observations WHERE {SANS_EXCLUES}
                          GROUP BY jour ORDER BY n DESC, jour LIMIT 1''')
    annee, n_annee = un(f'''SELECT substr(jour, 1, 4) AS a, COUNT(DISTINCT espece) AS n FROM v_observations
                            WHERE {SANS_EXCLUES} GROUP BY a ORDER BY n DESC LIMIT 1''')
    visite, n_visite = un(f'''SELECT lieu_nom, COUNT(DISTINCT sid) AS n FROM v_observations WHERE {SANS_EXCLUES}
                              GROUP BY lieu ORDER BY n DESC LIMIT 1''')
    riche, n_riche = un(f'''SELECT lieu_nom, COUNT(DISTINCT espece) AS n FROM v_observations WHERE {SANS_EXCLUES}
                            GROUP BY lieu ORDER BY n DESC LIMIT 1''')
    commune = un('SELECT nom_fr, nom_en, listes FROM v_lifelist ORDER BY listes DESC LIMIT 1')
    photographiees = sum(any(len(ici) > 2 for ici in sp[10]) for sp in page['especes'])
    especes = len(page['especes'])

    def dates(j):
        return formater_date(j, 'fr'), formater_date(j, 'en')

    chiffres = [
        ('Espèces', 'Species', nombre(especes), f'{nombre(total)} observations', f'{nombre(total)} sightings'),
        ('Photographiées', 'Photographed', nombre(photographiees),
         *[f'{100 * photographiees / especes:.0f}{e}' for e in (' % de la liste', '% of the list')]),
        ('Listes', 'Checklists', nombre(len(page['listes'])), f'{nombre(len(jours))} jours', f'{nombre(len(jours))} days'),
        ('Lieux', 'Places', nombre(len(page['lieux'])), f"{len(page['pays'])} pays", f"{len(page['pays'])} countries"),
        ('Première liste', 'First checklist', jours[0][:4], *dates(jours[0])),
        ('Individus comptés', 'Birds counted', nombre(int(individus or 0)), '', ''),
        ('Meilleure journée', 'Best day', f'{n_jour}', *dates(jour)),
        ('Meilleure année', 'Best year', f'{n_annee}', annee, annee),
        ('Jours de suite', 'Days in a row', f'{meilleure[1]}',
         f'dès le {dates(meilleure[0])[0]}', f'from {dates(meilleure[0])[1]}'),
        ('La plus vue', 'Most often seen', nombre(commune['listes']), commune['nom_fr'], commune['nom_en']),
        ('Lieu le plus visité', 'Most visited', nombre(n_visite), *[nettoyer_nom_lieu(visite)] * 2),
        ('Lieu le plus riche', 'Richest place', nombre(n_riche), *[nettoyer_nom_lieu(riche)] * 2),
    ]
    nouvelles = {}
    for sp in page['especes']:
        if sp[6] is not None:
            a = int(page['listes'][sp[6]][1][:4])
            nouvelles[a] = nouvelles.get(a, 0) + 1
    annees = [(a, nouvelles.get(a, 0)) for a in range(min(nouvelles), max(nouvelles) + 1)]
    return chiffres, annees


def generer(menu, traductions_file, auteur):
    """lifelist_fr.html, lifelist_en.html et lifelist_data.json"""
    traductions = charger_traductions_lieux(traductions_file)
    try:
        with open('species_list_feed_data.json', encoding='utf-8') as f:
            vedettes = {e['sci']: e['photos'][0]['ml'] for e in json.load(f)['especes']}
    except FileNotFoundError:
        vedettes = {}
    db = donnees.base().connecter()
    try:
        page = lire(db, traductions, vedettes)
        chiffres, annees = resumer(db, page, traductions)
    finally:
        db.close()
    with open('lifelist_data.json', 'w', encoding='utf-8') as f:
        json.dump(page, f, ensure_ascii=False, separators=(',', ':'))
    modele = Environment(loader=FileSystemLoader('.')).get_template('lifelist_template.html')
    for lang in ('fr', 'en'):
        with open(f'lifelist_{lang}.html', 'w', encoding='utf-8') as f:
            f.write(modele.render(lang=lang, menu=menu, chiffres=chiffres, annees=annees, auteur=auteur,
                                  maximum=max(n for _, n in annees)))
    print(f"   ✓ lifelist_fr.html / lifelist_en.html ({len(page['especes'])} espèces, {len(page['lieux'])} lieux)")
