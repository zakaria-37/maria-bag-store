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
        db = g._database = psycopg2.connect(
            DATABASE_URL,
            cursor_factory=psycopg2.extras.RealDictCursor,
        )
        db.autocommit = False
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
                    WHERE table_name = 'products' AND column_name = 'images'
                """)
                if not cur.fetchone():
                    cur.execute("ALTER TABLE products ADD COLUMN images TEXT DEFAULT '[]'")
                seed_if_empty(cur)
            conn.commit()
    finally:
        conn.close()


# --------------------------------------------------------------------------
# Routes publiques
# --------------------------------------------------------------------------

# ----- Vue publique -----

@app.route("/")
def index():
    return render_template("index.html")


# ----- Produits (publics) -----

@app.route("/api/categories")
def list_categories():
    return jsonify(CATEGORIES)


@app.route("/api/products")
def list_products():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("""
            SELECT * FROM products
            ORDER BY featured DESC, created_at DESC
        """)
        rows = cur.fetchall()
    products = []
    for row in rows:
        p = dict(row)
        try:
            p["images"] = json.loads(p.get("images") or "[]")
        except (TypeError, ValueError):
            p["images"] = []
        products.append(p)
    return jsonify(products)


@app.route("/api/products/<int:product_id>")
def get_product(product_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM products WHERE id = %s", (product_id,))
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Produit introuvable."}), 404

    p = dict(row)
    try:
        p["images"] = json.loads(p.get("images") or "[]")
    except (TypeError, ValueError):
        p["images"] = []

    # Récupère produits similaires
    with db.cursor() as cur:
        cur.execute("""
            SELECT * FROM products
            WHERE category = %s AND id != %s
            ORDER BY RANDOM()
            LIMIT 6
        """, (p["category"], product_id))
        related = cur.fetchall()

    p["related"] = []
    for r in related:
        r_dict = dict(r)
        try:
            r_dict["images"] = json.loads(r_dict.get("images") or "[]")
        except (TypeError, ValueError):
            r_dict["images"] = []
        p["related"].append(r_dict)

    return jsonify(p)


# ----- Commandes (publiques) -----

@app.route("/api/orders", methods=["POST"])
def create_order():
    data = request.get_json(silent=True) or {}
    required = ["full_name", "email", "phone", "address", "city", "items"]
    missing  = [f for f in required if not data.get(f)]
    if missing:
        return jsonify({"error": f"Champ(s) requis manquant(s) : {', '.join(missing)}"}), 400

    items = data.get("items") or []
    if not isinstance(items, list) or len(items) == 0:
        return jsonify({"error": "Votre panier est vide."}), 400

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
            # CORRECTION: Ajouter la couleur à l'article sauvegardé
            verified_items.append({
                "id": row["id"], "name": row["name"], "price": row["price"],
                "qty": qty, "color": item.get("color", ""), "line_total": line_total,
            })

        if not verified_items:
            return jsonify({"error": "Aucun article valide trouvé dans le panier."}), 400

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


# ----- Commandes sur-mesure (publiques) -----

@app.route("/api/custom-order", methods=["POST"])
def create_custom_order():
    data = request.get_json(silent=True) or {}
    required = ["full_name", "email", "category", "description"]
    missing  = [f for f in required if not data.get(f)]
    if missing:
        return jsonify({"error": f"Champ(s) requis manquant(s) : {', '.join(missing)}"}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO custom_orders
               (full_name, email, phone, category, quantity, budget, description, created_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
            (
                data["full_name"].strip(),
                data["email"].strip(),
                str(data.get("phone", "")).strip(),
                data["category"].strip(),
                int(data.get("quantity", 1)),
                str(data.get("budget", "")).strip(),
                data["description"].strip(),
                datetime.utcnow().isoformat(),
            ),
        )
    db.commit()

    return jsonify({
        "message": "Merci pour votre demande sur-mesure. Nous vous recontacterons sous peu."
    }), 201


# ----- Contact (publique) -----

@app.route("/api/contact", methods=["POST"])
def create_contact():
    data = request.get_json(silent=True) or {}
    required = ["full_name", "email", "message"]
    missing  = [f for f in required if not data.get(f)]
    if missing:
        return jsonify({"error": f"Champ(s) requis manquant(s) : {', '.join(missing)}"}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO contact_messages
               (full_name, email, subject, message, created_at)
               VALUES (%s, %s, %s, %s, %s)""",
            (
                data["full_name"].strip(),
                data["email"].strip(),
                str(data.get("subject", "")).strip(),
                data["message"].strip(),
                datetime.utcnow().isoformat(),
            ),
        )
    db.commit()

    return jsonify({
        "message": "Merci pour votre message. Nous vous répondrons très bientôt."
    }), 201


# ----- Newsletter (publique) -----

@app.route("/api/newsletter", methods=["POST"])
def subscribe_newsletter():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    if not email or "@" not in email:
        return jsonify({"error": "Adresse email valide requise."}), 400

    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT 1 FROM newsletter WHERE email = %s", (email,))
        if cur.fetchone():
            return jsonify({"message": "Vous êtes déjà inscrit(e)."}), 200

        cur.execute(
            "INSERT INTO newsletter (email, created_at) VALUES (%s, %s)",
            (email, datetime.utcnow().isoformat()),
        )
    db.commit()

    return jsonify({
        "message": "Inscription à la newsletter réussie !"
    }), 201


# --------------------------------------------------------------------------
# Routes Admin
# --------------------------------------------------------------------------

UPLOAD_DIR = os.path.join(BASE_DIR, "static", "uploads", "products")
os.makedirs(UPLOAD_DIR, exist_ok=True)

def api(path, method="GET", data=None):
    """Internal API helper for admin operations."""
    pass

# ----- Admin (authentification simple) -----

@app.route("/admin")
def admin_panel():
    return render_template("admin.html")


# ----- Produits (Admin) -----

@app.route("/api/admin/products", methods=["GET"])
def admin_list_products():
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM products ORDER BY created_at DESC")
        rows = cur.fetchall()
    products = []
    for row in rows:
        p = dict(row)
        try:
            p["images"] = json.loads(p.get("images") or "[]")
        except (TypeError, ValueError):
            p["images"] = []
        products.append(p)
    return jsonify(products)


@app.route("/api/admin/products", methods=["POST"])
def admin_create_product():
    data = request.get_json(silent=True) or {}
    required = ["name", "category", "price", "stock", "description"]
    if not all(data.get(f) for f in required if f not in ["compare_price"]):
        return jsonify({"error": "Champs requis manquants."}), 400

    slug = f"{data['category']}-{data['name'].lower().replace(' ', '-')}"
    db = get_db()
    with db.cursor() as cur:
        cur.execute(
            """INSERT INTO products
               (name, slug, category, price, compare_price, description, material, color,
                image_seed, stock, featured, is_new, rating, created_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (
                str(data.get("name", "")).strip(),
                slug,
                str(data.get("category", "")).strip(),
                int(data.get("price", 0)),
                data.get("compare_price") or None,
                str(data.get("description", "")).strip(),
                str(data.get("material", "")).strip(),
                str(data.get("color", "")).strip(),
                f"mariabag-{slug}",
                int(data.get("stock", 0)),
                1 if data.get("featured") else 0,
                1 if data.get("is_new") else 0,
                float(data.get("rating", 4.5)),
                datetime.utcnow().isoformat(),
            ),
        )
    db.commit()

    with db.cursor() as cur:
        cur.execute("SELECT id FROM products WHERE slug = %s", (slug,))
        row = cur.fetchone()
        product_id = row["id"]

    return jsonify({"id": product_id, "message": "Produit créé."}), 201


@app.route("/api/admin/products/<int:product_id>", methods=["GET"])
def admin_get_product(product_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT * FROM products WHERE id = %s", (product_id,))
        row = cur.fetchone()
    if not row:
        return jsonify({"error": "Produit introuvable."}), 404

    p = dict(row)
    try:
        p["images"] = json.loads(p.get("images") or "[]")
    except (TypeError, ValueError):
        p["images"] = []
    return jsonify(p)


@app.route("/api/admin/products/<int:product_id>", methods=["PUT"])
def admin_update_product(product_id):
    data = request.get_json(silent=True) or {}
    db = get_db()

    updatable = {
        "name": str, "category": str, "price": int, "compare_price": int,
        "description": str, "stock": int, "featured": int, "is_new": int,
        "material": str, "color": str,
    }

    updates = []
    values  = []
    for key, cast in updatable.items():
        if key in data:
            v = data[key]
            if v is not None:
                v = cast(v) if v != "" else None
            updates.append(f"{key} = %s")
            values.append(v)

    if not updates:
        return jsonify({"error": "Aucune donnée à mettre à jour."}), 400

    values.append(product_id)
    query = f"UPDATE products SET {', '.join(updates)} WHERE id = %s"

    with db.cursor() as cur:
        cur.execute(query, values)
    db.commit()

    return jsonify({"message": "Produit mis à jour."})


@app.route("/api/admin/products/<int:product_id>", methods=["DELETE"])
def admin_delete_product(product_id):
    db = get_db()
    with db.cursor() as cur:
        cur.execute("SELECT images FROM products WHERE id = %s", (product_id,))
        row = cur.fetchone()

    if not row:
        return jsonify({"error": "Produit introuvable."}), 404

    try:
        images = json.loads(row["images"] or "[]")
    except (TypeError, ValueError):
        images = []

    with db.cursor() as cur:
        cur.execute("DELETE FROM products WHERE id = %s", (product_id,))
    db.commit()

    # Supprime depuis Supabase Storage
    for fname in images:
        storage_key = fname.split("/")[-1] if fname.startswith("http") else fname
        try:
            supabase.storage.from_(SUPABASE_BUCKET).remove([storage_key])
        except Exception:
            pass

    # Supprime aussi les fichiers locaux si présents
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
        cur.execute("SELECT images FROM products WHERE id = %s", (product_id,))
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
    with db.cursor() as cur:
        cur.execute(
            "UPDATE products SET images = %s WHERE id = %s",
            (json.dumps(current), product_id),
        )
    db.commit()

    # Supprime depuis Supabase Storage
    # filename peut être une URL publique complète — on extrait juste le nom du fichier
    storage_key = filename.split("/")[-1]
    try:
        supabase.storage.from_(SUPABASE_BUCKET).remove([storage_key])
    except Exception:
        pass  # Si déjà supprimé ou introuvable, on continue

    return jsonify({"message": "Photo supprimée.", "images": current})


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