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
  };

  const CATEGORY_LABEL = {
    backpacks: "Sac à dos",
    handbags: "Sac à main",
    totes: "Cabas",
    travel: "Sac de voyage",
  };

  const COLOR_HEX = {
    Noir: "#1c1a16", Cognac: "#a9713f", Ivoire: "#efe8d8",
    "Terre cuite": "#b5623f", Olive: "#6f6b45", Sable: "#c9b98f",
    Bordeaux: "#5b2a2e", Camel: "#c08a4e",
  };

  const BG_TONES = ["#EDE7DA", "#E7DFCE", "#E3D9C8", "#EFE9DD", "#E0D6C2"];

  // Vente en gros : quantité minimale totale (tous articles confondus)
  // requise pour valider un panier / passer une commande.
  const MIN_ORDER_QTY = 7;
  const MIN_ORDER_MSG = `La vente s'effectue uniquement en gros. Minimum ${MIN_ORDER_QTY} pièces requises pour passer commande.`;

  // Fond neutre/subtil utilisé derrière les photos en object-fit:contain
  // (vue produit + modale), pour que sacs à dos verticaux et cabas larges
  // s'affichent tous les deux en entier, sans jamais être rognés.
  const NEUTRAL_MEDIA_BG = "linear-gradient(160deg, #F6F3EC 0%, #EDE7DA 100%)";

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
      if (fname.startsWith("http://") || fname.startsWith("https://")) {
        return fname;
      }
      // Legacy: local filename fallback
      return `/static/uploads/products/${fname}`;
    }
    return null;
  }

  // Returns fallback SVG markup when image fails to load
  function fallbackSVG(p) {
    const swatch = COLOR_HEX[p.color] || "#8B6A45";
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
  function initScrollReveal() {
    const targets = $$(".reveal-onscroll");
    if (!targets.length) return;
    if (!("IntersectionObserver" in window)) {
      targets.forEach((t) => t.classList.add("in-view"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in-view");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
    targets.forEach((t, i) => {
      t.style.setProperty("--reveal-delay", `${Math.min(i % 3, 2) * 0.08}s`);
      io.observe(t);
    });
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
  function loadCart() {
    try {
      return JSON.parse(localStorage.getItem("mariabag_cart") || "[]");
    } catch {
      return [];
    }
  }
  function saveCart() {
    localStorage.setItem("mariabag_cart", JSON.stringify(cart));
    renderCartBadge();
  }

  function addToCart(product, qty = 1) {
    const existing = cart.find((i) => i.id === product.id);
    if (existing) {
      existing.qty += qty;
    } else {
      cart.push({
        id: product.id, name: product.name, price: product.price,
        category: product.category, color: product.color,
        image_seed: product.image_seed, images: product.images || [], qty,
      });
    }
    saveCart();
    renderCartDrawer();
    toast(`${product.name} ajouté à votre panier`);
    const badge = $("#cart-count");
    if (badge) {
      badge.classList.remove("bump");
      // force reflow so the animation can retrigger on consecutive adds
      void badge.offsetWidth;
      badge.classList.add("bump");
    }
  }

  function updateQty(id, delta) {
    const item = cart.find((i) => i.id === id);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) cart = cart.filter((i) => i.id !== id);
    saveCart();
    renderCartDrawer();
  }

  function removeFromCart(id) {
    cart = cart.filter((i) => i.id !== id);
    saveCart();
    renderCartDrawer();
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

    $("#menu-toggle").addEventListener("click", () => {
      $("#mobile-menu").classList.toggle("hidden");
    });
    $$("#mobile-menu a").forEach((a) =>
      a.addEventListener("click", () => $("#mobile-menu").classList.add("hidden"))
    );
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
        <button class="category-card" onclick="filterByCategory('${cat.slug}')">
          <div class="relative w-full pt-[133%]">
            ${productImgTag(sample || { category: cat.slug, color: "Sable", image_seed: cat.slug }, 600, 800)}
          </div>
          <div style="padding:16px 0;text-align:center;">
            <h3 class="font-display text-2xl leading-tight">${cat.label}</h3>
          </div>
        </button>
      `;
    }).join("");
  }

  /* ------------------------------------------------------------ */
  /* Filtre & recherche                                             */
  /* ------------------------------------------------------------ */
  function initFilterBar() {
    // Les pastilles de catégorie utilisent data-cat="..." (pas data-filter)
    // et les classes pill / pill-active (pas .active) dans index.html.
    const filters = $$("#filter-pills [data-cat]");
    filters.forEach((f) => f.addEventListener("click", () => {
      const val = f.getAttribute("data-cat");
      filterByCategory(val);
      $$("#filter-pills [data-cat]").forEach((x) => x.classList.remove("pill-active"));
      f.classList.add("pill-active");
    }));

    // L'input de recherche s'appelle #search-input dans index.html.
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
      const swatch = COLOR_HEX[p.color] || "#8B6A45";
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
              ${badge ? `<span class="product-badge ${badge.cls}">${badge.label}</span>` : ""}
              ${hasDiscount ? `<span class="product-discount-badge">−${Math.round(100 - (p.price / p.compare_price) * 100)}%</span>` : ""}
            </div>
          </button>

          <button type="button" class="product-info" data-open-product="${p.id}" aria-label="Voir ${p.name}">
            <p class="product-category">${CATEGORY_LABEL[p.category]} · ${p.color}</p>
            <h3 class="product-title font-display">${p.name}</h3>
            <div class="product-price-row">
              <span class="product-price">${fmtPrice(p.price)}</span>
              ${hasDiscount ? `<span class="product-price-compare">${fmtPrice(p.compare_price)}</span>` : ""}
            </div>
          </button>

          <button type="button" class="btn-add-cart" data-quick-add="${p.id}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 7h12l-1 13H7L6 7Z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/>
            </svg>
            <span class="btn-add-cart-label">Ajouter au panier</span>
          </button>
          <p class="stock-indicator ${inStock ? "" : "stock-indicator--on-order"}">
            <span class="stock-dot"></span>
            ${inStock ? "En stock — Expédition 24h" : "Sur commande"}
          </p>
        </div>
      `;
    }).join("");
  }

  /* ------------------------------------------------------------ */
  /* Délégation de clic sur la grille produits                       */
  /* ------------------------------------------------------------ */
  // #product-grid est un conteneur STATIQUE (présent dans index.html dès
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

    addToCart(product, MIN_ORDER_QTY);
    playAddedFeedback(btn);
  }

  // Anime temporairement le bouton en état "succès" (vert #10B981,
  // texte "AJOUTÉ ✓") pendant 1.5s avant de revenir à son état initial.
  function playAddedFeedback(btn) {
    const label = btn.querySelector(".btn-add-cart-label");
    if (!label) return;
    const originalText = label.dataset.originalText || label.textContent;
    label.dataset.originalText = originalText;

    btn.dataset.busy = "1";
    btn.classList.add("is-added");
    label.textContent = "Ajouté ✓";

    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.classList.remove("is-added");
      label.textContent = originalText;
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
        if (!anyOpen) document.body.style.overflow = "";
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

  function renderProductModal(p) {
    const swatch = COLOR_HEX[p.color] || "#8B6A45";
    const hasDiscount = p.compare_price && p.compare_price > p.price;
    const colorImages = p.color_images || {};

    // Parse colors — support comma-separated list OR single string
    const colorList = p.color
      ? p.color.split(",").map((c) => c.trim()).filter(Boolean)
      : [];
    let selectedColor = colorList[0] || "";

    // Si la couleur sélectionnée par défaut a une photo associée, on
    // l'affiche directement comme photo principale au chargement.
    const initialColorUrl = (selectedColor && colorImages[selectedColor]) || null;
    let activeImgIdx = 0;
    if (initialColorUrl && p.images && p.images.length) {
      const foundIdx = p.images.findIndex((u) => u === initialColorUrl);
      if (foundIdx >= 0) activeImgIdx = foundIdx;
    }

    // Star rating visual
    const fullStars = Math.floor(p.rating);
    const halfStar = p.rating % 1 !== 0;
    const starsHTML = Array.from({ length: 5 }, (_, i) => {
      if (i === fullStars && halfStar) return `<svg width="14" height="14" viewBox="0 0 24 24" style="display:inline;"><defs><linearGradient id="hg"><stop offset="50%" stop-color="#C49A5A"/><stop offset="50%" stop-color="#ddd"/></linearGradient></defs><path fill="url(#hg)" d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
      return i < fullStars
        ? `<svg width="14" height="14" viewBox="0 0 24 24" style="display:inline;fill:#C49A5A;"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`
        : `<svg width="14" height="14" viewBox="0 0 24 24" style="display:inline;fill:#ddd;"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
    }).join("");

    const swatches = colorList.map((c, i) => {
      const tone = COLOR_HEX[c] || "#8B6A45";
      return `<button class="modal-color-swatch" data-color="${c}" data-idx="${i}"
            style="width:64px;height:64px;border-radius:4px;overflow:hidden;border:2px solid ${i === 0 ? "#A9793E" : "transparent"};cursor:pointer;padding:0;background:${tone};flex-shrink:0;transition:border-color .15s;"></button>`;
    }).join("");

    const colorsHTML = colorList.length > 0 ? `
        <div>
          <p style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:rgba(23,20,15,.45);margin-bottom:8px;">
            Couleur — <span id="modal-color-label" style="color:#17140F;text-transform:none;letter-spacing:0;">${selectedColor}</span>
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${swatches}
          </div>
        </div>` : "";

    const colSpan = colorList.length > 0 ? "grid-cols-1" : "grid-cols-2";
    const content = `
      <div style="display:flex;gap:24px;flex-direction:column;padding:28px;box-sizing:border-box;overflow-y:auto;max-height:92vh;">
        <div id="modal-main-img" style="position:relative;width:100%;max-height:80vh;background:${NEUTRAL_MEDIA_BG};border-radius:6px;overflow:hidden;display:flex;align-items:center;justify-content:center;">
          ${productImgTag(p, 800, 1000, "", "contain-flex", initialColorUrl)}
        </div>
        ${p.images && p.images.length ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${p.images.map((_, idx) => {
              const url = productImageURL(p, 200, 200, idx);
              return `<button class="modal-thumb" data-idx="${idx}"
                  style="width:60px;height:60px;border:2px solid ${idx === activeImgIdx ? "#A9793E" : "transparent"};border-radius:4px;overflow:hidden;cursor:pointer;background:${NEUTRAL_MEDIA_BG};flex-shrink:0;transition:border-color .15s;">
                  ${url ? `<img src="${url}" alt="Thumbnail" style="width:100%;height:100%;object-fit:cover;">` : ""}
                </button>`;
            }).join("")}
          </div>` : ""}
      </div>

      <div style="flex:1;padding:28px;box-sizing:border-box;">
        <div style="padding-right:36px;">
          <h2 class="font-display text-4xl leading-tight mb-2">${p.name}</h2>
          <p style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:rgba(23,20,15,.45);margin-bottom:6px;">${CATEGORY_LABEL[p.category]}</p>
        </div>

        <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px;">
          <span style="font-size:13px;color:rgba(23,20,15,.4);">${p.rating.toFixed(1)}/5</span>
          <div style="display:flex;gap:2px;">${starsHTML}</div>
        </div>

        <div style="display:flex;align-items:baseline;gap:8px;margin-bottom:18px;">
          <span style="font-size:32px;font-weight:600;color:#A9793E;">${fmtPrice(p.price)}</span>
          ${hasDiscount ? `<span style="font-size:16px;color:rgba(23,20,15,.35);text-decoration:line-through;">${fmtPrice(p.compare_price)}</span>` : ""}
        </div>

        <p style="font-size:13.5px;line-height:1.7;color:rgba(23,20,15,.65);margin-bottom:18px;">${p.description}</p>

        ${colorsHTML}

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px 0;border-top:1px solid rgba(23,20,15,.08);border-bottom:1px solid rgba(23,20,15,.08);margin-bottom:18px;font-size:13px;">
          ${p.material ? `<span style="color:rgba(23,20,15,.45);">Matière</span><span>${p.material}</span>` : ""}
          <span style="color:rgba(23,20,15,.45);">Disponibilité</span>
          <span>${p.in_stock ? `${p.stock} en stock` : "Sur commande"}</span>
        </div>

        <div class="modal-cta-row" style="display:flex;gap:12px;margin-bottom:18px;">
          <div style="display:flex;align-items:center;border:1px solid rgba(23,20,15,.18);border-radius:6px;overflow:hidden;background:rgba(23,20,15,.02);">
            <button id="modal-qty-minus" style="width:36px;height:40px;font-size:18px;background:none;border:none;cursor:pointer;color:#17140F;transition:all .2s ease;" onmouseover="this.style.backgroundColor='rgba(23,20,15,.05)'" onmouseout="this.style.backgroundColor='transparent'">−</button>
            <span id="modal-qty" style="width:36px;text-align:center;font-size:14px;font-weight:600;color:#17140F;" data-min="1">${MIN_ORDER_QTY}</span>
            <button id="modal-qty-plus" style="width:36px;height:40px;font-size:18px;background:none;border:none;cursor:pointer;color:#17140F;transition:all .2s ease;" onmouseover="this.style.backgroundColor='rgba(23,20,15,.05)'" onmouseout="this.style.backgroundColor='transparent'">+</button>
          </div>
          <button class="btn-primary" id="modal-add-to-cart" style="flex:1;height:40px;padding:0 20px;">
            <span>Ajouter au panier</span>
          </button>
        </div>
        <p style="font-size:11.5px;color:rgba(23,20,15,.5);margin-top:-10px;margin-bottom:18px;">
          Vente en gros — minimum ${MIN_ORDER_QTY} pièces au total par commande (plusieurs produits/couleurs cumulables).
        </p>

        ${p.related && p.related.length ? `
          <div style="border-top:1px solid rgba(23,20,15,.08);padding-top:14px;">
            <p style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:rgba(23,20,15,.45);margin-bottom:10px;">Vous aimerez aussi</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${p.related.slice(0, 4).map((r) => {
                const rTone = toneFor(r.image_seed);
                const rUrl = productImageURL(r, 200, 200);
                const rSwatch = COLOR_HEX[r.color] || "#8B6A45";
                return `<button class="related-item" data-id="${r.id}" title="${r.name}"
                  style="width:64px;height:64px;position:relative;overflow:hidden;background:${rTone};border-radius:4px;border:1px solid rgba(23,20,15,.1);cursor:pointer;flex-shrink:0;transition:transform .15s;"
                  onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform=''">
                  ${rUrl ? `<img src="${rUrl}" alt="${r.name}" loading="lazy" style="width:100%;height:100%;object-fit:cover;position:absolute;inset:0;" onerror="this.style.display='none';">` : ""}
                  <span style="${rUrl ? "display:none;" : ""}position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
                    <svg style="width:20px;height:20px;color:${rSwatch};" viewBox="0 0 100 100"><use href="#${CATEGORY_ICON[r.category]}"/></svg>
                  </span>
                </button>`;
              }).join("")}
            </div>
          </div>` : ""}
      </div>
    `;

    // — Injecter le HTML en PREMIER pour que les éléments existent dans le DOM —
    // IMPORTANT : on injecte dans #product-modal-content (la zone interne
    // prévue dans index.html), JAMAIS dans #product-modal lui-même.
    // #product-modal contient aussi l'overlay assombri (data-close-modal)
    // et le cadre centré (.modal-panel) : les écraser avec innerHTML
    // supprimait le fond assombri et le centrage, ce qui provoquait
    // l'affichage "mélangé" décalé sous le catalogue.
    $("#product-modal-content").innerHTML = content;

    // — Thumbnail gallery logic —
    // (activeImgIdx est déjà initialisé plus haut selon la couleur par défaut)
    function switchModalImage(idx) {
      activeImgIdx = idx;
      const newUrl = productImageURL(p, 800, 1000, idx);
      const mainImg = $("#modal-main-img .prod-img");
      if (mainImg && newUrl) {
        mainImg.style.opacity = "0";
        mainImg.src = newUrl;
        mainImg.onload = () => { mainImg.style.opacity = "1"; };
      }
      $$(".modal-thumb").forEach((t) => {
        const active = parseInt(t.dataset.idx, 10) === idx;
        t.style.borderColor = active ? "#A9793E" : "transparent";
      });
    }
    $$(".modal-thumb").forEach((thumb) => {
      thumb.addEventListener("click", () => switchModalImage(parseInt(thumb.dataset.idx, 10)));
    });

    // — Color swatch logic —
    // Au clic sur une pastille, on met à jour la couleur sélectionnée ET,
    // si une photo a été associée à cette couleur (côté admin), on bascule
    // immédiatement la photo principale (et la miniature correspondante)
    // sur cette photo.
    $$(".modal-color-swatch").forEach((sw) => {
      sw.addEventListener("click", () => {
        selectedColor = sw.dataset.color;
        const label = $("#modal-color-label");
        if (label) label.textContent = selectedColor;
        $$(".modal-color-swatch").forEach((s) => {
          const isActive = s === sw;
          s.style.borderColor = isActive ? "#A9793E" : "transparent";
          s.style.outlineColor = isActive ? "#A9793E" : "transparent";
        });

        const colorUrl = colorImages[selectedColor];
        if (colorUrl) {
          const matchIdx = (p.images || []).findIndex((u) => u === colorUrl);
          if (matchIdx >= 0) {
            switchModalImage(matchIdx);
          } else {
            // Photo associée mais absente de la galerie (cas limite) :
            // on l'affiche quand même directement.
            const mainImg = $("#modal-main-img .prod-img");
            if (mainImg) {
              mainImg.style.opacity = "0";
              mainImg.src = colorUrl;
              mainImg.onload = () => { mainImg.style.opacity = "1"; };
            }
          }
        }
      });
    });

    // — Qty & Add to cart —
    // Quantité par défaut = MIN_ORDER_QTY (vente en gros). L'utilisateur
    // peut ajuster librement à partir de 1 (input min="1") : la contrainte
    // des 7 pièces minimum s'applique au TOTAL du panier, pas forcément à
    // un seul article — elle est vérifiée avant le passage en caisse.
    let qty = MIN_ORDER_QTY;
    const qtyEl = $("#modal-qty");
    $("#modal-qty-minus").addEventListener("click", () => { if (qty > 1) qty--; qtyEl.textContent = qty; });
    $("#modal-qty-plus").addEventListener("click", () => { qty++; qtyEl.textContent = qty; });
    $("#modal-add-to-cart").addEventListener("click", () => {
      const productWithColor = { ...p, color: selectedColor || p.color };
      addToCart(productWithColor, qty);
      closeModal("#product-modal");
    });

    // — Related items —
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
  function cartItemHTML(item) {
    const tone = toneFor(item.image_seed || `${item.category}-${item.id}`);
    const swatch = COLOR_HEX[item.color] || "#8B6A45";
    const imgUrl = productImageURL(item, 160, 200);
    return `
      <div class="flex gap-4">
        <div style="width:80px;height:96px;flex-shrink:0;position:relative;background:${tone};overflow:hidden;">
          ${imgUrl ? `
          <img src="${imgUrl}" alt="${item.name}" loading="lazy"
            style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;"
            onerror="this.style.display='none';this.nextElementSibling.style.display='flex';">
          <span style="display:none;position:absolute;inset:0;align-items:center;justify-content:center;">
            <svg style="width:24px;height:24px;color:${swatch};" viewBox="0 0 100 100"><use href="#${CATEGORY_ICON[item.category]}"/></svg>
          </span>` : `
          <span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
            <svg style="width:24px;height:24px;color:${swatch};" viewBox="0 0 100 100"><use href="#${CATEGORY_ICON[item.category]}"/></svg>
          </span>`}
        </div>
        <div class="flex-1">
          <div class="flex justify-between gap-2">
            <p class="font-display text-base leading-snug">${item.name}</p>
            <button class="text-charcoal/40 hover:text-charcoal text-xs" data-remove="${item.id}">Retirer</button>
          </div>
          <p class="text-xs text-charcoal/45 uppercase tracking-wide mt-0.5">${item.color}</p>
          <div class="flex items-center justify-between mt-3">
            <div class="flex items-center border border-charcoal/20 text-sm">
              <button class="w-7 h-7" data-qty-minus="${item.id}">−</button>
              <span class="w-7 text-center">${item.qty}</span>
              <button class="w-7 h-7" data-qty-plus="${item.id}">+</button>
            </div>
            <span class="text-sm">${fmtPrice(item.price * item.qty)}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderCartDrawer() {
    const itemsWrap = $("#cart-items");
    const emptyWrap = $("#cart-empty");
    const footer = $("#cart-footer");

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

    $$("[data-qty-plus]", itemsWrap).forEach((b) => b.addEventListener("click", () => updateQty(Number(b.dataset.qtyPlus), 1)));
    $$("[data-qty-minus]", itemsWrap).forEach((b) => b.addEventListener("click", () => updateQty(Number(b.dataset.qtyMinus), -1)));
    $$("[data-remove]", itemsWrap).forEach((b) => b.addEventListener("click", () => removeFromCart(Number(b.dataset.remove))));

    updateCheckoutGate();
  }

  // Active/désactive visuellement le bouton de commande et affiche un
  // message d'avertissement quand le panier ne respecte pas encore le
  // minimum de vente en gros (MIN_ORDER_QTY pièces au total).
  function updateCheckoutGate() {
    const btn = $("#checkout-btn");
    const warn = $("#cart-min-warning");
    if (!btn) return;
    const totalQty = cartTotalQty();
    const ok = totalQty >= MIN_ORDER_QTY;
    btn.disabled = !ok;
    btn.classList.toggle("is-disabled", !ok);
    btn.style.opacity = ok ? "1" : "0.5";
    btn.style.cursor = ok ? "pointer" : "not-allowed";
    if (warn) {
      warn.textContent = ok
        ? ""
        : `${MIN_ORDER_MSG} (actuellement ${totalQty}/${MIN_ORDER_QTY})`;
      warn.classList.toggle("hidden", ok);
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
    initHeader();
    initRippleEffect();
    initScrollReveal();
    initStatsCounters();
    initFilterBar();
    initModals();
    initProductGridEvents();
    initCart();
    initCheckout();
    initSmoothAnchors();
    initCustomOrderForm();
    initSimpleForm("contact-form", API.contact, "contact-status");
    initSimpleForm("newsletter-form", API.newsletter, "newsletter-status");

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
  window.filterByCategory = filterByCategory;
  window.openProduct = openProduct;
  window.closeModal = closeModal;
  window.openModal = openModal;
})();