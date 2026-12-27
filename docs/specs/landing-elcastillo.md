# Ficha — Landing y blog de El Castillo

**Leer si:** la tarea toca la página pública de El Castillo, su blog, su galería o el saludo de temporada · **Actualizada:** 2026-12-27 · **Tickets:** #94 (servicios con clic), #95 (diseño de imagen, pago)

## Archivos
- Frontend: `frontend/src/castillo/{Castillo,Editor,Navidad,cliente}.tsx`, `castillo.css`, `locales/{es,en}/castillo.json`; `main.tsx` monta la landing si `isWorkshopPage`; menú del panel en `App.tsx` (sección Taller y menú de perfil, solo admin de `elcastillo`).
- Backend: `backend/src/routes/blog.routes.ts` (montado antes de `express.json()`, cada POST/PUT trae su propio `json({ limit: "4mb" })`).
- Edge: `frontend/middleware.js` → `castillo()` inyecta título, OG y JSON-LD para `/`, `/reparacionautomotrizelcastillo`, `/taller/elcastillo` y `/blog/:slug`.
- Datos: `taller_blog` (hasta 3 fotos JPEG base64 por historia), `migrations/20261226_taller_galeria.sql` → `taller_galeria` (`title`, `photo` base64).

## Contratos (`/api/blog`)
- Públicos: `GET /public/:tenant{/:post}`, `GET /photo/:tenant/:post/:n`, `GET /public-gallery/:tenant` (60 más recientes), `GET /gallery-photo/:tenant/:id` (`max-age=300`).
- Admin (`requireAuth` + `requireRole('admin')`, filtran `empresa_id`): `GET /`, `GET|PUT /:slug`, `GET|POST /gallery`, `DELETE /gallery/:id`.

## Reglas de negocio
- Dominio propio: `reparacionautomotrizelcastillo.allatyou.com`. `elcastillo.allatyou.com` está en el código pero **sin DNS**.
- Las fotos se comprimen en el navegador (`compress`: JPEG, máx. 1200 px). El backend solo acepta `data:image/jpeg;base64,/9j/…`.
- Galería: cada foto lleva su propia descripción; se sube una por una y las ya subidas salen de la cola (reintentar no duplica). Si falla, el blog sigue disponible.
- Saludo navideño (`Navidad.tsx`): una vez por sesión (`sessionStorage`), no en artículos; se retira solo el 2027-01-11 (Bogotá).
- Menú público: 6 enlaces; por debajo de 1200 px pasa a ☰. Si se agrega otro enlace, volver a medir el corte.

## Trampas / no tocar
- Visores (`Navidad`, galería) usan `<dialog>` con `showModal()`: Escape, foco y `html:has(...[open])` bloquean el fondo. No usar `<dialog open>`.
- Abrir el visor en el mismo clic (`ampliar`), no desde un efecto: con un efecto, reabrir la misma foto no funciona.
- `t.nav` es posicional (`ids` en `Castillo.tsx`): al agregar un enlace, revisar todos los `t.nav[i]`.

## Pendiente (#94), sin construir
- Servicios con clic: detalle con fotos, videos (enlace YouTube/TikTok/Instagram), marcas y referencias. Falta decidir si las fotos salen de la galería o del blog.
- Propuesta: cuando un servicio no tenga fotos, el editor muestra un aviso en ese servicio con "Subir fotos" o "Elegir del blog", en vez de un tour.
