import { rewrite } from "@vercel/edge";

const api =
  process.env.VITE_API_URL ||
  "https://allatyou-taller-production.up.railway.app/api";
const escape = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
async function castillo(url, slug) {
  const page = await fetch(new URL("/index.html", url));
  if (!page.ok) return page;
  const business = {
    "@context": "https://schema.org",
    "@type": "AutoRepair",
    name: "Reparación Automotriz El Castillo",
    telephone: "+573014178291",
    address: {
      "@type": "PostalAddress",
      streetAddress: "Cra. 14 #24-103, La Pradera",
      addressLocality: "Jamundí",
      addressRegion: "Valle del Cauca",
      addressCountry: "CO",
    },
    geo: {
      "@type": "GeoCoordinates",
      latitude: 3.2717689,
      longitude: -76.535852,
    },
    hasMap:
      "https://www.google.com/maps/place/?q=place_id:ChIJocGSM1ufMI4RRpG-x4TDr9Y",
    openingHours: ["Mo-Fr 09:00-17:00", "Sa 09:00-14:00"],
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: 5,
      reviewCount: 25,
    },
  };
  let post;
  if (slug) {
    try {
      const response = await fetch(api + "/blog/public/elcastillo/" + slug, {
        signal: AbortSignal.timeout(3000),
      });
      if (response.ok) post = (await response.json())[0];
    } catch {
      /* The client can retry when the API recovers. */
    }
  }
  const title = escape(
    post?.title || business.name + " | Taller mecánico en Jamundí",
  );
  const description = escape(
    post?.body?.slice(0, 180) ||
      "Taller de mecánica general en La Pradera, Jamundí. Honestos, sin afán y con garantía. 5,0 ★ en Google. Escríbanos por WhatsApp.",
  );
  const image = post?.count
    ? api + "/blog/photo/elcastillo/" + slug + "/1"
    : url.origin + "/castillo/front.webp";
  const head = `<title>${title}</title><meta name="description" content="${description}">
    <meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
    <meta property="og:image" content="${escape(image)}"><meta property="og:type" content="${post ? "article" : "website"}">
    <meta property="og:url" content="${escape(url.origin + url.pathname)}">
    <script type="application/ld+json">${JSON.stringify(business)}</script>`;
  const html = (await page.text())
    .replace("<title>frontend</title>", () => head)
    .replace('lang="en"', 'lang="es"')
    .replace("/favicon.svg", "/castillo/logo.webp")
    .replace("image/svg+xml", "image/webp");
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") || "";

  const branded = ["reparacionautomotrizelcastillo.allatyou.com", "elcastillo.allatyou.com"].includes(host);
  const match = url.pathname.match(
    /^\/(?:taller\/elcastillo|reparacionautomotrizelcastillo)(?:\/blog\/([a-z0-9-]+))?\/?$/,
  );
  if (match) return castillo(url, match[1]);
  if (branded) {
    const article = url.pathname.match(/^\/blog\/([a-z0-9-]+)\/?$/);
    if (url.pathname === "/" || article) return castillo(url, article?.[1]);
  }
  if (host === "eurofrenos.lat" || host === "www.eurofrenos.lat") {
    // Si la petición ya viene prefijada con /landing/ no tocamos nada (evita loops)
    if (url.pathname.startsWith("/landing/")) {
      return;
    }

    // Ruta raíz → sirve el index.html de la landing
    if (url.pathname === "/" || url.pathname === "") {
      url.pathname = "/landing/eurofrenos/index.html";
      return rewrite(url);
    }

    // /precios → sirve precios.html manteniendo querystring (?ef_token=...)
    if (url.pathname === "/precios" || url.pathname === "/precios.html") {
      url.pathname = "/landing/eurofrenos/precios.html";
      return rewrite(url);
    }

    // Cualquier otro asset (img/, CSS, JS, fuentes, favicon...) →
    // reescribir bajo /landing/eurofrenos/ para que Vercel sirva el archivo real
    url.pathname = `/landing/eurofrenos${url.pathname}`;
    return rewrite(url);
  }
}

export const config = {
  // Interceptar TODOS los paths del dominio propio, no solo '/'
  matcher: "/:path*",
};
