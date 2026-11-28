// Enlaces de descarga de la app. En Android no hay ficha en Google Play todavía:
// se descarga la APK que publicamos en la web (httpdocs/android, deploy.sh la conserva).
export const APP_STORE_URL = 'https://apps.apple.com/es/app/mypetlive/id6825055298';
export const ANDROID_APK_URL = '/android/MyPetLive.apk';

export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
}

/** Lo que lleva el botón «Descargar la app» en este dispositivo. */
export function appDownload(): { href: string; android: boolean } {
  return isAndroid() ? { href: ANDROID_APK_URL, android: true } : { href: APP_STORE_URL, android: false };
}
