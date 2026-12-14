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
  hours: ["09:00–17:00", "09:00–17:30", "08:00–17:30"],
};
export const path = "/taller/elcastillo";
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
export const article = (slug: string) =>
  location.origin + path + "/blog/" + slug;
