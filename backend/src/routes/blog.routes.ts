import { Router, json } from "express";
import { seguimientoDb as database } from "../config/seguimientoDb";
import { requireAuth, requireRole } from "../middlewares/auth.middleware";

const router = Router();
const valid = /^[a-z0-9-]{1,100}$/;
const uuidRegex = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const jpegRegex = /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/;

router.get("/public-gallery/:tenant", async (req, res) => {
  const { tenant } = req.params;
  if (!valid.test(tenant)) {
    res.sendStatus(400);
    return;
  }
  const { rows } = await database().query(
    `SELECT g.id, g.title, g.created_at
     FROM taller_galeria g JOIN taller_empresas e ON e.id = g.empresa_id
     WHERE e.slug = $1
     ORDER BY g.created_at DESC LIMIT 60`,
    [tenant],
  );
  res.json(rows);
});

router.get("/gallery-photo/:tenant/:id", async (req, res) => {
  const { tenant, id } = req.params;
  if (!valid.test(tenant) || !uuidRegex.test(id)) {
    res.sendStatus(404);
    return;
  }
  const { rows } = await database().query(
    `SELECT g.photo FROM taller_galeria g JOIN taller_empresas e ON e.id = g.empresa_id
     WHERE e.slug = $1 AND g.id = $2`,
    [tenant, id],
  );
  if (!rows[0]?.photo) {
    res.sendStatus(404);
    return;
  }
  res
    .set("X-Content-Type-Options", "nosniff")
    // Corto: una foto borrada no debe seguir viéndose por horas.
    .set("Cache-Control", "public, max-age=300")
    .type("jpeg")
    .send(Buffer.from(rows[0].photo.split(",")[1], "base64"));
});
router.get("/public/:tenant{/:post}", async (req, res) => {
  const { tenant, post } = req.params;
  if (!valid.test(tenant) || (post && !valid.test(post))) {
    res.sendStatus(400);
    return;
  }
  const { rows } = await database().query(
    `SELECT b.slug,title,body,category,published_at,cardinality(photos) AS count
     FROM taller_blog b JOIN taller_empresas e ON e.id=b.empresa_id
     WHERE e.slug=$1 AND published_at IS NOT NULL AND NOT deleted AND ($2::text IS NULL OR b.slug=$2)
     ORDER BY published_at DESC LIMIT 100`,
    [tenant, post || null],
  );
  res.json(rows);
});

router.get("/photo/:tenant/:post/:n", async (req, res) => {
  const { tenant, post, n } = req.params;
  if (!/^[123]$/.test(n)) {
    res.sendStatus(404);
    return;
  }
  const { rows } = await database().query(
    `SELECT photos[$3] AS photo FROM taller_blog b JOIN taller_empresas e ON e.id=b.empresa_id
     WHERE e.slug=$1 AND b.slug=$2 AND published_at IS NOT NULL AND NOT deleted`,
    [tenant, post, n],
  );
  if (!rows[0]?.photo) {
    res.sendStatus(404);
    return;
  }
  res
    .set("X-Content-Type-Options", "nosniff")
    .type("jpeg")
    .send(Buffer.from(rows[0].photo.split(",")[1], "base64"));
});

router.use(requireAuth, requireRole("admin"));
router.get("/gallery", async (req, res) => {
  const { rows } = await database().query(
    "SELECT id, title, created_at FROM taller_galeria WHERE empresa_id = $1 ORDER BY created_at DESC LIMIT 60",
    [req.empresa_id],
  );
  res.json(rows);
});
router.post("/gallery", json({ limit: "4mb" }), async (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const photo = req.body?.photo;
  if (title.length > 140 || typeof photo !== "string" || !jpegRegex.test(photo)) {
    res.sendStatus(400);
    return;
  }
  const { rows } = await database().query(
    "INSERT INTO taller_galeria (empresa_id, title, photo) VALUES ($1, $2, $3) RETURNING id, title, created_at",
    [req.empresa_id, title, photo],
  );
  res.status(201).json(rows[0]);
});
router.delete("/gallery/:id", async (req, res) => {
  if (!uuidRegex.test(req.params.id)) {
    res.sendStatus(400);
    return;
  }
  const { rowCount } = await database().query(
    "DELETE FROM taller_galeria WHERE empresa_id = $1 AND id = $2",
    [req.empresa_id, req.params.id],
  );
  if (!rowCount) {
    res.sendStatus(404);
    return;
  }
  res.sendStatus(204);
});
router.get("/", async (req, res) => {
  const { rows } = await database().query(
    "SELECT slug,title,category,published_at,deleted FROM taller_blog WHERE empresa_id=$1 ORDER BY published_at DESC",
    [req.empresa_id],
  );
  res.json(rows);
});
router.get("/:slug", async (req, res) => {
  const { rows } = await database().query(
    "SELECT slug,title,body,category,photos,published_at FROM taller_blog WHERE empresa_id=$1 AND slug=$2 AND NOT deleted",
    [req.empresa_id, req.params.slug],
  );
  if (!rows.length) {
    res.sendStatus(404);
    return;
  }
  res.json(rows[0]);
});
router.put("/:slug", json({ limit: "4mb" }), async (req, res) => {
  const { title, body, category, photos, publish, deleted } = req.body || {};
  if (
    !valid.test(req.params.slug) ||
    typeof title !== "string" ||
    !title.trim() ||
    title.length > 140 ||
    typeof body !== "string" ||
    !body.trim() ||
    body.length > 15000 ||
    ![0, 1, 2].includes(category) ||
    !Array.isArray(photos) ||
    photos.length > 3 ||
    photos.some((p) => typeof p !== "string" || !jpegRegex.test(p))
  ) {
    res.sendStatus(400);
    return;
  }
  await database().query(
    `INSERT INTO taller_blog AS b (empresa_id,slug,title,body,category,photos,published_at,deleted)
     VALUES ($1,$2,$3,$4,$5,$6,CASE WHEN $7 THEN now() END,$8)
     ON CONFLICT (empresa_id,slug) DO UPDATE SET title=excluded.title, body=excluded.body,
     category=excluded.category,photos=excluded.photos,deleted=excluded.deleted,
     published_at=CASE WHEN $7 THEN coalesce(b.published_at,now()) END`,
    [
      req.empresa_id,
      req.params.slug,
      title,
      deleted ? "" : body,
      category,
      deleted ? [] : photos,
      publish === true && !deleted,
      deleted === true,
    ],
  );
  res.sendStatus(204);
});
export default router;
