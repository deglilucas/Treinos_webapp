# Pulse

PWA pessoal de treino de academia. HTML/CSS/JS puro (ES modules, sem build),
dados 100% locais em IndexedDB, funciona offline e roda no GitHub Pages.

## Visual

O visual segue o design system Pulse: tokens semânticos (`--bg`, `--surface`, `--ink`,
`--primary`, `--accent`, `--link`…) em `css/tokens.css`, dois temas (Claro e Noite) e
cor chapada com contorno de 2px. O tema segue o do aparelho; Ajustes > Aparência fixa um.
Regras importantes: o coral (`--accent`) é só para iniciar ou continuar treino, e coral em
texto ou barra usa `--accent-strong`. Nunca escreva hex em CSS de tela.

## APK Android (Capacitor)

O mesmo código web vira um app Android com o Capacitor (`io.github.deglilucas.pulse`).
Não se constrói o APK no computador: o workflow `.github/workflows/apk.yml` faz isso.

- Push na `main` com uma versão nova no topo de `data/versoes.json`: o workflow compila, assina
  e publica o release `v<versão>` com o arquivo `pulse.apk`. O `versionName` e o `versionCode`
  saem do número da versão (`1.9.0` vira `10900`).
- Push em branch `claude/**`: só confere que o build funciona (artefato de teste, sem release).
- No app, Ajustes > Verificar atualizações lê o último release; Atualizar agora baixa o `pulse.apk` dentro do app
  (só de `github.com/deglilucas/Treinos_webapp/releases/download/`) e abre o instalador do Android. Precisa da
  permissão "instalar apps desconhecidos" para o Pulse, que o app pede na primeira vez.
- A chave de assinatura fica nos segredos do repositório (`PULSE_KEYSTORE_BASE64`,
  `PULSE_KEYSTORE_PASSWORD`, `PULSE_KEY_ALIAS`, `PULSE_KEY_PASSWORD`). Nunca no código.
  Quem perde a chave não consegue mais publicar atualizações que instalem por cima.

### Treino com a tela bloqueada (APK)

A página continua sendo a dona das regras e do banco: `js/lib/treino-motor.js` (script comum, o mesmo
que o service worker usa) descobre a fase do treino, e `js/lib/treino-nativo.js` manda essa fase ao
plugin nativo `PulseTreino` (`android/.../PulseTreinoPlugin.java`). O `TreinoService.java` é um
serviço em primeiro plano que mostra a notificação com botões e contagem, marca alarmes exatos
(`AlarmManager`) e toca os bipes (`Bipes.java`, canal de alarme ou de mídia, abaixando a música).
O toque num botão volta para a página por `window.__pulseNativo.acao(...)`, que grava no banco e manda
a fase seguinte. Com o app à vista quem avisa é a página (Web Audio), e o lado nativo fica quieto.
Se o app for fechado nos recentes, o serviço encerra: sem a página não há como gravar séries.

Dentro do APK não há service worker (os arquivos vão no pacote): `js/lib/plataforma.js` detecta
o ambiente. Para rodar o Capacitor localmente é preciso Node 24. `npm run sync` copia o web para
`www/` e atualiza o projeto em `android/`.

## Rodando local

Qualquer servidor estático serve (service worker exige `http://localhost` ou HTTPS):

```sh
npx http-server -c-1 .
```

## Publicando no GitHub Pages

O workflow `.github/workflows/pages.yml` publica a cada push na `main`
(Settings → Pages → Source: *GitHub Actions*). Todos os caminhos são relativos,
então funciona em `usuario.github.io/Treinos_webapp/`.

No deploy, o `VERSAO` do `sw.js` vira o hash do commit, então o cache offline
se renova sozinho. Arquivo novo do app precisa entrar em `APP_SHELL`. O app
mostra "Nova versão disponível" quando o service worker novo assume.

## Versões e novidades

O número de versão e o histórico ficam em `data/versoes.json` (a mais nova
primeiro, com `versao`, `data` e `itens` em linguagem de usuário). **Toda mudança
que chega à `main` adiciona uma entrada no topo** (1.x.0 para novidade, 1.x.y
para correção). Em Ajustes > Sobre o app mostra a versão em uso e o botão
"Verificar atualizações", que busca o `versoes.json` da rede (o service worker
deixa passar o pedido com `?rede`) e, se houver versão nova, lista o que mudou e
atualiza. Depois de atualizar, um aviso leva à tela Novidades
(`#/ajustes/novidades`).

## Estrutura

```
index.html            shell do app (tabbar + área das telas)
manifest.json         instalação como app
sw.js                 cache offline: app shell, fontes e imagens
sw-treino.js          notificação do treino com botões (importado pelo sw.js)
css/tokens.css        tokens do design system Pulse (temas claro e noite) + áreas seguras
css/app.css           componentes e telas
icons/                ícones do app (svg + png), vindos do design system
img/                  símbolo do logo (claro e noite)
fonts/                Plus Jakarta Sans (variável, OFL), embutida para funcionar offline
js/lib/treino-motor.js regras do treino (banco, fase, ações), compartilhadas pelo SW e pelo APK
js/lib/treino-nativo.js ponte página ⇄ serviço nativo do Android
js/lib/plataforma.js navegador ou APK, e acesso aos plugins nativos
js/lib/tema.js        tema automático/claro/noite (config `tema` + espelho no localStorage)
js/app.js             boot: abre banco, seed, rotas, service worker
js/router.js          rotas por hash (#/inicio, #/treinar/...)
js/db/schema.js       esquema e migrações do IndexedDB
js/db/db.js           helpers de transação
js/db/biblioteca.js   biblioteca de exercícios (~225, pt-BR, com apelidos)
js/db/seed.js         grava a biblioteca e os treinos A/B/C iniciais
js/db/repo.js         consultas e ciclo de vida da sessão
js/lib/timer.js       timers por timestamp
js/lib/alerta.js      bipe do alvo e contagem dos últimos segundos do descanso
js/lib/versao.js      versão em uso, checagem e aplicação de atualização
data/versoes.json     histórico de versões (fonte do número de versão)
js/lib/preferencias-descanso.js  bipe e início automático (chaves em `config`)
js/lib/datas.js       datas locais em 'YYYY-MM-DD' e rótulos pt-BR
js/lib/midia.js       imagens de execução com fallback
js/db/imagens.js      imagem de cada exercício da biblioteca
data/catalogo.json    catálogo online (free-exercise-db, 876 exercícios)
js/ui/                ícones SVG e utilidades de DOM
js/screens/           uma tela por arquivo
```

## Backup

Em Ajustes > Backup o app baixa um `treinos-backup-AAAA-MM-DD.json` com tudo. O
arquivo tem `resumo`, `leitura` (treinos, histórico e medidas com nomes e datas
legíveis, só para conferir) e `dados` (os registros do banco, que são o que a
importação lê). Importar apaga tudo e grava o conteúdo de `dados`; backups
antigos, sem `leitura`, continuam valendo.

## Modelo de dados

| store | campos | índices |
|---|---|---|
| `exercicios` | id, nome, apelidos[], grupo_muscular, equipamento, tipo_registro (`peso_reps`\|`tempo`), ativo, duracao_alvo?, personalizado?, nome_en?, imagem_id?, catalogo_id? | grupo_muscular, equipamento |
| `treinos` | id, nome, sigla, ordem | ordem |
| `treino_exercicios` | id, treino_id, exercicio_id, ordem, series, descanso_padrao, duracao_alvo? | treino_id, exercicio_id |
| `sessoes` | id, treino_id, data, hora_inicio, hora_fim, status (`em_andamento`\|`concluida`), pausado_em, tempo_pausado_ms, descanso_inicio, descanso_duracao_ms | data, status, treino_id |
| `series_registradas` | id, sessao_id, exercicio_id, numero_serie, peso, reps, duracao, registrada_em | sessao_id, exercicio_id |
| `medidas_corporais` | id, data, peso_corporal, medidas{} | data |
| `config` | chave, valor | — |

`data` é sempre a data local `YYYY-MM-DD`; horários são epoch em ms.

## Timers

Nenhum timer conta tempo. A sessão guarda `hora_inicio`, `pausado_em`,
`tempo_pausado_ms` e `descanso_inicio`; o valor exibido é sempre calculado a
partir de `Date.now()`. O `setInterval` só redesenha a tela, e ela também é
redesenhada ao voltar do segundo plano (`visibilitychange`/`pageshow`). Como
tudo fica no IndexedDB, o cronômetro sobrevive até ao app ser fechado.

Nenhuma fase termina sozinha. Série de tempo e descanso contam o tempo que
passou e apitam quando cruzam o alvo, que é só referência. Toda série
terminada abre um descanso, inclusive entre exercícios; só a última do treino
não abre, e o app pergunta se quer concluir. O descanso vai até o toque em
"Iniciar série" (ou até registrar a próxima) e a duração real fica em
`descanso_seg` da série que o abriu.

A ordem dos exercícios é livre. Na tela do treino, abas numeradas mostram
quais já foram concluídos e qual está em foco; tocar numa aba mostra aquele
exercício (aparelho ocupado, por exemplo). O foco fica em `sessao.item_atual`
e a próxima série, na tela e na notificação, é a primeira pendente a partir
dele, seguindo a ordem do treino e voltando ao começo. Ao terminar um
exercício o foco passa para o próximo que ainda tem série.

O timer de descanso é opcional. Ao iniciar o treino (Início ou Treinar) há um
interruptor "Timer de descanso" que lembra a última escolha; desligado, o
treino fica em `sessao.sem_descanso` e nenhuma série abre descanso (nem pela
notificação), só carga e repetições. Dá para ligar ou desligar também no
menu do treino.

Duas preferências globais do descanso ficam em Ajustes (e no menu do treino),
guardadas em `config`: `bipe_descanso` (um bipe por segundo nos últimos 5 s) e
`descanso_auto` (ao chegar no alvo, o descanso faz sozinho o "Iniciar série").
O volume dos bipes do app (`volume_bipe`, 10 a 100) também é ajustável em Ajustes;
o som da notificação segue o volume de notificações do sistema.
O início automático só vale se o alvo for cruzado com o app à vista (ou pela
notificação, com o app em segundo plano); se o app estava congelado e perdeu o
alvo, o descanso continua esperando o toque.

## Notificação do treino

Ativada em Ajustes (ou no convite do primeiro treino). Com um treino rodando e
o app em segundo plano, o service worker (`sw-treino.js`) mostra a fase atual
com um botão: no descanso, **Iniciar série**; numa série, **Concluir série**
(registra com o que está digitado na tela, ou com a sugestão); com todas as
séries feitas, **Concluir treino**. O exercício muda sozinho quando as séries
dele acabam. Ele lê e grava
direto no IndexedDB, seguindo as mesmas regras da tela, e avisa o app para
redesenhar quando você volta. Os avisos vêm pela notificação, com som e
vibração, enquanto o navegador deixa o SW acordado (uns 5 minutos): no alvo
e, se o bipe estiver ligado, 5 s antes ("Descanso acabando"). Com o início
automático, no alvo o SW faz o "Iniciar série" e mostra a série seguinte. Feito
para Android/Chrome; no iPhone a notificação não tem botões.

## Imagens e catálogo online

As imagens vêm do [free-exercise-db](https://github.com/yuhonas/free-exercise-db)
(domínio público): duas fotos por exercício, início e fim do movimento, que
alternam na visão grande. `js/db/imagens.js` liga cada exercício da biblioteca
à sua imagem; qualquer exercício pode trocar a imagem pelo catálogo
(`imagem_id`). As fotos vêm de `raw.githubusercontent.com` e o service worker
guarda cada uma no cache `treinos-midia` na primeira vez, então depois abrem
offline. Sem imagem, aparece o ícone com o nome.

O catálogo online (`data/catalogo.json`, gerado a partir do free-exercise-db)
tem os 876 exercícios da base com grupo e equipamento já convertidos. A busca
entende termos em português (`js/lib/traducao.js`) e dá pra importar com outro
nome, direto para um treino.

Ícone de engrenagem baseado no [Lucide](https://lucide.dev) (ISC).
