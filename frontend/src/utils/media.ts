import { API_BASE } from '../api/client';

export function toAbsoluteUrl(u?: string): string {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  const base =
    API_BASE ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const normalizedBase = base.replace(/\/$/, '');
  return `${normalizedBase}${u.startsWith('/') ? '' : '/'}${u}`;
}

/** Versión reducida de una foto de /uploads (la API la genera: /uploads/w/<ancho>/<fichero>).
 *  Solo 160 y 640; cualquier otra URL se devuelve tal cual. */
export function miniUrl(u: string | undefined, width: 160 | 640): string {
  const abs = toAbsoluteUrl(u);
  const m = abs.match(/^(.*\/uploads)\/([A-Za-z0-9_-]+\.(?:webp|jpe?g|png|gif))$/i);
  return m ? `${m[1]}/w/${width}/${m[2]}` : abs;
}
