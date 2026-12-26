// La lifelist : une carte par espèce, où elle a été vue (bleu) et photographiée (orange).
//
// lifelist_data.json (voir generate_lifelist.py) :
//   lieux    [nom, région fr, région en, pays, latitude, longitude]
//   listes   [numéro eBird, date, rang du lieu], par date
//   familles [latin, fr, en]
//   especes  [code, latin, fr, en, rang de la famille, rang chronologique, rang de la
//             première liste, dernière date, nombre de listes, photo de la galerie (ou 0),
//             [[rang de la dernière liste en ce lieu, nombre de listes, photos...], ...]]
//
// ↑ ↓ passent d'une espèce à l'autre, Échap revient à la vue d'ensemble. L'adresse suit
// (?espece=<code eBird>).

(function () {
    const fr = LANGUE === 'fr';
    const $ = id => document.getElementById(id);
    const VUE = '#2b6cb0', PHOTO = '#e8741a';
    let lieux, pays, listes, especes;       // especes : voir preparer()
    let montrees = [];                      // celles de la liste, dans son ordre
    let choisie = null, lieuChoisi = null;

    // ------------------------------------------------------------------ textes

    const nombre = n => n.toLocaleString(fr ? 'fr-CA' : 'en-CA');
    const compter = (n, un, plusieurs) => `${nombre(n)} ${n > 1 ? plusieurs : un}`;
    const nListes = n => (fr ? compter(n, 'liste', 'listes') : compter(n, 'checklist', 'checklists'));
    const nLieux = n => (fr ? compter(n, 'lieu', 'lieux') : compter(n, 'place', 'places'));
    const nEspeces = n => (fr ? compter(n, 'espèce', 'espèces') : compter(n, 'species', 'species'));

    function date(iso) {
        const [a, m, j] = iso.split('-').map(Number);
        const texte = new Date(a, m - 1, j).toLocaleDateString(fr ? 'fr-CA' : 'en-CA', { day: 'numeric', month: 'long', year: 'numeric' });
        return fr ? texte.replace(/^1 /, '1er ') : texte;
    }

    function region(l) {
        const p = (pays[l[3]] || ['', ''])[fr ? 0 : 1], r = l[fr ? 1 : 2];
        return r && r !== p ? `${r}, ${p}` : p;
    }

    const lienListe = (rang, texte) => `<a href="https://ebird.org/checklist/${listes[rang][0]}" target="_blank" rel="noopener">${texte}&nbsp;↗</a>`;
    const lienPhoto = ml => `species_list_feed_${LANGUE}.html?photo=${ml}`;

    // ------------------------------------------------------------- les données

    function preparer(recu) {
        ({ lieux, pays, listes } = recu);
        especes = recu.especes.map((e, rang) => {
            const sp = {
                rang, code: e[0], latin: e[1], nom: e[fr ? 2 : 3], autre: e[fr ? 3 : 2], famille: recu.familles[e[4]],
                numero: e[5], premiere: e[6], derniere: e[7], listes: e[8], ml: e[9],
                points: e[10].map(([liste, n, ...photos]) => ({ lieu: listes[liste][2], liste, n, photos }))
            };
            sp.photos = sp.points.reduce((somme, p) => somme + p.photos.length, 0);
            sp.lieux = new Set(sp.points.map(p => p.lieu));
            sp.pays = new Set(sp.points.map(p => lieux[p.lieu][3]));
            sp.texte = sansAccents([sp.nom, sp.autre, sp.latin, ...sp.famille].join('|'));
            return sp;
        });
    }

    // Une espèce sur la carte du monde de sa ligne (monde.svg : 360 x 135, un degré par unité,
    // le haut à 78° N) ; les lieux trop proches pour s'y distinguer n'y sont qu'une fois
    function miniCarte(sp) {
        const vus = new Set(), pris = new Set();
        sp.points.forEach(p => {
            const l = lieux[p.lieu];
            (p.photos.length ? pris : vus).add(`M${3 * Math.round((l[5] + 180) / 3)} ${3 * Math.round((78 - l[4]) / 3)}h0`);
        });
        return `<svg class="mini" viewBox="0 0 360 135" preserveAspectRatio="none" aria-hidden="true">` +
            `<path class="v" d="${[...vus].filter(v => !pris.has(v)).join('')}"/><path class="p" d="${[...pris].join('')}"/></svg>`;
    }

    // --------------------------------------------------------------- la liste

    const TRIS = {
        famille: { ordre: (a, b) => a.rang - b.rang, groupe: sp => sp.famille[0],
            titre: sp => `${html(sp.famille[0])} <span>${html(sp.famille[fr ? 1 : 2])}</span>` },
        premiere: { ordre: (a, b) => b.numero - a.numero, groupe: sp => listes[sp.premiere][1].slice(0, 4) },
        derniere: { ordre: (a, b) => (a.derniere < b.derniere ? 1 : a.derniere > b.derniere ? -1 : a.rang - b.rang), groupe: sp => sp.derniere.slice(0, 4) },
        listes: { ordre: (a, b) => b.listes - a.listes || a.rang - b.rang },
        nom: { ordre: (a, b) => a.nom.localeCompare(b.nom, LANGUE) }
    };

    function ligne(sp) {
        const tri = $('tri').value;
        const [haut, bas] = tri === 'premiere' ? [listes[sp.premiere][1], `n° ${nombre(sp.numero)}`]
            : tri === 'derniere' ? [sp.derniere, nListes(sp.listes)] : [nListes(sp.listes), nLieux(sp.points.length)];
        return `<button type="button" class="espece${sp === choisie ? ' ici' : ''}" data-rang="${sp.rang}">${miniCarte(sp)}` +
            `<span class="noms"><b>${html(sp.nom)}</b><i>${html(sp.latin)}</i></span>` +
            `<span class="faits"><strong>${haut}</strong>${bas}</span></button>`;
    }

    function lister() {
        const mots = sansAccents($('chercher').value).trim(), photo = $('photos').value, p = $('pays').value, tri = TRIS[$('tri').value];
        montrees = especes.filter(sp => (!mots || sp.texte.includes(mots)) && (!photo || (photo === 'oui') === sp.photos > 0)
            && (!p || sp.pays.has(p)) && (lieuChoisi === null || sp.lieux.has(lieuChoisi))).sort(tri.ordre);
        const parGroupe = new Map();
        montrees.forEach(sp => {
            const g = tri.groupe ? tri.groupe(sp) : '';
            if (!parGroupe.has(g)) parGroupe.set(g, []);
            parGroupe.get(g).push(sp);
        });
        $('especes').innerHTML = [...parGroupe].map(([g, l]) => (tri.groupe
            ? `<section><h2 data-groupe="${html(g)}">${tri.titre ? tri.titre(l[0]) : html(g)} <span>· ${l.length}</span></h2>${l.map(ligne).join('')}</section>`
            : l.map(ligne).join(''))).join('') || `<p class="vide">${fr ? 'Aucune espèce' : 'No species'}</p>`;
        $('especes').scrollTop = 0;
        const total = montrees.filter(sp => sp.photos).length;
        $('compte').textContent = `${nEspeces(montrees.length)}, ${nombre(total)} ${fr ? `photographiée${total > 1 ? 's' : ''}` : 'photographed'}`;
        $('lieuChoisi').hidden = lieuChoisi === null;
        if (lieuChoisi !== null) $('lieuChoisi').firstElementChild.textContent = `${lieux[lieuChoisi][0]}, ${region(lieux[lieuChoisi])}`;
        if (choisie) placerLigne();
    }

    function placerLigne() {
        const avant = $('especes').querySelector('.ici');
        if (avant) avant.classList.remove('ici');
        const elle = choisie && $('especes').querySelector(`[data-rang="${choisie.rang}"]`);
        if (!elle) return;
        elle.classList.add('ici');
        const boite = $('especes').getBoundingClientRect(), r = elle.getBoundingClientRect();
        if (r.top < boite.top + 22 || r.bottom > boite.bottom) elle.scrollIntoView({ block: 'center' });
    }

    // --------------------------------------------------------------- la carte

    const plan = L.map('carte', { preferCanvas: true, zoomControl: false, worldCopyJump: true, minZoom: 1 }).setView([25, -40], 2);
    L.control.zoom({ position: 'topright' }).addTo(plan);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png' + (window.CARTO_KEY ? '?key=' + window.CARTO_KEY : ''),
        { maxZoom: 18, attribution: '© OpenStreetMap © Carto' }).addTo(plan);
    plan.attributionControl.setPrefix(false);
    const points = L.layerGroup().addTo(plan);

    // liste : [{lieu, n, photo, bulle(), clic}] ; ceux des photos par-dessus, les plus gros dessous
    function placer(liste, zoomMax, [sans, avec]) {
        points.clearLayers();
        plan.closePopup();
        [...liste].sort((a, b) => a.photo - b.photo || b.n - a.n).forEach(p => {
            const l = lieux[p.lieu];
            const point = L.circleMarker([l[4], l[5]], {
                radius: Math.min(11, 4.5 + 0.9 * Math.log2(p.n)), weight: 1.2, color: '#fff',
                fillColor: p.photo ? PHOTO : VUE, fillOpacity: .88
            }).bindPopup(p.bulle, { maxWidth: 250, autoPanPadding: [12, 12] }).bindTooltip(html(l[0]), { direction: 'top', offset: [0, -5] });
            if (p.clic) point.on('click', p.clic);
            points.addLayer(point);
        });
        if (liste.length) {
            plan.fitBounds(liste.map(p => [lieux[p.lieu][4], lieux[p.lieu][5]]), { padding: [34, 34], maxZoom: zoomMax, animate: false });
        }
        const n = liste.filter(p => p.photo).length;
        $('legende').innerHTML = (liste.length > n ? `<span class="v">${sans} (${nombre(liste.length - n)})</span>` : '') +
            (n ? `<span class="p">${avec} (${nombre(n)})</span>` : '');
    }

    function bulleEspece(p) {
        const l = lieux[p.lieu], derniere = listes[p.liste];
        const photos = p.photos.slice(0, 9).map(ml => `<a href="${lienPhoto(ml)}"><img src="vignettes/${ml}.webp" alt="" loading="lazy" onerror="this.parentNode.remove()"></a>`).join('');
        return `<b>${html(l[0])}</b>${html(region(l))}<br>${nListes(p.n)}${p.n > 1 ? (fr ? ', la dernière le ' : ', the last on ') : (fr ? ', le ' : ', on ')}` +
            `${lienListe(p.liste, date(derniere[1]))}${photos ? `<div class="bulle-photos">${photos}</div>` : ''}`;
    }

    function carteEspece(sp) {
        placer(sp.points.map(p => ({ lieu: p.lieu, n: p.n, photo: p.photos.length > 0, bulle: () => bulleEspece(p) })), 9,
            fr ? ['Vue', 'Photographiée'] : ['Seen', 'Photographed']);
    }

    // Tous les lieux des espèces de la liste : combien en chacun, et combien de photographiées
    function carteEnsemble() {
        const parLieu = new Map(), p = $('pays').value;
        montrees.forEach(sp => sp.points.forEach(pt => {
            if ((p && lieux[pt.lieu][3] !== p) || (lieuChoisi !== null && pt.lieu !== lieuChoisi)) return;
            const ici = parLieu.get(pt.lieu) || { lieu: pt.lieu, n: 0, prises: 0 };
            ici.n += 1;
            ici.prises += pt.photos.length > 0;
            parLieu.set(pt.lieu, ici);
        }));
        placer([...parLieu.values()].map(ici => ({
            lieu: ici.lieu, n: ici.n, photo: ici.prises > 0,
            bulle: () => `<b>${html(lieux[ici.lieu][0])}</b>${html(region(lieux[ici.lieu]))}<br>${nEspeces(ici.n)}` +
                (ici.prises ? `, ${nombre(ici.prises)} ${fr ? `photographiée${ici.prises > 1 ? 's' : ''} ici` : 'photographed here'}` : '') +
                (lieuChoisi === null ? `<br><a href="#" data-lieu="${ici.lieu}">${fr ? 'Voir ces espèces dans la liste' : 'Show these species in the list'}</a>` : '')
        })), 10, fr ? ['Lieux sans photo', 'Lieux avec photos'] : ['Places without photos', 'Places with photos']);
    }

    $('carte').addEventListener('click', (evenement) => {
        const lien = evenement.target.closest('[data-lieu]');
        if (!lien) return;
        evenement.preventDefault();
        lieuChoisi = Number(lien.dataset.lieu);
        lister();
    });

    // -------------------------------------------------------- choisir une espèce

    function detailler(sp) {
        const premiere = listes[sp.premiere], ici = lieux[premiere[2]];
        const photographiee = sp.points.filter(p => p.photos.length).length;
        $('detail').innerHTML =
            (sp.ml ? `<a class="portrait" href="${lienPhoto(sp.ml)}"><img src="vignettes/${sp.ml}.webp" alt="${html(sp.nom)}"></a>` : '<span></span>') +
            `<div><h2>${html(sp.nom)}<i>${html(sp.latin)}</i></h2><p>${html(sp.autre)} · ${html(sp.famille[0])}</p>` +
            `<dl><dt>${fr ? 'Première' : 'First'}</dt><dd>${lienListe(sp.premiere, date(premiere[1]))} ${html(ici[0])}, ${html(region(ici))}</dd>` +
            `<dt>${fr ? 'Dernière' : 'Last'}</dt><dd>${date(sp.derniere)}</dd>` +
            `<dt>${fr ? 'En tout' : 'In all'}</dt><dd>${nListes(sp.listes)}, ${nLieux(sp.points.length)}` +
            (sp.photos ? `, ${compter(sp.photos, 'photo', 'photos')} ${fr ? 'en' : 'from'} ${nLieux(photographiee)}` : '') + `</dd></dl></div>` +
            `<div class="liens"><button type="button" data-fermer>${fr ? 'Toute la liste' : 'Whole list'} (${fr ? 'Échap' : 'Esc'})</button>` +
            `<span>${fr ? `${nombre(sp.numero)}<sup>${sp.numero === 1 ? 're' : 'e'}</sup> espèce` : `Species no. ${nombre(sp.numero)}`}</span>` +
            (sp.ml ? `<a href="${lienPhoto(sp.ml)}">${fr ? 'Mes photos' : 'My photos'}</a>` : '') +
            `<a href="https://ebird.org/species/${sp.code}" target="_blank" rel="noopener">eBird&nbsp;↗</a></div>`;
    }

    function choisir(sp) {
        choisie = sp;
        $('detail').hidden = !sp;
        $('ensemble').hidden = !!sp;
        if (sp) detailler(sp);
        placerLigne();
        const adresse = sp ? `?espece=${sp.code}` : location.pathname;
        history.replaceState(null, '', adresse);
        $('autreLangue').href = `lifelist_${fr ? 'en' : 'fr'}.html${sp ? adresse : ''}`;
        document.title = `${sp ? `${sp.nom} · ` : ''}${fr ? 'Ma lifelist' : 'My life list'}`;
        plan.invalidateSize({ animate: false });
        if (sp) carteEspece(sp); else carteEnsemble();
    }

    // un filtre change : la vue d'ensemble suit, l'espèce choisie reste si elle est encore là
    function filtrer() {
        lister();
        if (!choisie) carteEnsemble();
        else if (!montrees.includes(choisie)) choisir(null);
    }

    $('especes').addEventListener('click', (evenement) => {
        const elle = evenement.target.closest('.espece');
        if (elle) choisir(especes[elle.dataset.rang]);
    });
    $('detail').addEventListener('click', (evenement) => { if (evenement.target.closest('[data-fermer]')) choisir(null); });
    $('lieuChoisi').lastElementChild.addEventListener('click', () => { lieuChoisi = null; filtrer(); });
    $('chercher').addEventListener('input', filtrer);
    ['photos', 'pays'].forEach(id => $(id).addEventListener('change', filtrer));
    $('tri').addEventListener('change', lister);

    // Une année du graphique : ses nouvelles espèces dans la liste
    document.querySelector('.barres').addEventListener('click', (evenement) => {
        const barre = evenement.target.closest('[data-annee]');
        if (!barre) return;
        $('tri').value = 'premiere';
        lister();
        const titre = $('especes').querySelector(`[data-groupe="${barre.dataset.annee}"]`);
        if (titre) $('especes').scrollTop = titre.parentNode.offsetTop - $('especes').offsetTop;
    });

    document.addEventListener('keydown', (evenement) => {
        if (!especes || evenement.metaKey || evenement.ctrlKey || evenement.altKey || evenement.target.closest('select')) return;
        if (evenement.key === 'Escape') {
            if (choisie) choisir(null);
            else if (lieuChoisi !== null || $('chercher').value) {
                lieuChoisi = null;
                $('chercher').value = '';
                filtrer();
            }
        } else if (evenement.key === 'ArrowDown' || evenement.key === 'ArrowUp') {
            // (dans la recherche aussi)
            evenement.preventDefault();
            const ordre = montrees, pas = evenement.key === 'ArrowDown' ? 1 : -1;
            const suivante = ordre[choisie ? ordre.indexOf(choisie) + pas : 0];
            if (suivante) choisir(suivante);
        }
    });

    fetch('lifelist_data.json').then(r => r.json()).then(recu => {
        preparer(recu);
        const compte = new Map();
        especes.forEach(sp => sp.pays.forEach(p => compte.set(p, (compte.get(p) || 0) + 1)));
        $('pays').insertAdjacentHTML('beforeend', [...compte].map(([code, n]) => [pays[code][fr ? 0 : 1], code, n])
            .sort((a, b) => a[0].localeCompare(b[0], LANGUE)).map(([nom, code, n]) => `<option value="${code}">${html(nom)} (${n})</option>`).join(''));
        lister();
        const code = new URLSearchParams(location.search).get('espece');
        choisir(especes.find(sp => sp.code === code) || null);
    });
})();
