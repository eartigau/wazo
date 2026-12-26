// photo.js : la page par photo (gallery_feed_template.html)
//
// Une rangée par espèce (on défile de haut en bas), et dans chaque rangée ses photos (de
// gauche à droite). Au clavier : ← → les photos, ↑ ↓ les espèces, espace la suite, i la
// fiche, Échap le retour. L'adresse suit la photo affichée (?photo=<numéro ML>), on peut
// donc la copier ; ?s=<rang de l'espèce>, l'adresse d'avant, marche encore.

(function () {
    'use strict';

    const fr = PAGE.lang === 'fr';
    const $ = id => document.getElementById(id);
    const ecran = $('ecran'), flux = $('flux'), fiche = $('fiche');
    const calme = window.matchMedia('(prefers-reduced-motion: reduce)');
    const VOISINES = 2;         // rangées gardées remplies de part et d'autre de l'espèce affichée

    let especes = [], lieux = [], rangees = [];
    let ici = null;             // {e, p} : l'espèce et la photo affichées
    let cible = null;           // où l'on va, pendant le défilement (touches répétées)
    let fige = false;           // l'écran change de taille : les défilements ne comptent pas
    let fiches = null;          // especes.json

    // ------------------------------------------------------------------ textes

    const nom = sp => (fr ? sp.fr : sp.en);

    function date(iso) {
        const [a, m, j] = iso.split('-').map(Number);
        const texte = new Date(a, m - 1, j).toLocaleDateString(fr ? 'fr-CA' : 'en-CA',
            { day: 'numeric', month: 'long', year: 'numeric' });
        return fr ? texte.replace(/^1 /, '1er ') : texte;
    }

    // « Lieu, Pays » : le nom court du lieu et la fin du nom complet
    function lieuEtPays([court, enFr, enEn]) {
        const complet = fr ? enFr : enEn;
        const pays = complet.split(',').pop().trim();
        return court && pays && court !== pays ? `${court}, ${pays}` : court || pays;
    }

    // ------------------------------------------------------------- les rangées

    // Le contenu d'une rangée : les photos (vides jusqu'à ce qu'on s'en approche), la légende
    // et la bande des autres photos
    function remplir(e) {
        const rangee = rangees[e], sp = especes[e];
        if (!rangee || rangee.firstChild) return;
        rangee.innerHTML =
            `<div class="piste">${'<div class="vue"></div>'.repeat(sp.photos.length)}</div>` +
            `<div class="legende"><div class="textes"><div><span class="nom">${html(nom(sp))}</span>` +
            `<span class="latin">${html(sp.sci)}</span></div><div class="lieu"></div></div>` +
            (sp.photos.length > 1 ? `<div class="bande">${sp.photos.map((ph, p) =>
                `<button type="button" class="mini" data-p="${p}" aria-label="Photo ${p + 1}">` +
                `<span class="card-image-wrapper">${vignette(ph.ml, ph.c, 68, '')}</span></button>`).join('')}</div>` : '') +
            '</div>';
        rangee.classList.toggle('seule', sp.photos.length === 1);
        const piste = rangee.firstChild;
        piste.scrollLeft = sp.p * piste.clientWidth;
        piste.addEventListener('scroll', () => {
            if (fige || !ici) return;
            preparer();
            const p = Math.round(piste.scrollLeft / piste.clientWidth);
            if (p === sp.p || !sp.photos[p]) return;
            sp.p = p;
            legender(e);
            if (e === ici.e) afficher(e, p);
        }, { passive: true });
        rangee.addEventListener('click', (evenement) => {
            const mini = evenement.target.closest('.mini');
            if (mini) aller(e, Number(mini.dataset.p));
            if (evenement.target.closest('.chant')) ouvrirFiche('sons');
        });
        legender(e);
        chanter(e);
    }

    // Lieu, date et place dans la bande, pour la photo en cours de cette espèce
    function legender(e) {
        const rangee = rangees[e], sp = especes[e], photo = sp.photos[sp.p];
        if (!rangee.firstChild) return;
        rangee.style.setProperty('--r', photo.r);
        rangee.querySelector('.lieu').textContent =
            [lieuEtPays(lieux[photo.l]), photo.d && date(photo.d)].filter(Boolean).join(' · ');
        const bande = rangee.querySelector('.bande');
        if (!bande) return;
        bande.querySelectorAll('.mini').forEach((mini, p) => mini.classList.toggle('ici', p === sp.p));
        const mini = bande.children[sp.p];
        bande.scrollLeft = mini.offsetLeft - bande.offsetLeft - (bande.clientWidth - mini.offsetWidth) / 2;
    }

    // Le bouton « chant », pour les espèces enregistrées (une fois les fiches arrivées)
    function chanter(e) {
        const textes = rangees[e].querySelector('.textes > div');
        const trouvee = fiches && fiches[especes[e].sci];
        if (!textes || !trouvee || !trouvee.sons || textes.querySelector('.chant')) return;
        textes.insertAdjacentHTML('beforeend', `<button type="button" class="chant">♪ ${fr ? 'chant' : 'song'}</button>`);
    }

    // La photo dans sa case, à la finesse que demande l'écran
    function charger(e, p) {
        const sp = especes[e], photo = sp && sp.photos[p];
        if (!photo) return;
        remplir(e);
        const vue = rangees[e].firstChild.children[p];
        if (vue.firstChild) return;
        const img = document.createElement('img');
        img.alt = nom(sp);
        img.decoding = 'async';
        img.style.backgroundImage = `url(${CDN}${photo.ml}/320)`;
        vue.appendChild(img);
        img.onload = () => { img.style.backgroundImage = 'none'; };
        img.onerror = () => {               // (une taille refusée : la version de 1200 pixels)
            img.onerror = null;
            img.removeAttribute('srcset');
            img.src = `${CDN}${photo.ml}/1200`;
        };
        img.sizes = `${Math.ceil(Math.min(img.clientWidth, img.clientHeight * photo.r))}px`;
        img.srcset = tailles(photo.ml, photo.r, [640, 900, 1200, 1800, 2400]);
    }

    // ---------------------------------------------------------- la photo affichée

    function afficher(e, p) {
        ici = { e, p };
        const sp = especes[e];
        sp.p = p;
        if (cible && cible.e === e && cible.p === p) cible = null;

        charger(e, p);
        preparer();

        $('compte').textContent = `${p + 1} / ${sp.photos.length}`;
        $('compte').style.visibility = sp.photos.length > 1 ? '' : 'hidden';
        $('retour').href = adresseRetour();
        const pas = {
            'photo-': e > 0 || p > 0, 'photo+': e < especes.length - 1 || p < sp.photos.length - 1,
            'espece-': e > 0, 'espece+': e < especes.length - 1
        };
        document.querySelectorAll('[data-pas]').forEach(b => { b.disabled = !pas[b.dataset.pas]; });
        document.title = `${nom(sp)} · ${PAGE.titre}`;
        noterAdresse();
    }

    // Les photos voisines et la fiche, une fois le défilement fini (remplir des rangées
    // pendant qu'il court fait sauter une espèce dans Safari)
    let attentePreparer;
    function preparer() {
        clearTimeout(attentePreparer);
        attentePreparer = setTimeout(() => {
            const { e, p } = ici;
            charger(e, p + 1);
            charger(e, p - 1);
            for (const voisine of [e + 1, e - 1]) {
                if (especes[voisine]) charger(voisine, especes[voisine].p);
            }
            rangees.forEach((rangee, i) => {
                if (rangee.firstChild && Math.abs(i - e) > VOISINES) rangee.textContent = '';
            });
            if (!fiche.hidden) remplirFiche();
        }, 160);
    }

    // (retardé : Safari refuse plus de cent changements d'adresse en trente secondes)
    let attenteAdresse;
    function noterAdresse() {
        clearTimeout(attenteAdresse);
        attenteAdresse = setTimeout(() => {
            history.replaceState(null, '', `?photo=${especes[ici.e].photos[ici.p].ml}`);
        }, 250);
    }

    function adresseRetour() {
        return `${PAGE.retour}?species=${encodeURIComponent(especes[ici.e].sci)}`;
    }

    // La grille d'où l'on vient est encore dans la mémoire du navigateur : y retourner est
    // immédiat, la redemander ne l'est pas. Arrivé d'ailleurs (un lien reçu, un nouvel
    // onglet), on ouvre la grille à l'espèce.
    function revenir() {
        const venu = document.referrer ? new URL(document.referrer) : null;
        const grille = new URL(PAGE.retour, location.href);
        if (!venu || venu.origin + venu.pathname !== grille.origin + grille.pathname
            || venu.searchParams.has('photo') || history.length < 2) {
            location.href = adresseRetour();
            return;
        }
        try {
            sessionStorage.setItem(RETOUR, especes[ici.e].sci);
        } catch { /* stockage interdit : la grille revient où on l'avait laissée */ }
        const secours = setTimeout(() => { location.href = adresseRetour(); }, 1500);
        window.addEventListener('pagehide', () => clearTimeout(secours), { once: true });
        history.back();
    }

    $('retour').addEventListener('click', (evenement) => {
        if (!ici || evenement.metaKey || evenement.ctrlKey || evenement.shiftKey) return;
        evenement.preventDefault();
        revenir();
    });

    // --------------------------------------------------------------- se déplacer

    let attenteCible;
    function aller(e, p, doux = true) {
        const depart = ici || { e: -9, p: 0 };
        // (« même espèce » veut aussi dire que l'écran n'est pas déjà en route vers une autre)
        const meme = e === depart.e && Math.abs(flux.scrollTop - e * flux.clientHeight) < 2;
        const behavior = doux && !calme.matches && (meme ? Math.abs(p - depart.p) <= 3 : Math.abs(e - depart.e) <= 1)
            ? 'smooth' : 'instant';
        cible = { e, p };
        clearTimeout(attenteCible);
        attenteCible = setTimeout(() => { cible = null; }, 900);
        charger(e, p);
        const piste = rangees[e].firstChild;
        if (!meme) {
            especes[e].p = p;
            legender(e);
            piste.scrollTo({ left: p * piste.clientWidth, behavior: 'instant' });
            flux.scrollTo({ top: e * flux.clientHeight, behavior });
        } else {
            piste.scrollTo({ left: p * piste.clientWidth, behavior });
        }
        if (behavior === 'instant') afficher(e, p);
    }

    // Un pas : d'une photo (au bout, l'espèce voisine) ou d'une espèce
    function avancer(pas) {
        let { e, p } = cible || ici;
        if (pas === 'photo+') {
            p += 1;
            if (p >= especes[e].photos.length) { e += 1; p = 0; }
        } else if (pas === 'photo-') {
            p -= 1;
            if (p < 0) { e -= 1; p = especes[e] ? especes[e].photos.length - 1 : 0; }
        } else {
            e += pas === 'espece+' ? 1 : -1;
            p = especes[e] ? especes[e].p : 0;
        }
        if (especes[e]) aller(e, p);
    }

    flux.addEventListener('scroll', () => {
        if (fige || !ici) return;
        preparer();
        const e = Math.round(flux.scrollTop / flux.clientHeight);
        if (especes[e] && e !== ici.e) afficher(e, especes[e].p);
    }, { passive: true });

    document.querySelectorAll('[data-pas]').forEach(b => {
        b.addEventListener('click', () => avancer(b.dataset.pas));
    });

    const TOUCHES = {
        ArrowRight: 'photo+', ArrowLeft: 'photo-', ArrowDown: 'espece+', ArrowUp: 'espece-',
        PageDown: 'espece+', PageUp: 'espece-'
    };

    document.addEventListener('keydown', (evenement) => {
        if (!ici || evenement.metaKey || evenement.ctrlKey || evenement.altKey) return;
        const touche = evenement.key;
        if (touche === 'Escape') {
            if (!$('liste').hidden) fermerListe();
            else if (!fiche.hidden) fermerFiche();
            else revenir();
            return;
        }
        // (dans la liste des espèces ou un lecteur de chant, les touches gardent leur sens)
        if (!$('liste').hidden || evenement.target.closest('input, audio')) return;
        if (touche === ' ') {
            if (evenement.target.closest('button, a')) evenement.target.blur();
            evenement.preventDefault();
            avancer(evenement.shiftKey ? 'photo-' : 'photo+');
        } else if (TOUCHES[touche]) {
            evenement.preventDefault();
            avancer(TOUCHES[touche]);
        } else if (touche === 'i') {
            if (fiche.hidden) ouvrirFiche(); else fermerFiche();
        }
    });

    // Fenêtre redimensionnée, téléphone tourné, fiche ouverte : rester sur la même photo
    new ResizeObserver(() => {
        if (!ici) return;
        fige = true;
        flux.scrollTo({ top: ici.e * flux.clientHeight, behavior: 'instant' });
        rangees.forEach((rangee, e) => {
            const piste = rangee.firstChild;
            if (!piste) return;
            piste.scrollTo({ left: especes[e].p * piste.clientWidth, behavior: 'instant' });
            [...piste.children].forEach((vue, p) => {
                const img = vue.firstChild;
                if (img) img.sizes = `${Math.ceil(Math.min(img.clientWidth, img.clientHeight * especes[e].photos[p].r))}px`;
            });
        });
        clearTimeout(degel);
        degel = setTimeout(() => { fige = false; }, 120);
    }).observe(ecran);
    let degel;

    // ----------------------------------------------------------------- la fiche

    const STATUTS = {
        CR: ['En danger critique', 'Critically endangered'], EN: ['En danger', 'Endangered'],
        VU: ['Vulnérable', 'Vulnerable'], NT: ['Quasi menacée', 'Near threatened'],
        DD: ['Données insuffisantes', 'Data deficient'],
        EW: ["Éteinte à l'état sauvage", 'Extinct in the wild'], EX: ['Éteinte', 'Extinct']
    };

    function ouvrirFiche(ou) {
        fiche.hidden = false;
        document.body.classList.add('avec-fiche');
        $('ouvrirFiche').setAttribute('aria-expanded', 'true');
        remplirFiche().then(() => {
            if (ou === 'sons') $('ficheSons').scrollIntoView({ block: 'start', behavior: calme.matches ? 'auto' : 'smooth' });
        });
    }

    function fermerFiche() {
        fiche.hidden = true;
        document.body.classList.remove('avec-fiche');
        $('ouvrirFiche').setAttribute('aria-expanded', 'false');
        fiche.querySelectorAll('audio').forEach(a => a.pause());
    }

    let demandeFiches;
    function chargerFiches() {
        demandeFiches = demandeFiches || fetch('especes.json').then(r => r.json()).catch(() => ({}))
            .then(recues => {
                fiches = recues;
                rangees.forEach((rangee, e) => { if (rangee.firstChild) chanter(e); });
            });
        return demandeFiches;
    }

    let especeEnFiche = null;
    async function remplirFiche() {
        await chargerFiches();
        const sp = especes[ici.e], photo = sp.photos[ici.p], lieu = lieux[photo.l];
        const vue = fiches[sp.sci];
        const autre = fr ? sp.en : sp.fr;
        $('ficheNom').textContent = nom(sp);
        $('ficheLatin').innerHTML = `<i>${html(sp.sci)}</i>${autre !== nom(sp) ? ` · ${html(autre)}` : ''}`;
        const statut = STATUTS[(sp.iucn || '').split(' ')[0]];
        $('ficheStatut').hidden = !statut;
        if (statut) $('ficheStatut').innerHTML = `<span>${statut[fr ? 0 : 1]} (${fr ? 'UICN' : 'IUCN'})</span>`;
        $('fichePhoto').innerHTML = [html(fr ? lieu[1] : lieu[2]), photo.d && html(date(photo.d)),
            photo.s && `<a href="https://ebird.org/checklist/${photo.s}" target="_blank" rel="noopener">${fr ? 'La liste sur eBird ↗' : 'The checklist on eBird ↗'}</a>`]
            .filter(Boolean).join('<br>');

        $('ficheEspece').hidden = !vue;
        $('ficheEbird').hidden = !vue;
        if (vue) {
            $('fichePremiere').textContent = `${date(vue.d1)}, ${fr ? vue.l_fr : vue.l_en}`;
            $('ficheDerniere').textContent = date(vue.d2);
            $('ficheListes').textContent = vue.n.toLocaleString(fr ? 'fr-CA' : 'en-CA');
            $('ficheEbird').href = `https://ebird.org/species/${vue.code}`;
        }
        if (especeEnFiche !== sp.sci) {
            especeEnFiche = sp.sci;
            remplirSons((vue && vue.sons) || [], sp.sci);
        }
        placerCarte(vue ? vue.pts : [], lieu);
    }

    function remplirSons(sons, sci) {
        $('ficheSons').hidden = !sons.length;
        $('listeSons').innerHTML = sons.slice(0, 3).map(son =>
            `<div class="sound-player" data-duration="${son.t || ''}">` +
            (son.img ? `<div class="sono-wrap"><img class="sono-img" src="${html(son.img)}" alt=""><div class="playhead"></div></div>` : '') +
            `<audio controls preload="none" src="${CDN}${son.ml}/mp3"></audio>` +
            `<div class="sound-meta">${html(fr ? son.fr : son.en)} · ${html(date(son.d))}</div></div>`).join('');
        $('listeSons').querySelectorAll('.sound-player').forEach(initSoundPlayer);
        $('autresSons').innerHTML = sons.length > 3
            ? `<a href="${PAGE.sons}#${sci.replace(' ', '_')}">${fr ? `Les ${sons.length} enregistrements` : `All ${sons.length} recordings`}</a>` : '';
    }

    // La carte (Leaflet n'est demandé qu'à la première ouverture de la fiche)
    let demandeLeaflet, plan, points, epingle;
    function chargerLeaflet() {
        demandeLeaflet = demandeLeaflet || new Promise((oui, non) => {
            const style = document.createElement('link');
            style.rel = 'stylesheet';
            style.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
            const script = document.createElement('script');
            script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
            script.onload = oui;
            script.onerror = non;
            document.head.append(style, script);
        });
        return demandeLeaflet;
    }

    function placerCarte(pts, lieu) {
        chargerLeaflet().then(() => {
            if (fiche.hidden) return;
            if (!plan) {
                plan = L.map('carte', { zoomControl: false, attributionControl: false, preferCanvas: true });
                L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png' +
                    (window.CARTO_KEY ? '?key=' + window.CARTO_KEY : ''), { maxZoom: 12 }).addTo(plan);
                L.control.attribution({ prefix: false }).addAttribution('© OpenStreetMap © Carto').addTo(plan);
                points = L.layerGroup().addTo(plan);
                epingle = L.layerGroup().addTo(plan);
            }
            plan.invalidateSize();
            points.clearLayers();
            epingle.clearLayers();
            const vus = [];
            for (let i = 0; i < pts.length; i += 2) vus.push([pts[i] / 10, pts[i + 1] / 10]);
            vus.forEach(v => L.circleMarker(v, { radius: 3.5, weight: 0, fillColor: '#2d5a27', fillOpacity: .75 }).addTo(points));
            if (lieu[3] !== null && lieu[4] !== null) {
                const v = [lieu[3], lieu[4]];
                L.circleMarker(v, { radius: 6, weight: 2, color: '#fff', fillColor: '#e8791d', fillOpacity: 1 }).addTo(epingle);
                vus.push(v);
            }
            $('carte').hidden = !vus.length;
            if (vus.length) plan.fitBounds(vus, { padding: [18, 18], maxZoom: 6, animate: false });
        }, () => { $('carte').hidden = true; });
    }

    $('ouvrirFiche').addEventListener('click', () => { if (fiche.hidden) ouvrirFiche(); else fermerFiche(); });
    $('fermerFiche').addEventListener('click', fermerFiche);

    // ---------------------------------------------------- la liste des espèces

    function listerNoms() {
        const mots = sansAccents($('chercher').value).trim();
        $('noms').innerHTML = especes.map((sp, e) => (mots && !sansAccents(`${sp.fr}|${sp.en}|${sp.sci}`).includes(mots) ? '' :
            `<button type="button" data-e="${e}"${e === ici.e ? ' class="ici"' : ''}>${html(nom(sp))} <i>${html(sp.sci)}</i></button>`)).join('');
    }

    function ouvrirListe() {
        $('liste').hidden = false;
        $('chercher').value = '';
        listerNoms();
        const courant = $('noms').querySelector('.ici');
        if (courant) courant.scrollIntoView({ block: 'center' });
        if (window.matchMedia('(hover: hover)').matches) $('chercher').focus();
    }

    function fermerListe() {
        $('liste').hidden = true;
        document.activeElement.blur();
    }

    $('ouvrirListe').addEventListener('click', ouvrirListe);
    $('fermerListe').addEventListener('click', fermerListe);
    $('chercher').addEventListener('input', listerNoms);
    $('chercher').addEventListener('keydown', (evenement) => {
        if (evenement.key === 'Enter' && $('noms').firstChild) $('noms').firstChild.click();
    });
    $('liste').addEventListener('click', (evenement) => {
        const choix = evenement.target.closest('[data-e]');
        if (choix) {
            fermerListe();
            aller(Number(choix.dataset.e), especes[choix.dataset.e].p, false);
        } else if (evenement.target === $('liste')) {
            fermerListe();
        }
    });

    // --------------------------------------------------------------- au départ

    function trouver() {
        const parametres = new URLSearchParams(location.search);
        const ml = parametres.get('photo');
        if (ml) {
            for (let e = 0; e < especes.length; e++) {
                const p = especes[e].photos.findIndex(photo => photo.ml === ml);
                if (p >= 0) return { e, p };
            }
            // (sortie des ajouts récents ou des favorites : elle est encore avec toutes les autres)
            if (!location.pathname.endsWith(PAGE.toutes)) return { ailleurs: `${PAGE.toutes}?photo=${encodeURIComponent(ml)}` };
        }
        const rang = parseInt(parametres.get('s'), 10);
        if (especes[rang]) return { e: rang, p: 0 };
        return { ailleurs: PAGE.retour };       // on n'arrive ici qu'en choisissant une photo
    }

    fetch(PAGE.donnees).then(r => r.json()).then(recues => {
        lieux = recues.lieux;
        especes = recues.especes;
        especes.forEach(sp => { sp.p = 0; });       // p : la photo où l'on en est
        const debut = trouver();
        if (debut.ailleurs) {
            location.replace(debut.ailleurs);
            return;
        }
        flux.innerHTML = '<section class="espece"></section>'.repeat(especes.length);
        rangees = [...flux.children];
        aller(debut.e, debut.p, false);
        window.setTimeout(chargerFiches, 1500);
    });
})();
