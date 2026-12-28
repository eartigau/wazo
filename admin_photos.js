// admin_photos.js : choisir les photos du site (voir serve_admin_photos.py pour ce que le
// serveur demande et rend). Chaque geste est gardé tout de suite dans la base.

(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const grille = $('grille'), editeur = $('editeur'), boite = $('photo'), cadreEl = $('cadre');
    const STATUTS = { best: '★', include: '✓', reject: '✗' };
    const FILTRES = {
        especes: { '': 'Toutes', main: 'Réglées à la main', neuve: 'Avec des nouvelles' },
        photos: { '': 'Toutes', best: '★ Favorites', include: '✓ Acceptées', reject: '✗ Rejetées', neuve: 'Nouvelles' }
    };
    const LOT = 150;
    const PLUS_PETIT = 0.1;         // un cadre plus étroit serait flou

    let especes = new Map();        // nom latin -> espèce, dans l'ordre du site
    let espece_de = new Map();      // numéro ML -> nom latin
    let vue = 'especes', filtre = '';
    let liste = [], montres = 0;    // ce qui est dans la grille : des noms latins, ou des numéros

    const photoDe = ml => especes.get(espece_de.get(ml)).photos.find(p => p.ml === ml);
    const neuves = sp => sp.photos.filter(p => !p.statut).length;
    const reglee = sp => sp.photos.some(p => p.main || p.choisie);

    // --------------------------------------------------------------- le serveur

    let file = Promise.resolve(), en_cours = 0;

    function dire(texte, mal) {
        for (const el of [$('etat'), $('etat2')]) {
            el.textContent = texte;
            el.classList.toggle('mal', !!mal);
        }
    }

    // Les demandes partent l'une après l'autre ; la réponse donne les espèces changées
    function garder(adresse, demande) {
        en_cours++;
        dire('Enregistrement…');
        file = file.then(async () => {
            let erreur = '';
            try {
                const reponse = await fetch(adresse, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(demande)
                });
                const recu = await reponse.json();
                if (reponse.ok) recu.forEach(sp => especes.set(sp.sci, sp));
                else erreur = recu.erreur;
                en_cours--;
                if (reponse.ok) recu.forEach(rafraichir);
            } catch {
                en_cours--;
                erreur = 'le serveur ne répond plus, relancez wazo_photos';
            }
            if (erreur) dire(`Pas enregistré : ${erreur}`, true);
            else if (!en_cours) dire(`Enregistré à ${new Date().toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}`);
            compter();
            if (!en_cours && !$('publier').disabled) suivre();
            if (editeur.open && !en_cours && !geste) regler();
        });
        return file;
    }

    // --------------------------------------------------------------- la grille

    function image(p, largeur) {
        return p.faite ? vignetteFaite(p.ml, p.c, largeur, '') : vignette(p.ml, p.c, largeur, '');
    }

    function carteEspece(sci) {
        const sp = especes.get(sci), p = sp.photos.find(q => q.ml === sp.une), n = neuves(sp);
        const gardees = sp.photos.filter(q => q.statut !== 'reject').length;
        return `<div class="carte${p ? '' : ' reject'}" data-cle="${html(sci)}"><button type="button" class="ouvrir">` +
            `<span class="card-image-wrapper">${image(p || sp.photos[0], 150)}<span class="marques">` +
            (reglee(sp) ? '<span class="main">réglée</span>' : '') + (n ? `<span class="neuve">${n} nouv.</span>` : '') +
            `</span></span><span class="textes"><strong title="${html(sp.fr)}">${html(sp.fr)}</strong>` +
            `<small>${p ? `${gardees} photo${gardees > 1 ? 's' : ''}` : 'aucune photo gardée'} · ${html(sp.famille)}</small></span></button></div>`;
    }

    function boutons(statut) {
        return Object.entries(STATUTS).map(([s, signe]) =>
            `<button type="button" data-statut="${s}" class="${s === statut ? 'ici' : ''}" title="${
                { best: 'Favorite', include: 'Acceptée', reject: 'Rejetée' }[s]}">${signe}</button>`).join('');
    }

    function cartePhoto(ml) {
        const p = photoDe(ml), sp = especes.get(espece_de.get(ml));
        return `<div class="carte ${p.statut}" data-cle="${ml}"><button type="button" class="ouvrir">` +
            `<span class="card-image-wrapper">${image(p, 150)}<span class="marques">` +
            (sp.une === ml && sp.photos.length > 1 ? '<span class="main">espèce</span>' : '') +
            (p.statut ? '' : '<span class="neuve">nouvelle</span>') +
            `</span></span><span class="textes"><strong title="${html(sp.fr)}">${html(sp.fr)}</strong>` +
            `<small title="${html(p.lieu)}">${p.jour} · ${html(p.lieu)}</small></span></button>` +
            `<div class="statuts">${boutons(p.statut)}</div></div>`;
    }

    const carte = cle => (vue === 'especes' ? carteEspece(cle) : cartePhoto(cle));
    const carteAffichee = cle => grille.querySelector(`[data-cle="${CSS.escape(cle)}"]`);

    function rafraichir(sp) {
        for (const cle of vue === 'especes' ? [sp.sci] : sp.photos.map(p => p.ml)) {
            const el = carteAffichee(cle);
            if (el) el.outerHTML = carte(cle);
        }
    }

    function compter() {
        const toutes = [...especes.values()], photos = toutes.flatMap(sp => sp.photos);
        const pages = toutes.filter(sp => sp.page);
        $('vues').children[0].lastChild.textContent = pages.length;
        $('vues').children[1].lastChild.textContent = photos.length;
        const n = vue === 'especes'
            ? { main: pages.filter(reglee).length, neuve: pages.filter(neuves).length }
            : { best: 0, include: 0, reject: 0, neuve: 0 };
        if (vue === 'photos') photos.forEach(p => n[p.statut || 'neuve']++);
        for (const b of $('filtres').children) b.lastChild.textContent = b.dataset.filtre ? n[b.dataset.filtre] : '';
        const reste = vue === 'photos' && filtre === 'neuve' ? liste.filter(ml => !photoDe(ml).statut).length : 0;
        $('accepter').hidden = !reste;
        $('accepter').textContent = `Accepter les ${reste} restantes`;
    }

    function chercher() {
        const mots = sansAccents($('chercher').value).split(/\s+/).filter(Boolean);
        const dit = texte => { const t = sansAccents(texte); return mots.every(m => t.includes(m)); };
        const deLui = sp => `${sp.fr} ${sp.en} ${sp.sci} ${sp.famille}`;
        if (vue === 'especes') {
            const tout = [...especes.values()].filter(sp => sp.page && (!filtre || (filtre === 'main' ? reglee(sp) : neuves(sp)))
                && (!mots.length || dit(`${deLui(sp)} ${sp.photos.map(p => p.ml).join(' ')}`)));
            if ($('tri').firstElementChild.value === 'sur') {
                const sur = sp => { const p = sp.photos.find(q => q.ml === sp.une); return !p || p.main ? 9 : p.sur; };
                tout.sort((a, b) => sur(a) - sur(b));
            }
            liste = tout.map(sp => sp.sci);
        } else {
            liste = [...especes.values()].flatMap(sp => sp.photos.filter(p =>
                (!filtre || (p.statut || 'neuve') === filtre) && (!mots.length || dit(`${deLui(sp)} ${p.lieu} ${p.jour} ${p.ml}`))))
                .sort((a, b) => (a.jour < b.jour ? 1 : a.jour > b.jour ? -1 : 0)).map(p => p.ml);
        }
        grille.innerHTML = liste.length ? '' : '<p class="message">Rien à montrer ici.</p>';
        montres = 0;
        ajouter();
        compter();
    }

    function ajouter() {
        if (montres >= liste.length) return;
        grille.insertAdjacentHTML('beforeend', liste.slice(montres, montres + LOT).map(carte).join(''));
        montres += LOT;
    }

    function choisirVue(v) {
        vue = v;
        filtre = '';
        for (const b of $('vues').children) b.classList.toggle('ici', b.dataset.vue === v);
        $('filtres').innerHTML = Object.entries(FILTRES[v]).map(([cle, nom]) =>
            `<button type="button" data-filtre="${cle}" class="${cle ? '' : 'ici'}">${nom} <i></i></button>`).join('');
        $('tri').hidden = v !== 'especes';
        scrollTo(0, 0);
        chercher();
    }

    $('vues').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) choisirVue(b.dataset.vue); });
    $('filtres').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        filtre = b.dataset.filtre;
        for (const autre of $('filtres').children) autre.classList.toggle('ici', autre === b);
        chercher();
    });
    $('chercher').addEventListener('input', chercher);
    $('tri').addEventListener('change', chercher);
    $('accepter').addEventListener('click', () => garder('/api/statut',
        Object.fromEntries(liste.filter(ml => !photoDe(ml).statut).map(ml => [ml, 'include']))));
    grille.addEventListener('click', (e) => {
        const el = e.target.closest('.carte');
        if (!el) return;
        const cle = el.dataset.cle, bouton = e.target.closest('[data-statut]');
        if (bouton) garder('/api/statut', { [cle]: bouton.dataset.statut });
        else if (e.target.closest('.ouvrir')) ouvrir(cle);
    });
    new IntersectionObserver((vus) => { if (vus[0].isIntersecting) ajouter(); }, { rootMargin: '1200px' }).observe($('suite'));

    // --------------------------------------------------------------- régler une photo

    let ici = null;                 // {sci, ml} : la photo dans l'éditeur
    let cadre = null, geste = null; // son cadre à l'écran, le geste en cours sur lui
    let attente = null;             // la molette : gardé quand elle s'arrête

    function ouvrir(cle) {
        const sci = vue === 'especes' ? cle : espece_de.get(cle);
        const sp = especes.get(sci);
        ici = { sci, ml: vue === 'especes' ? sp.une || sp.photos[0].ml : cle };
        editeur.showModal();
        regler();
    }

    function aller(sci, ml) {
        finirMolette();
        ici = { sci, ml };
        regler();
    }

    function regler() {
        const sp = especes.get(ici.sci), p = photoDe(ici.ml), une = sp.une === p.ml;
        $('nom').textContent = sp.fr;
        $('latin').textContent = sp.sci;
        $('details').innerHTML = `${p.jour} · ${html(p.lieu)} <a href="https://macaulaylibrary.org/asset/${p.ml}" target="_blank">ML${p.ml}</a>`;
        const src = `${CDN}${p.ml}/1200`;
        for (const img of [boite.firstElementChild, $('apercu').firstElementChild]) if (img.src !== src) img.src = src;
        cadre = borner(p.c || [0, 0, 1, 1], p.r);
        placer();

        const c = $('couverture');
        c.classList.toggle('ici', une);
        c.disabled = une && p.choisie || p.statut === 'reject' || !sp.page;
        c.textContent = !sp.page ? 'Pas de page pour ce taxon'
            : une ? (p.choisie ? "Photo de l'espèce (choisie par vous)" : "Photo de l'espèce (choix automatique)")
                : "En faire la photo de l'espèce";
        $('couverture-auto').hidden = !sp.photos.some(q => q.choisie);
        $('cadre-auto').disabled = !p.main;
        $('cadre-auto').textContent = p.main ? 'Revenir au cadre automatique' : 'Cadre automatique';
        for (const b of $('statuts').children) b.classList.toggle('ici', b.dataset.statut === p.statut);

        const bande = $('bande'), defile = bande.scrollTop, meme = bande.dataset.sci === sp.sci;
        bande.innerHTML = sp.photos.map(q => `<button type="button" class="mini ${q.statut}${q.ml === p.ml ? ' ici' : ''}${q.ml === sp.une ? ' une' : ''}"` +
            ` data-ml="${q.ml}" title="${q.jour} · ${html(q.lieu)}"><span class="card-image-wrapper">${image(q, 84)}</span><span>${STATUTS[q.statut] || ''}</span></button>`).join('');
        bande.dataset.sci = sp.sci;
        bande.scrollTop = meme ? defile : 0;
        bande.querySelector('.ici').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    // Le cadre a la forme d'une vignette : sa largeur (en fraction de la photo) donne sa hauteur
    const hauteur = (l, r) => l * r / FORME_VIGNETTE;
    const entre = (v, a, b) => Math.min(Math.max(v, a), b);

    function borner([g, h, l], r) {
        l = entre(l, PLUS_PETIT, Math.min(1, FORME_VIGNETTE / r));
        const ht = hauteur(l, r);
        return [entre(g, 0, 1 - l), entre(h, 0, 1 - ht), l, ht];
    }

    function placer() {
        const { r } = photoDe(ici.ml), { clientWidth: L, clientHeight: H } = $('scene');
        const l = Math.min(L, H * r);
        boite.style.width = `${l}px`;
        boite.style.height = `${l / r}px`;
        const p = v => `${100 * v}%`, [x, y, w, h] = cadre;
        Object.assign(cadreEl.style, { left: p(x), top: p(y), width: p(w), height: p(h) });
        Object.assign($('apercu').firstElementChild.style,
            { width: p(1 / w), height: p(1 / h), left: p(-x / w), top: p(-y / h) });
    }

    function garderCadre() {
        garder('/api/vignette', { ml: ici.ml, cadre: cadre.map(v => Math.round(v * 1e4) / 1e4) });
    }

    function finirMolette() {
        if (!attente) return;
        clearTimeout(attente);
        attente = null;
        garderCadre();
    }

    function agrandir(facteur) {
        const { r } = photoDe(ici.ml), [x, y, w, h] = cadre, l = entre(w * facteur, PLUS_PETIT, Math.min(1, FORME_VIGNETTE / r));
        cadre = borner([x + (w - l) / 2, y + (h - hauteur(l, r)) / 2, l], r);
        placer();
        clearTimeout(attente);
        attente = setTimeout(finirMolette, 400);
    }

    boite.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        finirMolette();
        const { r } = photoDe(ici.ml), zone = boite.getBoundingClientRect();
        const ou = ev => [(ev.clientX - zone.left) / zone.width, (ev.clientY - zone.top) / zone.height];
        const [px, py] = ou(e), coin = e.target.dataset.coin, avant = cadre.join();
        if (!coin && e.target !== cadreEl) cadre = borner([px - cadre[2] / 2, py - cadre[3] / 2, cadre[2]], r);
        const [x, y, w, h] = cadre;
        geste = (ev) => {
            const [qx, qy] = ou(ev);
            if (!coin) {
                cadre = borner([x + qx - px, y + qy - py, w], r);
            } else {
                // le coin opposé ne bouge pas
                const gauche = coin[1] === 'g', haut = coin[0] === 'h';
                const ax = gauche ? x + w : x, ay = haut ? y + h : y;
                const place = Math.min(gauche ? ax : 1 - ax, (haut ? ay : 1 - ay) * FORME_VIGNETTE / r);
                const l = Math.max(Math.min(Math.max((gauche ? ax - qx : qx - ax), (haut ? ay - qy : qy - ay) * FORME_VIGNETTE / r), place), PLUS_PETIT);
                cadre = borner([gauche ? ax - l : ax, haut ? ay - hauteur(l, r) : ay, l], r);
            }
            placer();
        };
        placer();
        boite.setPointerCapture(e.pointerId);
        const finir = () => {
            boite.removeEventListener('pointermove', geste);
            boite.removeEventListener('pointerup', finir);
            boite.removeEventListener('pointercancel', finir);
            geste = null;
            if (cadre.join() !== avant) garderCadre();
        };
        boite.addEventListener('pointermove', geste);
        boite.addEventListener('pointerup', finir);
        boite.addEventListener('pointercancel', finir);
        e.preventDefault();
    });
    $('scene').addEventListener('wheel', (e) => {
        e.preventDefault();
        if (!geste) agrandir(Math.exp(entre(e.deltaY, -60, 60) * 0.003));
    }, { passive: false });
    new ResizeObserver(() => { if (editeur.open && !geste) placer(); }).observe($('scene'));

    const enFaire = () => { if (!$('couverture').disabled) garder('/api/vignette', { ml: ici.ml, couverture: true }); };
    const statuer = statut => garder('/api/statut', { [ici.ml]: statut });
    const cadreAuto = () => {
        clearTimeout(attente);
        attente = null;
        if (photoDe(ici.ml).main || en_cours) garder('/api/vignette', { ml: ici.ml, cadre: null });
        else regler();
    };

    function voisine(pas) {
        const { photos } = especes.get(ici.sci), i = photos.findIndex(p => p.ml === ici.ml) + pas;
        if (photos[i]) aller(ici.sci, photos[i].ml);
    }

    function autreEspece(pas) {
        const suite = vue === 'especes' ? liste : [...new Set(liste.map(ml => espece_de.get(ml)))];
        const sp = especes.get(suite[suite.indexOf(ici.sci) + pas]);
        if (sp) aller(sp.sci, sp.une || sp.photos[0].ml);
    }

    $('couverture').addEventListener('click', enFaire);
    $('couverture-auto').addEventListener('click', () => {
        const p = especes.get(ici.sci).photos.find(q => q.choisie);
        if (p) garder('/api/vignette', { ml: p.ml, couverture: false });
    });
    $('cadre-auto').addEventListener('click', cadreAuto);
    $('statuts').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) statuer(b.dataset.statut); });
    $('bande').addEventListener('click', (e) => { const b = e.target.closest('.mini'); if (b) aller(ici.sci, b.dataset.ml); });
    $('fermer').addEventListener('click', () => editeur.close());
    editeur.addEventListener('close', () => {
        finirMolette();
        while (montres < liste.length && !carteAffichee(vue === 'especes' ? ici.sci : ici.ml)
            && liste.indexOf(vue === 'especes' ? ici.sci : ici.ml) >= montres) ajouter();
        const el = carteAffichee(vue === 'especes' ? ici.sci : ici.ml);
        if (!el) return;
        el.scrollIntoView({ block: 'nearest' });
        el.classList.add('montree');
        setTimeout(() => el.classList.remove('montree'), 1500);
    });
    // (sur la page entière : la bande redessinée perd le focus)
    document.addEventListener('keydown', (e) => {
        if (!editeur.open || e.metaKey || e.ctrlKey || e.altKey) return;
        const faire = {
            ArrowLeft: () => voisine(-1), ArrowRight: () => voisine(1), ArrowUp: () => autreEspece(-1), ArrowDown: () => autreEspece(1),
            e: enFaire, f: () => statuer('best'), a: () => statuer('include'), x: () => statuer('reject'), r: cadreAuto,
            '+': () => agrandir(0.93), '=': () => agrandir(0.93), '-': () => agrandir(1 / 0.93)
        }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
        if (!faire) return;
        e.preventDefault();
        faire();
    });
    window.addEventListener('beforeunload', (e) => { finirMolette(); if (en_cours) e.preventDefault(); });

    // --------------------------------------------------------------- publier

    let suivi = null;

    function montrerPublication(e) {
        const b = $('publier'), encours = e.etape === 'pages' || e.etape === 'envoi';
        b.disabled = encours;
        b.classList.toggle('oui', !encours && e.a_publier > 0);
        b.textContent = e.etape === 'pages' ? `Vignettes et pages… ${e.secondes} s`
            : e.etape === 'envoi' ? `Envoi à GitHub… ${e.secondes} s` : e.a_publier ? `Publier (${e.a_publier})` : 'Publier';
        $('echec').hidden = e.etape !== 'erreur';
        $('echec').textContent = `Pas publié, vos choix sont gardés :\n${e.message}`;
        return encours;
    }

    async function suivre(etait) {
        clearTimeout(suivi);
        let e;
        try {
            e = await (await fetch('/api/etat')).json();
        } catch {
            return;
        }
        const encours = montrerPublication(e);
        if (encours) suivi = setTimeout(() => suivre(true), 1000);
        else if (etait && e.etape === 'fini') {
            dire('Poussé sur GitHub, en ligne dans une minute ou deux');
            await charger();            // (les vignettes refaites)
            if (editeur.open) regler();
            else [...especes.values()].forEach(rafraichir);
        }
    }

    $('publier').addEventListener('click', async () => {
        finirMolette();
        await file;
        const reponse = await fetch('/api/publier', { method: 'POST' }).catch(() => null);
        if (!reponse) return dire('Pas publié : le serveur ne répond plus, relancez wazo_photos', true);
        suivre(true);
    });

    // --------------------------------------------------------------- au départ

    async function charger() {
        const reponse = await fetch('/api/photos');
        if (!reponse.ok) throw new Error(reponse.status);
        const recues = await reponse.json();
        especes = new Map(recues.map(sp => [sp.sci, sp]));
        espece_de = new Map(recues.flatMap(sp => sp.photos.map(p => [p.ml, sp.sci])));
    }

    grille.innerHTML = '<p class="message">Chargement…</p>';
    charger().then(() => {
        choisirVue('especes');
        suivre();
    }).catch(() => {
        grille.innerHTML = '<p class="message">Cette page marche sur l\'ordinateur où sont les données du site : ' +
            'tapez <code>wazo_photos</code> dans le terminal.</p>';
    });
})();
