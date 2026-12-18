// Plataforma: navegador/PWA ou o APK do Capacitor (WebView do Android).
// Dentro do APK não há bundler: os plugins nativos são pedidos pelo nome
// (Capacitor.registerPlugin) e só existem se estiverem em package.json + `cap sync`.

export const ehNativo = () => !!window.Capacitor?.isNativePlatform?.();

const plugins = {};
export function plugin(nome) {
  return (plugins[nome] ??= window.Capacitor.registerPlugin(nome));
}
