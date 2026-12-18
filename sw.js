// Service worker: app shell offline + cache de fontes + cache das imagens de exercício.
//
// No deploy, VERSAO vira o hash do commit (workflow do Pages). O cache de mídia
// não depende da versão, então as imagens já vistas continuam offline.

importScripts('./sw-treino.js'); // notificação do treino com botões

const VERSAO = 'v3';
const CACHE_APP = `treinos-app-${VERSAO}`;
const CACHE_FONTES = 'treinos-fontes';
const CACHE_MIDIA = 'treinos-midia';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './data/versoes.json',
  './css/tokens.css',
  './css/app.css',
  './js/app.js',
  './js/router.js',
  './js/db/db.js',
  './js/db/schema.js',
  './js/db/seed.js',
  './js/db/biblioteca.js',
  './js/db/imagens.js',
  './js/db/repo.js',
  './js/db/edicao.js',
  './js/db/backup.js',
  './js/db/analise.js',
  './js/db/medidas.js',
  './js/lib/datas.js',
  './js/lib/timer.js',
  './js/lib/midia.js',
  './js/lib/alerta.js',
  './js/lib/preferencias-descanso.js',
  './js/lib/versao.js',
  './js/lib/tema.js',
  './js/lib/plataforma.js',
  './js/lib/notificacoes.js',
  './js/lib/traducao.js',
  './js/lib/treino-aberto.js',
  './js/ui/dom.js',
  './js/ui/opcao-descanso.js',
  './js/ui/icones.js',
  './js/ui/sheet.js',
  './js/ui/seletor-numero.js',
  './js/ui/controles.js',
  './js/ui/busca-exercicios.js',
  './js/ui/grafico.js',
  './js/screens/inicio.js',
  './js/screens/treinar.js',
  './js/screens/sessao.js',
  './js/screens/progresso.js',
  './js/screens/sessao-detalhe.js',
  './js/screens/medidas-form.js',
  './js/screens/ajustes.js',
  './js/screens/novidades.js',
  './js/screens/treino-editor.js',
  './js/screens/adicionar-exercicio.js',
  './js/screens/biblioteca.js',
  './js/screens/exercicio-form.js',
  './js/screens/catalogo.js',
  './icons/icon.svg',
  './icons/favicon.svg',
  './icons/favicon.ico',
  './img/pulse-simbolo-claro.svg',
  './img/pulse-simbolo-noite.svg',
  './fonts/PlusJakartaSans-Variable.woff2',
  './fonts/PlusJakartaSans-Italic-Variable.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/badge-96.png',
  './sw-treino.js',
  './js/lib/treino-motor.js',
  './js/lib/treino-nativo.js',
  './js/lib/imagens-offline.js',
];

const HOSTS_FONTES = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const HOSTS_MIDIA = ['raw.githubusercontent.com']; // fotos do free-exercise-db

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_APP)
      // cache: 'reload' ignora o cache HTTP do navegador (o Pages guarda arquivos por 10 min):
      // sem isso, a versão nova podia instalar com arquivos velhos.
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(
        chaves
          .filter((c) => c.startsWith('treinos-app-') && c !== CACHE_APP)
          .map((c) => caches.delete(c)),
      ))
      .then(() => self.clients.claim()),
  );
});

// Arquivos do app: cache primeiro. Navegações caem sempre no index.html.
async function doApp(request) {
  const cache = await caches.open(CACHE_APP);
  if (request.mode === 'navigate') {
    return (await cache.match('./index.html')) ?? fetch(request);
  }
  const salvo = await cache.match(request, { ignoreSearch: true });
  if (salvo) return salvo;
  const resp = await fetch(request);
  if (resp.ok) cache.put(request, resp.clone());
  return resp;
}

// Fontes: devolve o que tem e atualiza em segundo plano.
async function dasFontes(request) {
  const cache = await caches.open(CACHE_FONTES);
  const salvo = await cache.match(request);
  const rede = fetch(request)
    .then((resp) => { if (resp.ok || resp.type === 'opaque') cache.put(request, resp.clone()); return resp; })
    .catch(() => null);
  return salvo ?? (await rede) ?? Response.error();
}

// Imagens: ficam no cache depois de baixadas, até um limite. Passando dele,
// saem as usadas há mais tempo (cada foto tem uns 70 KB; 400 ≈ 28 MB).
const LIMITE_MIDIA = 400;

async function aparar(cache) {
  const chaves = await cache.keys(); // em ordem de inserção: as primeiras são as mais antigas
  await Promise.all(chaves.slice(0, Math.max(0, chaves.length - LIMITE_MIDIA)).map((k) => cache.delete(k)));
}

async function daMidia(request, event) {
  const cache = await caches.open(CACHE_MIDIA);
  const salvo = await cache.match(request);
  if (salvo) {
    // Usou de novo: vai para o fim da fila, para não ser a próxima a sair.
    const copia = salvo.clone(); // antes de entregar: depois o corpo já foi lido
    event.waitUntil(cache.delete(request).then(() => cache.put(request, copia)).catch(() => {}));
    return salvo;
  }
  try {
    const resp = await fetch(request);
    // <img> cross-origin chega como resposta opaca; dá pra guardar do mesmo jeito.
    if (resp.ok || resp.type === 'opaque') {
      event.waitUntil(cache.put(request, resp.clone()).then(() => aparar(cache)).catch(() => {}));
    }
    return resp;
  } catch {
    return Response.error(); // a tela troca pelo fallback no onerror da imagem
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    // A checagem de versão quer a lista da rede, não a que está no cache.
    if (url.pathname.endsWith('/data/versoes.json') && url.searchParams.has('rede')) {
      event.respondWith(fetch(request).catch(() => Response.error()));
      return;
    }
    event.respondWith(doApp(request));
  } else if (HOSTS_FONTES.includes(url.hostname)) {
    event.respondWith(dasFontes(request));
  } else if (request.destination === 'image' && HOSTS_MIDIA.includes(url.hostname)) {
    event.respondWith(daMidia(request, event));
  }
});
