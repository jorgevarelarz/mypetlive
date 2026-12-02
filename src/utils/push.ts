import webpush from 'web-push';
import { PushSubscription } from '../models/pushSubscription.model';
import logger from './logger';
import { sendApnsToUser } from './apns';

const configured = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
if (configured) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:info@mypetlive.es',
    process.env.VAPID_PUBLIC_KEY as string,
    process.env.VAPID_PRIVATE_KEY as string,
  );
}

export const pushConfigured = configured;

export type PushPayload = { title: string; body?: string; url?: string };

/**
 * Servicios push de los navegadores. `exact` debe coincidir entero; `suffix`
 * admite cualquier subdominio (nunca el dominio pelado ni algo que solo lo contenga).
 */
export const PUSH_PROVIDER_HOSTS = {
  exact: ['fcm.googleapis.com'],
  suffix: ['push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'],
} as const;

/**
 * Solo endpoints https de los proveedores push conocidos, sin credenciales y
 * en el puerto 443: evita que el servidor haga peticiones a destinos internos (SSRF).
 */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port !== '' && url.port !== '443') return false;
  const host = url.hostname.toLowerCase();
  if ((PUSH_PROVIDER_HOSTS.exact as readonly string[]).includes(host)) return true;
  return PUSH_PROVIDER_HOSTS.suffix.some(s => host.endsWith('.' + s));
}

/**
 * Envía una notificación push a todos los dispositivos del usuario: los
 * navegadores/PWA suscritos (Web Push) y los iPhone con la app (APNs).
 * Nunca lanza: los fallos se registran y las suscripciones caducadas (404/410)
 * se eliminan para no reintentarlas.
 */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<void> {
  await sendApnsToUser(userId, payload);
  if (!configured) {
    logger.info({ userId, title: payload.title }, '[Mock push]');
    return;
  }
  const subs = await PushSubscription.find({ userId });
  await Promise.all(
    subs.map(async sub => {
      if (!isAllowedPushEndpoint(sub.endpoint)) {
        // Guardada antes de validar al suscribirse: no se envía y se elimina.
        // El log no lleva el endpoint.
        try {
          await PushSubscription.deleteOne({ _id: sub._id });
          logger.warn({ userId, subscriptionId: String(sub._id) }, 'Suscripción push con endpoint no permitido eliminada');
        } catch (err: any) {
          logger.error({ userId, subscriptionId: String(sub._id), errName: err?.name }, 'Error eliminando suscripción push no permitida');
        }
        return;
      }
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.keys!.p256dh, auth: sub.keys!.auth } },
          JSON.stringify(payload),
        );
      } catch (err: any) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: sub._id });
        } else {
          logger.error({ err, userId, endpoint: sub.endpoint }, 'Error enviando push');
        }
      }
    }),
  );
}
