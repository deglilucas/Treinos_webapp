// Plataforma: navegador/PWA ou o APK do Capacitor (WebView do Android).
//
// Dentro do APK não há bundler, e o `window.Capacitor` que a ponte nativa injeta NÃO traz
// `registerPlugin` (isso vem do pacote @capacitor/core, que não é carregado aqui). O que a ponte
// oferece é `nativePromise(plugin, método, opções)`, e é por ele que se chamam os plugins nativos
// (só existem os que estão em package.json e passaram por `cap sync`).

export const ehNativo = () => !!window.Capacitor?.isNativePlatform?.();

const plugins = {};

/** Proxy de um plugin nativo: `plugin('Share').share({...})` devolve uma Promise. */
export function plugin(nome) {
  return (plugins[nome] ??= new Proxy({}, {
    get: (_, metodo) => (opcoes) => {
      const ponte = window.Capacitor;
      if (typeof ponte?.nativePromise !== 'function') {
        return Promise.reject(new Error(`Plugin ${nome} indisponível fora do app Android`));
      }
      return ponte.nativePromise(nome, String(metodo), opcoes ?? {});
    },
  }));
}
