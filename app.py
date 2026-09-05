"""
MARIA BAG — Serveur Flask
Vente cabas, valises & sacs — fabricant et revendeur de sacs.

Base de données : Supabase (PostgreSQL via psycopg2)
Stockage images : Supabase Storage (bucket "products")

Variables d'environnement requises :
    DATABASE_URL        — postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres
    SUPABASE_URL        — https://<ref>.supabase.co
    SUPABASE_KEY        — votre clé service_role (Settings → API → service_role)
    SUPABASE_BUCKET     — nom du bucket (défaut: products)

Lancement :
    pip install flask psycopg2-binary gunicorn supabase
    export DATABASE_URL="postgresql://..."
    export SUPABASE_URL="https://xxxx.supabase.co"
    export SUPABASE_KEY="your-service-role-key"
    python app.py
Puis ouvrir http://127.0.0.1:5000
"""

import os
import json
import random
import time
import uuid
from datetime import datetime

import psycopg2
import psycopg2.extras

from flask import Flask, g, jsonify, request, render_template, abort
from werkzeug.utils import secure_filename
from supabase import create_client, Client

BASE_DIR   = os.path.dirname(os.path.abspath(__file__))
ALLOWED_IMAGE_EXT = {"png", "jpg", "jpeg", "webp", "gif"}

DATABASE_URL    = os.environ.get("DATABASE_URL", "")
SUPABASE_URL    = os.environ.get("SUPABASE_URL", "")
SUPABASE_KEY    = os.environ.get("SUPABASE_KEY", "")
SUPABASE_BUCKET = os.environ.get("SUPABASE_BUCKET", "products")

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False
app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024  # 20 Mo


# --------------------------------------------------------------------------
# Aide base de données (psycopg2 + RealDictCursor)
# --------------------------------------------------------------------------

def get_db():
    db = getattr(g, "_database", None)
    if db is None:
        last_err = None
        for attempt in range(3):
            try:
                db = g._database = psycopg2.connect(
                    DATABASE_URL,
                    cursor_factory=psycopg2.extras.RealDictCursor,
                    connect_timeout=10,
                )
                db.autocommit = False
                return db
            except psycopg2.OperationalError as e:
                last_err = e
                time.sleep(1.5)
        # 3 tentatives épuisées : on laisse remonter l'erreur (visible dans les
        # logs Render) plutôt que de planter silencieusement.
        raise last_err
    return db


@app.teardown_appcontext
def close_connection(exception):
    db = getattr(g, "_database", None)
    if db is not None:
        if exception:
            db.rollback()
        db.close()


# --------------------------------------------------------------------------
# Schéma PostgreSQL
# --------------------------------------------------------------------------

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    id            SERIAL PRIMARY KEY,
    name          TEXT NOT NULL,
    slug          TEXT UNIQUE NOT NULL,
    category      TEXT NOT NULL,
    price         INTEGER NOT NULL,
    compare_price INTEGER,
    description   TEXT NOT NULL,
    material      TEXT,
    color         TEXT,
    image_seed    TEXT NOT NULL,
    images        TEXT NOT NULL DEFAULT '[]',
    color_images  TEXT NOT NULL DEFAULT '{}',
    stock         INTEGER NOT NULL DEFAULT 0,
    featured      INTEGER NOT NULL DEFAULT 0,
    is_new        INTEGER NOT NULL DEFAULT 0,
    rating        REAL NOT NULL DEFAULT 4.5,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_orders (
    id            SERIAL PRIMARY KEY,
    full_name     TEXT NOT NULL,
    email         TEXT NOT NULL,
    phone         TEXT,
    category      TEXT NOT NULL,
    quantity      INTEGER NOT NULL DEFAULT 1,
    budget        TEXT,
    description   TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'new',
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contact_messages (
    id            SERIAL PRIMARY KEY,
    full_name     TEXT NOT NULL,
    email         TEXT NOT NULL,
    subject       TEXT,
    message       TEXT NOT NULL,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
    id            SERIAL PRIMARY KEY,
    reference     TEXT UNIQUE NOT NULL,
    full_name     TEXT NOT NULL,
    email         TEXT NOT NULL,
    phone         TEXT NOT NULL,
    address       TEXT NOT NULL,
    city          TEXT NOT NULL,
    notes         TEXT,
    items_json    TEXT NOT NULL,
    subtotal      INTEGER NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS newsletter (
    id            SERIAL PRIMARY KEY,
    email         TEXT UNIQUE NOT NULL,
    created_at    TEXT NOT NULL
);
"""

# --------------------------------------------------------------------------
# Données de référence
# --------------------------------------------------------------------------

CURRENCY_CODE  = "DZD"
CURRENCY_LABEL = "DA"

CATEGORIES = [
    {"slug": "backpacks", "label": "Sacs à dos"},
    {"slug": "handbags",  "label": "Sacs à main de luxe"},
    {"slug": "totes",     "label": "Cabas"},
    {"slug": "travel",    "label": "Valises & sacs de voyage"},
]

MATERIALS = ["Cuir pleine fleur", "Veau grainé", "Toile cirée",
             "Daim", "Nubuck", "Nylon recyclé", "Cuir Saffiano"]
COLORS = ["Noir", "Cognac", "Ivoire", "Terre cuite",
          "Olive", "Sable", "Bordeaux", "Camel"]

PRODUCT_NAMES = {
    "backpacks": ["Sac à dos Atlas", "Sac à dos Voyageur", "Sac Métro Citadin",
                  "Sac à dos Nomade", "Mini sac à dos Aria", "Sac Utilitaire Trek"],
    "handbags":  ["Sac à main Élise", "Pochette Camille", "Sac porté épaule Vesper",
                  "Sac à rabat Odette", "Sac besace Margaux", "Sac bandoulière Sienna"],
    "totes":     ["Cabas Marché", "Cabas Riviera", "Sac Cabas Atelier",
                  "Cabas en toile Dune", "Panier Provence", "Sac Cabas Bexley"],
    "travel":    ["Sac week-end Méridien", "Valise cabine Odyssée", "Malle Grand Tour",
                  "Sac de voyage Transit", "Sac cabine Compagnon", "Housse de voyage Journey"],
}

PRICE_RANGES = {
    "backpacks": (6500,  32000),
    "handbags":  (18000, 240000),
    "totes":     (5500,  26000),
    "travel":    (22000, 95000),
}


# --------------------------------------------------------------------------
# Init / seed
# --------------------------------------------------------------------------

def seed_if_empty(cur):
    cur.execute("SELECT COUNT(*) AS c FROM products")
    if cur.fetchone()["c"] > 0:
        return

    rng = random.Random(42)
    now = datetime.utcnow().isoformat()
    seed_counter = 0

    for cat in CATEGORIES:
        names = PRODUCT_NAMES[cat["slug"]]
        low, high = PRICE_RANGES[cat["slug"]]
        for i, name in enumerate(names):
            seed_counter += 1
            price = round(rng.uniform(low, high) / 100) * 100
            has_discount = rng.random() < 0.25
            compare_price = (
                round((price * rng.uniform(1.15, 1.4)) / 100) * 100
                if has_discount else None
            )
            material = rng.choice(MATERIALS)
            color    = rng.choice(COLORS)
            slug = f"{cat['slug']}-{name.lower().replace(' ', '-')}"
            description = (
                f"Le {name} est confectionné à la main en {material.lower()}, dans un "
                f"coloris {color.lower()}. Dessiné dans notre atelier Maria Bag, il "
                f"allie robustesse au quotidien et silhouette raffinée : coutures "
                f"renforcées, quincaillerie en laiton massif et garantie de réparation "
                f"à vie."
            )
            cur.execute(
                """INSERT INTO products
                   (name, slug, category, price, compare_price, description, material,
                    color, image_seed, stock, featured, is_new, rating, created_at)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (
                    name, slug, cat["slug"], price, compare_price, description,
                    material, color,
                    f"mariabag-{cat['slug']}-{seed_counter}",
                    rng.randint(0, 40),
                    1 if i < 2 else 0,
                    1 if rng.random() < 0.3 else 0,
                    round(rng.uniform(4.2, 5.0), 1),
                    now,
                )
            )


def init_db():
    conn = psycopg2.connect(DATABASE_URL, cursor_factory=psycopg2.extras.RealDictCursor)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(SCHEMA)
                # Migration douce : ajoute la colonne images si absente.
                cur.execute("""
                    SELECT column_name FROM information_schema.columns
                    WHERE table_name='products' AND column_name='images'
                """)
                if not cur.fetchone():
                    cur.execute(
                        "ALTER TABLE products ADD COLUMN images TEXT NOT NULL DEFAULT '[]'"
                    )
                # Migration douce : ajoute la colonne color_images si absente.
                # Stocke un objet JSON { "Nom de couleur": "url_de_la_photo" }
                # qui associe chaque variante de couleur à une photo précise
                # parmi celles déjà uploadées dans `images`.
                cur.execute("""
                    SELECT column_name FROM information_schema.columns
                    WHERE table_name='products' AND column_name='color_images'
                """)
                if not cur.fetchone():
                    cur.execute(
                        "ALTER TABLE products ADD COLUMN color_images TEXT NOT NULL DEFAULT '{}'"
                    )
                seed_if_empty(cur)
    finally:
        conn.close()


def row_to_product(row):
    d = dict(row)
    d["in_stock"]  = d["stock"] > 0
    d["featured"]  = bool(d["featured"])
    d["is_new"]    = bool(d["is_new"])
    d["currency"]  = CURRENCY_LABEL
    try:
        d["images"] = json.loads(d.get("images") or "[]")
    except (TypeError, ValueError):
        d["images"] = []
    try:
        d["color_images"] = json.loads(d.get("color_images") or "{}")
    except (TypeError, ValueError):
        d["color_images"] = {}
    return d


# --------------------------------------------------------------------------
# Pages
# --------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


# --------------------------------------------------------------------------
# API — Catalogue
# --------------------------------------------------------------------------

@app.route("/api/categories")
def api_categories():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT category, COUNT(*) AS c FROM products GROUP BY category")
        count_map = {r["category"]: r["c"] for r in cur.fetchall()}
    data = [{**cat, "count": count_map.get(cat["slug"], 0)} for cat in CATEGORIES]
    return jsonify(data)


@app.route("/api/products")
def api_products():
    db = get_db()
    category  = request.args.get("category", "").strip()
    search    = request.args.get("search",   "").strip()
    sort      = request.args.get("sort", "featured")
    max_price = request.args.get("max_price", type=float)
    only_new  = request.args.get("new") == "1"

    query  = "SELECT * FROM products WHERE 1=1"
    params = []

    if category and category != "all":
        query += " AND category = %s"
        params.append(category)

    if search:
        query += " AND (name ILIKE %s OR description ILIKE %s OR material ILIKE %s)"
        like = f"%{search}%"
        params.extend([like, like, like])

    if max_price is not None:
        query += " AND price <= %s"
        params.append(max_price)

    if only_new:
        query += " AND is_new = 1"

    sort_map = {
        "featured":   "featured DESC, rating DESC",
        "price_asc":  "price ASC",
        "price_desc": "price DESC",
        "newest":     "created_at DESC",
        "rating":     "rating DESC",
        "name":       "name ASC",
    }
    query += " ORDER BY " + sort_map.get(sort, sort_map["featured"])

    with db.cursor() as cur:
        cur.execute(query, params)
        products = [row_to_product(r) for r in cur.fetchall()]
    return jsonify({"count": len(products), "currency": CURRENCY_LABEL, "products": products})


@app.route("/api/products/<int:product_id>")
def api_product_detail(product_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM products WHERE id = %s", (product_id,))
        row = cur.fetchone()
        if row is None:
            abort(404, description="Produit introuvable")
        product = row_to_product(row)
        cur.execute(
            "SELECT * FROM products WHERE category = %s AND id != %s ORDER BY RANDOM() LIMIT 4",
            (product["category"], product_id),
        )
        product["related"] = [row_to_product(r) for r in cur.fetchall()]
    return jsonify(product)


@app.route("/api/products/featured")
def api_products_featured():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM products WHERE featured = 1 ORDER BY RANDOM() LIMIT 8")
        rows = cur.fetchall()
    return jsonify([row_to_product(r) for r in rows])


# --------------------------------------------------------------------------
# API — Commandes sur mesure
# --------------------------------------------------------------------------

@app.route("/api/custom-order", methods=["POST"])
def api_custom_order():
    data = request.get_json(silent=True) or {}
    required = ["full_name", "email", "category", "description"]
    missing  = [f for f in required if not str(data.get(f, "")).strip()]
    if missing:
        return jsonify({"error": f"Champ(s) requis manquant(s) : {', '.join(missing)}"}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO custom_orders
               (full_name, email, phone, category, quantity, budget, description, created_at)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
            (
                data["full_name"].strip(),
                data["email"].strip(),
                str(data.get("phone", "")).strip(),
                data["category"].strip(),
                int(data.get("quantity", 1) or 1),
                str(data.get("budget", "")).strip(),
                data["description"].strip(),
                datetime.utcnow().isoformat(),
            ),
        )
    db.commit()
    return jsonify({
        "message": "Votre demande de commande sur mesure a bien été reçue. Notre "
                   "atelier vous recontactera sous 2 jours ouvrés.",
    }), 201


# --------------------------------------------------------------------------
# API — Contact
# --------------------------------------------------------------------------

@app.route("/api/contact", methods=["POST"])
def api_contact():
    data = request.get_json(silent=True) or {}
    required = ["full_name", "email", "message"]
    missing  = [f for f in required if not str(data.get(f, "")).strip()]
    if missing:
        return jsonify({"error": f"Champ(s) requis manquant(s) : {', '.join(missing)}"}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO contact_messages (full_name, email, subject, message, created_at)
               VALUES (%s,%s,%s,%s,%s)""",
            (
                data["full_name"].strip(),
                data["email"].strip(),
                str(data.get("subject", "")).strip(),
                data["message"].strip(),
                datetime.utcnow().isoformat(),
            ),
        )
    db.commit()
    return jsonify({"message": "Merci — votre message a bien été transmis à notre équipe."}), 201


# --------------------------------------------------------------------------
# API — Newsletter
# --------------------------------------------------------------------------

@app.route("/api/newsletter", methods=["POST"])
def api_newsletter():
    data  = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip()
    if not email or "@" not in email:
        return jsonify({"error": "Merci de saisir une adresse email valide."}), 400

    db = get_db()
    try:
        with db.cursor() as cur:
            cur.execute(
                "INSERT INTO newsletter (email, created_at) VALUES (%s, %s)",
                (email, datetime.utcnow().isoformat()),
            )
        db.commit()
    except psycopg2.errors.UniqueViolation:
        db.rollback()
        return jsonify({"message": "Vous êtes déjà inscrit(e) à la newsletter."}), 200
    return jsonify({"message": "Inscription confirmée ! Bienvenue dans la maison Maria Bag."}), 201


# --------------------------------------------------------------------------
# API — Panier / Commande
# --------------------------------------------------------------------------

MIN_ORDER_QTY = 7  # Vente en gros : minimum 7 pièces au total par commande


@app.route("/api/orders", methods=["POST"])
def api_create_order():
    data    = request.get_json(silent=True) or {}
    required = ["full_name", "email", "phone", "address", "city", "items"]
    missing  = [f for f in required if not data.get(f)]
    if missing:
        return jsonify({"error": f"Champ(s) requis manquant(s) : {', '.join(missing)}"}), 400

    items = data.get("items") or []
    if not isinstance(items, list) or len(items) == 0:
        return jsonify({"error": "Votre panier est vide."}), 400

    # Vérification côté serveur : quantité totale minimale (vente en gros)
    total_qty_requested = 0
    for item in items:
        try:
            total_qty_requested += max(1, int(item.get("qty", 1)))
        except (TypeError, ValueError):
            total_qty_requested += 1
    if total_qty_requested < MIN_ORDER_QTY:
        return jsonify({
            "error": (
                f"La vente s'effectue uniquement en gros. "
                f"Minimum {MIN_ORDER_QTY} pièces requises pour passer commande "
                f"(actuellement {total_qty_requested})."
            )
        }), 400

    db = get_db()
    subtotal = 0
    verified_items = []
    with db.cursor() as cur:
        for item in items:
            pid = item.get("id")
            qty = max(1, int(item.get("qty", 1)))
            cur.execute("SELECT * FROM products WHERE id = %s", (pid,))
            row = cur.fetchone()
            if row is None:
                continue
            line_total = row["price"] * qty
            subtotal  += line_total
            verified_items.append({
                "id": row["id"], "name": row["name"], "price": row["price"],
                "qty": qty, "color": item.get("color", ""), "line_total": line_total,
            })

        if not verified_items:
            return jsonify({"error": "Aucun article valide trouvé dans le panier."}), 400

        # Deuxième contrôle sur les articles réellement vérifiés en base
        # (protège contre des ids invalides gonflant artificiellement le
        # total envoyé par le client).
        verified_total_qty = sum(vi["qty"] for vi in verified_items)
        if verified_total_qty < MIN_ORDER_QTY:
            return jsonify({
                "error": (
                    f"La vente s'effectue uniquement en gros. "
                    f"Minimum {MIN_ORDER_QTY} pièces requises pour passer commande "
                    f"(actuellement {verified_total_qty})."
                )
            }), 400

        reference = (
            f"MB-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}-{random.randint(100, 999)}"
        )
        cur.execute(
            """INSERT INTO orders
               (reference, full_name, email, phone, address, city, notes,
                items_json, subtotal, created_at)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (
                reference,
                data["full_name"].strip(), data["email"].strip(),
                data["phone"].strip(),    data["address"].strip(),
                data["city"].strip(),
                str(data.get("notes", "")).strip(),
                json.dumps(verified_items),
                subtotal,
                datetime.utcnow().isoformat(),
            ),
        )
    db.commit()

    return jsonify({
        "reference": reference,
        "subtotal":  subtotal,
        "currency":  CURRENCY_LABEL,
        "items":     verified_items,
        "message":   (
            "Votre demande de commande a bien été reçue. Nous confirmerons la "
            "disponibilité, les frais de livraison et le paiement par email."
        ),
    }), 201


@app.route("/api/orders/<reference>")
def api_get_order(reference):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM orders WHERE reference = %s", (reference,))
        row = cur.fetchone()
    if row is None:
        abort(404, description="Commande introuvable")
    order = dict(row)
    order["items"] = json.loads(order.pop("items_json"))
    return jsonify(order)


# --------------------------------------------------------------------------
# Gestion des erreurs
# --------------------------------------------------------------------------

@app.errorhandler(404)
def not_found(e):
    if request.path.startswith("/api/"):
        return jsonify({"error": str(e.description)}), 404
    if request.path.startswith("/admin"):
        return jsonify({"error": "Page introuvable."}), 404
    return render_template("index.html"), 200


@app.errorhandler(500)
def server_error(e):
    return jsonify({"error": "Erreur interne du serveur."}), 500


@app.errorhandler(psycopg2.OperationalError)
def db_unavailable(e):
    # La base met parfois quelques secondes à répondre après une période
    # d'inactivité (plan gratuit Render + Supabase). On renvoie un 503 clair
    # au lieu d'un 500 générique, pour que le front puisse réessayer.
    app.logger.error("Connexion base de données indisponible : %s", e)
    return jsonify({"error": "Base de données temporairement indisponible, réessayez."}), 503


# --------------------------------------------------------------------------
# Administration — Page
# --------------------------------------------------------------------------

@app.route("/admin")
def admin_page():
    return render_template("admin.html")


# --------------------------------------------------------------------------
# Administration — API
# --------------------------------------------------------------------------

@app.route("/api/admin/stats")
def admin_stats():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT COUNT(*) AS c FROM products");        products = cur.fetchone()["c"]
        cur.execute("SELECT COUNT(*) AS c FROM orders");          orders   = cur.fetchone()["c"]
        cur.execute(
            "SELECT COALESCE(SUM(subtotal),0) AS s FROM orders WHERE status != 'cancelled'"
        );                                                         revenue  = cur.fetchone()["s"]
        cur.execute("SELECT COUNT(*) AS c FROM contact_messages"); messages = cur.fetchone()["c"]
    return jsonify({"products": products, "orders": orders,
                    "revenue": revenue,   "messages": messages})


# ----- Products (Admin CRUD) -----

@app.route("/api/admin/products", methods=["POST"])
def admin_create_product():
    data    = request.get_json(silent=True) or {}
    required = ["name", "category", "price", "description"]
    missing  = [f for f in required if not str(data.get(f, "")).strip()]
    if missing:
        return jsonify({"error": f"Champ(s) requis : {', '.join(missing)}"}), 400

    name = data["name"].strip()
    slug = f"{data['category']}-{name.lower().replace(' ', '-')}-{random.randint(1000,9999)}"
    now  = datetime.utcnow().isoformat()
    db   = get_db()
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO products
               (name, slug, category, price, compare_price, description, material, color,
                image_seed, stock, featured, is_new, rating, created_at)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               RETURNING id""",
            (
                name, slug, data["category"].strip(),
                int(data["price"]),
                int(data["compare_price"]) if data.get("compare_price") else None,
                data["description"].strip(),
                str(data.get("material", "")).strip(),
                str(data.get("color", "")).strip(),
                f"mariabag-admin-{random.randint(100,999)}",
                int(data.get("stock", 0)),
                int(data.get("featured", 0)),
                int(data.get("is_new", 0)),
                float(data.get("rating", 4.5)),
                now,
            ),
        )
        new_id = cur.fetchone()["id"]
    db.commit()
    return jsonify({"message": "Produit créé.", "id": new_id}), 201


@app.route("/api/admin/products")
def admin_list_products():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM products ORDER BY created_at DESC")
        rows = cur.fetchall()
    return jsonify([row_to_product(r) for r in rows])


@app.route("/api/admin/products/<int:product_id>", methods=["PUT"])
def admin_update_product(product_id):
    data = request.get_json(silent=True) or {}
    db   = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT id FROM products WHERE id = %s", (product_id,))
        if not cur.fetchone():
            return jsonify({"error": "Produit introuvable."}), 404

        updatable = {
            "name": str, "category": str, "description": str,
            "material": str, "color": str,
            "price": int,
            "compare_price": lambda v: int(v) if v else None,
            "stock": int, "featured": int, "is_new": int,
            "rating": float,
        }
        fields, params = [], []
        for key, cast in updatable.items():
            if key in data:
                fields.append(f"{key} = %s")
                params.append(cast(data[key]) if data[key] not in (None, "") else None)

        if not fields:
            return jsonify({"error": "Aucun champ à mettre à jour."}), 400

        params.append(product_id)
        cur.execute(f"UPDATE products SET {', '.join(fields)} WHERE id = %s", params)
    db.commit()
    return jsonify({"message": "Produit mis à jour."})


@app.route("/api/admin/products/<int:product_id>", methods=["DELETE"])
def admin_delete_product(product_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT id, images FROM products WHERE id = %s", (product_id,))
        row = cur.fetchone()
        if not row:
            return jsonify({"error": "Produit introuvable."}), 404
        cur.execute("DELETE FROM products WHERE id = %s", (product_id,))
    db.commit()

    try:
        images = json.loads(row["images"]) if row["images"] else []
    except (TypeError, ValueError):
        images = []
    for fname in images:
        fpath = os.path.join(UPLOAD_DIR, fname)
        if os.path.isfile(fpath):
            os.remove(fpath)

    return jsonify({"message": "Produit supprimé."})


# ----- Product images (Admin) -----

@app.route("/api/admin/products/<int:product_id>/images", methods=["POST"])
def admin_upload_product_images(product_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT images FROM products WHERE id = %s", (product_id,))
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Produit introuvable."}), 404

    files = request.files.getlist("images")
    files = [f for f in files if f and f.filename]
    if not files:
        return jsonify({"error": "Aucun fichier reçu."}), 400

    try:
        current = json.loads(row["images"] or "[]")
    except (TypeError, ValueError):
        current = []

    saved, rejected = [], []
    for f in files:
        original = secure_filename(f.filename)
        ext = original.rsplit(".", 1)[-1].lower() if "." in original else ""
        if ext not in ALLOWED_IMAGE_EXT:
            rejected.append(f.filename)
            continue
        fname = f"{product_id}-{uuid.uuid4().hex[:10]}.{ext}"
        mime = f"image/{ext if ext != 'jpg' else 'jpeg'}"
        file_bytes = f.read()
        # Upload vers Supabase Storage
        supabase.storage.from_(SUPABASE_BUCKET).upload(
            fname,
            file_bytes,
            {"content-type": mime, "upsert": "true"},
        )
        # Récupère l'URL publique permanente
        public_url = supabase.storage.from_(SUPABASE_BUCKET).get_public_url(fname)
        saved.append(public_url)
        current.append(public_url)

    if not saved:
        return jsonify({
            "error": "Format non pris en charge. Utilisez JPG, PNG, WEBP ou GIF."
        }), 400

    with db.cursor() as cur:
        cur.execute(
            "UPDATE products SET images = %s WHERE id = %s",
            (json.dumps(current), product_id),
        )
    db.commit()

    msg = f"{len(saved)} photo(s) ajoutée(s)."
    if rejected:
        msg += f" {len(rejected)} fichier(s) ignoré(s) (format non pris en charge)."
    return jsonify({"message": msg, "images": current}), 201


@app.route("/api/admin/products/<int:product_id>/images", methods=["DELETE"])
def admin_delete_product_image(product_id):
    data     = request.get_json(silent=True) or {}
    filename = str(data.get("filename", "")).strip()
    if not filename:
        return jsonify({"error": "Nom de fichier requis."}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            "SELECT images, color_images FROM products WHERE id = %s", (product_id,)
        )
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Produit introuvable."}), 404

    try:
        current = json.loads(row["images"] or "[]")
    except (TypeError, ValueError):
        current = []

    if filename not in current:
        return jsonify({"error": "Photo introuvable pour ce produit."}), 404

    current.remove(filename)

    # Nettoyage : si cette photo était associée à une ou plusieurs couleurs,
    # on retire ces associations pour ne pas laisser de référence orpheline.
    try:
        color_images = json.loads(row["color_images"] or "{}")
    except (TypeError, ValueError):
        color_images = {}
    color_images = {c: url for c, url in color_images.items() if url != filename}

    with db.cursor() as cur:
        cur.execute(
            "UPDATE products SET images = %s, color_images = %s WHERE id = %s",
            (json.dumps(current), json.dumps(color_images), product_id),
        )
    db.commit()

    # Supprime depuis Supabase Storage
    # filename peut être une URL publique complète — on extrait juste le nom du fichier
    storage_key = filename.split("/")[-1]
    try:
        supabase.storage.from_(SUPABASE_BUCKET).remove([storage_key])
    except Exception:
        pass  # Si déjà supprimé ou introuvable, on continue

    return jsonify({
        "message": "Photo supprimée.",
        "images": current,
        "color_images": color_images,
    })


# ----- Association couleur ↔ photo (Admin) -----
# Permet d'associer, pour un produit donné, une couleur précise (ex: "Noir")
# à l'une de ses photos déjà uploadées. Stocké en base dans la colonne
# `color_images` sous la forme d'un objet JSON { "Noir": "<url photo>" }.

@app.route("/api/admin/products/<int:product_id>/color-images", methods=["PUT"])
def admin_set_color_image(product_id):
    data  = request.get_json(silent=True) or {}
    color = str(data.get("color", "")).strip()
    image = str(data.get("image", "")).strip()
    if not color or not image:
        return jsonify({"error": "Couleur et photo requises."}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            "SELECT images, color_images FROM products WHERE id = %s", (product_id,)
        )
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Produit introuvable."}), 404

    try:
        images = json.loads(row["images"] or "[]")
    except (TypeError, ValueError):
        images = []
    if image not in images:
        return jsonify({
            "error": "Cette photo ne fait pas partie des photos déjà uploadées pour ce produit."
        }), 400

    try:
        color_images = json.loads(row["color_images"] or "{}")
    except (TypeError, ValueError):
        color_images = {}
    color_images[color] = image

    with db.cursor() as cur:
        cur.execute(
            "UPDATE products SET color_images = %s WHERE id = %s",
            (json.dumps(color_images), product_id),
        )
    db.commit()
    return jsonify({"message": "Photo associée à la couleur.", "color_images": color_images})


@app.route("/api/admin/products/<int:product_id>/color-images", methods=["DELETE"])
def admin_unset_color_image(product_id):
    data  = request.get_json(silent=True) or {}
    color = str(data.get("color", "")).strip()
    if not color:
        return jsonify({"error": "Couleur requise."}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT color_images FROM products WHERE id = %s", (product_id,))
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Produit introuvable."}), 404

    try:
        color_images = json.loads(row["color_images"] or "{}")
    except (TypeError, ValueError):
        color_images = {}
    color_images.pop(color, None)

    with db.cursor() as cur:
        cur.execute(
            "UPDATE products SET color_images = %s WHERE id = %s",
            (json.dumps(color_images), product_id),
        )
    db.commit()
    return jsonify({"message": "Association retirée.", "color_images": color_images})


# ----- Orders (Admin) -----

@app.route("/api/admin/orders")
def admin_list_orders():
    db     = get_db()
    status = request.args.get("status", "").strip()
    limit  = request.args.get("limit", type=int)
    query  = "SELECT * FROM orders"
    params = []
    if status:
        query += " WHERE status = %s"
        params.append(status)
    query += " ORDER BY created_at DESC"
    if limit:
        query += f" LIMIT {limit}"
    with db.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    orders = []
    for r in rows:
        o = dict(r)
        o["items"] = json.loads(o.pop("items_json"))
        orders.append(o)
    return jsonify(orders)


@app.route("/api/admin/orders/<int:order_id>")
def admin_get_order(order_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM orders WHERE id = %s", (order_id,))
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Commande introuvable."}), 404
    o = dict(row)
    o["items"] = json.loads(o.pop("items_json"))
    return jsonify(o)


@app.route("/api/admin/orders/<int:order_id>/status", methods=["PUT"])
def admin_update_order_status(order_id):
    data   = request.get_json(silent=True) or {}
    status = str(data.get("status", "")).strip()
    valid  = {"pending", "confirmed", "shipped", "delivered", "cancelled"}
    if status not in valid:
        return jsonify({"error": "Statut invalide."}), 400
    db = get_db()
    with db.cursor() as cur:
        cur.execute("UPDATE orders SET status = %s WHERE id = %s", (status, order_id))
    db.commit()
    return jsonify({"message": "Statut mis à jour."})


# ----- Custom Orders (Admin) -----

@app.route("/api/admin/custom-orders")
def admin_list_custom_orders():
    db     = get_db()
    status = request.args.get("status", "").strip()
    limit  = request.args.get("limit", type=int)
    query  = "SELECT * FROM custom_orders"
    params = []
    if status:
        query += " WHERE status = %s"
        params.append(status)
    query += " ORDER BY created_at DESC"
    if limit:
        query += f" LIMIT {limit}"
    with db.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/admin/custom-orders/<int:order_id>")
def admin_get_custom_order(order_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM custom_orders WHERE id = %s", (order_id,))
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Demande introuvable."}), 404
    return jsonify(dict(row))


@app.route("/api/admin/custom-orders/<int:order_id>/status", methods=["PUT"])
def admin_update_custom_status(order_id):
    data   = request.get_json(silent=True) or {}
    status = str(data.get("status", "")).strip()
    valid  = {"new", "processing", "done", "cancelled"}
    if status not in valid:
        return jsonify({"error": "Statut invalide."}), 400
    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            "UPDATE custom_orders SET status = %s WHERE id = %s", (status, order_id)
        )
    db.commit()
    return jsonify({"message": "Statut mis à jour."})


# ----- Messages (Admin) -----

@app.route("/api/admin/messages")
def admin_list_messages():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM contact_messages ORDER BY created_at DESC")
        rows = cur.fetchall()
    return jsonify([dict(r) for r in rows])


# ----- Newsletter (Admin) -----

@app.route("/api/admin/newsletter")
def admin_list_newsletter():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM newsletter ORDER BY created_at DESC")
        rows = cur.fetchall()
    return jsonify([dict(r) for r in rows])


# --------------------------------------------------------------------------

if __name__ == "__main__":
    init_db()
    app.run(debug=True, host="0.0.0.0", port=5000)
else:
    init_db()