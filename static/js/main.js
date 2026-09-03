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
  function productImgTag(p, w = 600, h = 750, extraClass = "") {
    const { tone, swatch } = fallbackSVG(p);
    const url = productImageURL(p, w, h);
    const fallback = `
        <div class="prod-img-fallback" style="${url ? "display:none;" : "display:flex;"}position:absolute;inset:0;align-items:center;justify-content:center;background:${tone};">
          <svg style="width:48px;height:48px;color:${swatch};" viewBox="0 0 100 100">
            <use href="#${CATEGORY_ICON[p.category]}"/>
          </svg>
        </div>`;
    if (!url) {
      return `
      <div class="prod-img-wrap" style="background:${tone};position:relative;width:100%;height:100%;">
        ${fallback}
      </div>`;
    }
    return `
      <div class="prod-img-wrap" style="background:${tone};position:relative;width:100%;height:100%;">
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

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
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
      <button class="category-card group text-left" data-cat="${cat.slug}" style="background:${tone};">
        ${imgUrl ? `
        <img
          src="${imgUrl}"
          alt="${cat.label}"
          style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;"
          loading="lazy"
          onerror="this.style.display='none';"
        >` : `
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
          <svg style="width:56px;height:56px;color:rgba(255,255,255,0.35);" viewBox="0 0 100 100">
            <use href="#${CATEGORY_ICON[cat.slug]}"/>
          </svg>
        </div>`}
        <div class="absolute inset-0" style="background:linear-gradient(to top, rgba(23,20,15,0.7) 0%, rgba(23,20,15,0.1) 60%)"></div>
        <div class="cat-overlay absolute inset-0"></div>
        <div class="absolute bottom-0 left-0 right-0 p-4 sm:p-5 text-ivory">
          <p class="font-display text-xl sm:text-2xl leading-none">${cat.label}</p>
          <p class="text-[11px] tracking-[0.1em] uppercase opacity-70 mt-1">${cat.count} pièces</p>
        </div>
      </button>
    `}).join("");

    $$(".category-card", wrap).forEach((card) => {
      card.addEventListener("click", () => {
        setActiveCategory(card.dataset.cat);
        document.getElementById("catalog").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  /* ------------------------------------------------------------ */
  /* Grille de produits                                              */
  /* ------------------------------------------------------------ */
  function productCardHTML(p) {
    const swatch = COLOR_HEX[p.color] || "#8B6A45";
    const hasDiscount = p.compare_price && p.compare_price > p.price;
    const tone = toneFor(p.image_seed);

    return `
      <div class="product-card" data-id="${p.id}">
        <div class="product-media" style="background:${tone};overflow:hidden;">
          ${productImgTag(p, 600, 750)}
          <div class="absolute top-3 left-3 flex flex-col gap-1.5" style="z-index:2;">
            ${p.is_new ? `<span class="badge bg-charcoal text-ivory">Nouveau</span>` : ""}
            ${hasDiscount ? `<span class="badge bg-bordeaux text-ivory">Promo</span>` : ""}
            ${!p.in_stock ? `<span class="badge bg-ivory/90 text-charcoal">Épuisé</span>` : ""}
          </div>
          <button class="quick-add-btn absolute bottom-3 left-3 right-3 btn-primary justify-center !py-2.5 !text-[11px]" style="z-index:2;" data-quick-add="${p.id}" ${!p.in_stock ? "disabled" : ""}>
            ${p.in_stock ? "Ajout rapide" : "Me prévenir"}
          </button>
        </div>
        <div class="pt-4">
          <div class="flex items-start justify-between gap-2">
            <p class="font-display text-lg leading-snug">${p.name}</p>
          </div>
          <p class="text-[11px] tracking-[0.08em] uppercase text-charcoal/45 mt-0.5">${CATEGORY_LABEL[p.category]} · ${p.color}</p>
          <div class="flex items-center gap-2 mt-2">
            <span class="text-sm">${fmtPrice(p.price)}</span>
            ${hasDiscount ? `<span class="text-xs text-charcoal/40 line-through">${fmtPrice(p.compare_price)}</span>` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function renderSkeleton(n = 8) {
    const grid = $("#product-grid");
    grid.innerHTML = Array.from({ length: n }).map(() => `
      <div>
        <div class="skeleton" style="aspect-ratio:4/5"></div>
        <div class="skeleton h-4 w-3/4 mt-4"></div>
        <div class="skeleton h-3 w-1/2 mt-2"></div>
      </div>
    `).join("");
  }

  function renderProductGrid() {
    const grid = $("#product-grid");
    const empty = $("#empty-state");
    const meta = $("#results-meta");

    if (state.products.length === 0) {
      grid.innerHTML = "";
      empty.classList.remove("hidden");
      meta.textContent = "0 résultat";
      return;
    }
    empty.classList.add("hidden");
    meta.textContent = `${state.products.length} ${state.products.length === 1 ? "pièce" : "pièces"}`;
    grid.innerHTML = state.products.map(productCardHTML).join("");

    $$(".product-card", grid).forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-quick-add]")) return;
        openProductModal(Number(card.dataset.id));
      });
    });
    $$("[data-quick-add]", grid).forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.quickAdd);
        const product = state.products.find((p) => p.id === id);
        if (product && product.in_stock) addToCart(product, 1);
        else if (product) toast("Nous vous préviendrons dès son retour en stock.");
      });
    });
  }

  async function fetchProducts() {
    renderSkeleton();
    const params = new URLSearchParams();
    if (state.activeCategory !== "all") params.set("category", state.activeCategory);
    if (state.search) params.set("search", state.search);
    params.set("sort", state.sort);

    try {
      const res = await fetch(`${API.products}?${params.toString()}`);
      const data = await res.json();
      state.products = data.products || [];
    } catch (err) {
      console.error("Échec du chargement des produits", err);
      state.products = [];
      toast("Impossible de charger le catalogue — vérifiez votre connexion.");
    }
    renderProductGrid();
    renderCategoryCards();
  }

  function setActiveCategory(slug) {
    state.activeCategory = slug;
    $$(".pill").forEach((p) => p.classList.toggle("pill-active", p.dataset.cat === slug));
    fetchProducts();
  }

  /* ------------------------------------------------------------ */
  /* Barre de filtres                                                */
  /* ------------------------------------------------------------ */
  function initFilterBar() {
    $$(".pill").forEach((btn) => {
      btn.addEventListener("click", () => setActiveCategory(btn.dataset.cat));
    });

    $("#search-input").addEventListener("input", (e) => {
      clearTimeout(searchDebounce);
      const val = e.target.value;
      searchDebounce = setTimeout(() => {
        state.search = val;
        fetchProducts();
      }, 300);
    });

    $("#sort-select").addEventListener("change", (e) => {
      state.sort = e.target.value;
      fetchProducts();
    });
  }

  /* ------------------------------------------------------------ */
  /* Modale produit (aperçu rapide)                                  */
  /* ------------------------------------------------------------ */
  async function openProductModal(id) {
    const modal = $("#product-modal");
    const content = $("#product-modal-content");
    content.innerHTML = `<div class="p-10 col-span-2 text-center text-charcoal/50">Chargement…</div>`;
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    try {
      const res = await fetch(API.product(id));
      if (!res.ok) throw new Error("introuvable");
      const p = await res.json();
      renderProductModal(p);
    } catch (err) {
      content.innerHTML = `<div class="p-10 col-span-2 text-center text-charcoal/50">Impossible de charger cette pièce.</div>`;
    }
  }

  function renderProductModal(p) {
    const tone = toneFor(p.image_seed);
    const hasDiscount = p.compare_price && p.compare_price > p.price;

    // Parse colors — support comma-separated list OR single string
    const colorList = p.color
      ? p.color.split(",").map((c) => c.trim()).filter(Boolean)
      : [];
    let selectedColor = colorList[0] || "";

    // Stars HTML
    const fullStars = Math.floor(p.rating);
    const halfStar = p.rating - fullStars >= 0.5;
    const starsHTML = Array.from({ length: 5 }, (_, i) => {
      if (i < fullStars) return `<svg width="14" height="14" viewBox="0 0 24 24" fill="#C49A5A" style="display:inline;"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
      if (i === fullStars && halfStar) return `<svg width="14" height="14" viewBox="0 0 24 24" style="display:inline;"><defs><linearGradient id="hg"><stop offset="50%" stop-color="#C49A5A"/><stop offset="50%" stop-color="#ddd"/></linearGradient></defs><path fill="url(#hg)" d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="#e0d8cc" style="display:inline;"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
    }).join("");

    // Build thumbnail strip HTML (for the side column)
    const hasGallery = p.images && p.images.length > 0;
    const thumbsHTML = hasGallery && p.images.length > 1 ? `
      <div id="modal-thumbs" style="display:flex;flex-direction:column;gap:6px;width:64px;flex-shrink:0;overflow-y:auto;max-height:400px;">
        ${p.images.map((img, i) => {
          const tUrl = img.startsWith("http") ? img : `/static/uploads/products/${img}`;
          return `<button class="modal-thumb" data-idx="${i}"
            style="width:64px;height:64px;border-radius:4px;overflow:hidden;border:2px solid ${i === 0 ? "#A9793E" : "transparent"};cursor:pointer;padding:0;background:${tone};flex-shrink:0;transition:border-color .15s;">
            <img src="${tUrl}" alt="Photo ${i+1}" loading="lazy"
              style="width:100%;height:100%;object-fit:cover;display:block;"
              onerror="this.parentElement.style.background='${tone}';this.style.display='none';">
          </button>`;
        }).join("")}
      </div>` : "";

    // Color swatches HTML
    const colorsHTML = colorList.length > 0 ? `
      <div style="margin-bottom:18px;">
        <p style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:rgba(23,20,15,.45);margin-bottom:8px;">
          Couleur — <span id="modal-color-label" style="color:#17140F;text-transform:none;letter-spacing:0;">${selectedColor}</span>
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${colorList.map((c, i) => {
            const hex = COLOR_HEX[c] || "#8B6A45";
            return `<button class="modal-color-swatch" data-color="${c}" data-idx="${i}"
              title="${c}"
              style="width:28px;height:28px;border-radius:50%;background:${hex};border:2px solid ${i === 0 ? "#A9793E" : "transparent"};outline:2px solid ${i === 0 ? "#A9793E" : "transparent"};outline-offset:2px;cursor:pointer;transition:all .15s;"></button>`;
          }).join("")}
        </div>
      </div>` : "";

    $("#product-modal-content").innerHTML = `
      <div style="display:flex;gap:8px;background:${tone};padding:16px;min-height:400px;">
        ${thumbsHTML}
        <div id="modal-main-img" style="flex:1;position:relative;min-height:360px;border-radius:4px;overflow:hidden;">
          ${productImgTag(p, 800, 1000, "modal-prod-img")}
          ${hasDiscount ? `<span style="position:absolute;top:12px;left:12px;background:#b5623f;color:#fff;font-size:11px;letter-spacing:.07em;text-transform:uppercase;padding:4px 10px;border-radius:2px;">
            −${Math.round((1 - p.price/p.compare_price)*100)}%
          </span>` : ""}
        </div>
      </div>
      <div class="p-8 sm:p-10" style="overflow-y:auto;">
        <p style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:rgba(23,20,15,.45);margin-bottom:6px;">${CATEGORY_LABEL[p.category]}</p>
        <h3 class="font-display" style="font-size:clamp(22px,3vw,30px);line-height:1.15;margin-bottom:8px;">${p.name}</h3>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;">
          <span style="letter-spacing:.02em;">${starsHTML}</span>
          <span style="font-size:12px;color:rgba(23,20,15,.4);">${p.rating.toFixed(1)}/5</span>
        </div>
        <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:16px;">
          <span style="font-size:22px;font-weight:600;color:#A9793E;">${fmtPrice(p.price)}</span>
          ${hasDiscount ? `<span style="font-size:14px;color:rgba(23,20,15,.35);text-decoration:line-through;">${fmtPrice(p.compare_price)}</span>` : ""}
        </div>
        <p style="font-size:13.5px;line-height:1.7;color:rgba(23,20,15,.65);margin-bottom:18px;">${p.description}</p>

        ${colorsHTML}

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;font-size:13px;border-top:1px solid rgba(23,20,15,.08);padding-top:14px;margin-bottom:18px;">
          ${p.material ? `<span style="color:rgba(23,20,15,.45);">Matière</span><span>${p.material}</span>` : ""}
          <span style="color:rgba(23,20,15,.45);">Disponibilité</span>
          <span style="display:flex;align-items:center;gap:5px;">
            <span style="width:7px;height:7px;border-radius:50%;background:${p.in_stock ? "#34d399" : "#f87171"};"></span>
            ${p.in_stock ? `${p.stock} en stock` : "Sur commande"}
          </span>
        </div>

        <div style="display:flex;align-items:center;gap:10px;margin-bottom:20px;">
          <div style="display:flex;align-items:center;border:1px solid rgba(23,20,15,.18);border-radius:4px;overflow:hidden;">
            <button id="modal-qty-minus" style="width:36px;height:40px;font-size:18px;background:none;border:none;cursor:pointer;color:#17140F;">−</button>
            <span id="modal-qty" style="width:36px;text-align:center;font-size:14px;">1</span>
            <button id="modal-qty-plus" style="width:36px;height:40px;font-size:18px;background:none;border:none;cursor:pointer;color:#17140F;">+</button>
          </div>
          <button class="btn-primary" id="modal-add-to-cart" style="flex:1;justify-content:center;height:40px;font-size:14px;">
            🛍 Ajouter au panier
          </button>
        </div>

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

    // — Thumbnail gallery logic —
    let activeImgIdx = 0;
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
      });
    });

    // — Qty & Add to cart —
    let qty = 1;
    const qtyEl = $("#modal-qty");
    $("#modal-qty-minus").addEventListener("click", () => { if (qty > 1) qty--; qtyEl.textContent = qty; });
    $("#modal-qty-plus").addEventListener("click", () => { qty++; qtyEl.textContent = qty; });
    $("#modal-add-to-cart").addEventListener("click", () => {
      const productWithColor = { ...p, color: selectedColor || p.color };
      addToCart(productWithColor, qty);
      closeModal("#product-modal");
    });
    $$(".related-item").forEach((btn) => {
      btn.addEventListener("click", () => openProductModal(Number(btn.dataset.id)));
    });
  }

  function closeModal(sel) {
    $(sel).classList.add("hidden");
    document.body.style.overflow = "";
  }

  function initModals() {
    $$("[data-close-modal]").forEach((el) => el.addEventListener("click", () => closeModal("#product-modal")));
    $$("[data-close-cart]").forEach((el) => el.addEventListener("click", () => closeModal("#cart-drawer")));
    $$("[data-close-checkout]").forEach((el) => el.addEventListener("click", () => closeModal("#checkout-modal")));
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
      $("#cart-drawer").classList.remove("hidden");
    });
    renderCartBadge();
  }

  /* ------------------------------------------------------------ */
  /* Commande                                                        */
  /* ------------------------------------------------------------ */
  function initCheckout() {
    $("#checkout-btn").addEventListener("click", () => {
      if (cart.length === 0) return;
      $("#checkout-form-wrap").classList.remove("hidden");
      $("#checkout-success").classList.add("hidden");
      $("#checkout-modal").classList.remove("hidden");
    });

    $("#checkout-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const submitBtn = form.querySelector("button[type=submit]");
      const payload = Object.fromEntries(new FormData(form).entries());
      payload.items = cart.map((i) => ({ id: i.id, qty: i.qty }));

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
  /* Formulaires sur mesure / contact / newsletter                  */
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
    initFilterBar();
    initModals();
    initCart();
    initCheckout();
    initSmoothAnchors();
    initSimpleForm("custom-order-form", API.customOrder, "custom-order-status");
    initSimpleForm("contact-form", API.contact, "contact-status");
    initSimpleForm("newsletter-form", API.newsletter, "newsletter-status");

    loadCategories();
    fetchProducts();
  });
})();