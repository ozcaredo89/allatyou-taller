import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ArrowUpRight, Bot, Check, Globe, CarFront, Package, Receipt, Star, Sparkles, Wrench } from 'lucide-react';
import { trackEvent } from '../utils/analytics';
import './Registro.css';

export function trackCta(boton: string) {
  trackEvent('registro_cta_click', { boton });
}

export default function RegistroLanding({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    const params = new URLSearchParams(window.location.search);
    const campaign: Record<string, string> = {};
    for (const key of ['utm_source', 'utm_campaign']) {
      const value = params.get(key);
      if (value) campaign[key] = value;
    }
    trackEvent('registro_visto', campaign);
  }, []);

  const register = (source: string) => (
    <a className="signup-button" href="#crear" onClick={() => trackCta(source)}>
      {t('signup.cta')} <ArrowRight size={19}/>
    </a>
  );

  return (
    <main className="signup bg-white text-[#0B1210]">
      <title>{t('signup.meta')}</title>
      <meta name="description" content={t('signup.meta')} />
      <section className="signup-hero text-white overflow-hidden">
        <div className="mx-auto max-w-[1480px] px-4 sm:px-9 lg:px-12 py-6 lg:py-8 grid lg:grid-cols-[43%_1fr] gap-10 items-center">
          <div className="max-w-xl mx-auto w-full">
            <div className="flex items-center gap-2 font-black tracking-tight text-xl">
              <Wrench className="bg-[#4FFA8A] text-[#0B1210] p-1.5 rounded-lg" size={32}/>{t('signup.brand')}
            </div>
            <h1 className="mt-5 text-[clamp(2rem,3.8vw,4rem)] font-black leading-[1.03] tracking-[-.05em]">
              {t('signup.start')} <em className="text-[#4FFA8A]">{t('signup.focus')}</em> {t('signup.end')}
            </h1>
            <p className="mt-3 leading-snug text-slate-200 xl:text-lg">{t('signup.intro')}</p>
            <div className="flex flex-wrap gap-1.5 my-4">
              {[Bot, Globe, CarFront].map((Icon,i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/5 px-2 py-1 text-[11px] xl:text-xs">
                  <Icon size={14} className="text-[#4FFA8A]"/>{t('signup.chip'+i)}
                </span>
              ))}
            </div>
            <div id="crear" className="scroll-mt-5 rounded-3xl bg-white text-[#0B1210] p-4 sm:p-5 shadow-xl border border-gray-200">
              {children}
            </div>
          </div>
          <figure className="mx-auto w-full max-w-[360px] sm:max-w-2xl lg:max-w-none">
            <div className="relative">
              <picture className="signup-frame block rounded-3xl bg-white/20 p-1.5 border border-white/40 shadow-2xl">
                <source media="(max-width:639px)" srcSet="/registro/dashboard-movil.webp" width="390" height="650"/>
                <img className="w-full rounded-[18px]" src="/registro/dashboard.webp" width="1230" height="870" alt={t('signup.alt')} fetchPriority="high"/>
              </picture>
              <div className="signup-bubble relative ml-auto -mt-16 mr-2 sm:mr-6 max-w-[365px] bg-[#112820] border border-[#4FFA8A]/40 shadow-xl rounded-2xl p-4 text-sm">
                <p className="text-white/90">{t('signup.question')}</p>
                <p className="flex gap-2 mt-2 text-[#4FFA8A] font-bold"><Sparkles className="shrink-0" size={19}/>{t('signup.answer')}</p>
              </div>
            </div>
            <figcaption className="text-center text-xs mt-6 text-white/70">{t('signup.caption')}</figcaption>
          </figure>
        </div>
      </section>
      <div className="mx-auto max-w-6xl px-5 py-16">
        <h2>{t('signup.includes')}</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-8">
          {[Bot, Globe, CarFront, Package, Receipt, Star].map((Icon,i) => (
            <article key={i} className="rounded-3xl border border-emerald-950/10 p-6">
              <Icon className="bg-emerald-50 p-2 rounded-xl text-emerald-800" size={42}/>
              <h3 className="mt-4 font-extrabold text-lg">{t('signup.item'+i)}</h3>
              <p className="mt-1 text-slate-600">{t('signup.description'+i)}</p>
            </article>
          ))}
        </div>
        <section className="my-14 flex flex-col sm:flex-row items-center justify-center gap-8 sm:gap-16 rounded-3xl bg-emerald-50 px-5 py-10">
          <div className="max-w-sm">
            <h2>{t('signup.example')}</h2>
            <a className="signup-button mt-6" href="/registro/ejemplo" target="_blank" rel="noopener" onClick={() => trackCta('ejemplo')}>
              {t('signup.view')} <ArrowUpRight size={19}/>
            </a>
          </div>
          <img loading="lazy" src="/registro/ejemplo.webp" width="390" height="760" className="w-60 rounded-[36px] border-8 border-black shadow-xl" alt={t('signup.shop')}/>
        </section>
        <section className="bg-[#0B1210] text-white rounded-3xl p-7 sm:p-12 text-center">
          <p className="text-[#FFD23F] font-bold">{t('signup.launch')}</p>
          <h2 className="mt-3">{t('signup.price')}</h2>
          <p className="mt-2 font-bold text-[#4FFA8A]">{t('signup.included')}</p>
          <p className="mt-2">{t('signup.first')}</p>
          <div className="flex flex-wrap justify-center gap-4 my-7 text-sm">
            {[0,1,2].map(i => <span className="flex gap-1" key={i}><Check size={18} color="#4FFA8A"/>{t('signup.benefit'+i)}</span>)}
          </div>
          <p>{t('signup.guarantee')}</p>
          <p className="mt-2">{t('signup.records')}</p>
          <div className="flex flex-wrap justify-center gap-4 mt-7">
            {register('precio')}
            <a className="rounded-full border border-white/40 px-5 py-3 font-bold hover:bg-white/10" href="https://wa.me/573113738912" onClick={() => trackCta('whatsapp')}>{t('signup.contact')}</a>
          </div>
        </section>
        <footer className="text-center mt-16 space-y-6">
          <h2>{t('signup.closing')}</h2>
          {register('cierre')}
        </footer>
      </div>
    </main>
  );
}
