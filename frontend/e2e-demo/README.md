# Grabador de clips para videos comerciales

No es una suite de pruebas: CI no lo ejecuta. Graba la interfaz real con un taller ficticio ("Demo Garage", `en-AE`, AED) y la API simulada.

```powershell
cd frontend
npx playwright test -c playwright.demo.config.ts   # videos .webm en test-results-demo/videos
```

- Escritorio a 1280×720 y celular a 430×932: el video de Playwright no supera ~1280 px, así que se escala después.
- Convertir a 1080p: `ffmpeg -ss 0.8 -i in.webm -vf "scale=1920:1080:flags=lanczos" -c:v libx264 -crf 18 -pix_fmt yuv420p -r 30 -an out.mp4` (celular: `scale=-2:1920`).
- Las respuestas de la IA están simuladas. Las tomas con IA real y cámara se graban en un teléfono.
