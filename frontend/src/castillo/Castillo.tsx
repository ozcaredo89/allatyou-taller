import { useState, useEffect, useRef } from "react";
import {
  Phone,
  MapPin,
  MessageCircle,
  MessagesSquare,
  Disc3,
  Droplets,
  Activity,
  ScanLine,
  Settings,
  Wind,
  Check,
  Menu,
  ArrowUpRight,
  Copy,
  Navigation,
} from "lucide-react";
import PublicAIChatbot from "../components/PublicAIChatbot";
import es from "../locales/es/castillo.json";
import en from "../locales/en/castillo.json";
import {
  shop as s,
  customHost,
  path,
  article,
  apiUrl,
  type Post,
  type GalleryPhoto,
} from "./cliente";
import Navidad from "./Navidad";
import "./castillo.css";

const map = "https://www.google.com/maps/place/?q=place_id:" + s.place;
const wa = "https://wa.me/" + s.phone;
const icons = [Droplets, Disc3, Activity, Wind, ScanLine, Settings];
const ids = ["inicio", "servicios", "taller", "galeria", "blog", "ubicacion"];
const slug = location.pathname.split("/blog/")[1];
const root = customHost ? "/" : path;
const endpoint =
  apiUrl +
  "/blog/public/" +
  s.slug +
  (slug ? "/" + encodeURIComponent(slug) : "");
function ask() {
  if (!document.querySelector(".ai-chatbot-window:not(.ai-cerrado)"))
    document.querySelector<HTMLButtonElement>(".ai-chatbot-fab")?.click();
}

export default function Castillo() {
  const [english, lang] = useState(false);
  const t = english ? en : es;
  const [open, menu] = useState(false);
  const [posts, set] = useState<Post[]>();
  const [error, fail] = useState(false);
  const [copied, copy] = useState("");
  const [attempt, retry] = useState(0);
  const [gallery, setGallery] = useState<GalleryPhoto[]>();
  const [galleryError, setGalleryError] = useState(false);
  const [lightbox, setLightbox] = useState<GalleryPhoto | null>(null);
  const visor = useRef<HTMLDialogElement>(null);
  // Se abre en el mismo clic: así reabrir la misma foto también funciona.
  const ampliar = (item: GalleryPhoto) => {
    setLightbox(item);
    if (!visor.current?.open) visor.current?.showModal();
  };
  useEffect(() => {
    const c = new AbortController();
    fetch(endpoint, { signal: c.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!Array.isArray(data)) throw Error();
        set(data);
      })
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      });
    if (!slug) {
      fetch(apiUrl + "/blog/public-gallery/" + s.slug, { signal: c.signal })
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((data) => {
          if (!Array.isArray(data)) throw Error();
          setGallery(data);
        })
        .catch(() => {
          if (!c.signal.aborted) setGalleryError(true);
        });
    }
    return () => c.abort();
  }, [attempt]);
  useEffect(() => {
    document.documentElement.lang = english ? "en" : "es";
    document.title =
      ((slug && posts?.[0]?.title) || s.name) +
      " | " +
      (english ? "Auto repair in Jamundí" : "Taller mecánico en Jamundí");
  }, [english, posts]);
  const rating = (
    <a className="rating" href={map}>
      <b>5,0</b> <span>★★★★★</span> {s.reviews} {t.rating}
      <ArrowUpRight size={16} />
    </a>
  );
  const contact = (
    <section id="ubicacion" className="pair wrap">
      <div>
        <small>{t.nav[5]}</small>
        <h2>{t.visit}</h2>
        <strong>
          {s.address}, {s.district}, {s.city}
        </strong>
        {t.days.map((day, i) => (
          <p key={day} className="hours">
            {day}
            <span>{s.hours[i] || t.closed}</span>
          </p>
        ))}
        <a href={map} className="btn">
          <Navigation />
          {t.directions}
        </a>
      </div>
      <iframe
        loading="lazy"
        title={t.nav[5]}
        src={
          "https://maps.google.com/maps?q=" +
          s.lat +
          "," +
          s.lng +
          "&z=17&output=embed"
        }
      />
    </section>
  );
  const blog = (
    <section id="blog" className="wrap">
      <small>
        <a href={root + "#blog"}>{slug ? "← " + t.blog : t.nav[4]}</a>
      </small>
      {!slug && <h2>{t.blog}</h2>}
      {error ? (
        <p>
          {t.error}{" "}
          <button
            onClick={() => {
              fail(false);
              retry(attempt + 1);
            }}
          >
            {t.retry}
          </button>
        </p>
      ) : !posts ? (
        <p>{t.loading}</p>
      ) : !posts.length ? (
        <p>{slug ? t.missing : t.empty}</p>
      ) : (
        posts.map((p) => {
          const link = article(p.slug),
            photo = (n: number) =>
              apiUrl + "/blog/photo/" + s.slug + "/" + p.slug + "/" + n;
          return (
            <article key={p.slug}>
              <small>{t.categories[p.category]}</small>
              <h2>
                <a href={link}>{p.title}</a>
              </h2>
              {Array.from(
                { length: slug ? p.count || 0 : p.count ? 1 : 0 },
                (_, i) => (
                  <img
                    key={i}
                    src={photo(i + 1)}
                    alt={p.title}
                    loading="lazy"
                  />
                ),
              )}
              <p style={{ whiteSpace: "pre-wrap" }}>
                {slug ? p.body : p.body.slice(0, 160)}
              </p>
              <div className="actions">
                {!slug && <a href={link}>{t.view} →</a>}
                <a
                  href={
                    "https://wa.me/?text=" +
                    encodeURIComponent(p.title + " " + link)
                  }
                >
                  {t.share}
                </a>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      copy(p.slug);
                    } catch {
                      copy(link);
                    }
                  }}
                >
                  <Copy size={16} />
                  {copied === p.slug ? t.copied : t.copy}
                </button>
                {copied === link && (
                  <input
                    readOnly
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                )}
              </div>
              {slug && (
                <>
                  <h3>{t.issue}</h3>
                  <div className="actions">
                    <a className="btn" href={wa}>
                      {t.write}
                    </a>
                    <button onClick={ask}>{t.ask}</button>
                  </div>
                </>
              )}
            </article>
          );
        })
      )}
    </section>
  );
  return (
    <div className="ec" id="inicio">
      {!slug && <Navidad alt={t.christmas} close={t.close} />}
      <header>
        <div className="wrap bar">
          <a className="brand" href={root} aria-label={s.name}>
            <img src={s.logo} alt="" />
            <div>
              <em>{t.tag}</em>
              {t.brand}
            </div>
          </a>
          <nav className={open ? "opened" : ""}>
            {ids.map((id, i) => (
              <a onClick={() => menu(false)} key={id} href={root + "#" + id}>
                {t.nav[i]}
              </a>
            ))}
          </nav>
          <button onClick={() => lang(!english)}>{t.switchTo}</button>
          <a className="phone" aria-label={t.call} href={"tel:+" + s.phone}>
            <Phone size={18} />
            <span>{s.display}</span>
          </a>
          <button
            className="hamb"
            aria-label={t.menu}
            onClick={() => menu(!open)}
          >
            <Menu />
          </button>
        </div>
      </header>
      {slug ? (
        blog
      ) : (
        <>
          <div className="hero">
            <img src={s.photos[0]} alt={t.front} />
            <div className="wrap">
              <small>
                <MapPin size={17} />
                {s.district} · {s.city}
                {t.region}
              </small>
              <h1>
                {t.title} <i>{t.highlight}</i>
              </h1>
              <p>{t.sub}</p>
              <div className="actions">
                <a className="btn" href={wa}>
                  <MessageCircle />
                  {t.wa}
                </a>
                <button className="btn outline" onClick={ask}>
                  <MessagesSquare />
                  {t.quote}
                </button>
              </div>
              {rating}
            </div>
          </div>
          <section className="wrap" id="servicios">
            <small>{t.what}</small>
            <h2>{t.services}</h2>
            <div className="grid6">
              {t.list.map(([name, desc], i) => {
                const Icon = icons[i];
                return (
                  <div key={name}>
                    <Icon />
                    <h3>{name}</h3>
                    <p>{desc}</p>
                  </div>
                );
              })}
            </div>
          </section>
          <section className="pair wrap" id="taller">
            <img src={s.photos[1]} loading="lazy" alt={t.inside} />
            <div>
              <small>{s.owner}</small>
              <h2>{t.why}</h2>
              {t.reasons.map((v) => (
                <p key={v}>
                  <Check />
                  {v}
                </p>
              ))}
              {rating}
              <a
                className="review"
                href={
                  "https://search.google.com/local/writereview?placeid=" +
                  s.place
                }
              >
                {t.review} ↗
              </a>
            </div>
          </section>
          <div className="dark">
            <section className="wrap">
              <h2>{t.ai}</h2>
              <p>{t.help}</p>
              <button className="btn" onClick={ask}>
                {t.ask}
              </button>
            </section>
          </div>
          <section className="wrap" id="galeria">
            <small>{t.nav[3]}</small>
            <h2>{t.gallery}</h2>
            <p>{t.gallerySub}</p>
            {galleryError ? (
              <p>{t.galleryError}</p>
            ) : !gallery ? (
              <p>{t.galleryLoading}</p>
            ) : !gallery.length ? (
              <p>{t.galleryEmpty}</p>
            ) : (
              <div className="gallery-grid">
                {gallery.map((item) => {
                  const src = apiUrl + "/blog/gallery-photo/" + s.slug + "/" + item.id;
                  return (
                    <button
                      type="button"
                      key={item.id}
                      className="gallery-card"
                      onClick={() => ampliar(item)}
                    >
                      <img src={src} alt={item.title || t.gallery} loading="lazy" />
                      {item.title && <span>{item.title}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
          {blog}
          {contact}
          {/* Modal nativo: Escape, foco y bloqueo del fondo como el saludo navideño. */}
          <dialog
            ref={visor}
            className="gallery-modal"
            aria-label={lightbox?.title || t.gallery}
            onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
          >
            {lightbox && (
              <>
                <button type="button" aria-label={t.close} onClick={() => visor.current?.close()}>
                  ×
                </button>
                <img
                  src={apiUrl + "/blog/gallery-photo/" + s.slug + "/" + lightbox.id}
                  alt={lightbox.title || t.gallery}
                />
                {lightbox.title && <p>{lightbox.title}</p>}
              </>
            )}
          </dialog>
        </>
      )}
      <footer>
        <div className="wrap">
          <b>{s.name}</b> · <a href={wa}>WhatsApp {s.display}</a> · {s.address},{" "}
          {s.city} · <a href={root + "#ubicacion"}>{t.nav[5]}</a>
          <hr />
          {t.credit} <a href="https://www.allatyou.com">{t.site}</a> {t.or}{" "}
          <a href="https://wa.me/573113738912">311 373 8912</a>
        </div>
      </footer>
      <PublicAIChatbot
        empresaSlug={s.slug}
        phoneNumber={s.phone}
        workshopName={s.name}
        primaryColor="#191916"
        turnstileSiteKey="0x4AAAAAADCege0vEJvwALkO"
      />
    </div>
  );
}
