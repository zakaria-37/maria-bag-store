/* =====================================================================
   MARIA BAG — admin.js
   Panneau d'administration : produits, commandes, sur-mesure, messages.
   ===================================================================== */

"use strict";

/* Color palette — doit correspondre à celle du front (main.js) */
const ADMIN_COLOR_HEX = {
  Noir: "#1c1a16", Cognac: "#a9713f", Ivoire: "#efe8d8",
  "Terre cuite": "#b5623f", Olive: "#6f6b45", Sable: "#c9b98f",
  Bordeaux: "#5b2a2e", Camel: "#c08a4e",
};
const ADMIN_ALL_COLORS = Object.keys(ADMIN_COLOR_HEX);

/** Renders clickable color swatches in the product form.
 *  selectedColors: string (comma-separated) or array. */
function renderColorSwatches(selectedColors) {
  const container = document.getElementById("ep-color-swatches");
  if (!container) return;
  const selected = new Set(
    (Array.isArray(selectedColors)
      ? selectedColors
      : (selectedColors || "").split(","))
      .map((c) => c.trim()).filter(Boolean)
  );
  container.innerHTML = ADMIN_ALL_COLORS.map((c) => {
    const hex = ADMIN_COLOR_HEX[c];
    const active = selected.has(c);
    return `<button type="button" class="admin-color-swatch" data-color="${c}" title="${c}"
      onclick="toggleAdminColor(this)"
      style="width:28px;height:28px;border-radius:50%;background:${hex};border:2px solid ${active ? "#2A2A2A" : "rgba(23,20,15,.15)"};
             outline:${active ? "2px solid #2A2A2A" : "none"};outline-offset:2px;cursor:pointer;
             box-shadow:${active ? "0 0 0 3px rgba(0,0,0,.15)" : "none"};transition:all .15s;"
      aria-pressed="${active}"></button>`;
  }).join("");
  updateColorHiddenInput();
}

function toggleAdminColor(btn) {
  const isActive = btn.getAttribute("aria-pressed") === "true";
  const hex = ADMIN_COLOR_HEX[btn.dataset.color];
  if (isActive) {
    btn.setAttribute("aria-pressed", "false");
    btn.style.borderColor = "rgba(23,20,15,.15)";
    btn.style.outline = "none";
    btn.style.boxShadow = "none";
  } else {
    btn.setAttribute("aria-pressed", "true");
    btn.style.borderColor = "#2A2A2A";
    btn.style.outline = "2px solid #2A2A2A";
    btn.style.outlineOffset = "2px";
    btn.style.boxShadow = "0 0 0 3px rgba(0,0,0,.15)";
  }
  updateColorHiddenInput();
}

function updateColorHiddenInput() {
  const active = Array.from(document.querySelectorAll(".admin-color-swatch[aria-pressed='true']"))
    .map((b) => b.dataset.color);
  document.getElementById("ep-color").value = active.join(", ");
  // La liste de couleurs sélectionnées a changé : on rafraîchit la section
  // d'association couleur → photo en conséquence.
  renderColorImageAssociations();
}

/* ------------------------------------------------------------------
   Auth — appels réels au backend (session Flask + mot de passe hashé)
   ------------------------------------------------------------------ */
async function doLogin() {
  const pw = document.getElementById("login-pw").value;
  const btn = document.querySelector('#login-screen button[onclick="doLogin()"]');
  const btnText = document.getElementById("login-btn-text");
  const errEl = document.getElementById("login-err");
  errEl.classList.add("hidden");

  if (!pw) return;

  btn.disabled = true;
  const originalText = btnText.textContent;
  btnText.textContent = "Connexion…";

  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      errEl.textContent = data.error || "Mot de passe incorrect.";
      errEl.classList.remove("hidden");
      return;
    }
    document.getElementById("login-screen").style.display = "none";
    document.getElementById("app-shell").style.display = "flex";
    document.getElementById("login-pw").value = "";
    loadDashboard();
  } catch (e) {
    errEl.textContent = "Impossible de contacter le serveur.";
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btnText.textContent = originalText;
  }
}

async function logout() {
  try {
    await fetch("/api/admin/logout", { method: "POST" });
  } catch (e) {
    // Même en cas d'échec réseau, on renvoie vers l'écran de connexion.
  }
  window.location.href = "/admin/login";
}

/** Vérifie la session côté serveur au chargement de la page (l'écran de
 *  connexion est visible par défaut en CSS ; on ne montre le tableau de
 *  bord que si une session admin valide existe réellement). */
async function checkAdminSession() {
  try {
    const res = await fetch("/api/admin/me");
    if (res.ok) {
      document.getElementById("login-screen").style.display = "none";
      document.getElementById("app-shell").style.display = "flex";
      loadDashboard();
    }
  } catch (e) {
    // Pas de session / serveur injoignable → l'écran de connexion reste affiché.
  }
}
document.addEventListener("DOMContentLoaded", checkAdminSession);

/* ------------------------------------------------------------------
   Sidebar mobile (menu hamburger)
   ------------------------------------------------------------------ */
function openSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("sidebar-overlay").classList.add("show");
}
function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebar-overlay").classList.remove("show");
}

/* ------------------------------------------------------------------
   Navigation
   ------------------------------------------------------------------ */
const PANEL_TITLES = {
  dashboard: "Tableau de bord",
  products: "Produits",
  orders: "Commandes",
  "custom-orders": "Commandes sur-mesure",
  messages: "Messages",
  newsletter: "Newsletter",
};

const PANEL_LOADERS = {
  dashboard: loadDashboard,
  products: loadProducts,
  orders: loadOrders,
  "custom-orders": loadCustomOrders,
  messages: loadMessages,
  newsletter: loadNewsletter,
};

document.querySelectorAll(".nav-item[data-panel]").forEach((el) => {
  el.addEventListener("click", () => {
    const panel = el.dataset.panel;
    document.querySelectorAll(".nav-item").forEach((n) => n.classList.remove("active"));
    el.classList.add("active");
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    document.getElementById("panel-" + panel).classList.add("active");
    document.getElementById("page-title").textContent = PANEL_TITLES[panel] || "";
    setupTopBarActions(panel);
    PANEL_LOADERS[panel]?.();
    closeSidebar();
  });
});

function setupTopBarActions(panel) {
  const bar = document.getElementById("top-bar-actions");
  if (panel === "products") {
    bar.innerHTML = `<button class="btn-primary btn-sm" onclick="openAddProduct()">+ Ajouter un produit</button>`;
  } else {
    bar.innerHTML = "";
  }
}

/* ------------------------------------------------------------------
   Toast
   ------------------------------------------------------------------ */
function toast(msg) {
  const el = document.getElementById("admin-toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2800);
}

/* ------------------------------------------------------------------
   Ripple click feedback (buttons, nav items, cards)
   ------------------------------------------------------------------ */
const ADMIN_RIPPLE_SELECTOR = ".btn-primary, .btn-ghost, .nav-item, .stat-card";

function spawnAdminRipple(target, evt) {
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

document.addEventListener("click", (e) => {
  const target = e.target.closest(ADMIN_RIPPLE_SELECTOR);
  if (!target || target.disabled) return;
  spawnAdminRipple(target, e);
});

/* Small helper: animate a numeric counter from 0 to its target value. */
function animateCount(el, value, duration = 700) {
  if (!el) return;
  const start = performance.now();
  const from = 0;
  const isInt = Number.isInteger(value);
  function tick(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3); // ease-out-cubic
    const current = from + (value - from) * eased;
    el.textContent = isInt ? Math.round(current).toLocaleString("fr-FR") : current.toFixed(1);
    if (t < 1) requestAnimationFrame(tick);
    else el.textContent = isInt ? Math.round(value).toLocaleString("fr-FR") : value.toFixed(1);
  }
  requestAnimationFrame(tick);
}

/* Marque un <tr> pour un fondu de sortie avant sa disparition réelle du
   tableau (ex : suppression d'un produit), plutôt qu'un rafraîchissement
   instantané qui donne une sensation abrupte. */
function fadeOutRow(rowEl) {
  return new Promise((resolve) => {
    if (!rowEl) return resolve();
    rowEl.classList.add("row-removing");
    setTimeout(resolve, 260);
  });
}

/* ------------------------------------------------------------------
   Modal helpers
   ------------------------------------------------------------------ */
function openModal(id) { document.getElementById(id).classList.add("open"); }
function closeModal(id) { document.getElementById(id).classList.remove("open"); }

/* ------------------------------------------------------------------
   Image helpers (same logic as main.js)
   ------------------------------------------------------------------ */function productImageURL(p) {
  if (p.images && p.images.length) {
    const img0 = p.images[0];
    if (img0.startsWith("http://") || img0.startsWith("https://") || img0.startsWith("/")) return img0;
    return `/static/uploads/products/${img0}`;
  }
  return null;
}

/* ------------------------------------------------------------------
   Helpers
   ------------------------------------------------------------------ */
const fmtPrice = (n) => Math.round(Number(n)).toLocaleString("fr-FR") + " DA";
const fmtDate = (s) => s ? new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const STATUS_LABEL = {
  pending: "En attente", confirmed: "Confirmée", shipped: "Expédiée",
  delivered: "Livrée", cancelled: "Annulée",
  // Anciens statuts (demandes créées avant l'enrichissement du formulaire) :
  new: "Nouveau", processing: "En cours",
  // Workflow "Sur-mesure" actuel :
  reviewing: "En cours d'étude", quoted: "Devis envoyé",
  accepted: "Accepté", done: "Terminé",
};
const STATUS_BADGE = {
  pending: "badge-pending", confirmed: "badge-confirmed", shipped: "badge-shipped",
  delivered: "badge-delivered", cancelled: "badge-cancelled",
  new: "badge-new", processing: "badge-processing",
  reviewing: "badge-reviewing", quoted: "badge-quoted",
  accepted: "badge-accepted", done: "badge-done",
};
function badge(status) {
  return `<span class="badge ${STATUS_BADGE[status] || ""}">${STATUS_LABEL[status] || status}</span>`;
}

const CAT_LABEL = { backpacks: "Sac à dos", handbags: "Sac à main", totes: "Cabas", travel: "Voyage", satchels: "Cartable", pouches: "Trousse", coolers: "Isotherme", messengers: "Sacoche", firstaid: "Premiers secours" };

/* Libellés spécifiques au formulaire "Sur-mesure" enrichi */
const CUSTOM_PROJECT_LABEL = {
  "b2b-gift": "Cadeau d'entreprise / B2B",
  "custom-line": "Ligne personnalisée",
  "unique-piece": "Pièce unique / malle",
  "other": "Autre",
};
const CUSTOM_CATEGORY_LABEL = {
  "handbag": "Sac à main",
  "travel-trunk": "Sac de voyage / malle",
  "small-leather-goods": "Petite maroquinerie",
  "custom-accessory": "Accessoire sur-mesure",
};
const CUSTOM_MATERIAL_LABEL = {
  "leather": "Cuir véritable",
  "faux-leather": "Skaï / simili cuir",
  "canvas": "Toile / tissu",
  "advise-me": "À conseiller",
};
const CUSTOM_QUANTITY_LABEL = {
  "1-10": "1 à 10 pièces",
  "10-50": "10 à 50 pièces",
  "50-200": "50 à 200 pièces",
  "200+": "200 pièces et plus",
};

/* ------------------------------------------------------------------
   API wrappers
   ------------------------------------------------------------------ */
async function api(url, method = "GET", body = null) {
  const opts = { method, headers: { "Content-Type": "application/json" } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

/* ------------------------------------------------------------------
   DASHBOARD
   ------------------------------------------------------------------ */
async function loadDashboard() {
  try {
    const [stats, recentOrders, recentCustom] = await Promise.all([
      api("/api/admin/stats"),
      api("/api/admin/orders?limit=5"),
      api("/api/admin/custom-orders?limit=5"),
    ]);

    animateCount(document.getElementById("stat-products"), stats.products);
    animateCount(document.getElementById("stat-orders"), stats.orders);
    animateCount(document.getElementById("stat-revenue"), Math.round(stats.revenue));
    animateCount(document.getElementById("stat-messages"), stats.messages);

    // Recent orders
    const roEl = document.getElementById("dash-recent-orders");
    if (recentOrders.length === 0) {
      roEl.innerHTML = "<p class='text-sm text-charcoal/40'>Aucune commande.</p>";
    } else {
      roEl.innerHTML = recentOrders.map((o) => `
        <div class="flex items-center justify-between py-2 border-b border-charcoal/5 last:border-0 text-sm gap-2">
          <span class="font-mono text-xs text-charcoal/50 shrink-0">${o.reference}</span>
          <span class="truncate flex-1 px-2">${o.full_name}</span>
          <span class="shrink-0">${fmtPrice(o.subtotal)}</span>
          <span class="shrink-0">${badge(o.status)}</span>
        </div>`).join("");
    }

    // Recent custom orders
    const rcEl = document.getElementById("dash-recent-custom");
    if (recentCustom.length === 0) {
      rcEl.innerHTML = "<p class='text-sm text-charcoal/40'>Aucune demande.</p>";
    } else {
      rcEl.innerHTML = recentCustom.map((c) => `
        <div class="flex items-center justify-between py-2 border-b border-charcoal/5 last:border-0 text-sm gap-2">
          <span class="truncate flex-1">${c.full_name}</span>
          <span class="text-charcoal/50 shrink-0">${CUSTOM_CATEGORY_LABEL[c.category] || c.category}</span>
          <span class="shrink-0">${badge(c.status)}</span>
        </div>`).join("");
    }
  } catch (e) {
    console.error(e);
  }
}

/* ------------------------------------------------------------------
   PRODUCTS
   ------------------------------------------------------------------ */
let allProducts = [];

async function loadProducts() {
  try {
    const data = await api("/api/products");
    allProducts = data.products || [];
    renderProductsTable(allProducts);
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

function filterProducts() {
  const q = document.getElementById("product-search").value.toLowerCase();
  const cat = document.getElementById("product-cat-filter").value;
  const filtered = allProducts.filter((p) => {
    const matchCat = !cat || p.category === cat;
    const matchQ = !q || p.name.toLowerCase().includes(q) || (p.material||"").toLowerCase().includes(q);
    return matchCat && matchQ;
  });
  renderProductsTable(filtered);
}

function renderProductsTable(products) {
  const tbody = document.getElementById("products-tbody");
  if (products.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:rgba(23,20,15,0.35);padding:32px;">Aucun produit.</td></tr>`;
    return;
  }
  tbody.innerHTML = products.map((p, i) => {
    const thumbUrl = productImageURL(p);
    return `
    <tr style="--row-i:${i};" data-product-id="${p.id}">
      <td>
        <div style="display:flex;align-items:center;gap:10px;">
          <div style="width:44px;height:54px;flex-shrink:0;overflow:hidden;border-radius:3px;background:#E8E8E8;display:flex;align-items:center;justify-content:center;">
            ${thumbUrl
              ? `<img src="${thumbUrl}" alt="${p.name}" style="width:100%;height:100%;object-fit:cover;" loading="lazy" onerror="this.style.display='none'">`
              : `<svg style="width:20px;height:20px;color:rgba(23,20,15,0.25);" fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>`}
          </div>
          <div>
            <div class="font-medium text-sm">${p.name}</div>
            <div class="text-xs text-charcoal/40">${p.material || ""}</div>
          </div>
        </div>
      </td>
      <td><span style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:rgba(23,20,15,0.5);">${CAT_LABEL[p.category] || p.category}</span></td>
      <td>
        <span class="font-medium">${fmtPrice(p.price)}</span>
        ${p.compare_price ? `<br><span style="font-size:11px;color:rgba(23,20,15,0.35);text-decoration:line-through;">${fmtPrice(p.compare_price)}</span>` : ""}
      </td>
      <td>
        <span style="color:${p.stock === 0 ? '#991B1B' : p.stock < 5 ? '#92400E' : '#065F46'};font-weight:500;">
          ${p.stock === 0 ? "Rupture" : p.stock + " unités"}
        </span>
      </td>
      <td>${p.rating} ★</td>
      <td style="text-align:center;">${p.featured ? "✓" : ""}</td>
      <td>
        <div style="display:flex;gap:6px;">
          <button class="btn-ghost btn-sm" onclick="openEditProduct(${p.id})">Modifier</button>
          <button class="btn-primary btn-sm btn-danger" onclick="deleteProduct(${p.id},'${p.name.replace(/'/g,"\\'")}')">Suppr.</button>
        </div>
      </td>
    </tr>`;
  }).join("");
}

// ------- Product Modal -------
let editingProductId = null;
let editingProductImages = [];
let editingProductColorImages = {}; // { "Noir": "https://...jpg", ... }

function openAddProduct() {
  editingProductId = null;
  editingProductImages = [];
  editingProductColorImages = {};
  document.getElementById("modal-product-title").textContent = "Ajouter un produit";
  document.getElementById("ep-name").value = "";
  document.getElementById("ep-category").value = "backpacks";
  document.getElementById("ep-price").value = "";
  document.getElementById("ep-compare-price").value = "";
  document.getElementById("ep-stock").value = "0";
  document.getElementById("ep-rating").value = "4.5";
  document.getElementById("ep-material").value = "";
  document.getElementById("ep-color").value = "";
  document.getElementById("ep-description").value = "";
  document.getElementById("ep-featured").checked = false;
  document.getElementById("ep-is-new").checked = false;
  renderColorSwatches("");
  renderProductImages();
  renderColorImageAssociations();
  openModal("modal-product");
}

async function openEditProduct(id) {
  try {
    const p = await api(`/api/products/${id}`);
    editingProductId = id;
    editingProductImages = p.images || [];
    editingProductColorImages = p.color_images || {};
    document.getElementById("modal-product-title").textContent = "Modifier le produit";
    document.getElementById("ep-name").value = p.name;
    document.getElementById("ep-category").value = p.category;
    document.getElementById("ep-price").value = p.price;
    document.getElementById("ep-compare-price").value = p.compare_price || "";
    document.getElementById("ep-stock").value = p.stock;
    document.getElementById("ep-rating").value = p.rating;
    document.getElementById("ep-material").value = p.material || "";
    document.getElementById("ep-color").value = p.color || "";
    document.getElementById("ep-description").value = p.description;
    document.getElementById("ep-featured").checked = !!p.featured;
    document.getElementById("ep-is-new").checked = !!p.is_new;
    renderColorSwatches(p.color || "");
    renderProductImages();
    renderColorImageAssociations();
    openModal("modal-product");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function saveProduct() {
  const name = document.getElementById("ep-name").value.trim();
  const price = parseInt(document.getElementById("ep-price").value);
  const description = document.getElementById("ep-description").value.trim();
  if (!name || !price || !description) { toast("Veuillez remplir les champs obligatoires."); return; }

  const body = {
    name,
    category: document.getElementById("ep-category").value,
    price,
    compare_price: parseInt(document.getElementById("ep-compare-price").value) || null,
    stock: parseInt(document.getElementById("ep-stock").value) || 0,
    rating: parseFloat(document.getElementById("ep-rating").value) || 4.5,
    material: document.getElementById("ep-material").value.trim(),
    color: document.getElementById("ep-color").value.trim(),
    description,
    featured: document.getElementById("ep-featured").checked ? 1 : 0,
    is_new: document.getElementById("ep-is-new").checked ? 1 : 0,
  };

  try {
    if (editingProductId) {
      await api(`/api/admin/products/${editingProductId}`, "PUT", body);
      toast("Produit mis à jour.");
      loadProducts();
    } else {
      const res = await api("/api/admin/products", "POST", body);
      // On garde la fenêtre ouverte et on bascule en mode "édition" pour
      // permettre d'ajouter tout de suite des photos au produit créé.
      editingProductId = res.id;
      document.getElementById("modal-product-title").textContent = "Modifier le produit";
      toast("Produit créé. Ajoutez maintenant ses photos ci-dessous.");
      renderProductImages();
      loadProducts();
      return;
    }
    closeModal("modal-product");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

/* ------------------------------------------------------------------
   PRODUCT IMAGES (upload / suppression)
   ------------------------------------------------------------------ */
function renderProductImages() {
  const grid = document.getElementById("ep-images-grid");
  const hint = document.getElementById("ep-images-hint");
  const addBtn = document.getElementById("ep-images-add-btn");
  if (!grid) return;

  if (!editingProductId) {
    grid.innerHTML = "";
    if (hint) hint.style.display = "block";
    if (addBtn) addBtn.disabled = true;
    return;
  }
  if (hint) hint.style.display = "none";
  if (addBtn) addBtn.disabled = false;

  if (!editingProductImages.length) {
    grid.innerHTML = `<p class="text-xs text-charcoal/40">Aucune photo pour l'instant. Ajoutez-en une pour que le produit s'affiche correctement sur la boutique.</p>`;
    return;
  }

  grid.innerHTML = editingProductImages.map((fname, i) => `
    <div class="ep-img-thumb" style="position:relative;width:76px;height:92px;border-radius:4px;overflow:hidden;background:#E8E8E8;flex-shrink:0;">
      <img src="${(fname.startsWith('http') || fname.startsWith('/'))?fname:'/static/uploads/products/'+fname}" alt="Photo ${i + 1}"
        style="width:100%;height:100%;object-fit:cover;">
      ${i === 0 ? `<span style="position:absolute;left:3px;bottom:3px;font-size:9px;letter-spacing:.04em;background:rgba(23,20,15,0.75);color:#fff;padding:1px 5px;border-radius:2px;">PRINCIPALE</span>` : ""}
      <button type="button" title="Supprimer cette photo" onclick="deleteProductImage('${fname.replace(/'/g, "\\'")}')"
        style="position:absolute;top:3px;right:3px;width:18px;height:18px;border-radius:50%;border:none;background:rgba(23,20,15,0.75);color:#fff;font-size:12px;line-height:1;cursor:pointer;">×</button>
    </div>`).join("");
}

/* ------------------------------------------------------------------
   ASSOCIATION COULEUR → PHOTO
   Permet de lier, pour ce produit, chaque couleur sélectionnée à l'une
   de ses photos déjà uploadées (editingProductImages). Stocké côté
   serveur dans product.color_images = { "Noir": "<url>", ... }.
   ------------------------------------------------------------------ */
function renderColorImageAssociations() {
  const list = document.getElementById("ep-color-images-list");
  const hint = document.getElementById("ep-color-images-hint");
  if (!list) return;

  const colorsRaw = document.getElementById("ep-color") ? document.getElementById("ep-color").value : "";
  const colors = colorsRaw.split(",").map((c) => c.trim()).filter(Boolean);

  if (!editingProductId || !colors.length || !editingProductImages.length) {
    list.innerHTML = "";
    if (hint) hint.style.display = "block";
    return;
  }
  if (hint) hint.style.display = "none";

  list.innerHTML = colors.map((color) => {
    const assignedUrl = editingProductColorImages[color] || null;

    const currentThumb = assignedUrl
      ? `<img src="${assignedUrl}" alt="${color}" style="width:100%;height:100%;object-fit:cover;">`
      : `<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:9px;color:rgba(23,20,15,.35);text-align:center;">Aucune</span>`;

    const options = editingProductImages.map((url) => {
      const isActive = url === assignedUrl;
      return `<button type="button" title="Associer cette photo à « ${color} »"
        onclick="assignColorImage('${color.replace(/'/g, "\\'")}', '${url.replace(/'/g, "\\'")}')"
        style="width:32px;height:32px;border-radius:3px;overflow:hidden;padding:0;cursor:pointer;flex-shrink:0;
               border:2px solid ${isActive ? "#2A2A2A" : "transparent"};background:#E8E8E8;">
        <img src="${url}" alt="" style="width:100%;height:100%;object-fit:cover;">
      </button>`;
    }).join("");

    const clearBtn = assignedUrl
      ? `<button type="button" title="Retirer l'association" onclick="unassignColorImage('${color.replace(/'/g, "\\'")}')"
          style="width:32px;height:32px;border-radius:3px;border:1px dashed rgba(23,20,15,.25);background:none;color:rgba(23,20,15,.45);cursor:pointer;font-size:14px;line-height:1;flex-shrink:0;">×</button>`
      : "";

    return `
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="width:60px;flex-shrink:0;font-size:12px;font-weight:500;color:#0D0D0D;">${color}</div>
        <div style="width:40px;height:40px;border-radius:4px;overflow:hidden;background:#E8E8E8;border:1px solid rgba(23,20,15,.1);flex-shrink:0;">
          ${currentThumb}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          ${options}
          ${clearBtn}
        </div>
      </div>`;
  }).join("");
}

async function assignColorImage(color, imageUrl) {
  if (!editingProductId) return;
  try {
    const data = await api(`/api/admin/products/${editingProductId}/color-images`, "PUT", {
      color, image: imageUrl,
    });
    editingProductColorImages = data.color_images || editingProductColorImages;
    renderColorImageAssociations();
    toast(`Photo associée à « ${color} ».`);
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function unassignColorImage(color) {
  if (!editingProductId) return;
  try {
    const data = await api(`/api/admin/products/${editingProductId}/color-images`, "DELETE", { color });
    editingProductColorImages = data.color_images || {};
    renderColorImageAssociations();
    toast("Association retirée.");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function uploadProductImages(fileList) {
  if (!editingProductId) {
    toast("Enregistrez d'abord le produit avant d'ajouter des photos.");
    return;
  }
  const files = Array.from(fileList || []);
  if (!files.length) return;

  const formData = new FormData();
  files.forEach((f) => formData.append("images", f));

  try {
    const res = await fetch(`/api/admin/products/${editingProductId}/images`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    editingProductImages = data.images || editingProductImages;
    renderProductImages();
    renderColorImageAssociations();
    toast(data.message || "Photo(s) ajoutée(s).");
    loadProducts();
  } catch (e) {
    toast("Erreur : " + e.message);
  } finally {
    const input = document.getElementById("ep-image-input");
    if (input) input.value = "";
  }
}

async function deleteProductImage(filename) {
  if (!editingProductId) return;
  if (!confirm("Supprimer cette photo ?")) return;
  try {
    const data = await api(`/api/admin/products/${editingProductId}/images`, "DELETE", { filename });
    editingProductImages = data.images || editingProductImages.filter((f) => f !== filename);
    editingProductColorImages = data.color_images || editingProductColorImages;
    renderProductImages();
    renderColorImageAssociations();
    toast("Photo supprimée.");
    loadProducts();
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function deleteProduct(id, name) {
  if (!confirm(`Supprimer "${name}" ? Cette action est irréversible.`)) return;
  const row = document.querySelector(`tr[data-product-id="${id}"]`);
  try {
    await fadeOutRow(row);
    await api(`/api/admin/products/${id}`, "DELETE");
    toast("Produit supprimé.");
    loadProducts();
  } catch (e) {
    if (row) row.classList.remove("row-removing");
    toast("Erreur : " + e.message);
  }
}

/* ------------------------------------------------------------------
   ORDERS
   ------------------------------------------------------------------ */
async function loadOrders() {
  const status = document.getElementById("order-status-filter").value;
  try {
    const orders = await api("/api/admin/orders" + (status ? `?status=${status}` : ""));
    const tbody = document.getElementById("orders-tbody");
    if (orders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:rgba(23,20,15,0.35);padding:32px;">Aucune commande.</td></tr>`;
      return;
    }
    tbody.innerHTML = orders.map((o, i) => `
      <tr style="--row-i:${i};">
        <td><span class="font-mono text-xs">${o.reference}</span></td>
        <td>
          <div class="font-medium text-sm">${o.full_name}</div>
          <div class="text-xs text-charcoal/40">${o.email}</div>
        </td>
        <td>${o.city}</td>
        <td class="font-medium">${fmtPrice(o.subtotal)}</td>
        <td>${badge(o.status)}</td>
        <td class="text-xs text-charcoal/50">${fmtDate(o.created_at)}</td>
        <td>
          <div style="display:flex;gap:6px;">
            <button class="btn-ghost btn-sm" onclick="openOrder(${o.id})">Voir</button>
            <select class="field-input" style="padding:4px 8px;font-size:11px;width:auto;" onchange="updateOrderStatus(${o.id},this.value)">
              <option value="">Changer…</option>
              <option value="pending">En attente</option>
              <option value="confirmed">Confirmée</option>
              <option value="shipped">Expédiée</option>
              <option value="delivered">Livrée</option>
              <option value="cancelled">Annulée</option>
            </select>
          </div>
        </td>
      </tr>`).join("");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function openOrder(id) {
  try {
    const o = await api(`/api/admin/orders/${id}`);
    document.getElementById("modal-order-ref").textContent = o.reference;
    const items = (o.items || []).map((it) =>
      `<div class="flex justify-between text-sm py-1 border-b border-charcoal/5">
        <span>${it.name} × ${it.qty}${it.color ? ` - ${it.color}` : ""}</span>
        <span class="font-medium">${fmtPrice(it.line_total)}</span>
      </div>`).join("");
    document.getElementById("modal-order-content").innerHTML = `
      <div class="grid grid-cols-2 gap-x-6 gap-y-3 mb-5 text-sm">
        <div><p class="field-label">Client</p><p>${o.full_name}</p></div>
        <div><p class="field-label">Email</p><p>${o.email}</p></div>
        <div><p class="field-label">Téléphone</p><p>${o.phone}</p></div>
        <div><p class="field-label">Ville</p><p>${o.city}</p></div>
        <div class="col-span-2"><p class="field-label">Adresse</p><p>${o.address}</p></div>
        ${o.notes ? `<div class="col-span-2"><p class="field-label">Notes</p><p>${o.notes}</p></div>` : ""}
        <div><p class="field-label">Statut</p>${badge(o.status)}</div>
        <div><p class="field-label">Date</p><p>${fmtDate(o.created_at)}</p></div>
      </div>
      <p class="field-label mb-2">Articles</p>
      ${items}
      <div class="flex justify-between font-medium mt-2 pt-2 border-t border-charcoal/10">
        <span>Total</span><span>${fmtPrice(o.subtotal)}</span>
      </div>`;
    openModal("modal-order");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function updateOrderStatus(id, status) {
  if (!status) return;
  try {
    await api(`/api/admin/orders/${id}/status`, "PUT", { status });
    toast("Statut mis à jour.");
    loadOrders();
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

/* ------------------------------------------------------------------
   CUSTOM ORDERS
   ------------------------------------------------------------------ */
let currentCustomOrderId = null;

const CUSTOM_STATUS_OPTIONS = `
  <option value="">Changer…</option>
  <option value="pending">En attente</option>
  <option value="reviewing">En cours d'étude</option>
  <option value="quoted">Devis envoyé</option>
  <option value="accepted">Accepté</option>
  <option value="done">Terminé</option>`;

async function loadCustomOrders() {
  const status   = document.getElementById("custom-status-filter").value;
  const archived = document.getElementById("custom-archived-filter").checked;
  try {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (archived) params.set("archived", "1");
    const qs = params.toString();
    const orders = await api("/api/admin/custom-orders" + (qs ? `?${qs}` : ""));
    const tbody = document.getElementById("custom-orders-tbody");
    if (orders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:rgba(23,20,15,0.35);padding:32px;">Aucune demande${archived ? " archivée" : ""}.</td></tr>`;
      return;
    }
    tbody.innerHTML = orders.map((c, i) => `
      <tr style="--row-i:${i};" data-custom-id="${c.id}">
        <td>${c.image_url
          ? `<img src="${c.image_url}" class="ref-thumb" alt="Référence">`
          : `<span class="text-charcoal/25 text-xs">—</span>`}</td>
        <td class="font-medium text-sm">${c.full_name}</td>
        <td class="text-sm">${c.phone || "—"}<br><span class="text-charcoal/45 text-xs">${c.email}</span></td>
        <td class="text-sm">${CUSTOM_PROJECT_LABEL[c.project_type] || c.project_type || "—"}</td>
        <td class="text-sm">${CUSTOM_CATEGORY_LABEL[c.category] || c.category}</td>
        <td class="text-sm">${CUSTOM_QUANTITY_LABEL[c.quantity] || c.quantity}</td>
        <td class="text-sm">${c.budget || "—"}</td>
        <td>${badge(c.status)}</td>
        <td class="text-xs text-charcoal/50">${fmtDate(c.created_at)}</td>
        <td>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn-ghost btn-sm" onclick="openCustomOrder(${c.id})">Voir</button>
            <select class="field-input" style="padding:4px 8px;font-size:11px;width:auto;" onchange="updateCustomStatus(${c.id},this.value)">
              ${CUSTOM_STATUS_OPTIONS}
            </select>
          </div>
        </td>
      </tr>`).join("");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function openCustomOrder(id) {
  try {
    const c = await api(`/api/admin/custom-orders/${id}`);
    currentCustomOrderId = c.id;
    document.getElementById("modal-custom-content").innerHTML = `
      <div class="grid grid-cols-2 gap-x-6 gap-y-3 mb-5 text-sm">
        <div><p class="field-label">Client</p><p>${c.full_name}</p></div>
        <div><p class="field-label">Téléphone</p><p>${c.phone || "—"}</p></div>
        <div class="col-span-2"><p class="field-label">Email</p><p>${c.email}</p></div>
        <div><p class="field-label">Type de projet</p><p>${CUSTOM_PROJECT_LABEL[c.project_type] || c.project_type || "—"}</p></div>
        <div><p class="field-label">Catégorie</p><p>${CUSTOM_CATEGORY_LABEL[c.category] || c.category}</p></div>
        <div><p class="field-label">Matière souhaitée</p><p>${CUSTOM_MATERIAL_LABEL[c.material] || c.material || "—"}</p></div>
        <div><p class="field-label">Quantité estimée</p><p>${CUSTOM_QUANTITY_LABEL[c.quantity] || c.quantity}</p></div>
        <div><p class="field-label">Budget estimé</p><p>${c.budget || "—"}</p></div>
        <div><p class="field-label">Délai souhaité</p><p>${fmtDate(c.deadline) !== "—" ? fmtDate(c.deadline) : (c.deadline || "—")}</p></div>
        <div><p class="field-label">Statut</p>${badge(c.status)}</div>
        <div><p class="field-label">Reçue le</p><p>${fmtDate(c.created_at)}</p></div>
        <div class="col-span-2"><p class="field-label">Description &amp; dimensions</p><p class="leading-relaxed">${c.description}</p></div>
        ${c.image_url ? `
        <div class="col-span-2">
          <p class="field-label">Fichier de référence</p>
          <a href="${c.image_url}" target="_blank" rel="noopener">
            <img src="${c.image_url}" alt="Référence client" style="max-width:220px;border-radius:8px;border:1px solid rgba(23,20,15,0.1);">
          </a>
        </div>` : ""}
      </div>`;

    const archiveBtn = document.getElementById("modal-custom-archive-btn");
    archiveBtn.textContent = c.archived ? "Désarchiver" : "Archiver";

    openModal("modal-custom");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function updateCustomStatus(id, status) {
  if (!status) return;
  try {
    await api(`/api/admin/custom-orders/${id}/status`, "PUT", { status });
    toast("Statut mis à jour.");
    loadCustomOrders();
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function archiveCustomOrder(id) {
  if (!id) return;
  try {
    // On lit l'état actuel du bouton pour basculer archiver <-> désarchiver.
    const btn = document.getElementById("modal-custom-archive-btn");
    const archiving = btn.textContent.trim() === "Archiver";
    const data = await api(`/api/admin/custom-orders/${id}/archive`, "PUT", { archived: archiving });
    toast(data.message);
    closeModal("modal-custom");
    loadCustomOrders();
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

async function deleteCustomOrder(id) {
  if (!id) return;
  if (!confirm("Supprimer définitivement cette demande sur-mesure ? Cette action est irréversible.")) return;
  const row = document.querySelector(`tr[data-custom-id="${id}"]`);
  try {
    await fadeOutRow(row);
    await api(`/api/admin/custom-orders/${id}`, "DELETE");
    toast("Demande supprimée.");
    closeModal("modal-custom");
    loadCustomOrders();
  } catch (e) {
    if (row) row.classList.remove("row-removing");
    toast("Erreur : " + e.message);
  }
}

/* ------------------------------------------------------------------
   MESSAGES
   ------------------------------------------------------------------ */
async function loadMessages() {
  try {
    const msgs = await api("/api/admin/messages");
    const tbody = document.getElementById("messages-tbody");
    if (msgs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:rgba(23,20,15,0.35);padding:32px;">Aucun message.</td></tr>`;
      return;
    }
    tbody.innerHTML = msgs.map((m, i) => `
      <tr style="--row-i:${i};">
        <td class="font-medium text-sm">${m.full_name}</td>
        <td class="text-sm">${m.email}</td>
        <td class="text-sm">${m.subject || "—"}</td>
        <td class="text-sm" style="max-width:280px;">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${m.message}</div>
        </td>
        <td class="text-xs text-charcoal/50">${fmtDate(m.created_at)}</td>
      </tr>`).join("");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}

/* ------------------------------------------------------------------
   NEWSLETTER
   ------------------------------------------------------------------ */
async function loadNewsletter() {
  try {
    const subs = await api("/api/admin/newsletter");
    const tbody = document.getElementById("newsletter-tbody");
    if (subs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;color:rgba(23,20,15,0.35);padding:32px;">Aucun abonné.</td></tr>`;
      return;
    }
    tbody.innerHTML = subs.map((s, i) => `
      <tr style="--row-i:${i};">
        <td class="text-charcoal/40 text-xs">${i + 1}</td>
        <td class="text-sm">${s.email}</td>
        <td class="text-xs text-charcoal/50">${fmtDate(s.created_at)}</td>
      </tr>`).join("");
  } catch (e) {
    toast("Erreur : " + e.message);
  }
}