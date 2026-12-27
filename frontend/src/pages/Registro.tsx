import appI18n, { localizedApiError } from '../i18n';
import RegistroLanding, { trackCta } from './RegistroLanding';
import { trackEvent } from '../utils/analytics';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { Loader2, ArrowRight, AlertCircle, Building2, CheckCircle2 } from 'lucide-react';
import { Turnstile } from '@marsidev/react-turnstile';

const Registro: React.FC = () => {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Paso 1
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  // Paso 2
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');

  const submitRegistro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim() || !email.trim()) return;
    setLoading(true);
    setError('');

    try {
      const { data } = await api.post('/auth/registro', { nombre, email, turnstileToken });
      if (data.success) {
        trackEvent('registro_enviado');
        setEmpresaId(data.empresa_id);
        setStep(2);
      }
    } catch (err: any) {
      setError(localizedApiError(err.response?.data?.error, appI18n.t("ui.Registro.could_not_create_the_account")));
    } finally {
      setLoading(false);
    }
  };

  const submitOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== 4 || !empresaId) return;
    setLoading(true);
    setError('');

    try {
      const { data } = await api.post('/auth/verify-otp', {
        empresa_id: empresaId,
        otp
      });

      if (data.token) {
        login(data.token, data.empresa.id, data.empresa.slug, data.empresa.nombre, email);
        navigate(`/${data.empresa.slug}`);
      }
    } catch (err: any) {
      setError(localizedApiError(err.response?.data?.error, appI18n.t("ui.Registro.invalid_code")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <RegistroLanding>
          {error && (
            <div role="alert" className="mb-6 bg-red-50 text-red-600 px-4 py-3 rounded-xl flex items-center gap-3 text-sm font-medium border border-red-100">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}

          {step === 1 && (
             <form onSubmit={submitRegistro} className="space-y-2">
               <div>
                 <label className="block text-sm font-bold text-slate-700 mb-1.5">{appI18n.t("ui.Registro.workshop_name")}</label>
                 <div className="relative">
                   <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                     <Building2 className="text-slate-400" size={18} />
                   </div>
                   <input
                     type="text"
                     required
                     placeholder={appI18n.t("ui.Registro.e_g_express_motors")}
                     className="block w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 font-medium transition-shadow"
                     value={nombre}
                     onChange={e => setNombre(e.target.value)}
                     disabled={loading}
                   />
                 </div>
               </div>

               <div>
                 <label className="block text-sm font-bold text-slate-700 mb-1.5">{appI18n.t("ui.Registro.administrator_email")}</label>
                 <input
                   type="email"
                   required
                   placeholder="admin@taller.com"
                   className="block w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 font-medium transition-shadow"
                   value={email}
                   onChange={e => setEmail(e.target.value)}
                   disabled={loading}
                 />
               </div>

               <div className="flex justify-center min-h-[65px]">
                 <Turnstile options={{ size: 'flexible' }} style={{ width: '100%' }}
                   siteKey={import.meta.env.VITE_TURNSTILE_SITE_KEY || ''}
                   onSuccess={(token) => setTurnstileToken(token)}
                   onError={() => setTurnstileToken(null)}
                   onExpire={() => setTurnstileToken(null)}
                 />
               </div>

               <div className="pt-2">
                 <button
                   type="submit"
                   disabled={loading || !turnstileToken}
                   className="signup-button w-full" onClick={() => trackCta('formulario')}
                 >
                   {appI18n.t("signup.cta")} {loading ? <Loader2 className="animate-spin" size={20} /> : <ArrowRight size={20} />}
                 </button>
               </div>
               <p className="text-center text-xs text-slate-700">{appI18n.t("signup.trust")}</p>
               <p className="text-center text-xs text-slate-600">{appI18n.t("signup.trial")}</p>
               <div className="text-center">
                 <button
                   type="button"
                   onClick={() => { trackCta('login'); navigate('/login'); }}
                   className="text-sm text-slate-500 hover:text-emerald-600 font-medium transition-colors"
                 >
                   {appI18n.t("ui.Registro.already_have_a_workshop_account")} <span className="underline">{appI18n.t("ui.Registro.sign_in")}</span>
                 </button>
               </div>
             </form>
          )}

          {step === 2 && (
             <form onSubmit={submitOtp} className="space-y-5">
               <div className="text-center mb-6">
                 <div className="inline-flex items-center justify-center w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full mb-3 shadow-sm">
                   <CheckCircle2 size={24} />
                 </div>
                 <h3 className="text-xl font-bold text-slate-800 tracking-tight">{appI18n.t("ui.Registro.workshop_created")}</h3>
                 <p className="text-sm text-slate-500 mt-2 px-2 leading-relaxed">
                   {appI18n.t("ui.Registro.enter_the_4_digit_code_we_sent_to")} <strong>{email}</strong> {appI18n.t("ui.Registro.to_open_the_dashboard_for")} <strong>{nombre}</strong>.
                 </p>
               </div>

               <div>
                 <input
                   type="text"
                   required
                   maxLength={4}
                   placeholder="0000"
                   className="block w-full px-4 py-4 text-center tracking-[1em] text-3xl bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 font-bold transition-shadow"
                   value={otp}
                   onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
                   disabled={loading}
                 />
               </div>
               <button
                 type="submit"
                 disabled={loading || otp.length < 4}
                 className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 transition disabled:opacity-50"
               >
                 {loading ? <Loader2 className="animate-spin" size={20} /> : appI18n.t('ui.Registro.verify_code')}
               </button>
             </form>
          )}
    </RegistroLanding>
  );
};

export default Registro;
