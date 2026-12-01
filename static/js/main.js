/* =====================================================================
   MARIA BAG — main.js
   Catalogue, filtres, panier, commande et formulaires.
   ===================================================================== */

(() => {
  "use strict";

  /* ------------------------------------------------------------ */
  /* Constantes & état                                              */
  /* ------------------------------------------------------------ */
  const API = {
    categories: "/api/categories",
    products: "/api/products",
    product: (id) => `/api/products/${id}`,
    customOrder: "/api/custom-order",
    contact: "/api/contact",
    newsletter: "/api/newsletter",
    orders: "/api/orders",
  };

  const CATEGORY_ICON = {
    backpacks: "icon-backpack",
    handbags: "icon-handbag",
    totes: "icon-tote",
    travel: "icon-travel",
    satchels: "icon-backpack",
    pouches: "icon-handbag",
    coolers: "icon-tote",
    messengers: "icon-handbag",
    firstaid: "icon-custom",
  };

  const CATEGORY_LABEL = {
    backpacks: "Sac à dos",
    handbags: "Sac à main",
    totes: "Cabas",
    travel: "Sac de voyage",
    satchels: "Cartable",
    pouches: "Trousse",
    coolers: "Sac isotherme",
    messengers: "Sacoche",
    firstaid: "Premiers secours",
  };

  const COLOR_HEX = {
    Noir: "#1c1a16", Cognac: "#a9713f", Ivoire: "#efe8d8",
    "Terre cuite": "#b5623f", Olive: "#6f6b45", Sable: "#c9b98f",
    Bordeaux: "#5b2a2e", Camel: "#c08a4e",
  };

  const BG_TONES = ["#E8E8E8", "#E0E0E0", "#DADADA", "#ECECEC", "#D6D6D6"];

  // Vente en gros : quantité minimale totale (tous articles confondus)
  // requise pour valider un panier / passer une commande.
  const MIN_ORDER_QTY = 7;
  const MIN_ORDER_MSG = `La vente s'effectue uniquement en gros. Minimum ${MIN_ORDER_QTY} pièces requises pour passer commande.`;

  // Fond neutre/subtil utilisé derrière les photos en object-fit:contain
  // (vue produit + modale), pour que sacs à dos verticaux et cabas larges
  // s'affichent tous les deux en entier, sans jamais être rognés.
  const NEUTRAL_MEDIA_BG = "#FFFFFF";

  let state = {
    products: [],
    categories: [],
    activeCategory: "all",
    search: "",
    sort: "featured",
  };

  let cart = loadCart();
  let searchDebounce = null;

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  const fmtPrice = (n) => `${Math.round(Number(n)).toLocaleString("fr-FR")} DA`;
  // Certains modèles du catalogue n'ont pas encore de prix (prix à 0 en base).
  const hasPrice = (p) => Number(p.price) > 0;
  const priceLabel = (p) => (hasPrice(p) ? fmtPrice(p.price) : "Prix sur demande");

  // Pastille de couleur : correspondance exacte, sinon on devine à partir
  // du premier mot-clé reconnu ("Bleu marine / Camel" -> bleu marine).
  const COLOR_KEYWORDS = [
    ["bleu marine", "#1f2a44"], ["bleu pétrole", "#1d4e5f"], ["bleu chiné", "#4a6585"],
    ["bleu foncé", "#1e3354"], ["bleu", "#2f5d9a"], ["noir", "#1c1a16"],
    ["gris foncé", "#4a4a4a"], ["gris", "#8a8a8a"], ["marron foncé", "#4a2c1d"],
    ["marron", "#6b4226"], ["damier", "#6b4226"], ["bordeaux", "#5b2a2e"],
    ["rose poudré", "#e8c4c4"], ["rose", "#e9a6b8"], ["vert", "#9be22d"],
    ["camel", "#c08a4e"], ["beige", "#d8c3a0"], ["écru", "#efe8d8"],
    ["blanc", "#f4f4f4"], ["doré", "#c9a96e"], ["rouge", "#b3262e"],
    ["multicolore", "#7a6fa0"],
  ];
  function colorHex(name) {
    if (!name) return "#000000";
    if (COLOR_HEX[name]) return COLOR_HEX[name];
    const n = name.toLowerCase();
    const hit = COLOR_KEYWORDS.find(([k]) => n.includes(k));
    return hit ? hit[1] : "#000000";
  }

  function toneFor(seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    return BG_TONES[hash % BG_TONES.length];
  }

  /* ------------------------------------------------------------ */
  /* Image helpers                                                    */
  /* ------------------------------------------------------------ */

  // Returns the URL to use for a product's main photo, or null when the
  // product has no photo uploaded yet (caller should show the icon
  // placeholder instead — we no longer rely on any external image service).
  function productImageURL(p, w = 600, h = 750, index = 0) {
    if (p.images && p.images.length) {
      const fname = p.images[index] || p.images[0];
      // If already a full Supabase URL, use it directly
      // URL complète (Supabase) ou chemin servi par le site (/static/...)
      if (fname.startsWith("http://") || fname.startsWith("https://") || fname.startsWith("/")) {
        // Le catalogue publie chaque photo en HD (-hd.webp, ~50 Ko) et en
        // 420 px (~7 Ko) : les vignettes prennent la version légère.
        if (w <= 420 && fname.endsWith("-hd.webp")) return fname.replace(/-hd\.webp$/, ".webp");
        return fname;
      }
      // Legacy: local filename fallback
      return `/static/uploads/products/${fname}`;
    }
    return null;
  }

  // Returns fallback SVG markup when image fails to load
  function fallbackSVG(p) {
    const swatch = colorHex(p.color);
    const tone = toneFor(p.image_seed);
    return { tone, swatch };
  }

  // Build an <img> tag showing the product's uploaded photo. If no photo
  // has been uploaded yet, shows the category icon placeholder directly
  // (no external image service is used, so there is nothing to "fail").
  //
  // fit:
  //   "cover"        — comportement historique : remplit un cadre à ratio
  //                     fixe (cartes catégories) quitte à rogner l'image.
  //   "contain-flex" — image jamais rognée (object-fit:contain), conteneur
  //                     flexible plafonné à max-height:80vh. Utilisé pour
  //                     la photo principale de la modale produit, afin que
  //                     les cabas larges et les sacs à dos verticaux
  //                     s'affichent tous les deux en entier.
  //
  // overrideUrl permet d'afficher directement une photo précise (ex: la
  // photo associée à la couleur sélectionnée) plutôt que la première photo
  // du produit.
  function productImgTag(p, w = 600, h = 750, extraClass = "", fit = "cover", overrideUrl = null) {
    const { swatch } = fallbackSVG(p);
    const tone = NEUTRAL_MEDIA_BG;
    const url = overrideUrl || productImageURL(p, w, h);
    const fallbackIcon = `<svg style="width:48px;height:48px;color:${swatch};" viewBox="0 0 100 100"><use href="#${CATEGORY_ICON[p.category]}"/></svg>`;

    if (fit === "contain-flex") {
      const fallback = `
        <div class="prod-img-fallback" style="${url ? "display:none;" : "display:flex;"}width:100%;min-height:220px;align-items:center;justify-content:center;background:${tone};">
          ${fallbackIcon}
        </div>`;
      if (!url) {
        return `
        <div class="prod-img-wrap prod-img-wrap--flex" style="width:100%;background:${tone};border-radius:inherit;display:flex;align-items:center;justify-content:center;">
          ${fallback}
        </div>`;
      }
      return `
        <div class="prod-img-wrap prod-img-wrap--flex" style="width:100%;background:${tone};border-radius:inherit;display:flex;align-items:center;justify-content:center;">
          <img
            src="${url}"
            alt="${p.name}"
            class="prod-img ${extraClass}"
            loading="lazy"
            style="display:block;width:auto;height:auto;max-width:100%;max-height:80vh;object-fit:contain;opacity:0;transition:opacity 0.4s;"
            onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';"
            onload="this.style.display='';this.style.opacity='1';if(this.nextElementSibling)this.nextElementSibling.style.display='none';"
          >
          ${fallback}
        </div>`;
    }

    // Mode par défaut ("cover") : comportement historique, inchangé.
    const fallback = `
        <div class="prod-img-fallback" style="${url ? "display:none;" : "display:flex;"}position:absolute;inset:0;align-items:center;justify-content:center;background:${tone};">
          ${fallbackIcon}
        </div>`;
    if (!url) {
      return `
      <div class="prod-img-wrap" style="background:${tone};position:absolute;inset:0;">
        ${fallback}
      </div>`;
    }
    return `
      <div class="prod-img-wrap" style="background:${tone};position:absolute;inset:0;">
        <img
          src="${url}"
          alt="${p.name}"
          class="prod-img ${extraClass}"
          loading="lazy"
          style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity 0.4s;"
          onerror="this.style.display='none';this.nextElementSibling.style.display='flex';"
          onload="this.style.display='';this.style.opacity='1';this.nextElementSibling.style.display='none';"
        >
        ${fallback}
      </div>`;
  }

  const TOAST_CHECK_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

  function toast(msg) {
    const el = $("#toast");
    el.innerHTML = `<span class="toast-icon">${TOAST_CHECK_ICON}</span><span>${msg}</span>`;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /* ------------------------------------------------------------ */
  /* Micro-interactions : ripple au clic + apparition au défilement */
  /* ------------------------------------------------------------ */
  const RIPPLE_SELECTOR = ".btn-primary, .btn-primary-inverse, .btn-ghost, .pill, .category-card, .product-card, .btn-add-cart";

  function spawnRipple(target, evt) {
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.4;
    const x = (evt.clientX ?? rect.left + rect.width / 2) - rect.left - size / 2;
    const y = (evt.clientY ?? rect.top + rect.height / 2) - rect.top - size / 2;
    const circle = document.createElement("span");
    circle.className = "ripple-circle";
    circle.style.width = circle.style.height = `${size}px`;
    circle.style.left = `${x}px`;
    circle.style.top = `${y}px`;
    const computed = getComputedStyle(target);
    if (computed.position === "static") target.style.position = "relative";
    if (computed.overflow === "visible") target.style.overflow = "hidden";
    target.appendChild(circle);
    circle.addEventListener("animationend", () => circle.remove());
  }

  function initRippleEffect() {
    document.addEventListener("click", (e) => {
      const target = e.target.closest(RIPPLE_SELECTOR);
      if (!target || target.disabled) return;
      spawnRipple(target, e);
    });
  }

  // Fait apparaître en fondu + léger slide-up les sections marquées
  // .reveal-onscroll au moment où elles entrent dans le viewport.
  // observeReveal() sert aussi au contenu injecté après coup (cartes
  // catégories) : l'observateur est partagé.
  let revealIO = null;
  function observeReveal(el, delay = 0) {
    el.style.setProperty("--reveal-delay", `${delay}s`);
    if (!revealIO) { el.classList.add("in-view"); return; }
    revealIO.observe(el);
  }

  function initScrollReveal() {
    if ("IntersectionObserver" in window) {
      revealIO = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in-view");
            revealIO.unobserve(entry.target);
          }
        });
      }, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
    }
    $$(".reveal-onscroll").forEach((t, i) => observeReveal(t, Math.min(i % 3, 2) * 0.08));
  }

  const prefersReducedMotion = () =>
    !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const finePointer = () =>
    !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);

  // Écran d'entrée : la marque apparaît sur fond noir, puis se dissout
  // pendant que la page sort du noir. Joué à chaque chargement de la page
  // d'accueil ; un clic ou une touche le passe immédiatement.
  function initIntro() {
    const intro = $("#intro");
    const body = document.body;
    let seen = false;
    try { seen = sessionStorage.getItem("mb_intro") === "1"; } catch { /* stockage indisponible */ }
    if (!intro || seen || prefersReducedMotion()) {
      if (intro) intro.remove();
      body.classList.add("is-loaded");
      return;
    }
    try { sessionStorage.setItem("mb_intro", "1"); } catch { /* ignoré */ }
    body.classList.add("intro-running");

    let done = false;
    function leave() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      intro.classList.add("is-leaving");
      body.classList.remove("intro-running");
      body.classList.add("is-loaded", "intro-done");
      document.removeEventListener("keydown", leave);
      setTimeout(() => intro.remove(), 1200);
    }
    const timer = setTimeout(leave, 2500);
    intro.addEventListener("click", leave);
    document.addEventListener("keydown", leave);
  }

  // Un seul écouteur de défilement (limité à 1 calcul par frame) pour :
  // barre de progression, en-tête qui se cache en descendant et réapparaît
  // en remontant, bouton "retour en haut" avec anneau de progression.
  function initScrollFx() {
    const header = $("#site-header");
    const bar = $("#scroll-progress");
    const toTop = $("#to-top");
    const ring = toTop && toTop.querySelector(".to-top-ring");
    const RING_LEN = 2 * Math.PI * 20;
    if (ring) ring.style.strokeDasharray = `${RING_LEN}`;

    let lastY = window.scrollY;
    let ticking = false;
    function update() {
      ticking = false;
      const y = window.scrollY;
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, y / max));
      if (bar) bar.style.transform = `scaleX(${progress})`;
      if (ring) ring.style.strokeDashoffset = `${RING_LEN * (1 - progress)}`;
      if (toTop) toTop.classList.toggle("is-visible", y > 600);

      const menuOpen = !$("#mobile-menu").classList.contains("hidden");
      const goingDown = y > lastY + 4;
      const goingUp = y < lastY - 4;
      if (header && !menuOpen) {
        if (goingDown && y > 320) header.classList.add("is-hidden");
        else if (goingUp || y < 320) header.classList.remove("is-hidden");
        document.body.classList.toggle("header-hidden", header.classList.contains("is-hidden"));
      }
      if (Math.abs(y - lastY) > 4) lastY = y;
    }
    window.addEventListener("scroll", () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();

    if (toTop) toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  }

  // Boutons "magnétiques" : suivent légèrement le pointeur (souris uniquement).
  function initMagnetic() {
    if (!finePointer() || prefersReducedMotion()) return;
    $$(".magnetic").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left - r.width / 2) * 0.25;
        const y = (e.clientY - r.top - r.height / 2) * 0.35;
        el.style.transform = `translate(${x}px, ${y}px)`;
      });
      el.addEventListener("pointerleave", () => { el.style.transform = ""; });
    });
  }

  /* ------------------------------------------------------------ */
  /* Hero : alignement de produits en vedette (façon vitrine)       */
  /* ------------------------------------------------------------ */
  // Un modèle en vedette par catégorie, dans cet ordre, jusqu'à 4.
  const HERO_CATEGORY_ORDER = ["backpacks", "handbags", "travel", "totes", "satchels", "coolers", "pouches", "messengers", "firstaid"];
  let heroLineupReady = false;
  function renderHeroLineup() {
    const wrap = $("#hero-lineup");
    if (!wrap || heroLineupReady) return;
    const withPhotos = state.products.filter((p) => p.images && p.images.length);
    if (!withPhotos.length) return;
    heroLineupReady = true;

    const picks = [];
    HERO_CATEGORY_ORDER.forEach((cat) => {
      if (picks.length >= 4) return;
      const p = withPhotos.find((x) => x.category === cat && x.featured)
        || withPhotos.find((x) => x.category === cat);
      if (p) picks.push(p);
    });
    withPhotos.forEach((p) => { if (picks.length < 4 && !picks.includes(p)) picks.push(p); });

    wrap.innerHTML = picks.map((p, i) => `
      <button type="button" class="hero-item" style="--i:${i};" data-id="${p.id}" tabindex="-1">
        <span class="hero-item-media"><img src="${productImageURL(p)}" alt="" ${i < 2 ? "" : 'loading="lazy"'}></span>
        <span class="hero-item-tag">
          <span>${CATEGORY_LABEL[p.category] || ""}</span>
          <strong>${p.name}</strong>
          <em>${priceLabel(p)}</em>
        </span>
      </button>`).join("");
    $$(".hero-item", wrap).forEach((b) => b.addEventListener("click", () => openProduct(Number(b.dataset.id))));
    // Les photos se dévoilent ensemble, une fois chargées (ou après 1,5 s)
    const imgs = $$("img", wrap);
    let left = imgs.length;
    const reveal = () => wrap.classList.add("is-ready");
    imgs.forEach((img) => {
      const done = () => { if (--left === 0) reveal(); };
      if (img.complete) done(); else { img.addEventListener("load", done); img.addEventListener("error", done); }
    });
    setTimeout(reveal, 1500);
  }

  // Carte des implantations : survoler un site dans la liste met en
  // évidence son repère sur la carte, et inversement.
  function initImplantations() {
    const root = $("#implantations");
    if (!root) return;
    const setActive = (key) => {
      $$("[data-site]", root).forEach((el) => el.classList.toggle("is-active", !!key && el.dataset.site === key));
    };
    $$("[data-site]", root).forEach((el) => {
      el.addEventListener("pointerenter", () => setActive(el.dataset.site));
      el.addEventListener("pointerleave", () => setActive(null));
      el.addEventListener("click", () => setActive(el.dataset.site));
    });
  }

  // Visuels éditoriaux de l'accueil : photo d'un modèle en vedette de la
  // catégorie indiquée par data-studio, posée sur le mur de studio.
  function renderStudioImages() {
    $$("[data-studio]").forEach((el) => {
      if (el.dataset.filled) return;
      const cat = el.dataset.studio;
      const p = state.products.find((x) => x.category === cat && x.featured && x.images && x.images.length)
        || state.products.find((x) => x.category === cat && x.images && x.images.length);
      if (!p) return;
      el.dataset.filled = "1";
      el.innerHTML = `<img src="${productImageURL(p)}" alt="${p.name}" loading="lazy">`;
    });
  }

  // Pièces signatures : modèles en vedette (avec prix) non montrés dans le hero.
  let signatureReady = false;
  function renderSignature() {
    const grid = $("#signature-grid");
    if (!grid || signatureReady || !state.products.length) return;
    signatureReady = true;
    const inHero = new Set($$("#hero-lineup [data-id]").map((b) => Number(b.dataset.id)));
    const pool = state.products.filter((p) => p.images && p.images.length && hasPrice(p) && !inHero.has(p.id));
    const picks = [...pool.filter((p) => p.featured), ...pool.filter((p) => !p.featured)].slice(0, 4);
    grid.innerHTML = picks.map((p, i) => `
      <button type="button" class="signature-card reveal-onscroll" data-id="${p.id}">
        <span class="signature-media studio"><img src="${productImageURL(p)}" alt="${p.name}" loading="lazy"></span>
        <span class="signature-cat">${CATEGORY_LABEL[p.category] || ""}</span>
        <span class="signature-name font-display">${p.name}</span>
        <span class="signature-price">${priceLabel(p)}</span>
      </button>`).join("");
    $$(".signature-card", grid).forEach((c, i) => {
      c.addEventListener("click", () => openProduct(Number(c.dataset.id)));
      observeReveal(c, i * 0.08);
    });
  }

  // Défilement du hero : la vitrine glisse plus lentement que la page et
  // le texte central s'estompe ; l'en-tête reste clair sur fond sombre.
  function initHeroScroll() {
    const hero = $("#top");
    const header = $("#site-header");
    const lineup = $("#hero-lineup");
    const center = $(".hero-center");
    if (!hero || !header) return;
    const motion = !prefersReducedMotion();
    let ticking = false;
    function update() {
      ticking = false;
      const y = window.scrollY;
      const h = hero.offsetHeight;
      header.classList.toggle("on-dark", y < h - 80);
      if (!motion || y > h) return;
      const t = y / h;
      if (lineup) lineup.style.transform = `translate3d(0, ${y * 0.35}px, 0) scale(${1 + t * 0.06})`;
      if (center) {
        center.style.transform = `translate3d(0, ${y * 0.15}px, 0)`;
        center.style.opacity = String(Math.max(0, 1 - t * 1.6));
      }
    }
    window.addEventListener("scroll", () => {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();
  }

  // Anime les chiffres clés de la section "La Maison" (0 -> valeur) au
  // moment où ils entrent dans le viewport, via IntersectionObserver.
  function initStatsCounters() {
    const counters = $$(".stat-counter[data-counter]");
    if (!counters.length) return;

    const reduceMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function animateCounter(el) {
      // Valeurs non numériques (ex: "∞") : simple effet d'apparition.
      if (el.hasAttribute("data-static")) {
        el.textContent = el.dataset.static;
        if (!reduceMotion) el.classList.add("stat-counter--pop");
        return;
      }

      const target = parseFloat(el.dataset.target || "0");
      const suffix = el.dataset.suffix || "";
      const decimals = (el.dataset.target || "").includes(".")
        ? el.dataset.target.split(".")[1].length
        : 0;

      if (reduceMotion || !target) {
        el.textContent = `${target}${suffix}`;
        return;
      }

      const duration = 1200;
      const start = performance.now();

      function tick(now) {
        const progress = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
        const value = (target * eased).toFixed(decimals);
        el.textContent = `${value}${suffix}`;
        if (progress < 1) {
          requestAnimationFrame(tick);
        } else {
          el.textContent = `${target}${suffix}`;
        }
      }
      requestAnimationFrame(tick);
    }

    if (!("IntersectionObserver" in window)) {
      counters.forEach(animateCounter);
      return;
    }

    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          animateCounter(entry.target);
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.4, rootMargin: "0px 0px -10% 0px" });

    counters.forEach((el) => io.observe(el));
  }

  /* ------------------------------------------------------------ */
  /* Persistance du panier                                          */
  /* ------------------------------------------------------------ */
  // Une ligne de panier = un produit DANS une couleur donnée. Auparavant
  // les lignes étaient fusionnées par id seul : ajouter le même sac en Noir
  // puis en Camel écrasait la première couleur.
  const cartLineKey = (id, color) => `${id}|${color || ""}`;

  function loadCart() {
    try {
      const raw = JSON.parse(localStorage.getItem("mariabag_cart") || "[]");
      return raw.map((i) => ({ ...i, key: i.key || cartLineKey(i.id, i.color) }));
    } catch {
      return [];
    }
  }
  function saveCart() {
    try {
      localStorage.setItem("mariabag_cart", JSON.stringify(cart));
    } catch { /* stockage indisponible (navigation privée) : panier en mémoire */ }
    renderCartBadge();
  }

  // Liste des couleurs d'un produit ("Noir, Camel" -> ["Noir", "Camel"]).
  const colorsOf = (p) => (p.color || "").split(",").map((c) => c.trim()).filter(Boolean);

  // Pièces déjà au panier pour un produit, toutes couleurs confondues
  // (le stock est géré par produit, pas par couleur).
  function cartQtyForProduct(id) {
    return cart.filter((i) => i.id === id).reduce((n, i) => n + i.qty, 0);
  }

  // Quantité encore ajoutable sans dépasser le stock. Les produits "sur
  // commande" (stock à 0) restent commandables sans plafond.
  function maxAddable(p) {
    if (!p.in_stock || !(p.stock > 0)) return Infinity;
    return Math.max(0, p.stock - cartQtyForProduct(p.id));
  }

  function bumpCartBadge() {
    const badge = $("#cart-count");
    if (!badge) return;
    badge.classList.remove("bump");
    // force reflow so the animation can retrigger on consecutive adds
    void badge.offsetWidth;
    badge.classList.add("bump");
  }

  function addToCart(product, qty = 1, { silent = false } = {}) {
    const key = cartLineKey(product.id, product.color);
    const existing = cart.find((i) => i.key === key);
    if (existing) {
      existing.qty += qty;
    } else {
      cart.push({
        key, id: product.id, name: product.name, price: product.price,
        category: product.category, color: product.color,
        image_seed: product.image_seed, images: product.images || [],
        stock: product.in_stock ? product.stock : null, qty,
      });
    }
    saveCart();
    renderCartDrawer();
    if (!silent) toast(`${product.name} ajouté à votre panier`);
    bumpCartBadge();
  }

  function updateQty(key, delta) {
    const item = cart.find((i) => i.key === key);
    if (!item) return;
    if (delta > 0 && item.stock > 0 && cartQtyForProduct(item.id) >= item.stock) {
      toast(`Stock maximum atteint (${item.stock} pièces)`);
      return;
    }
    item.qty += delta;
    if (item.qty <= 0) cart = cart.filter((i) => i.key !== key);
    saveCart();
    renderCartDrawer();
  }

  function removeFromCart(key) {
    cart = cart.filter((i) => i.key !== key);
    saveCart();
    renderCartDrawer();
  }

  // Petite image qui « vole » de la photo produit jusqu'à l'icône panier.
  function flyToCart(sourceEl) {
    const target = $("#cart-toggle");
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!sourceEl || !target || reduce || !sourceEl.animate) { bumpCartBadge(); return; }
    const from = sourceEl.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    if (!from.width || !to.width) return;

    const size = Math.min(from.width, from.height, 160);
    const ghost = document.createElement("div");
    ghost.className = "fly-ghost";
    const img = sourceEl.tagName === "IMG" ? sourceEl : sourceEl.querySelector("img");
    if (img && img.src) ghost.style.backgroundImage = `url("${img.currentSrc || img.src}")`;
    Object.assign(ghost.style, {
      width: `${size}px`, height: `${size}px`,
      left: `${from.left + from.width / 2 - size / 2}px`,
      top: `${from.top + from.height / 2 - size / 2}px`,
    });
    document.body.appendChild(ghost);

    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    ghost.animate([
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(.55)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(.12)`, opacity: 0.3 },
    ], { duration: 750, easing: "cubic-bezier(.5,0,.2,1)" }).finished
      .catch(() => {})
      .then(() => { ghost.remove(); bumpCartBadge(); });
  }

  function cartSubtotal() {
    return cart.reduce((sum, i) => sum + i.price * i.qty, 0);
  }

  // Nombre total de pièces dans le panier, tous articles/couleurs confondus.
  function cartTotalQty() {
    return cart.reduce((sum, i) => sum + i.qty, 0);
  }

  /* ------------------------------------------------------------ */
  /* En-tête : défilement + menu mobile                             */
  /* ------------------------------------------------------------ */
  function initHeader() {
    const header = $("#site-header");
    const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 40);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // Menu mobile plein écran : bloque le défilement de la page derrière.
    const menu = $("#mobile-menu");
    const toggle = $("#menu-toggle");
    const setMenu = (open) => {
      menu.classList.toggle("hidden", !open);
      menu.setAttribute("aria-hidden", String(!open));
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Fermer le menu" : "Ouvrir le menu");
      document.body.classList.toggle("menu-open", open);
      if (open) header.classList.remove("is-hidden");
    };
    toggle.addEventListener("click", () => setMenu(menu.classList.contains("hidden")));
    $$("#mobile-menu a").forEach((a) => a.addEventListener("click", () => setMenu(false)));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
  }

  /* ------------------------------------------------------------ */
  /* Cartes catégories                                               */
  /* ------------------------------------------------------------ */
  function renderCategoryCards() {
    const wrap = $("#category-cards");
    if (!wrap || !state.categories.length) return;
    wrap.innerHTML = state.categories.map((cat) => {
      // Use the first uploaded photo from a product in this category, if any.
      const sample = state.products.find((p) => p.category === cat.slug && p.images && p.images.length);
      const imgUrl = sample ? productImageURL(sample, 600, 750) : null;
      const tone = toneFor(cat.slug);
      return `
        <a class="category-card reveal-onscroll" href="/collection?cat=${cat.slug}">
          <div class="relative w-full pt-[133%]">
            ${productImgTag(sample || { category: cat.slug, color: "Sable", image_seed: cat.slug }, 600, 800)}
          </div>
          <div class="category-card-label">
            <h3 class="font-display text-2xl leading-tight">${cat.label}</h3>
            <span class="category-card-cta">${cat.count ? `${cat.count} modèle${cat.count > 1 ? "s" : ""}` : "Voir la sélection"} <span aria-hidden="true">→</span></span>
          </div>
        </a>
      `;
    }).join("");
    $$(".category-card", wrap).forEach((c, i) => observeReveal(c, i * 0.08));
  }

  /* ------------------------------------------------------------ */
  /* Filtre & recherche                                             */
  /* ------------------------------------------------------------ */
  function initFilterBar() {
    // Les pastilles de catégorie utilisent data-cat="..." (pas data-filter)
    // et les classes pill / pill-active (pas .active) dans le gabarit.
    const filters = $$("#filter-pills [data-cat]");
    filters.forEach((f) => f.addEventListener("click", () => {
      const val = f.getAttribute("data-cat");
      filterByCategory(val);
      $$("#filter-pills [data-cat]").forEach((x) => x.classList.remove("pill-active"));
      f.classList.add("pill-active");
    }));

    // L'input de recherche s'appelle #search-input dans le gabarit.
    const search = $("#search-input");
    if (search) {
      search.addEventListener("input", (e) => {
        clearTimeout(searchDebounce);
        state.search = e.target.value.toLowerCase();
        searchDebounce = setTimeout(() => fetchProducts(), 300);
      });
    }

    // Le tri est un <select id="sort-select">, pas des boutons [data-sort].
    const sortSelect = $("#sort-select");
    if (sortSelect) {
      sortSelect.addEventListener("change", (e) => {
        state.sort = e.target.value;
        fetchProducts();
      });
    }
  }

  // /collection?cat=backpacks&tri=newest — utilisé par les liens de
  // l'accueil, du menu et du pied de page.
  function applyUrlFilters() {
    const params = new URLSearchParams(window.location.search);
    const cat = params.get("cat");
    const sort = params.get("tri");
    if (cat && $(`#filter-pills [data-cat="${cat}"]`)) {
      state.activeCategory = cat;
      $$("#filter-pills [data-cat]").forEach((x) => x.classList.toggle("pill-active", x.dataset.cat === cat));
    }
    const sortSelect = $("#sort-select");
    if (sort && sortSelect && [...sortSelect.options].some((o) => o.value === sort)) {
      state.sort = sort;
      sortSelect.value = sort;
    }
    const subject = $('#contact-form [name="subject"]');
    if (subject && params.get("sujet")) subject.value = params.get("sujet");
  }

  function filterByCategory(slug) {
    state.activeCategory = slug;
    fetchProducts();
  }

  /* ------------------------------------------------------------ */
  /* Catalogue                                                       */
  /* ------------------------------------------------------------ */
  // Petit helper : le serveur (plan gratuit Render) peut mettre 20-50s à se
  // réveiller après une période d'inactivité. Le tout premier appel API peut
  // donc échouer/timeout — on retente automatiquement avant d'abandonner,
  // plutôt que d'afficher silencieusement un catalogue vide.
  async function fetchWithRetry(url, { retries = 3, delayMs = 2500, timeoutMs = 15000 } = {}) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(t);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        clearTimeout(t);
        console.warn(`fetch ${url} — tentative ${attempt}/${retries} échouée :`, err.message);
        if (attempt === retries) throw err;
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  function showCatalogError() {
    const grid = $("#product-grid");
    if (!grid) return;
    grid.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:48px 16px;">
        <p style="font-size:15px;margin-bottom:12px;">
          Impossible de charger le catalogue pour le moment. Le serveur est peut-être
          en train de démarrer — merci de réessayer dans quelques secondes.
        </p>
        <button onclick="window.__mbRetryFetchProducts && window.__mbRetryFetchProducts()"
                style="border:1px solid currentColor;padding:8px 20px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;">
          Réessayer
        </button>
      </div>`;
  }

  async function fetchProducts() {
    const grid = $("#product-grid");
    if (grid) grid.classList.add("grid-fade-out");
    try {
      const data = await fetchWithRetry(API.products);
      // Extraire les produits de l'objet API (qui a count, currency, products)
      state.products = Array.isArray(data) ? data : (data.products || []);
    } catch (err) {
      console.error("Erreur chargement produits (après plusieurs tentatives)", err);
      state.products = [];
      showCatalogError();
      window.__mbRetryFetchProducts = fetchProducts;
      return;
    }

    let filtered = [...state.products];
    if (state.activeCategory !== "all") {
      filtered = filtered.filter((p) => p.category === state.activeCategory);
    }
    if (state.search) {
      filtered = filtered.filter((p) =>
        p.name.toLowerCase().includes(state.search) ||
        p.description.toLowerCase().includes(state.search)
      );
    }

    // Tri
    if (state.sort === "newest") {
      filtered.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } else if (state.sort === "price_asc") {
      filtered.sort((a, b) => a.price - b.price);
    } else if (state.sort === "price_desc") {
      filtered.sort((a, b) => b.price - a.price);
    } else if (state.sort === "rating") {
      filtered.sort((a, b) => b.rating - a.rating);
    } else if (state.sort === "featured") {
      filtered.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
    }

    renderProducts(filtered);
    renderCategoryCards();
    renderHeroLineup();
    renderStudioImages();
    renderSignature();

    const meta = $("#results-meta");
    if (meta) {
      meta.textContent = filtered.length
        ? `${filtered.length} pièce${filtered.length > 1 ? "s" : ""}`
        : "";
    }

    if (grid) requestAnimationFrame(() => grid.classList.remove("grid-fade-out"));
  }

  // Détermine le badge discret affiché en haut à gauche de la photo.
  // On s'appuie UNIQUEMENT sur les champs déjà fournis par l'API produit
  // (is_new, featured) — aucune donnée backend n'est inventée ni modifiée.
  // "SUR MESURE" reste prêt à l'emploi si un champ dédié (ex: p.custom)
  // est ajouté côté backend plus tard.
  function productBadge(p) {
    if (p.is_new) return { label: "Nouveau", cls: "product-badge--new" };
    if (p.custom || p.category === "custom") return { label: "Sur mesure", cls: "product-badge--custom" };
    if (p.featured) return { label: "Artisanal", cls: "product-badge--artisanal" };
    return null;
  }

  function renderProducts(products) {
    const grid = $("#product-grid");
    const emptyState = $("#empty-state");
    if (!grid) return;

    if (!products.length) {
      grid.innerHTML = "";
      grid.classList.add("hidden");
      if (emptyState) emptyState.classList.remove("hidden");
      return;
    }
    grid.classList.remove("hidden");
    if (emptyState) emptyState.classList.add("hidden");

    grid.innerHTML = products.map((p, idx) => {
      const swatch = colorHex(p.color);
      const hasDiscount = p.compare_price && p.compare_price > p.price;
      const url = productImageURL(p, 400, 500);
      const cardDelay = Math.min(idx % 8, 7) * 0.05;
      const badge = productBadge(p);
      const inStock = p.in_stock !== false;

      return `
        <div class="product-card" style="--card-delay:${cardDelay}s;" data-product-id="${p.id}">
          <button type="button" class="product-media-btn" data-open-product="${p.id}" aria-label="Voir ${p.name}">
            <div class="product-media">
              ${url ? `
                <img src="${url}" alt="${p.name}" loading="lazy" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';">
              ` : ""}
              <span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;${url ? "display:none;" : ""}">
                <svg class="prod-icon" style="color:${swatch};" viewBox="0 0 100 100">
                  <use href="#${CATEGORY_ICON[p.category]}"/>
                </svg>
              </span>
              ${url && p.images.length > 1 ? `<img class="product-img-alt" src="${productImageURL(p, 400, 500, 1)}" alt="" loading="lazy" aria-hidden="true">` : ""}
              ${badge ? `<span class="product-badge ${badge.cls}">${badge.label}</span>` : ""}
              ${hasDiscount ? `<span class="product-discount-badge">−${Math.round(100 - (p.price / p.compare_price) * 100)}%</span>` : ""}
            </div>
          </button>

          <button type="button" class="product-info" data-open-product="${p.id}" aria-label="Voir ${p.name}">
            <p class="product-category">${CATEGORY_LABEL[p.category]} · ${p.color}</p>
            <h3 class="product-title font-display">${p.name}</h3>
            <div class="product-price-row">
              <span class="product-price">${priceLabel(p)}</span>
              ${hasDiscount ? `<span class="product-price-compare">${fmtPrice(p.compare_price)}</span>` : ""}
            </div>
          </button>

          ${hasPrice(p) ? `
          <button type="button" class="btn-add-cart" data-quick-add="${p.id}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 7h12l-1 13H7L6 7Z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/>
            </svg>
            <span class="btn-add-cart-label">Ajouter<span class="hide-xs"> au panier</span></span>
          </button>` : `
          <a href="/contact" class="btn-add-cart" data-ask-price="${p.name}">
            <span class="btn-add-cart-label">Demander le prix</span>
          </a>`}
          <p class="stock-indicator ${inStock ? "" : "stock-indicator--on-order"}">
            <span class="stock-dot"></span>
            ${inStock ? `En stock<span class="hide-xs"> — Expédition 24h</span>` : "Sur commande"}
          </p>
        </div>
      `;
    }).join("");
  }

  // "Demander le prix" (modèles sans prix) : ferme la fiche si besoin,
  // préremplit le sujet du formulaire de contact et y fait défiler.
  function initAskPrice() {
    document.addEventListener("click", (e) => {
      const link = e.target.closest("[data-ask-price]");
      if (!link) return;
      e.preventDefault();
      e.stopPropagation();
      closeModal("#product-modal");
      const text = `Demande de prix — ${link.dataset.askPrice}`;
      const subject = $('#contact-form [name="subject"]');
      if (!subject) {
        window.location.href = `/contact?sujet=${encodeURIComponent(text)}#contact`;
        return;
      }
      subject.value = text;
      const target = $("#contact");
      if (target) setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
    });
  }

  /* ------------------------------------------------------------ */
  /* Délégation de clic sur la grille produits                       */
  /* ------------------------------------------------------------ */
  // #product-grid est un conteneur STATIQUE (présent dans le gabarit dès
  // le chargement de la page) : on lui attache UN SEUL écouteur, une seule
  // fois, plutôt que de ré-attacher un addEventListener sur chaque carte
  // à chaque re-rendu (filtre, recherche, tri). Les cartes, elles, sont
  // recréées à chaque appel de renderProducts() via innerHTML — un
  // listener posé directement dessus serait perdu au rendu suivant, ce
  // qui explique pourquoi il fallait parfois cliquer 2 fois (le 1er clic
  // tombait sur une carte dont le listener avait déjà été jeté par un
  // re-rendu, le 2e clic tombait sur la carte "fraîche" et fonctionnait).
  // La délégation sur le parent survit à tous les re-rendus.
  //
  // Le bouton "Ajouter au panier" est géré EN PREMIER et ne doit jamais
  // déclencher l'ouverture de la fiche produit (modale).
  function initProductGridEvents() {
    const grid = $("#product-grid");
    if (!grid) return;
    grid.addEventListener("click", (e) => {
      const addBtn = e.target.closest("[data-quick-add]");
      if (addBtn && grid.contains(addBtn)) {
        e.preventDefault();
        e.stopPropagation();
        quickAddToCart(addBtn);
        return;
      }

      const openTrigger = e.target.closest("[data-open-product]");
      const card = e.target.closest(".product-card");
      if (!card || !grid.contains(card)) return;
      if (!openTrigger) return; // clic hors zone image/infos (ex: indicateur de stock) : ignoré
      e.preventDefault();
      e.stopPropagation();
      const id = Number(card.dataset.productId);
      if (Number.isFinite(id)) openProduct(id);
    });
  }

  /* ------------------------------------------------------------ */
  /* Ajout rapide au panier depuis la grille catalogue                */
  /* ------------------------------------------------------------ */
  // Conserve la compatibilité avec le circuit d'ajout au panier existant
  // (addToCart(product, qty) + localStorage) plutôt que d'introduire une
  // signature différente : on retrouve le produit déjà chargé en mémoire
  // (state.products) à partir de son id, puis on réutilise addToCart tel
  // quel. La quantité par défaut respecte la règle de vente en gros
  // (MIN_ORDER_QTY pièces), exactement comme dans la modale produit.
  function quickAddToCart(btn) {
    if (btn.dataset.busy === "1") return;
    const id = Number(btn.dataset.quickAdd);
    const product = state.products.find((p) => p.id === id);
    if (!product) return;

    const qty = Math.min(MIN_ORDER_QTY, maxAddable(product));
    if (qty <= 0) {
      toast("Tout le stock de ce produit est déjà dans votre panier");
      return;
    }
    // p.color peut contenir plusieurs couleurs ("Noir, Camel") : l'ajout
    // rapide prend la première, comme la sélection par défaut de la fiche.
    addToCart({ ...product, color: colorsOf(product)[0] || product.color }, qty);
    const card = btn.closest(".product-card");
    flyToCart(card && card.querySelector(".product-media img"));
    playAddedFeedback(btn);
  }

  // Anime temporairement le bouton en état "succès" (vert #10B981,
  // texte "AJOUTÉ ✓") pendant 1.5s avant de revenir à son état initial.
  function playAddedFeedback(btn) {
    const label = btn.querySelector(".btn-add-cart-label");
    if (!label) return;
    const originalText = label.dataset.originalText || label.innerHTML;
    label.dataset.originalText = originalText;

    btn.dataset.busy = "1";
    btn.classList.add("is-added");
    label.textContent = "Ajouté ✓";

    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.classList.remove("is-added");
      label.innerHTML = originalText;
      btn.dataset.busy = "0";
    }, 1500);
  }

  /* ------------------------------------------------------------ */
  /* Modal produit                                                   */
  /* ------------------------------------------------------------ */
  function openModal(sel) {
    const m = $(sel);
    if (m) m.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    document.body.classList.add("modal-open");
  }

  // Anime la sortie (fondu + léger retrait) avant de masquer réellement la
  // fenêtre modale, plutôt que de la faire disparaître instantanément.
  function closeModal(sel) {
    const m = $(sel);
    if (m && !m.classList.contains("hidden")) {
      const panel = m.querySelector(".modal-panel, .drawer-panel");
      const finish = () => {
        m.classList.add("hidden");
        if (panel) panel.classList.remove("is-closing");
        const anyOpen = ["#product-modal", "#cart-drawer", "#checkout-modal"]
          .some((s) => { const el = $(s); return el && !el.classList.contains("hidden"); });
        if (!anyOpen) { document.body.style.overflow = ""; document.body.classList.remove("modal-open"); }
      };
      if (panel) {
        panel.classList.add("is-closing");
        panel.addEventListener("animationend", finish, { once: true });
        // filet de sécurité si l'animation ne se déclenche pas
        setTimeout(finish, 320);
      } else {
        finish();
      }
      return;
    }
    if (m) m.classList.add("hidden");
  }

  // Empêche les doubles/triples appels si l'utilisateur clique plusieurs
  // fois rapidement pendant qu'une requête est déjà en cours (ce qui, sur
  // un serveur lent à répondre, pouvait auparavant donner l'impression
  // qu'il fallait "cliquer plusieurs fois" pour que la modale s'ouvre).
  let productRequestId = 0;
  async function openProduct(id) {
    const reqId = ++productRequestId;
    try {
      const p = await fetchWithRetry(API.product(id), { retries: 2, delayMs: 1200, timeoutMs: 12000 });
      // Si l'utilisateur a cliqué sur une autre carte entre-temps, on
      // ignore cette réponse devenue obsolète.
      if (reqId !== productRequestId) return;
      renderProductModal(p);
      openModal("#product-modal");
    } catch (err) {
      if (reqId !== productRequestId) return;
      console.error("Erreur chargement produit", err);
      toast("Erreur de chargement du produit — réessayez");
    }
  }

  // Une couleur est "claire" si sa luminance est élevée : la coche de la
  // pastille sélectionnée passe alors en noir pour rester visible.
  function isLightHex(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 160;
  }

  const STAR_PATH = "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z";

  function renderProductModal(p) {
    const hasDiscount = p.compare_price && p.compare_price > p.price;
    const colorImages = p.color_images || {};
    const colorList = colorsOf(p);
    let selectedColor = colorList[0] || "";

    // Si la couleur sélectionnée par défaut a une photo associée, on
    // l'affiche directement comme photo principale au chargement.
    const initialColorUrl = (selectedColor && colorImages[selectedColor]) || null;
    let activeImgIdx = 0;
    if (initialColorUrl && p.images && p.images.length) {
      const foundIdx = p.images.findIndex((u) => u === initialColorUrl);
      if (foundIdx >= 0) activeImgIdx = foundIdx;
    }

    const rating = Number(p.rating) || 0;
    const fullStars = Math.floor(rating);
    const halfStar = rating % 1 !== 0;
    const starsHTML = Array.from({ length: 5 }, (_, i) => {
      if (i === fullStars && halfStar) return `<svg viewBox="0 0 24 24"><defs><linearGradient id="hg"><stop offset="50%" stop-color="#0D0D0D"/><stop offset="50%" stop-color="#ddd"/></linearGradient></defs><path fill="url(#hg)" d="${STAR_PATH}"/></svg>`;
      return `<svg viewBox="0 0 24 24" style="fill:${i < fullStars ? "#0D0D0D" : "#ddd"};"><path d="${STAR_PATH}"/></svg>`;
    }).join("");

    const swatches = colorList.map((c, i) => {
      const tone = colorHex(c);
      return `<button type="button" class="modal-color-swatch${i === 0 ? " is-active" : ""}${isLightHex(tone) ? " is-light" : ""}"
            data-color="${c}" role="radio" aria-checked="${i === 0}" aria-label="${c}" title="${c}" style="--sw:${tone};"></button>`;
    }).join("");

    const colorsHTML = colorList.length > 0 ? `
        <div class="pm-block">
          <p class="pm-label">Couleur <span class="pm-label-value" id="modal-color-label">${selectedColor}</span></p>
          <div class="pm-swatches" role="radiogroup" aria-label="Couleur">${swatches}</div>
        </div>` : "";

    const lowStock = p.in_stock && p.stock > 0 && p.stock <= 5;
    const stockHTML = p.in_stock
      ? `<span class="pm-stock${lowStock ? " pm-stock--low" : ""}"><span class="stock-dot"></span>${lowStock ? `Plus que ${p.stock} en stock` : p.stock >= 999 ? "En stock" : `${p.stock} en stock`}</span>`
      : `<span class="pm-stock pm-stock--order"><span class="stock-dot"></span>Sur commande</span>`;

    const discountPct = hasDiscount ? Math.round(100 - (p.price / p.compare_price) * 100) : 0;

    const content = `
      <div class="pm-gallery">
        <div id="modal-main-img" class="pm-main-img">
          ${productImgTag(p, 800, 1000, "", "contain-flex", initialColorUrl)}
          ${hasDiscount ? `<span class="pm-discount">−${discountPct}%</span>` : ""}
        </div>
        ${p.images && p.images.length > 1 ? `
          <div class="pm-thumbs">
            ${p.images.map((_, idx) => {
              const url = productImageURL(p, 200, 200, idx);
              return `<button type="button" class="modal-thumb${idx === activeImgIdx ? " is-active" : ""}" data-idx="${idx}" aria-label="Photo ${idx + 1}">
                  ${url ? `<img src="${url}" alt="" loading="lazy">` : ""}
                </button>`;
            }).join("")}
          </div>` : ""}
      </div>

      <div class="pm-info">
        <div class="pm-head">
          <p class="pm-eyebrow">${CATEGORY_LABEL[p.category] || ""}</p>
          <h2 class="font-display pm-title">${p.name}</h2>
          ${rating ? `<div class="pm-rating"><span class="pm-stars">${starsHTML}</span><span>${rating.toFixed(1)}/5</span></div>` : ""}
        </div>

        <div class="pm-price-row">
          <span class="pm-price">${priceLabel(p)}</span>
          ${hasDiscount ? `<span class="pm-price-compare">${fmtPrice(p.compare_price)}</span>` : ""}
          ${hasPrice(p) ? `<span class="pm-unit">/ pièce</span>` : ""}
        </div>

        ${p.description ? `<p class="pm-desc">${p.description}</p>` : ""}

        ${colorsHTML}

        <dl class="pm-specs">
          ${p.material ? `<div><dt>Matière</dt><dd>${p.material}</dd></div>` : ""}
          <div><dt>Disponibilité</dt><dd>${stockHTML}</dd></div>
          <div><dt>Paiement</dt><dd>À la livraison</dd></div>
        </dl>

        ${hasPrice(p) ? "" : `
          <div class="pm-ask">
            <p>Le prix de ce modèle est communiqué sur demande (vente en gros).</p>
            <a href="/contact" class="btn-primary" data-ask-price="${p.name}"><span>Demander le prix</span></a>
          </div>`}
        <p class="pm-label"${hasPrice(p) ? "" : " hidden"}>Quantité</p>
        <div class="modal-cta-row"${hasPrice(p) ? "" : " hidden"}>
          <div class="modal-qty-cart-row">
            <div class="pm-qty">
              <button type="button" id="modal-qty-minus" aria-label="Retirer une pièce">−</button>
              <input id="modal-qty" type="number" inputmode="numeric" min="1" value="${MIN_ORDER_QTY}" aria-label="Quantité">
              <button type="button" id="modal-qty-plus" aria-label="Ajouter une pièce">+</button>
            </div>
            <button type="button" class="btn-primary pm-add" id="modal-add-to-cart">
              <span class="pm-add-label">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l-1 13H7L6 7Z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/></svg>
                <span id="modal-add-text">Ajouter au panier</span>
              </span>
            </button>
          </div>
          <p class="pm-total"><span>Total</span><strong id="modal-line-total"></strong><small id="modal-line-detail"></small></p>
          <div class="pm-min" id="modal-min">
            <div class="pm-min-bar"><span id="modal-min-bar"></span></div>
            <p id="modal-min-text"></p>
          </div>
        </div>

        <div id="modal-added" class="pm-added" hidden>
          <div class="pm-added-head">
            <span class="pm-added-icon">${TOAST_CHECK_ICON}</span>
            <div>
              <p class="pm-added-title">Ajouté au panier</p>
              <p class="pm-added-sub" id="modal-added-sub"></p>
            </div>
          </div>
          <div class="pm-added-actions">
            <button type="button" class="btn-primary" id="modal-view-cart"><span>Voir le panier</span></button>
            <button type="button" class="btn-ghost" id="modal-continue">Continuer mes achats</button>
          </div>
        </div>

        ${p.related && p.related.length ? `
          <div class="pm-related">
            <p class="pm-label">Vous aimerez aussi</p>
            <div class="pm-related-list">
              ${p.related.slice(0, 4).map((r) => {
                const rUrl = productImageURL(r, 200, 200);
                const rSwatch = colorHex(colorsOf(r)[0]);
                return `<button type="button" class="related-item" data-id="${r.id}" title="${r.name}">
                  <span class="related-media">
                    ${rUrl ? `<img src="${rUrl}" alt="" loading="lazy" onerror="this.style.display='none';">` : `<svg style="width:20px;height:20px;color:${rSwatch};" viewBox="0 0 100 100"><use href="#${CATEGORY_ICON[r.category]}"/></svg>`}
                  </span>
                  <span class="related-name">${r.name}</span>
                  <span class="related-price">${priceLabel(r)}</span>
                </button>`;
              }).join("")}
            </div>
          </div>` : ""}
      </div>
    `;

    // — Injecter le HTML en PREMIER pour que les éléments existent dans le DOM —
    // IMPORTANT : on injecte dans #product-modal-content (la zone interne
    // prévue dans le gabarit), JAMAIS dans #product-modal lui-même.
    // #product-modal contient aussi l'overlay assombri (data-close-modal)
    // et le cadre centré (.modal-panel) : les écraser avec innerHTML
    // supprimait le fond assombri et le centrage, ce qui provoquait
    // l'affichage "mélangé" décalé sous le catalogue.
    $("#product-modal-content").innerHTML = content;
    $("#product-modal-content").scrollTop = 0;

    // — Galerie —
    function showMainImage(url) {
      const mainImg = $("#modal-main-img .prod-img");
      if (!mainImg || !url || mainImg.getAttribute("src") === url) return;
      mainImg.style.opacity = "0";
      mainImg.onload = () => { mainImg.style.opacity = "1"; };
      mainImg.src = url;
    }
    function switchModalImage(idx) {
      activeImgIdx = idx;
      showMainImage(productImageURL(p, 800, 1000, idx));
      $$(".modal-thumb").forEach((t) => t.classList.toggle("is-active", Number(t.dataset.idx) === idx));
    }
    $$(".modal-thumb").forEach((thumb) => {
      thumb.addEventListener("click", () => switchModalImage(Number(thumb.dataset.idx)));
    });

    // — Couleurs —
    // Au clic sur une pastille, on met à jour la couleur sélectionnée ET,
    // si une photo a été associée à cette couleur (côté admin), on bascule
    // la photo principale sur cette photo.
    $$(".modal-color-swatch").forEach((sw) => {
      sw.addEventListener("click", () => {
        selectedColor = sw.dataset.color;
        const label = $("#modal-color-label");
        if (label) label.textContent = selectedColor;
        $$(".modal-color-swatch").forEach((s) => {
          s.classList.toggle("is-active", s === sw);
          s.setAttribute("aria-checked", String(s === sw));
        });
        const colorUrl = colorImages[selectedColor];
        if (colorUrl) {
          const matchIdx = (p.images || []).findIndex((u) => u === colorUrl);
          if (matchIdx >= 0) switchModalImage(matchIdx);
          else showMainImage(colorUrl);
        }
        hideAdded();
      });
    });

    // — Quantité & ajout au panier —
    // Quantité par défaut = MIN_ORDER_QTY (vente en gros). Le minimum de
    // 7 pièces s'applique au TOTAL du panier (produits/couleurs cumulés) :
    // on affiche en direct la progression vers ce minimum, et la quantité
    // est plafonnée au stock restant (déduction faite du panier).
    const qtyInput = $("#modal-qty");
    const addBtn = $("#modal-add-to-cart");
    let qty = MIN_ORDER_QTY;

    function refreshQtyUI() {
      const max = maxAddable(p);
      const soldOut = max <= 0;
      if (!soldOut) qty = Math.max(1, Math.min(qty, max));
      qtyInput.value = soldOut ? 0 : qty;
      qtyInput.max = Number.isFinite(max) ? max : "";
      qtyInput.disabled = soldOut;
      $("#modal-qty-minus").disabled = soldOut || qty <= 1;
      $("#modal-qty-plus").disabled = soldOut || qty >= max;

      if (!addBtn.classList.contains("is-added")) {
        addBtn.disabled = soldOut;
        $("#modal-add-text").textContent = soldOut ? "Stock déjà au panier" : "Ajouter au panier";
      }
      $("#modal-line-total").textContent = soldOut ? "—" : fmtPrice(p.price * qty);
      $("#modal-line-detail").textContent = soldOut ? "" : `${qty} × ${fmtPrice(p.price)}`;

      const after = cartTotalQty() + (soldOut ? 0 : qty);
      const reached = after >= MIN_ORDER_QTY;
      $("#modal-min-bar").style.width = `${Math.min(after / MIN_ORDER_QTY, 1) * 100}%`;
      $("#modal-min").classList.toggle("is-reached", reached);
      $("#modal-min-text").innerHTML = reached
        ? `<strong>Minimum de gros atteint</strong> · ${after} pièces au panier après cet ajout`
        : `Encore <strong>${MIN_ORDER_QTY - after} pièce${MIN_ORDER_QTY - after > 1 ? "s" : ""}</strong> pour atteindre le minimum de ${MIN_ORDER_QTY} (tous produits cumulés)`;
    }

    function hideAdded() {
      const panel = $("#modal-added");
      if (panel) panel.hidden = true;
    }

    $("#modal-qty-minus").addEventListener("click", () => { qty--; refreshQtyUI(); hideAdded(); });
    $("#modal-qty-plus").addEventListener("click", () => {
      if (qty >= maxAddable(p)) { toast(`Stock disponible : ${p.stock} pièces`); return; }
      qty++; refreshQtyUI(); hideAdded();
    });
    qtyInput.addEventListener("input", () => {
      const v = parseInt(qtyInput.value, 10);
      if (Number.isFinite(v) && v > 0) { qty = v; refreshQtyUI(); hideAdded(); }
    });
    qtyInput.addEventListener("blur", refreshQtyUI);

    addBtn.addEventListener("click", () => {
      if (addBtn.disabled || addBtn.classList.contains("is-added")) return;
      const max = maxAddable(p);
      const addQty = Math.min(qty, max);
      if (addQty <= 0) return;

      addToCart({ ...p, color: selectedColor || p.color }, addQty, { silent: true });
      flyToCart($("#modal-main-img .prod-img") || $("#modal-main-img"));

      // Bouton en état "succès" quelques instants
      addBtn.classList.add("is-added");
      $("#modal-add-text").textContent = "Ajouté";
      clearTimeout(addBtn._t);
      addBtn._t = setTimeout(() => {
        addBtn.classList.remove("is-added");
        refreshQtyUI();
      }, 1600);

      // Panneau de confirmation avec résumé du panier
      const total = cartTotalQty();
      const missing = MIN_ORDER_QTY - total;
      $("#modal-added-sub").textContent =
        `${addQty} × ${p.name}${selectedColor ? ` (${selectedColor})` : ""} · Panier : ${total} pièce${total > 1 ? "s" : ""} — ${fmtPrice(cartSubtotal())}` +
        (missing > 0 ? ` · encore ${missing} pour commander` : "");
      const panel = $("#modal-added");
      panel.hidden = false;
      panel.classList.remove("is-in");
      void panel.offsetWidth;
      panel.classList.add("is-in");
      panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      refreshQtyUI();
    });

    $("#modal-view-cart").addEventListener("click", () => {
      closeModal("#product-modal");
      renderCartDrawer();
      openModal("#cart-drawer");
    });
    $("#modal-continue").addEventListener("click", () => closeModal("#product-modal"));

    refreshQtyUI();

    // — Produits associés —
    $$(".related-item").forEach((btn) => {
      btn.addEventListener("click", () => openProduct(Number(btn.dataset.id)));
    });
  }

  function initModals() {
    // Bouton "X" ET overlay assombri du produit portent tous les deux
    // l'attribut data-close-modal : on les écoute explicitement au lieu
    // de compter sur un clic exact sur la racine #product-modal (qui ne
    // se déclenchait quasiment jamais car les enfants couvrent tout
    // l'espace cliquable).
    $$("[data-close-modal]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeModal("#product-modal");
      });
    });
    $$("[data-close-cart]").forEach((el) => el.addEventListener("click", (e) => {
      e.preventDefault();
      closeModal("#cart-drawer");
    }));
    $$("[data-close-checkout]").forEach((el) => el.addEventListener("click", (e) => {
      e.preventDefault();
      closeModal("#checkout-modal");
    }));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeModal("#product-modal");
        closeModal("#cart-drawer");
        closeModal("#checkout-modal");
      }
    });
  }

  /* ------------------------------------------------------------ */
  /* Tiroir panier                                                   */
  /* ------------------------------------------------------------ */
  function cartItemHTML(item, idx) {
    const swatch = colorHex(item.color);
    const imgUrl = productImageURL(item, 160, 200);
    const atMax = item.stock > 0 && cartQtyForProduct(item.id) >= item.stock;
    return `
      <div class="cart-line">
        <div class="cart-line-media">
          ${imgUrl ? `
          <img src="${imgUrl}" alt="${item.name}" loading="lazy"
            onerror="this.style.display='none';this.nextElementSibling.style.display='flex';">
          <span style="display:none;"><svg style="color:${swatch};" viewBox="0 0 100 100"><use href="#${CATEGORY_ICON[item.category]}"/></svg></span>` : `
          <span><svg style="color:${swatch};" viewBox="0 0 100 100"><use href="#${CATEGORY_ICON[item.category]}"/></svg></span>`}
        </div>
        <div class="cart-line-body">
          <div class="cart-line-top">
            <p class="font-display cart-line-name">${item.name}</p>
            <button type="button" class="cart-line-remove" data-remove="${idx}" aria-label="Retirer ${item.name}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>
          ${item.color ? `<p class="cart-line-color"><span style="background:${swatch};"></span>${item.color}</p>` : ""}
          <div class="cart-line-bottom">
            <div class="pm-qty pm-qty--sm">
              <button type="button" data-qty-minus="${idx}" aria-label="Retirer une pièce">−</button>
              <span>${item.qty}</span>
              <button type="button" data-qty-plus="${idx}" aria-label="Ajouter une pièce"${atMax ? " disabled" : ""}>+</button>
            </div>
            <div class="cart-line-price">
              <span>${fmtPrice(item.price * item.qty)}</span>
              <small>${fmtPrice(item.price)} / pièce</small>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderCartDrawer() {
    const itemsWrap = $("#cart-items");
    const emptyWrap = $("#cart-empty");
    const footer = $("#cart-footer");
    const headCount = $("#cart-head-count");
    const totalQty = cartTotalQty();
    if (headCount) headCount.textContent = totalQty ? `${totalQty} pièce${totalQty > 1 ? "s" : ""}` : "";

    if (cart.length === 0) {
      itemsWrap.classList.add("hidden");
      footer.classList.add("hidden");
      emptyWrap.classList.remove("hidden");
      return;
    }
    itemsWrap.classList.remove("hidden");
    footer.classList.remove("hidden");
    emptyWrap.classList.add("hidden");

    itemsWrap.innerHTML = cart.map(cartItemHTML).join("");
    $("#cart-subtotal").textContent = fmtPrice(cartSubtotal());

    // Les data-* portent l'index de la ligne : le tiroir est entièrement
    // re-rendu à chaque changement, l'index reste donc toujours valide.
    const lineKey = (v) => (cart[Number(v)] || {}).key;
    $$("[data-qty-plus]", itemsWrap).forEach((b) => b.addEventListener("click", () => updateQty(lineKey(b.dataset.qtyPlus), 1)));
    $$("[data-qty-minus]", itemsWrap).forEach((b) => b.addEventListener("click", () => updateQty(lineKey(b.dataset.qtyMinus), -1)));
    $$("[data-remove]", itemsWrap).forEach((b) => b.addEventListener("click", () => removeFromCart(lineKey(b.dataset.remove))));

    updateCheckoutGate();
  }

  // Active/désactive le bouton de commande et affiche la progression vers
  // le minimum de vente en gros (MIN_ORDER_QTY pièces au total).
  function updateCheckoutGate() {
    const btn = $("#checkout-btn");
    if (!btn) return;
    const totalQty = cartTotalQty();
    const ok = totalQty >= MIN_ORDER_QTY;
    btn.disabled = !ok;
    btn.classList.toggle("is-disabled", !ok);

    const wrap = $("#cart-min");
    const bar = $("#cart-min-bar");
    const text = $("#cart-min-text");
    if (wrap && bar && text) {
      const missing = MIN_ORDER_QTY - totalQty;
      wrap.classList.toggle("is-reached", ok);
      bar.style.width = `${Math.min(totalQty / MIN_ORDER_QTY, 1) * 100}%`;
      text.innerHTML = ok
        ? `<strong>Minimum de gros atteint</strong> · ${totalQty} pièces`
        : `Ajoutez encore <strong>${missing} pièce${missing > 1 ? "s" : ""}</strong> pour commander (minimum ${MIN_ORDER_QTY}, tous produits cumulés) — ${totalQty}/${MIN_ORDER_QTY}`;
    }
  }

  function renderCartBadge() {
    const count = cart.reduce((n, i) => n + i.qty, 0);
    const badge = $("#cart-count");
    badge.textContent = count;
    badge.style.opacity = count > 0 ? "1" : "0";
    badge.style.transform = count > 0 ? "scale(1)" : "scale(0)";
  }

  function initCart() {
    $("#cart-toggle").addEventListener("click", () => {
      renderCartDrawer();
      openModal("#cart-drawer");
    });
    renderCartBadge();
    updateCheckoutGate();
  }

  /* ------------------------------------------------------------ */
  /* Commande                                                        */
  /* ------------------------------------------------------------ */
  function initCheckout() {
    $("#checkout-btn").addEventListener("click", () => {
      if (cart.length === 0) return;
      // Garde-fou vente en gros : on bloque l'ouverture du formulaire de
      // commande si le total du panier n'atteint pas MIN_ORDER_QTY pièces.
      if (cartTotalQty() < MIN_ORDER_QTY) {
        toast(MIN_ORDER_MSG);
        updateCheckoutGate();
        return;
      }
      $("#checkout-form-wrap").classList.remove("hidden");
      $("#checkout-success").classList.add("hidden");
      openModal("#checkout-modal");
    });

    $("#checkout-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const submitBtn = form.querySelector("button[type=submit]");

      // Deuxième garde-fou (au cas où le panier aurait changé entre
      // l'ouverture de la modale et la soumission) : on bloque l'envoi de
      // la commande si le total est toujours inférieur au minimum requis.
      if (cartTotalQty() < MIN_ORDER_QTY) {
        toast(MIN_ORDER_MSG);
        closeModal("#checkout-modal");
        renderCartDrawer();
        openModal("#cart-drawer");
        return;
      }

      const payload = Object.fromEntries(new FormData(form).entries());
      // CORRECTION: Ajouter la couleur à chaque article
      payload.items = cart.map((i) => ({ id: i.id, qty: i.qty, color: i.color }));

      submitBtn.disabled = true;
      submitBtn.textContent = "Envoi en cours…";
      try {
        const res = await fetch(API.orders, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Une erreur est survenue");

        $("#order-reference").textContent = data.reference;
        $("#checkout-form-wrap").classList.add("hidden");
        $("#checkout-success").classList.remove("hidden");
        cart = [];
        saveCart();
        renderCartDrawer();
        form.reset();
      } catch (err) {
        toast(err.message || "Impossible d'envoyer votre commande.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Confirmer la demande";
      }
    });
  }

  /* ------------------------------------------------------------ */
  /* Formulaire Sur-Mesure (multipart : champs + fichier joint)      */
  /* ------------------------------------------------------------ */
  function initCustomOrderForm() {
    const form = $("#custom-order-form");
    const status = $("#custom-order-status");
    if (!form) return;

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const submitBtn = form.querySelector("button[type=submit]");
      const originalText = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = "Envoi en cours…";
      status.textContent = "";
      status.classList.remove("text-red-400");

      try {
        // FormData conserve le fichier joint ; ne PAS fixer Content-Type
        // manuellement (le navigateur doit générer la boundary multipart).
        const formData = new FormData(form);
        const res = await fetch(API.customOrder, { method: "POST", body: formData });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Une erreur est survenue");
        status.textContent = data.message;
        form.reset();
      } catch (err) {
        status.textContent = err.message;
        status.classList.add("text-red-400");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      }
    });
  }

  /* ------------------------------------------------------------ */
  /* Formulaires contact / newsletter (JSON simple)                  */
  /* ------------------------------------------------------------ */
  function initSimpleForm(formId, endpoint, statusId, successMsg) {
    const form = $(`#${formId}`);
    const status = $(`#${statusId}`);
    if (!form) return;

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(form).entries());
      const submitBtn = form.querySelector("button[type=submit]");
      const originalText = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = "Envoi en cours…";
      status.textContent = "";

      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Une erreur est survenue");
        status.textContent = successMsg || data.message;
        form.reset();
      } catch (err) {
        status.textContent = err.message;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      }
    });
  }

  /* ------------------------------------------------------------ */
  /* Initialisation                                                   */
  /* ------------------------------------------------------------ */
  async function loadCategories() {
    try {
      const res = await fetch(API.categories);
      state.categories = await res.json();
    } catch (err) {
      console.error("Échec du chargement des catégories", err);
      state.categories = [];
    }
    renderCategoryCards();
  }

  function initSmoothAnchors() {
    $$('a[href^="#"]').forEach((a) => {
      a.addEventListener("click", (e) => {
        const target = document.querySelector(a.getAttribute("href"));
        if (target) {
          e.preventDefault();
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("#year").textContent = new Date().getFullYear();
    initIntro();
    initHeader();
    initScrollFx();
    initHeroScroll();
    initMagnetic();
    initRippleEffect();
    initScrollReveal();
    initStatsCounters();
    initFilterBar();
    initModals();
    initProductGridEvents();
    initAskPrice();
    initImplantations();
    initCart();
    initCheckout();
    initSmoothAnchors();
    initCustomOrderForm();
    initSimpleForm("contact-form", API.contact, "contact-status");
    initSimpleForm("newsletter-form", API.newsletter, "newsletter-status");

    applyUrlFilters();
    loadCategories();
    fetchProducts();
  });

  /* ------------------------------------------------------------ */
  /* Exposition globale                                               */
  /* ------------------------------------------------------------ */
  // Le HTML injecté via innerHTML (cartes produit, catégories, modale)
  // utilise des attributs onclick="..." inline. Ces attributs s'exécutent
  // dans la portée GLOBALE du navigateur, pas dans la fermeture (closure)
  // de cette IIFE — sans ces lignes, filterByCategory/openProduct/closeModal
  // sont introuvables ("ReferenceError") dès qu'on clique, et selon le
  // navigateur/l'ordre de rendu cela peut aussi interrompre le rendu du
  // catalogue en cours (produits/catégories qui semblent "disparus").
  /* ------------------------------------------------------------ */
  /* Loupe de zoom sur la photo principale de la fiche produit        */
  /* Souris : la loupe suit le curseur au survol.                     */
  /* Tactile : maintenir le doigt sur la photo et glisser.            */
  /* Délégation sur document : fonctionne même quand la fiche est     */
  /* reconstruite ou que la photo change (miniature, couleur).        */
  /* ------------------------------------------------------------ */
  (function setupZoomLens() {
    const ZOOM = 2.5;
    let lens = null;

    function getLens(container) {
      if (!lens) {
        lens = document.createElement("div");
        lens.className = "zoom-lens";
        lens.setAttribute("aria-hidden", "true");
      }
      if (lens.parentNode !== container) container.appendChild(lens);
      return lens;
    }

    function hideLens() {
      if (lens) lens.classList.remove("is-active");
      const c = document.getElementById("modal-main-img");
      if (c) c.classList.remove("is-zooming");
    }

    function moveLens(e) {
      const container = document.getElementById("modal-main-img");
      const img = container && container.querySelector(".prod-img");
      if (!img || !img.naturalWidth || img.style.display === "none") return hideLens();

      const r = img.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) return hideLens();

      const l = getLens(container);
      const cr = container.getBoundingClientRect();
      const size = l.offsetWidth || 180;
      l.style.left = `${e.clientX - cr.left - size / 2}px`;
      l.style.top = `${e.clientY - cr.top - size / 2}px`;
      const src = img.currentSrc || img.src;
      if (l.dataset.src !== src) {
        l.dataset.src = src;
        l.style.backgroundImage = `url("${src}")`;
      }
      l.style.backgroundSize = `${r.width * ZOOM}px ${r.height * ZOOM}px`;
      l.style.backgroundPosition = `${-(x * ZOOM - size / 2)}px ${-(y * ZOOM - size / 2)}px`;
      l.classList.add("is-active");
      container.classList.add("is-zooming");
    }

    document.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return; // géré par pointerdown/move tactile
      if (e.target.closest && e.target.closest("#modal-main-img")) moveLens(e);
      else if (lens && lens.classList.contains("is-active")) hideLens();
    });

    // Tactile : la loupe apparaît tant que le doigt est posé sur la photo.
    let touchActive = false;
    document.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      if (e.target.closest && e.target.closest("#modal-main-img .prod-img")) {
        touchActive = true;
        moveLens(e);
      }
    });
    document.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch" && touchActive) moveLens(e);
    });
    ["pointerup", "pointercancel"].forEach((t) =>
      document.addEventListener(t, (e) => {
        if (e.pointerType === "touch" && touchActive) { touchActive = false; hideLens(); }
      })
    );
    document.addEventListener("pointerleave", hideLens);
  })();

  window.filterByCategory = filterByCategory;
  window.openProduct = openProduct;
  window.closeModal = closeModal;
  window.openModal = openModal;
})();