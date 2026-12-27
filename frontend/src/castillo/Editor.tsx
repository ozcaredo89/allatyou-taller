import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import api from "../services/api";
import { article, apiUrl, shop as s, type Post, type GalleryPhoto } from "./cliente";
import es from "../locales/es/castillo.json";
import en from "../locales/en/castillo.json";

const blank: Post = { slug: "", title: "", body: "", category: 0, photos: [] };
const drafts = [
  [
    "revision-de-frenos",
    "5 señales de que a su carro le toca revisión de frenos",
    "Un ruido nuevo, vibración al frenar, un pedal distinto al habitual, una luz de advertencia o una distancia de frenado mayor son motivos para consultar. Cuéntenos cuándo empezó y qué siente al frenar. Si el carro no responde bien, evite conducirlo y solicite asistencia.",
  ],
  [
    "bomba-de-agua",
    "Por qué no hay que esperar a que el carro se recaliente: la bomba de agua",
    "La bomba hace circular el refrigerante. Si nota manchas debajo del carro o cambios en el indicador de temperatura, vale la pena revisar el sistema completo. Una fuga puede tener varios orígenes. Revisamos primero para explicarle cuál es el problema antes de cambiar piezas.",
  ],
  [
    "cambio-de-aceite",
    "Cada cuánto cambiar el aceite si usted maneja en Jamundí y Cali",
    "En el recorrido a Cali, dos carros pueden hacer los mismos kilómetros y pasar tiempos muy distintos en el trancón. Revise los intervalos por tiempo y kilometraje del manual de su carro. Anote la fecha y el kilometraje del último cambio y tráiganos esos datos para planear el próximo.",
  ],
].map(([slug, title, body]) => ({ ...blank, slug, title, body }));
async function compress(file: File) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  canvas.width = bitmap.width * scale;
  canvas.height = bitmap.height * scale;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.76);
}
export default function Editor() {
  const { i18n } = useTranslation();
  const t = i18n.language.startsWith("en") ? en : es;
  const [deleting, remove] = useState("");
  const [items, list] = useState<Post[]>();
  const [post, edit] = useState<Post>();
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  const [gallery, setGallery] = useState<GalleryPhoto[]>([]);
  const [galleryError, failGallery] = useState(false);
  const [pending, stage] = useState<{ photo: string; title: string }[]>([]);
  const [deletingPhoto, setDeletingPhoto] = useState("");
  async function run(task: () => Promise<void>) {
    lock(true);
    fail(false);
    try {
      await task();
    } catch {
      fail(true);
    } finally {
      lock(false);
    }
  }
  async function refresh() {
    // La galería carga aparte: si falla, el blog sigue disponible.
    const [{ data }] = await Promise.all([api.get<Post[]>("/blog"), refreshGallery()]);
    list([
      ...data.filter((p) => !p.deleted),
      ...drafts.filter((d) => !data.some((p) => p.slug === d.slug)),
    ]);
  }
  async function refreshGallery() {
    try {
      setGallery((await api.get<GalleryPhoto[]>("/blog/gallery")).data);
      failGallery(false);
    } catch {
      failGallery(true);
    }
  }
  useEffect(() => {
    void run(refresh);
  }, []);
  function save(p: Post, publish: boolean, deleted = false) {
    void run(async () => {
      const slug =
        p.slug ||
        p.title
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 70) +
          "-" +
          crypto.randomUUID().slice(0, 8);
      await api.put("/blog/" + slug, { ...p, publish, deleted });
      edit(undefined);
      list(undefined);
      await refresh();
    });
  }
  const style =
    "block p-3 rounded-lg border border-slate-500 w-full my-3 bg-white text-slate-900";
  const btn = "rounded-lg bg-indigo-700 text-white p-3 cursor-pointer";
  return (
    <fieldset
      disabled={busy}
      className="max-w-2xl mx-auto p-5 space-y-4 bg-white text-slate-900 rounded-xl"
    >
      <h1 className="text-2xl font-bold">{t.blog}</h1>
      {busy && <p>{items ? t.busy : t.loading}</p>}
      {error && (
        <p role="alert">
          {items ? t.fail : t.error}{" "}
          {!items && <button onClick={() => run(refresh)}>{t.retry}</button>}
        </p>
      )}
      {post ? (
        <>
          <label>
            {t.titleField}
            <input
              className={style}
              maxLength={140}
              value={post.title}
              onChange={(e) => edit({ ...post, title: e.target.value })}
            />
          </label>
          <label>
            {t.category}
            <select
              className={style}
              value={post.category}
              onChange={(e) => edit({ ...post, category: +e.target.value })}
            >
              {t.categories.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.body}
            <textarea
              className={style}
              rows={10}
              maxLength={15000}
              value={post.body}
              onChange={(e) => edit({ ...post, body: e.target.value })}
            />
          </label>
          {post.photos.map((photo, i) => (
            <button
              key={i}
              aria-label={t.remove}
              onClick={() =>
                edit({ ...post, photos: post.photos.filter((_, j) => i !== j) })
              }
            >
              <img width={110} src={photo} alt="" />×
            </button>
          ))}
          <label>
            {t.photos}
            <input
              className={style}
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = "";
                void run(async () => {
                  if (files.length + post.photos.length > 3) throw Error();
                  edit({
                    ...post,
                    photos: [
                      ...post.photos,
                      ...(await Promise.all(files.map(compress))),
                    ],
                  });
                });
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <button className={btn} onClick={() => save(post, true)}>
              {t.publish}
            </button>
            <button onClick={() => save(post, false)}>{t.save}</button>
            <button
              onClick={() => {
                edit(undefined);
                fail(false);
              }}
            >
              {t.cancel}
            </button>
            {post.slug && (
              <button
                onClick={() => {
                  if (deleting !== post.slug) {
                    remove(post.slug);
                    return;
                  }
                  remove("");
                  save({ ...post, title: "-", body: "-" }, false, true);
                }}
              >
                {deleting === post.slug ? t.confirm : t.remove}
              </button>
            )}
          </div>
        </>
      ) : (
        items && (
          <>
            <button className={btn} onClick={() => edit(blank)}>
              {t.new}
            </button>
            {items.map((p) => (
              <div key={p.slug} className={style}>
                <button
                  className="text-left cursor-pointer"
                  onClick={() =>
                    p.body
                      ? edit(p)
                      : run(async () =>
                          edit((await api.get("/blog/" + p.slug)).data),
                        )
                  }
                >
                  {p.published_at ? t.live : t.draft} · {p.title}
                </button>
                {p.published_at && (
                  <a className="block underline" href={article(p.slug)}>
                    {t.view}
                  </a>
                )}
              </div>
            ))}
            <hr className="my-6 border-slate-200" />
            <h2 className="text-xl font-bold">{t.gallery}</h2>
            <p className="text-sm text-slate-600">{t.galleryHint}</p>
            {galleryError && (
              <p role="alert">
                {t.galleryError}{" "}
                <button onClick={() => run(refreshGallery)}>{t.retry}</button>
              </p>
            )}
            <label className="block">
              {t.galleryAdd}
              <input
                className={style}
                type="file"
                multiple
                accept="image/*"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = "";
                  if (!files.length) return;
                  void run(async () => {
                    const encoded = await Promise.all(files.map(compress));
                    stage((prev) => [...prev, ...encoded.map((photo) => ({ photo, title: "" }))]);
                  });
                }}
              />
            </label>
            {/* Cada foto lleva su propia descripción antes de subirla. */}
            {pending.length > 0 && (
              <div className="space-y-3">
                {pending.map((p, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <img src={p.photo} alt="" className="w-20 h-20 object-cover rounded" />
                    <input
                      className={style}
                      maxLength={140}
                      placeholder={t.galleryCaption}
                      aria-label={t.galleryCaption}
                      value={p.title}
                      onChange={(e) => stage(pending.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                    />
                    <button
                      type="button"
                      aria-label={t.remove}
                      onClick={() => stage(pending.filter((_, j) => j !== i))}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    className={btn}
                    onClick={() =>
                      run(async () => {
                        // Una por una: si una falla, las ya subidas no se repiten al reintentar.
                        for (const p of pending) {
                          await api.post("/blog/gallery", { title: p.title.trim(), photo: p.photo });
                          stage((prev) => prev.filter((x) => x !== p));
                        }
                        await refreshGallery();
                      })
                    }
                  >
                    {t.galleryUpload}
                  </button>
                  <button onClick={() => stage([])}>{t.cancel}</button>
                </div>
              </div>
            )}
            {gallery.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                {gallery.map((g) => (
                  <div
                    key={g.id}
                    className="border border-slate-200 rounded-lg p-2 space-y-2"
                  >
                    <img
                      src={`${apiUrl}/blog/gallery-photo/${s.slug}/${g.id}`}
                      alt={g.title || t.gallery}
                      className="w-full h-32 object-cover rounded"
                    />
                    {g.title && (
                      <p className="text-xs text-slate-700 truncate">
                        {g.title}
                      </p>
                    )}
                    <button
                      type="button"
                      className="text-xs text-red-700 underline cursor-pointer"
                      onClick={() => {
                        if (deletingPhoto !== g.id) {
                          setDeletingPhoto(g.id);
                          return;
                        }
                        setDeletingPhoto("");
                        void run(async () => {
                          await api.delete("/blog/gallery/" + g.id);
                          await refreshGallery();
                        });
                      }}
                    >
                      {deletingPhoto === g.id ? t.galleryConfirm : t.remove}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )
      )}
    </fieldset>
  );
}
