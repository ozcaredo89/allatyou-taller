import { CarFront, Disc3, Droplets, Gauge, MapPin, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function RegistroEjemplo() {
  const { t } = useTranslation();
  return (
    <main className="min-h-screen bg-[#14161c] text-white">
      <div className="max-w-xl mx-auto px-6 py-7">
        <header className="flex gap-2 items-center font-black italic text-xl uppercase">
          <Gauge className="text-orange-400" />{t('signup.shop')}
        </header>
        <div className="my-8 rounded-3xl bg-linear-to-br from-amber-400 to-orange-600 p-6 text-black relative overflow-hidden">
          <CarFront className="absolute -right-12 -bottom-12 opacity-20" size={240}/>
          <h1 className="relative text-4xl font-black tracking-tight max-w-60">{t('signup.demoTitle')}</h1>
          <a href="#servicios" className="relative inline-block mt-8 bg-black text-white rounded-full px-5 py-3 font-bold">{t('signup.services')} ↓</a>
        </div>
        <h2 id="servicios" className="text-2xl font-extrabold">{t('signup.services')}</h2>
        {([Droplets, Disc3, Wrench] as const).map((Icon,i) => (
          <details key={i} className="border-b border-white/15 py-5">
            <summary className="cursor-pointer flex gap-3 font-bold"><Icon className="text-orange-400"/>{t('signup.service'+i)}<span className="ml-auto">+</span></summary>
            <p className="mt-3 text-gray-300">{t('signup.detail'+i)}</p>
          </details>
        ))}
        <p className="flex gap-2 mt-7"><MapPin/>{t('signup.location')}</p>
        <p className="mt-4 text-sm text-gray-400">{t('signup.caption')}</p>
      </div>
    </main>
  );
}
