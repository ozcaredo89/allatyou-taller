import { useRef, useState } from "react";
import { X } from "lucide-react";

const KEY = "elcastillo_navidad_2026";
const END = Date.parse("2027-01-11T00:00:00-05:00");

function pending() {
  if (Date.now() >= END) return false;
  try {
    return !sessionStorage.getItem(KEY);
  } catch {
    return true;
  }
}

/** Saludo de bienvenida: una vez por visita, hasta el 10 de enero de 2027. */
export default function Navidad({ alt, close }: { alt: string; close: string }) {
  const [show] = useState(pending);
  const dialog = useRef<HTMLDialogElement>(null);
  if (!show) return null;
  return (
    <dialog
      ref={dialog}
      className="navidad"
      aria-label={alt}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      onClose={() => {
        try {
          sessionStorage.setItem(KEY, "1");
        } catch {
          /* Sin almacenamiento, el saludo vuelve a salir en la próxima carga. */
        }
      }}
    >
      {/* Se abre al cargar la imagen, para no mostrar nunca un modal vacío. */}
      <img
        src="/castillo/navidad-2026.webp"
        width={1254}
        height={1254}
        alt={alt}
        onLoad={() => {
          if (dialog.current && !dialog.current.open) dialog.current.showModal();
        }}
      />
      <button type="button" aria-label={close} onClick={() => dialog.current?.close()}>
        <X />
      </button>
    </dialog>
  );
}
