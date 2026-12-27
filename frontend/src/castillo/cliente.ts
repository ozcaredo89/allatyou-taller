export const shop = {
  slug: "elcastillo",
  name: "Reparación Automotriz El Castillo",
  owner: "Hedver Morales",
  phone: "573014178291",
  display: "301 417 8291",
  city: "Jamundí",
  district: "La Pradera",
  address: "Cra. 14 #24-103",
  place: "ChIJocGSM1ufMI4RRpG-x4TDr9Y",
  lat: 3.2717689,
  lng: -76.535852,
  rating: 5,
  reviews: 25,
  photos: ["/castillo/front.webp", "/castillo/inside.webp"],
  logo: "/castillo/logo.webp",
  hours: ["09:00–17:00", "09:00–14:00"],
};
export const customHost = ["reparacionautomotrizelcastillo.allatyou.com", "elcastillo.allatyou.com"].includes(location.hostname);
export const path = "/reparacionautomotrizelcastillo";
export const isWorkshopPage = customHost || [path, "/taller/elcastillo"].some(
  prefix => location.pathname === prefix || location.pathname.startsWith(prefix + "/")
);
export const apiUrl =
  import.meta.env.VITE_API_URL || "http://localhost:3001/api";
export type Post = {
  slug: string;
  title: string;
  body: string;
  category: number;
  photos: string[];
  published_at?: string;
  deleted?: boolean;
  count?: number;
};
export type GalleryPhoto = {
  id: string;
  title: string;
  created_at?: string;
};
export const article = (slug: string) =>
  location.origin + (customHost ? "" : path) + "/blog/" + slug;
