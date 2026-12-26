// gallery-common.js
// Partagé par les grilles d'espèces (species_list, gallery et menacees_template.html),
// la page par photo (gallery_feed_template.html) et les sons (sounds_template.html).

// ============================================================================
// Menu mobile
// ============================================================================

function toggleMobileMenu() {
    document.getElementById('navMenu').classList.toggle('active');
}

document.addEventListener('click', (e) => {
    const nav = document.querySelector('nav');
    const menu = document.getElementById('navMenu');
    if (menu && !nav.contains(e.target)) {
        menu.classList.remove('active');
    }
});

// ============================================================================
// Images de la Macaulay Library
// ============================================================================

const CDN = 'https://cdn.download.ams.birds.cornell.edu/api/v2/asset/';
const FORME_VIGNETTE = 4 / 3;
// L'espèce où l'on était rendu dans la page par photo (sessionStorage)
const RETOUR = 'wazo-retour';

function html(texte) {
    return String(texte).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Les tailles offertes d'une photo, pour srcset : le numéro de taille est le grand côté,
// une photo en hauteur est donc moins large (rapport : largeur / hauteur)
function tailles(ml, rapport, offertes) {
    return offertes.map(t => `${CDN}${ml}/${t} ${Math.round(t * Math.min(1, rapport))}w`).join(', ');
}

// La vignette d'une carte, déjà découpée : vignettes/<numéro ML>.webp (voir cadrer.py). Si
// elle manque, la même chose tirée de la photo entière.
function vignetteFaite(ml, cadre, largeur, nom) {
    return `<img class="faite" alt="${html(nom || '')}" loading="lazy" decoding="async" src="vignettes/${ml}.webp"` +
        ` data-ml="${ml}" data-cadre="${html(JSON.stringify(cadre))}" data-largeur="${Math.round(largeur)}"` +
        ` onerror="this.outerHTML = vignette(this.dataset.ml, JSON.parse(this.dataset.cadre), this.dataset.largeur, this.alt)">`;
}

// La vignette d'une photo entière, large de `largeur` pixels à l'écran : seulement la partie
// `cadre` (gauche, haut, largeur, hauteur, en fractions de la photo ; voir cadrer.py), dans
// une boîte .card-image-wrapper. Sans cadre, le milieu de la photo.
// Un petit cadre demande une grande photo : 1,5 pixel d'image par pixel suffit, même sur un
// écran qui en a deux ou trois.
function besoin(largeur, part) {
    return `${Math.round(largeur / part * Math.min(1, 1.5 / (window.devicePixelRatio || 1)))}px`;
}

function vignette(ml, cadre, largeur, nom) {
    const debut = `<img alt="${html(nom || '')}" loading="lazy" decoding="async" src="${CDN}${ml}/480"`;
    if (!cadre) return `${debut} class="au-centre">`;
    const [x, y, l, h] = cadre;
    const p = v => `${(100 * v).toFixed(2)}%`;
    return `${debut} srcset="${tailles(ml, FORME_VIGNETTE * h / l, [320, 480, 640, 900, 1200])}"` +
        ` sizes="${besoin(largeur, l)}" data-part="${l}"` +
        ` style="width:${p(1 / l)};height:${p(1 / h)};left:${p(-x / l)};top:${p(-y / h)}">`;
}

// ============================================================================
// Grille d'espèces
// ============================================================================
// especes : [{sci, nom, autre, ml, c: cadre, n: nombre de photos, g: groupe}, ...] (vues.carte) ;
//           entiere : cette photo-là n'a pas de vignette découpée
// groupes : {code: {titre, detail, lien, pastille}}, ou null pour une grille sans titres ;
//           les petits groupes se mettent côte à côte
// feed    : la page par photo où mène chaque carte

function grilleEspeces({ conteneur, especes, groupes = null, feed, lang }) {
    const pluriel = n => (lang === 'fr' ? `${n} espèce${n > 1 ? 's' : ''}` : `${n} species`);

    function largeurCarte() {
        const style = getComputedStyle(conteneur);
        const colonnes = parseInt(style.getPropertyValue('--cols'), 10) || 4;
        const ecart = parseFloat(style.columnGap) || 0;
        const dispo = conteneur.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return (dispo - (colonnes - 1) * ecart) / colonnes;
    }

    function carte(sp, largeur) {
        return `<a class="species-card" href="${feed}?photo=${sp.ml}" data-species="${html(sp.sci)}">` +
            `<span class="card-image-wrapper">${(sp.entiere || !sp.c ? vignette : vignetteFaite)(sp.ml, sp.c, largeur, sp.nom)}` +
            (sp.n > 1 ? `<span class="photo-count-badge">${sp.n}</span>` : '') +
            `</span><span class="species-common">${html(sp.nom)}</span>` +
            `<span class="species-sci">${html(sp.sci)}</span></a>`;
    }

    function section(code, liste, largeur) {
        const cartes = liste.map(sp => carte(sp, largeur)).join('');
        if (!groupes) {
            return `<section class="family-section" style="--n:999"><div class="species-grid">${cartes}</div></section>`;
        }
        const g = groupes[code] || { titre: code };
        const texte = html(g.titre) + (g.detail ? ` <span class="family-detail">${html(g.detail)}</span>` : '');
        const infobulle = html(g.titre + (g.detail ? ` (${g.detail})` : ''));
        return `<section class="family-section" id="${html(code)}" style="--n:${liste.length}">` +
            `<h2 class="family-title" title="${infobulle}">${g.pastille || ''}` +
            (g.lien ? `<a class="family-link" href="${g.lien}">${texte}</a>` : `<span class="family-link">${texte}</span>`) +
            (liste.length > 1 ? `<span class="family-count">${pluriel(liste.length)}</span>` : '') +
            `</h2><div class="species-grid">${cartes}</div></section>`;
    }

    function montrer(liste) {
        const largeur = largeurCarte();
        const parGroupe = new Map();
        liste.forEach(sp => {
            const code = groupes ? sp.g : '';
            if (!parGroupe.has(code)) parGroupe.set(code, []);
            parGroupe.get(code).push(sp);
        });
        conteneur.innerHTML = [...parGroupe].map(([code, l]) => section(code, l, largeur)).join('');
    }

    montrer(especes);

    // Fenêtre agrandie : des images assez fines pour les nouvelles cartes
    let attente;
    window.addEventListener('resize', () => {
        clearTimeout(attente);
        attente = setTimeout(() => {
            const largeur = largeurCarte();
            conteneur.querySelectorAll('img[data-part]').forEach(img => {
                img.sizes = besoin(largeur, img.dataset.part);
            });
        }, 250);
    });

    // ?photo=<numéro ML> ouvre cette photo ; ?species=<nom scientifique> (le retour de la
    // page par photo) défile jusqu'à la carte de l'espèce et la montre un instant
    const parametres = new URLSearchParams(location.search);
    if (parametres.get('photo')) {
        location.replace(`${feed}?photo=${encodeURIComponent(parametres.get('photo'))}`);
    } else if (parametres.get('species')) {
        pointer(parametres.get('species'));
    }

    // Échap dans la page par photo revient à cette page telle qu'on l'avait laissée (voir
    // revenir() dans photo.js), et dit ici l'espèce où l'on était rendu. Si le navigateur n'a
    // pas gardé la page, elle est refaite : l'espèce est montrée tout de suite, pour ne pas
    // demander les images du haut de la page, puis à la fin (la recherche a pu être remise).
    function retour() {
        let sci = null;
        try {
            sci = sessionStorage.getItem(RETOUR);
        } catch { /* stockage interdit */ }
        return sci;
    }
    if (retour()) {
        history.scrollRestoration = 'manual';
        pointer(retour());
    }
    window.addEventListener('pageshow', () => {
        const sci = retour();
        if (!sci) return;
        sessionStorage.removeItem(RETOUR);
        // (pas tout de suite : Safari remettrait la page où elle était)
        setTimeout(() => { history.scrollRestoration = 'auto'; }, 1000);
        // (cachée par la recherche ou par le filtre d'un lieu : la page entière)
        if (!pointer(sci)) location.replace(`${location.pathname}?species=${encodeURIComponent(sci)}`);
    });

    // Montrer un instant la carte d'une espèce, sans bouger la page si on la voit déjà
    function pointer(sci) {
        const visee = conteneur.querySelector(`.species-card[data-species="${CSS.escape(sci)}"]`);
        if (!visee) return false;
        const { top, bottom } = visee.getBoundingClientRect();
        if (top < 60 || bottom > window.innerHeight) visee.scrollIntoView({ block: 'center' });
        visee.classList.add('return-highlight');
        setTimeout(() => visee.classList.remove('return-highlight'), 1600);
        return true;
    }

    const haut = document.getElementById('backToTop');
    if (haut) {
        const placer = () => haut.classList.toggle('visible', window.scrollY > 500);
        window.addEventListener('scroll', placer, { passive: true });
        placer();
    }

    return { montrer };
}

// ============================================================================
// Recherche d'une espèce (français, anglais ou latin, sans accents)
// ============================================================================

function sansAccents(texte) {
    return texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').toLowerCase();
}

function rechercheEspeces({ champ, effacer, resultat, especes, grille, lang }) {
    const textes = especes.map(sp => sansAccents(`${sp.nom}|${sp.autre}|${sp.sci}`));

    function chercher() {
        const mots = sansAccents(champ.value).trim();
        const actif = mots.length >= 2;
        const trouvees = actif ? especes.filter((_, i) => textes[i].includes(mots)) : especes;
        effacer.hidden = !champ.value;
        const s = trouvees.length > 1 ? 's' : '';
        resultat.textContent = !actif ? ''
            : lang === 'fr' ? (trouvees.length ? `${trouvees.length} espèce${s} trouvée${s}` : 'Aucune espèce trouvée')
                : (trouvees.length ? `${trouvees.length} species found` : 'No species found');
        grille.montrer(trouvees);
    }

    function vider() {
        champ.value = '';
        chercher();
    }

    champ.addEventListener('input', chercher);
    champ.addEventListener('keydown', (e) => { if (e.key === 'Escape') vider(); });
    effacer.addEventListener('click', () => { vider(); champ.focus(); });
    // (le navigateur remet le texte au retour sur la page : tout de suite, ou une fois chargée)
    if (champ.value) chercher();
    document.addEventListener('readystatechange', () => { if (champ.value && !resultat.textContent) chercher(); });
}

// ============================================================================
// Lecteur de chant : le sonogramme défile avec la lecture
// ============================================================================
// Le sonogramme du CDN de Cornell ne correspond pas dans le temps au fichier mp3 : ceux-ci
// sont faits avec ffmpeg à partir du mp3 exact, et sa durée est dans data-duration.

const TETE_DE_LECTURE = 0.35;
// Écart constaté entre la durée mesurée (ffprobe) et la fin réelle de la lecture dans le
// navigateur : le son se termine un peu avant, on comprime légèrement l'échelle.
const FIN_COUPEE = 0.3;

function initSoundPlayer(lecteur) {
    const audio = lecteur.querySelector('audio');
    const image = lecteur.querySelector('.sono-img');
    const tete = lecteur.querySelector('.playhead');
    const boite = lecteur.querySelector('.sono-wrap');
    if (!audio || !boite || !image) return;

    const duree = parseFloat(lecteur.dataset.duration) || 0;
    let pixelsParSeconde = 0;
    let trame = null;

    function echelle() {
        if (!image.naturalWidth || !duree) return;
        const hauteur = boite.clientHeight;
        const largeur = image.naturalWidth * (hauteur / image.naturalHeight);
        image.style.width = largeur + 'px';
        image.style.height = hauteur + 'px';
        pixelsParSeconde = largeur / Math.max(0.1, duree - FIN_COUPEE);
    }

    function avancer() {
        if (pixelsParSeconde > 0) {
            const x = boite.clientWidth * TETE_DE_LECTURE;
            image.style.transform = `translateX(${x - audio.currentTime * pixelsParSeconde}px)`;
            tete.style.left = x + 'px';
        }
        trame = requestAnimationFrame(avancer);
    }

    function arreter() {
        if (trame) cancelAnimationFrame(trame);
        trame = null;
    }

    if (image.complete) echelle();
    image.addEventListener('load', echelle);
    audio.addEventListener('play', () => { if (!trame) trame = requestAnimationFrame(avancer); });
    audio.addEventListener('pause', arreter);
    audio.addEventListener('ended', arreter);

    boite.addEventListener('click', (e) => {
        if (pixelsParSeconde <= 0) return;
        const clic = e.clientX - boite.getBoundingClientRect().left;
        const debut = boite.clientWidth * TETE_DE_LECTURE - audio.currentTime * pixelsParSeconde;
        audio.currentTime = Math.min(Math.max((clic - debut) / pixelsParSeconde, 0), duree);
        if (audio.paused) audio.play();
    });
}
