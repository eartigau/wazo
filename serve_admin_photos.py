#!/usr/bin/env python3
"""
La page admin (admin_photos.html) et ce qu'elle demande : les photos du site,
leur statut (favorite, acceptée, rejetée), la photo qui représente chaque espèce
et le cadre des vignettes. Chaque changement va tout de suite dans la base
ebird-db ; Publier (dans la page, ou en quittant s'il reste des changements)
refait les vignettes et les pages, et pousse le site sur GitHub.

    wazo_photos                              (dans le terminal, voir ~/.zsh_claude.zsh)
    python serve_admin_photos.py [--port 8766] [--sans-publier]

    GET  /api/photos      tout, espèce par espèce
    GET  /api/etat        où en est la publication, ce qui reste à publier
    POST /api/publier
    POST /api/statut      {ml: 'best', 'include' ou 'reject'}
    POST /api/vignette    {ml, couverture: true ou false} ou {ml, cadre: [gauche, haut,
                          largeur, hauteur] ou null}, en fractions de la photo
    (ces deux-là rendent les espèces changées)
"""

import argparse
import json
import signal
import subprocess
import sys
import threading
import time
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import cadrer
import donnees
from generate_gallery import est_taxon_non_identifiable, normaliser_nom_commun, normaliser_nom_scientifique

ICI = Path(__file__).resolve().parent
STATUTS = {'best', 'include', 'reject'}


class Catalogue:
    """les photos par espèce, comme sur le site (generate_gallery.get_species_list),
    avec en plus les rejetées et les taxons qui n'ont pas de page"""

    def __init__(self):
        self.verrou = threading.Lock()
        self.a_publier = set()          # les photos changées depuis la dernière publication
        self.relire()

    def relire(self):
        donnees.cadres.cache_clear()
        donnees.vignettes.cache_clear()
        try:
            with open(ICI / cadrer.CADRES_FAITS, encoding='utf-8') as f:
                self.faits = json.load(f)
        except FileNotFoundError:
            self.faits = {}
        self.especes, self.espece_de = {}, {}
        for p in donnees.photos():
            # (un hybride ou un « sp. » n'est d'aucune espèce)
            sci, nom = normaliser_nom_scientifique(p['latin']), normaliser_nom_commun(p['nom'])
            page = not est_taxon_non_identifiable(sci, nom)
            sci = sci if page else p['latin']
            e = self.especes.setdefault(sci, {
                'sci': sci, 'fr': nom, 'en': p['nom_en'] or '', 'famille': p['famille'] or '',
                'ordre': p['ordre'], 'page': page, 'photos': []})
            e['photos'].append({'ml_catalog_number': p['ml'], 'date_raw': p['jour'],
                                'curation_status': p['statut'], 'lieu': p['lieu']})
            self.espece_de[p['ml']] = sci

    def photo(self, p):
        ml = p['ml_catalog_number']
        vu, regle = donnees.cadres().get(ml) or {}, donnees.vignettes().get(ml) or {}
        cadre = cadrer.vignette(ml)
        # (à quel point on est sûr d'avoir trouvé l'oiseau, pour montrer d'abord les
        #   vignettes qui risquent d'être mal cadrées)
        sur = (vu['oiseau'] or 0) * (0.3 + 0.7 * (vu['oeil'] or 0)) if vu.get('boite') else 0
        return {'ml': ml, 'jour': p['date_raw'], 'lieu': p['lieu'], 'statut': p['curation_status'] or '',
                'r': cadrer.rapport(ml), 'c': cadre, 'auto': cadrer.vignette(ml, a_la_main=False),
                'main': bool(regle.get('cadre')), 'choisie': bool(regle.get('couverture')),
                'faite': cadre is not None and self.faits.get(ml) == cadre, 'sur': round(sur, 3)}

    def espece(self, sci):
        e = self.especes[sci]
        photos = sorted(e['photos'], key=lambda p: p['date_raw'], reverse=True)
        photos.sort(key=lambda p: p['curation_status'] != 'best')
        gardees = cadrer.ranger([p for p in photos if p['curation_status'] != 'reject'])
        rejetees = [p for p in photos if p['curation_status'] == 'reject']
        return {**e, 'une': gardees[0]['ml_catalog_number'] if gardees else None,
                'photos': [self.photo(p) for p in gardees + rejetees]}

    def tout(self):
        return [self.espece(sci) for sci in sorted(self.especes, key=lambda s: self.especes[s]['ordre'])]

    def noter_statuts(self, statuts):
        if not statuts or not set(statuts.values()) <= STATUTS or not statuts.keys() <= self.espece_de.keys():
            raise ValueError('photo ou statut inconnu')
        donnees.base().noter_curation(statuts)
        for ml, statut in statuts.items():
            for p in self.especes[self.espece_de[ml]]['photos']:
                if p['ml_catalog_number'] == ml:
                    p['curation_status'] = statut
        self.a_publier.update(statuts)
        return [self.espece(sci) for sci in dict.fromkeys(self.espece_de[ml] for ml in statuts)]

    def noter_vignette(self, demande):
        ml = demande.get('ml')
        if ml not in self.espece_de or not {'couverture', 'cadre'} & demande.keys():
            raise ValueError('photo inconnue, ou rien à régler')
        sci, regles = self.espece_de[ml], donnees.vignettes()
        regle = {'couverture': None, 'cadre': None, **regles.get(ml, {})}
        neufs = {ml: regle}
        if 'cadre' in demande:
            regle['cadre'] = demande['cadre'] and self.verifier(ml, demande['cadre'])
        if 'couverture' in demande:
            regle['couverture'] = bool(demande['couverture'])
            # (une seule photo par espèce)
            for p in self.especes[sci]['photos']:
                autre = p['ml_catalog_number']
                if autre != ml and regles.get(autre, {}).get('couverture'):
                    neufs[autre] = {**regles[autre], 'couverture': False}
        donnees.base().noter_vignettes(neufs)
        donnees.vignettes.cache_clear()
        self.a_publier.add(ml)
        return [self.espece(sci)]

    @staticmethod
    def verifier(ml, cadre):
        gauche, haut, largeur, hauteur = (float(v) for v in cadre)
        forme = largeur * cadrer.rapport(ml) / hauteur
        if not (0 <= gauche and 0 <= haut and 0.05 <= largeur and gauche + largeur <= 1.001
                and haut + hauteur <= 1.001 and abs(forme / cadrer.FORME - 1) < 0.02):
            raise ValueError(f'cadre impossible : {cadre}')
        return [round(v, 4) for v in (gauche, haut, min(largeur, 1 - gauche), min(hauteur, 1 - haut))]


class Publication:
    """refaire le site (vignettes et pages) et le pousser sur GitHub"""

    def __init__(self, catalogue):
        self.catalogue = catalogue
        self.verrou = threading.Lock()
        self.etape, self.message, self.debut = '', '', 0

    def etat(self):
        return {'etape': self.etape, 'message': self.message, 'a_publier': len(self.catalogue.a_publier),
                'secondes': round(time.time() - self.debut) if self.etape in ('pages', 'envoi') else 0}

    @staticmethod
    def commande(*mots):
        fait = subprocess.run(mots, cwd=ICI, capture_output=True, text=True)
        if fait.returncode:
            lignes = (fait.stdout + fait.stderr).strip().splitlines()
            raise RuntimeError('\n'.join(lignes[-6:]) or f'{mots[0]} : code {fait.returncode}')
        return fait.stdout

    def publier(self):
        """vrai si tout est parti ; ce qui change pendant ce temps reste à publier"""
        if not self.verrou.acquire(blocking=False):
            return False
        try:
            with self.catalogue.verrou:
                partis, self.catalogue.a_publier = self.catalogue.a_publier, set()
            self.debut, self.message = time.time(), ''
            try:
                self.etape = 'pages'
                self.commande(sys.executable, 'generer_tout.py')
                self.etape = 'envoi'
                # (wazopy/ n'est pas du site : son code en chantier n'est pas emporté)
                self.commande('git', 'add', '-A', '--', '.', ':(exclude)wazopy')
                if self.commande('git', 'diff', '--cached', '--name-only').strip():
                    self.commande('git', 'commit', '-q', '-m', 'Photos choisies et vignettes recadrées')
                self.commande('git', 'push', '-q')
                self.etape = 'fini'
            except Exception as erreur:
                self.catalogue.a_publier |= partis
                self.etape, self.message = 'erreur', str(erreur)
            return self.etape == 'fini'
        finally:
            self.verrou.release()


class Page(SimpleHTTPRequestHandler):
    def __init__(self, *args, catalogue, publication, **kwargs):
        self.catalogue, self.publication = catalogue, publication
        super().__init__(*args, directory=str(ICI), **kwargs)

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass                        # (la page est partie avant la fin de la réponse)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def d_ici(self):
        """la demande vient de cette page, pas d'un autre site ouvert dans le navigateur"""
        port = self.server.server_address[1]
        hote = self.headers.get('Host', '')
        return (hote in (f'127.0.0.1:{port}', f'localhost:{port}')
                and self.headers.get('Origin') in (None, f'http://{hote}'))

    def repondre(self, code, contenu):
        corps = json.dumps(contenu, ensure_ascii=False, separators=(',', ':')).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def do_GET(self):
        if self.path not in ('/api/photos', '/api/etat'):
            super().do_GET()
        elif not self.d_ici():
            self.repondre(403, {'erreur': 'demande venue d\'ailleurs'})
        elif self.path == '/api/etat':
            self.repondre(200, self.publication.etat())
        else:
            with self.catalogue.verrou:
                self.catalogue.relire()
                self.repondre(200, self.catalogue.tout())

    def do_POST(self):
        if not self.d_ici():
            return self.repondre(403, {'erreur': 'demande venue d\'ailleurs'})
        if self.path == '/api/publier':
            if self.publication.verrou.locked():
                return self.repondre(409, {'erreur': 'une publication est déjà en cours'})
            self.publication.etape, self.publication.debut = 'pages', time.time()
            threading.Thread(target=self.publication.publier).start()
            return self.repondre(202, self.publication.etat())
        faire = {'/api/statut': self.catalogue.noter_statuts,
                 '/api/vignette': self.catalogue.noter_vignette}.get(self.path)
        if not faire:
            return self.repondre(404, {'erreur': 'adresse inconnue'})
        try:
            demande = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)))
            if not isinstance(demande, dict):
                raise ValueError('un objet est attendu')
            with self.catalogue.verrou:
                especes = faire(demande)
        except (ValueError, TypeError, ZeroDivisionError) as erreur:
            return self.repondre(400, {'erreur': str(erreur)})
        self.repondre(200, especes)

    def log_message(self, *args):
        pass


class Arret(Exception):
    """arrêté de l'extérieur (kill) : les choix sont gardés, rien n'est publié"""


def arreter(*_):
    raise Arret


def servir(port=8766, publier=True, ouvrir=True):
    """la page, jusqu'à Entrée (ou Ctrl-C) ; publier : pousser alors ce qui ne l'est pas"""
    catalogue = Catalogue()
    publication = Publication(catalogue)
    serveur = ThreadingHTTPServer(('127.0.0.1', port), partial(Page, catalogue=catalogue, publication=publication))
    serveur.daemon_threads = True
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    adresse = f'http://127.0.0.1:{port}/admin_photos.html'
    print(f'📷 {adresse}', flush=True)
    signal.signal(signal.SIGTERM, arreter)
    if ouvrir:
        webbrowser.open(adresse)
    try:
        if sys.stdin.isatty():
            input('   Entrée pour terminer'
                  + (' (ce qui n\'est pas encore publié le sera).\n' if publier else '.\n'))
        else:
            threading.Event().wait()
    except (KeyboardInterrupt, EOFError):
        print()
    except Arret:
        publier = False
    serveur.shutdown()
    with publication.verrou:            # (une publication en cours finit d'abord)
        pass
    if not catalogue.a_publier:
        return
    if not publier:
        donnees.base().envoyer('Photos choisies et cadres du site')
        return
    n = len(catalogue.a_publier)
    print(f'🚀 Publication ({n} photo{"s" if n > 1 else ""} changée{"s" if n > 1 else ""})...', flush=True)
    if publication.publier():
        print('✅ Poussé sur GitHub ; en ligne dans une minute ou deux.')
    else:
        print(f'❌ Pas publié (vos choix sont gardés) :\n{publication.message}')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description='Choisir les photos du site et leurs cadres.')
    p.add_argument('--port', type=int, default=8766)
    p.add_argument('--sans-publier', action='store_true', help='Garder les choix, sans pousser le site en quittant.')
    p.add_argument('--sans-ouvrir', action='store_true', help="Ne pas ouvrir le navigateur.")
    args = p.parse_args()
    servir(args.port, not args.sans_publier, not args.sans_ouvrir)
