import labels from './es.json'
import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { initAnalytics, trackEvent } from '../utils/analytics'
import { brandServices, type Brand } from './brandServices'

const brands = Object.keys(brandServices) as Brand[]
const cop = new Intl.NumberFormat('es-CO')
function formatRange([min, max]: readonly [number, number]) {
  return `$${cop.format(min)} – $${cop.format(max)} COP`
}

function BrandSelector({ phone }: { phone: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [brand, setBrand] = useState<Brand>(brands[0])
  const [index, setIndex] = useState(0)
  const { name: service, range } = brandServices[brand][index]
  const message = `Hola Eurofrenos, tengo un ${brand} y quiero cotizar ${service} que vi en la web. ¿Tienen disponibilidad para diagnóstico?`

  function open(next: Brand) {
    setBrand(next)
    setIndex(0)
    dialog.current?.showModal()
    trackEvent('brand_selected', { brand: next })
  }

  return <>
    <div className="brands-grid">
      {brands.map(name => <button key={name} className="brand-btn" aria-haspopup="dialog"
        onClick={() => open(name)}>{name}</button>)}
    </div>
    <dialog ref={dialog} className="quote" aria-labelledby="quote-title" data-lenis-prevent=""
      onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}>
      <div className="quote-body">
        <header>
          <h3 id="quote-title">{labels.title} {brand}</h3>
          <button aria-label={labels.close} onClick={() => dialog.current?.close()}>×</button>
        </header>
        <fieldset>
          <legend>{labels.choose}</legend>
          {brandServices[brand].map(({ name, range }, i) =>
            <label key={name}>
              <input type="radio" name="service" checked={index === i} onChange={() => setIndex(i)} />
              <span>{name}<strong>{formatRange(range)}</strong></span>
            </label>
          )}
        </fieldset>
        <p>{labels.note}</p>
        <a href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
          target="_blank" rel="noopener noreferrer"
          onClick={() => trackEvent('brand_whatsapp_clicked', {
            brand, service, estimated_range: formatRange(range),
          })}>{labels.quote}</a>
      </div>
    </dialog>
  </>
}

const root = document.getElementById('brand-selector')
if (root?.dataset.phone) {
  initAnalytics()
  createRoot(root).render(<BrandSelector phone={root.dataset.phone} />)
}
