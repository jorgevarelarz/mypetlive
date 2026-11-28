import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { searchAnimals } from '../../api/animals';
import { miniUrl } from '../../utils/media';
import { APP_STORE_URL, ANDROID_APK_URL, isAndroid } from '../../utils/appDownload';
import PublicHeader from '../../components/PublicHeader';
import ErrorCard from '../../components/ui/ErrorCard';
import { speciesLabel } from '../../styles/mypetlive';

// Portada aprobada por Jorge el 27 nov 2026 (maqueta en Claude, «MyPetLive —
// portada nueva»). Lo primero es cuidar a la mascota que ya tienes, que es lo
// que de verdad usa la gente (pasaporte, cuidados, avisos), pero la adopción
// se ve desde la primera pantalla y tiene su banda propia justo debajo.
// Titulares en Montserrat: Jorge pidió Gotham, que es de pago y no tenemos.
const FONT_TITLE = "'Montserrat', sans-serif";
const FONT_LOGO = "'Bricolage Grotesque', sans-serif";
const FONT_BODY = "'Hanken Grotesk', sans-serif";

const C = {
  bg: '#F6F3EC', ink: '#26312A', title: '#1E2A23', teal: '#1F6F6F', coral: '#C0512F',
  muted: '#4A5547', border: '#E5E1D6', panel: '#EFEADF', tealSoft: '#E2EEEC', dark: '#1E2A23',
};

// En la BD hay ciudades en minúscula («santa comba»).
function cityLabel(city?: string) {
  if (!city) return '';
  return city.replace(/(^|[\s(-])(\p{Ll})/gu, (_m, sep, ch) => sep + ch.toUpperCase());
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

// En Android no hay Google Play todavía: el botón baja la APK de la web.
function AppStoreBadge({ height = 56 }: { height?: number }) {
  if (isAndroid()) {
    return (
      <a href={ANDROID_APK_URL} download="MyPetLive.apk" className="lp-badge lp-apk" aria-label="Descargar la app para Android" style={{ height }}>
        <svg viewBox="0 0 24 24" width="26" height="26" fill="#3DDC84" aria-hidden="true"><path d="M17.6 9.48l1.84-3.18a.38.38 0 0 0-.66-.38l-1.86 3.22a11.5 11.5 0 0 0-9.84 0L5.22 5.92a.38.38 0 0 0-.66.38l1.84 3.18A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z"/></svg>
        <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1, textAlign: 'left' }}>
          <small style={{ fontSize: 12, fontWeight: 500 }}>Descárgala para</small>
          <strong style={{ fontSize: 21, fontWeight: 700 }}>Android</strong>
        </span>
      </a>
    );
  }
  return (
    <a href={APP_STORE_URL} target="_blank" rel="noopener" aria-label="Descárgala en la App Store" className="lp-badge" style={{ display: 'inline-flex' }}>
      <img src="/portada/app-store-es.svg" alt="Descárgala en la App Store" style={{ height, width: 'auto', display: 'block' }} />
    </a>
  );
}

function Phone({ src, alt, className }: { src: string; alt: string; className: string }) {
  return (
    <div className={`lp-phone ${className}`}>
      <img src={src} alt={alt} loading="eager" />
    </div>
  );
}

const FEATURES = [
  {
    title: 'Avisos cuando toca',
    text: 'La vacuna que vence, cada toma de su medicación o si pasan 14 horas sin apuntar una comida. Te llega al móvil.',
    img: '/portada/app-cuidados.webp', alt: 'Vacunas y desparasitación en la app', kind: 'screen',
  },
  {
    title: 'Su pasaporte, siempre encima',
    text: 'Vacunas, desparasitaciones y visitas en una ficha. Enséñasela al veterinario o pásasela a quien la cuide estos días.',
    img: '/portada/app-pasaporte.webp', alt: 'Pasaporte de una mascota con su historial', kind: 'screen',
  },
  {
    title: 'Si se pierde, te encuentran',
    text: 'Pon su QR en el collar. Quien lo escanee ve cómo contactarte y a ti te llega un aviso con dónde la han visto.',
    img: '/portada/chapa.webp', alt: 'Chapa con huella para el collar', kind: 'object',
  },
];

export default function Landing() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['landing-featured'],
    queryFn: () => searchAnimals({ limit: 4, page: 1, sort: 'createdAt', dir: 'desc' }),
    staleTime: 60_000,
  });
  const pets = (data?.items || []).slice(0, 4);
  const names = pets.map((p: any) => p.name).filter(Boolean);
  const thumbs = pets.filter((p: any) => Array.isArray(p.images) && p.images[0]).slice(0, 4);

  return (
    <div style={{ fontFamily: FONT_BODY, color: C.ink, background: C.bg, minHeight: '100vh' }}>
      <style>{`
        .lp a{color:inherit;text-decoration:none;}
        .lp h1,.lp h2,.lp h3{font-family:${FONT_TITLE};color:${C.title};margin:0;}
        .lp-wrap{max-width:1240px;margin:0 auto;padding-left:40px;padding-right:40px;box-sizing:border-box;}
        .lp-hero{display:flex;flex-wrap:wrap;gap:48px;align-items:center;padding-top:56px;padding-bottom:72px;}
        .lp-hero-text{flex:1 1 520px;min-width:0;display:flex;flex-direction:column;gap:26px;}
        .lp-hero h1{font-weight:800;font-size:62px;line-height:1.02;letter-spacing:-.03em;}
        .lp-hero-lead{margin:0;font-size:20px;line-height:1.5;color:${C.muted};max-width:520px;}
        .lp-actions{display:flex;gap:14px;flex-wrap:wrap;align-items:center;}
        .lp-btn{display:inline-flex;align-items:center;justify-content:center;min-height:56px;padding:0 28px;font-weight:700;font-size:18px;border-radius:14px;box-sizing:border-box;transition:filter .3s ease, transform .3s cubic-bezier(.16,1,.3,1);}
        .lp-btn:hover{filter:brightness(1.06);transform:translateY(-1px);}
        .lp .lp-apk{display:inline-flex;align-self:center;align-items:center;gap:10px;padding:0 20px;background:#000;color:#fff;border:1px solid #A6A6A6;border-radius:12px;box-sizing:border-box;}
        .lp-adopt-strip{display:flex;align-items:center;gap:18px;background:#fff;border:1px solid ${C.border};border-radius:20px;padding:14px 14px 14px 16px;max-width:540px;box-shadow:0 14px 30px -22px rgba(30,42,35,.4);transition:transform .3s cubic-bezier(.16,1,.3,1), box-shadow .3s ease;}
        .lp-adopt-strip:hover{transform:translateY(-2px);box-shadow:0 18px 34px -20px rgba(30,42,35,.45);}
        .lp-dots{display:flex;flex-shrink:0;}
        .lp-dots img{width:52px;height:52px;object-fit:cover;border-radius:50%;border:3px solid #fff;display:block;}
        .lp-dots img + img{margin-left:-16px;}
        .lp-arrow{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:14px;background:${C.teal};flex-shrink:0;}
        .lp-art{flex:1 1 520px;min-width:0;position:relative;height:640px;overflow:hidden;}
        .lp-phone{position:absolute;border:10px solid #1C1C1C;border-radius:46px;overflow:hidden;background:${C.bg};box-shadow:0 40px 80px -36px rgba(30,42,35,.55);}
        .lp-phone img{width:100%;display:block;}
        .lp-phone-back{left:30px;top:70px;width:250px;height:540px;border-width:9px;border-radius:42px;transform:rotate(-5deg);}
        .lp-phone-front{left:230px;top:10px;width:280px;height:600px;}
        .lp-seen{position:absolute;left:0;top:470px;display:flex;align-items:center;gap:12px;background:#fff;border-radius:16px;padding:10px 18px 10px 10px;box-shadow:0 16px 36px -20px rgba(30,42,35,.45);}
        .lp-seen img{width:64px;height:52px;object-fit:cover;border-radius:10px;}
        .lp-band{background:${C.teal};color:#fff;}
        .lp-band h2{color:#fff;}
        .lp-sec{padding-top:88px;padding-bottom:88px;display:flex;flex-direction:column;gap:36px;}
        .lp-sec-head{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-end;justify-content:space-between;}
        .lp-sec h2{font-weight:800;font-size:46px;line-height:1.04;letter-spacing:-.025em;}
        .lp-pets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;}
        .lp .lp-pet{display:flex;flex-direction:column;background:#fff;border-radius:20px;overflow:hidden;color:${C.ink};transition:transform .3s cubic-bezier(.16,1,.3,1), box-shadow .3s ease;}
        .lp-pet:hover{transform:translateY(-4px);box-shadow:0 22px 44px -22px rgba(0,0,0,.35);}
        .lp-pet-img{width:100%;height:260px;object-fit:cover;display:block;background:#E6E0D2;}
        .lp-feats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;}
        .lp-feat{background:#fff;border-radius:24px;overflow:hidden;display:flex;flex-direction:column;}
        .lp-feat-media{height:300px;overflow:hidden;background:${C.bg};}
        .lp-feat-media.screen{padding:28px 40px 0;}
        .lp-feat-media.screen img{width:100%;display:block;border-radius:18px 18px 0 0;box-shadow:0 10px 30px -18px rgba(30,42,35,.5);}
        .lp-feat-media.object{display:flex;align-items:center;justify-content:center;}
        .lp-feat-media.object img{width:78%;display:block;}
        .lp-feat h3{font-weight:800;font-size:24px;line-height:1.15;letter-spacing:-.01em;}
        .lp-pro{background:${C.dark};color:#fff;border-radius:28px;padding:56px;display:flex;flex-wrap:wrap;gap:32px;align-items:center;justify-content:space-between;}
        .lp-pro h2{color:#fff;font-weight:800;font-size:38px;line-height:1.05;letter-spacing:-.025em;}
        @media (max-width: 1180px){
          .lp-art{flex-basis:100%;max-width:520px;margin-left:auto;margin-right:auto;}
        }
        @media (max-width: 1100px){
          .lp-pets{grid-template-columns:repeat(2,minmax(0,1fr));}
          .lp-feats{grid-template-columns:1fr;}
          .lp-feat{flex-direction:row;}
          .lp-feat-media{flex:0 0 42%;height:260px;}
        }
        @media (max-width: 700px){
          .lp-wrap{padding-left:20px;padding-right:20px;}
          .lp-hero{padding-top:20px;padding-bottom:16px;gap:24px;}
          .lp-hero-text{gap:14px;flex-basis:100%;}
          .lp-hero h1{font-size:33px;line-height:1.05;}
          .lp-hero-lead{font-size:16px;line-height:1.45;}
          .lp-actions{flex-direction:column;align-items:stretch;gap:12px;}
          .lp-actions .lp-btn{width:100%;min-height:54px;}
          .lp-actions .lp-badge{justify-content:center;}
          .lp-adopt-strip{gap:12px;padding:10px 10px 10px 12px;border-radius:18px;}
          .lp-dots img{width:42px;height:42px;border-width:2px;}
          .lp-dots img + img{margin-left:-14px;}
          .lp-dots img:nth-child(4){display:none;}
          .lp-adopt-strip strong{font-size:17px!important;}
          .lp-adopt-strip small{font-size:13px!important;}
          .lp-arrow{width:44px;height:44px;border-radius:12px;}
          .lp-art{flex-basis:100%;height:440px;margin:0 -20px;}
          .lp-phone-back{left:14px;top:46px;width:190px;height:410px;border-width:7px;border-radius:34px;}
          .lp-phone-front{left:150px;top:0;width:212px;height:450px;border-width:8px;border-radius:38px;}
          .lp-seen{display:none;}
          .lp-sec{padding-top:48px;padding-bottom:48px;gap:18px;}
          .lp-sec h2{font-size:28px;line-height:1.05;}
          .lp-pets{gap:12px;}
          .lp-pet{border-radius:16px;}
          .lp-pet-img{height:160px;}
          .lp-pet-body{padding:12px 14px 14px!important;}
          .lp-pet-body strong{font-size:18px!important;}
          .lp-pet-body span{font-size:13px!important;}
          .lp-pet-tags{display:none!important;}
          .lp-sec-head .lp-btn{width:100%;}
          .lp-feat{flex-direction:column;border-radius:20px;}
          .lp-feat-media{flex:none;height:190px;}
          .lp-feat-media.screen{padding:20px 46px 0;}
          .lp-feat-media.object img{width:66%;}
          .lp-feat h3{font-size:21px;}
          .lp-feat-body{padding:20px!important;}
          .lp-feat-body p{font-size:15px!important;}
          .lp-pro{padding:28px 22px;border-radius:22px;}
          .lp-pro h2{font-size:25px;}
          .lp-pro .lp-btn{width:100%;}
        }
      `}</style>

      <div className="lp">
        <PublicHeader />

        {/* PORTADA */}
        <section id="mascota" className="lp-wrap lp-hero">
          <div className="lp-hero-text">
            <h1>Encuentra a tu nuevo mejor amigo. <span style={{ color: C.teal }}>Y cuídalo a diario.</span></h1>
            <p className="lp-hero-lead">Adopta en protectoras o da de alta al que ya tienes. Apunta sus vacunas, medicación, comidas y paseos, y MyPetLive te avisa cuando toca algo.</p>
            <div>
            <p className="lp-have-pet" style={{ fontFamily: FONT_TITLE, fontWeight: 800, fontSize: 19, color: C.title, margin: '0 0 12px' }}>¿Ya tienes mejor amigo?</p>
            <div className="lp-actions">
              {/* La portada solo la ven anónimos (AppRoutes manda a /home al que
                  tiene sesión): el alta lleva directa a crear su mascota. */}
              <Link className="lp-btn" to="/register?redirect=/pet" style={{ background: C.coral, color: '#fff' }}>Crear su ficha gratis</Link>
              <AppStoreBadge height={56} />
            </div>
            </div>
            <Link className="lp-adopt-strip" to="/animals">
              {thumbs.length > 0 && (
                <span className="lp-dots" aria-hidden="true">
                  {thumbs.map((p: any) => <img key={p._id || p.id} src={miniUrl(p.images[0], 160)} alt="" />)}
                </span>
              )}
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flexGrow: 1, minWidth: 0 }}>
                <strong style={{ fontFamily: FONT_TITLE, fontWeight: 800, fontSize: 19, color: C.title }}>¿Quieres adoptar?</strong>
                <small style={{ fontSize: 15, color: C.muted }}>
                  {names.length > 0 ? `${joinNames(names)} ${names.length === 1 ? 'busca' : 'buscan'} casa` : 'Animales de protectoras que buscan casa'}
                </small>
              </span>
              <span className="lp-arrow" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </span>
            </Link>
          </div>

          <div className="lp-art">
            <Phone className="lp-phone-back" src="/portada/app-cuidados.webp" alt="Pantalla Cuidados de la app: próxima cita, vacunas y desparasitación" />
            <Phone className="lp-phone-front" src="/portada/app-mascota.webp" alt="Pantalla Mi mascota de la app" />
            <div className="lp-seen" aria-hidden="true">
              <img src="/portada/chapa.webp" alt="" />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <strong style={{ fontSize: 15 }}>Han visto a Toby</strong>
                <span style={{ fontSize: 13, color: C.muted }}>Escanearon su QR en Oleiros</span>
              </span>
            </div>
          </div>
        </section>

        {/* ADOPTAR */}
        <section id="adoptar" className="lp-band">
          <div className="lp-wrap lp-sec">
            <div className="lp-sec-head">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 660 }}>
                <h2>Buscan casa ahora</h2>
                <p style={{ margin: 0, fontSize: 18, lineHeight: 1.5, color: C.tealSoft }}>Cada animal lo publica su protectora. Envías la solicitud, quedáis para conoceros y, cuando llega a casa, su ficha ya está hecha.</p>
              </div>
              <Link className="lp-btn" to="/animals" style={{ background: C.coral, color: '#fff' }}>Ver todos los animales</Link>
            </div>
            {isPending ? (
              <p role="status" style={{ margin: 0, color: C.tealSoft }}>Buscando animales…</p>
            ) : isError ? (
              <ErrorCard message="No pudimos cargar los animales. Inténtalo de nuevo." onRetry={() => { void refetch(); }} />
            ) : pets.length === 0 ? (
              <p style={{ margin: 0, color: C.tealSoft }}>Pronto verás aquí los animales de las protectoras.</p>
            ) : (
              <div className="lp-pets">
                {pets.map((p: any) => {
                  const img = Array.isArray(p.images) ? p.images[0] : null;
                  const meta = [speciesLabel(p.species), p.age, cityLabel(p.city)].filter(Boolean).join(' · ');
                  const tags = Array.isArray(p.personality) ? p.personality.slice(0, 2) : [];
                  return (
                    <Link key={p._id || p.id} className="lp-pet" to={`/animals/${p._id || p.id}`}>
                      {img ? <img className="lp-pet-img" src={miniUrl(img, 640)} alt={p.name} loading="lazy" /> : <div className="lp-pet-img" />}
                      <span className="lp-pet-body" style={{ padding: '18px 20px 22px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <strong style={{ fontFamily: FONT_TITLE, fontWeight: 800, fontSize: 21 }}>{p.name}</strong>
                        <span style={{ fontSize: 15, color: C.muted }}>{meta}</span>
                        {tags.length > 0 && <span className="lp-pet-tags" style={{ fontSize: 14, color: C.teal, fontWeight: 700, marginTop: 6 }}>{tags.join(' · ')}</span>}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* LO QUE HACE */}
        <section style={{ background: C.panel }}>
          <div className="lp-wrap lp-sec" style={{ gap: 44 }}>
            <h2>Lo que hace por ti cada día</h2>
            <div className="lp-feats">
              {FEATURES.map(f => (
                <article key={f.title} className="lp-feat">
                  <div className={`lp-feat-media ${f.kind}`}><img src={f.img} alt={f.alt} loading="lazy" /></div>
                  <div className="lp-feat-body" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <h3>{f.title}</h3>
                    <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5, color: C.muted }}>{f.text}</p>
                  </div>
                </article>
              ))}
            </div>
            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5, color: C.muted }}>También: despensa que te dice cuántas comidas de pienso quedan, citas con el veterinario y ficha compartida con tu pareja o con quien la saque.</p>
          </div>
        </section>

        {/* PROTECTORAS */}
        <section id="protectoras" className="lp-wrap" style={{ paddingTop: 72, paddingBottom: 88 }}>
          <div className="lp-pro">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 640 }}>
              <h2>¿Llevas una protectora?</h2>
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.5, color: '#D9DED6' }}>Publica tus animales, recibe las solicitudes con su cuestionario y gestiona cada adopción desde tu panel.</p>
            </div>
            {/* Las cuentas profesionales las activamos a mano tras verificar la
                entidad: el botón abre el correo, no un registro. */}
            <a className="lp-btn" href="mailto:soporte@mypetlive.es?subject=Alta%20de%20protectora%20en%20MyPetLive" style={{ background: '#fff', color: C.dark }}>Dar de alta la protectora</a>
          </div>
        </section>

        {/* PIE */}
        <footer style={{ borderTop: `1px solid ${C.border}` }}>
          <div className="lp-wrap" style={{ paddingTop: 32, paddingBottom: 40, display: 'flex', flexWrap: 'wrap', gap: 20, justifyContent: 'space-between', fontSize: 15, color: C.muted }}>
            <span>© 2026 <span style={{ fontFamily: FONT_LOGO, fontWeight: 800 }}>MyPet<span style={{ color: C.coral }}>Live</span></span> · Un proyecto de <a href="https://valerisstudio.es/" target="_blank" rel="noopener" style={{ textDecoration: 'underline' }}>Valeris Studio</a></span>
            <span style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
              <Link to="/legal/legal-notice">Aviso legal</Link>
              <Link to="/legal/privacy">Privacidad</Link>
              <Link to="/legal/terms">Términos</Link>
              <Link to="/legal/cookies">Cookies</Link>
              <a href="mailto:soporte@mypetlive.es">soporte@mypetlive.es</a>
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
