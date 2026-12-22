# Quaver Web Player

Player web para mapas **`.qp` do Quaver** (4K e 7K) com interface que segue o cliente nativo: tema escuro plano (`#181818`), fundo `triangles.png`, bordas ciano de 1px, fonte Inter, ícones/texturas/logo oficiais do [Quaver.Resources](https://github.com/Quaver/Quaver.Resources).

Feito em um único [`index.html`](./index.html) com **Vanilla JavaScript + Canvas 2D + Web Audio API**. JSZip e js-yaml são carregados via CDN (jsDelivr, com fallback automático para unpkg/cdnjs).

**Live:** https://quaver.lunai.monster/ · **Código:** https://github.com/xyztavo/quaver-web

## Como rodar

```bash
node dev-server.mjs          # http://localhost:5173/
node dev-server.mjs 8080     # outra porta
```

O servidor é estático, sem dependências npm, com `Cache-Control: no-store`. Ele expõe também o proxy **`/api/pack`**, necessário para o download direto dos mapas da comunidade (veja abaixo).

> Abrir o `index.html` diretamente (`file://`) ou hospedar só como arquivos estáticos funciona para mapas oficiais, skins e `.qp` locais. Sem um proxy equivalente a `/api/pack`, os mapas da comunidade aparecem como **SITE ONLY** e abrem no site do Quaver. Em produção (`quaver.lunai.monster`) o endpoint é servido pelo Worker em `cloudflare/worker.mjs`.

### Deploy (Cloudflare)

```bash
node cloudflare/deploy.mjs
```

O script monta um build temporário com `index.html`, `cloudflare/worker.mjs` e `wrangler.jsonc`, e roda `wrangler deploy`. O Worker serve os arquivos estáticos pelo binding `ASSETS` e responde `/api/pack` com o proxy de Range para os pacotes públicos (o domínio customizado `quaver.lunai.monster` está configurado como rota).

## Telas

- **HOME** — menu vertical estilo nativo (`SINGLE PLAYER`, `DOWNLOAD SONGS`, `SKINS`, `OPTIONS`, `SOURCE CODE`), logo oficial e atalhos.
- **MAPS** — song select no layout nativo em duas colunas, com animações:
  - **Barra superior**: artista/título, dificuldade selecionada, modo, duração, BPM, LNs %, NPS e contagem de mapas; busca e filtros de modo, origem e ordenação.
  - **Lista à direita**: rows com banner no estilo nativo (a row selecionada expande ~50 px com easing, banner acende, hover overlay, scroll suave OutQuint). Clicar numa row (ou `Enter`) seleciona; clicar de novo / `Enter` de novo desliza para o painel de **dificuldades** (transição de 450 ms), com rating colorido, notas, LNs, BPM, duração, NPS e selo de disponibilidade. Clicar na dificuldade selecionada / `Enter` inicia o mapa; `Esc` volta.
  - **Painel esquerdo**: `LEADERBOARD` com o ranking **Global real** da API do Quaver para o chart selecionado (top 12: grade, avatar, país, score, accuracy, rating) e `PERSONAL BEST` com o melhor score local salvo no navegador. O botão `VIEW MAP` alterna para o painel de prévia do mapa (banner, descrição, mapper, disponibilidade e controls de preview).
  - **Preview automático em loop**: ao clicar/selecionar qualquer música, o preview de áudio oficial toca sozinho em loop (com troca suave ao mudar de mapa) e para ao sair do song select ou iniciar o jogo. O botão `PLAY PREVIEW`/`STOP PREVIEW` pausa/retoma manualmente.
  - **Type-to-search**: começar a digitar em qualquer lugar do song select já foca a busca e pesquisa automaticamente; `/` foca a busca. `Load more` acrescenta apenas as novas linhas, sem repetir a animação de entrada.
  - **Oficiais**: 11 mapsets padrão do Quaver (4K/7K, 8 dificuldades cada), com download automático do `Quaver.Resources` (jsDelivr/raw).
  - **Comunidade**: catálogo ao vivo da API v2 oficial (`api.quavergame.com`), com busca, filtro 4K/7K, origem, ordenação (mais jogados, recentes, antigos, A–Z) e scroll infinito.
  - **Biblioteca local**: qualquer `.qp` arrastado para a janela entra na lista e toca na hora (sem botão de upload).
- **SKINS** — seção com abas **Official noteskins** (**Circle** padrão — círculos ciano nas faixas externas e brancos nas duas faixas do meio no 4K —, **Bar** e **Arrow**, baixadas do `Quaver.Resources`) e **Community skins** (**Quixotic**, **Log-Skin** e **mach2**, carregadas dos repositórios GitHub dos autores, com links para as páginas originais na Steam Workshop). Tudo é cacheado no `localStorage`, aplicado imediatamente no gameplay, com preview 4K/7K e fallback procedural se o download falhar.
- **OPTIONS** — velocidade de scroll de **10 a 100** (padrão **25**), offset de áudio, volume, auto-pausa ao perder foco, além de remapeamento de teclas por modo (com detecção de duplicatas e restaurar padrão). Navegação por teclado: `↑`/`↓` escolhem o slider, `←`/`→` ajustam o valor (o mouse/drag também funciona), `Esc` fecha.
- **RESULTS** — tela de resultados **Overview** no layout nativo do Quaver: header com banner do mapa, avatar, música/dificuldade/mapper, grade grande e abas; linha de metadados; painel de score (Max Combo, Accuracy, Performance Rating, Ranked Accuracy, Ratio); gráfico de julgamentos com barras e contadores animados (1 s, OutQuint); estatísticas (Mine Miss, Mean, Std. Dev); seletor de gráfico **Deviance / Accuracy / Health / Rating** desenhado em canvas com as mesmas cores, gridlines e áreas do cliente nativo; e footer com `BACK`, `OPTIONS` e `RETRY MAP`.

## Download dos mapas da comunidade

A API pública do Quaver não permite baixar `.qp` de terceiros sem sessão do site. Para contornar isso sem login, o app usa os **pacotes públicos "All Ranked"** (playlist #1297 no site do Quaver, hospedados no Google Drive):

| Pacote | Tamanho |
| --- | --- |
| 4K Part 1–4 | ~4,8 GB cada |
| 7K | ~4,8 GB |

- O app lê apenas o **diretório central** de cada ZIP (via HTTP Range) e monta um índice local com **3.827 mapset IDs** únicos (`<mapsetId> - <mapId>.qp`), cacheado no `localStorage`.
- Ao tocar um mapa marcado **DIRECT**, baixa apenas o trecho do `.qp` selecionado usando Range + `DecompressionStream('deflate-raw')` (com fallback JSZip) através de `/api/pack` — o Google Drive bloqueia requisições cross-origin do navegador, por isso o proxy é necessário.
- Mapas novos que ainda não entraram nos pacotes (ou unranked) aparecem como **SITE ONLY**: o botão vira **OPEN SITE ↗** e abre a página do mapa em `quavergame.com`. Depois de baixar o `.qp` por lá, basta arrastá-lo para esta janela.
- **LOGIN WITH STEAM**: abre um diálogo explicando o fluxo e oferece o link `https://quavergame.com/login/steam` para baixar os mapas restantes no site oficial (não há OAuth próprio; o Quaver exige a sessão do site para downloads).

Ao publicar em hospedagem estática (ex.: Cloudflare Pages), replique `/api/pack` como um Worker/Function para manter o download direto funcionando em produção.

## Controles padrão

| Modo | Teclas |
| --- | --- |
| 4K | `D` `F` `J` `K` |
| 7K | `S` `D` `F` `Space` `J` `K` `L` |

**Home:** `↑`/`↓` (ou `←`/`→`) escolhem `SINGLE PLAYER`, `DOWNLOAD SONGS`, `SKINS`, `OPTIONS` ou `SOURCE CODE`; `Enter` ativa.

**Song select:** `↑`/`↓` (ou `←`/`→`) navegam, `Enter` abre as dificuldades / inicia a selecionada, `Esc` volta um nível (dificuldades → mapsets → preview → home), começar a digitar em qualquer lugar pesquisa na hora (ou `/` foca a busca), `VIEW MAP` alterna a prévia.

**Jogo:** `Esc` pausa/retoma. O menu de pausa é o nativo do Quaver (`pause-background.png` + botões `CONTINUE` / `RETRY` / `BACK`): `↑`/`↓` escolhem, `Enter` confirma, `Esc` continua, `` ` `` (Backquote) reinicia. Hover do mouse também seleciona e clica.

**Options:** `↑`/`↓` mudam o slider selecionado, `←`/`→` ajustam o valor, `Esc` fecha.

**Resultados:** `Enter` joga de novo (Retry), `Esc` volta ao song select; o dropdown `Graph:` alterna entre os quatro gráficos.

Tudo (velocidade, offset, volume, skin, teclas, auto-pausa e melhores scores locais) fica salvo no `localStorage`.

## Regras e engine

- **Relógio**: `songTimeMs = (audioContext.currentTime - startTime) * 1000`, com `decodeAudioData`, 2 s de preparação, pausa/retomada reancorando o `AudioContext` e auto-pausa ao perder foco/aba.
- **Julgamentos (Quaver Standard)**: Marvelous ±18 ms · Perfect ±43 ms · Great ±76 ms · Good ±106 ms · Okay ±127 ms · Miss >127 ms. Long notes valem 2 julgamentos, com janelas de release 1,5× e segurar até o fim garante pelo menos Good.
- **Score/accuracy**: fórmulas do `ScoreProcessorKeys` (score máximo 1.000.000 com multiplicador de combo; pesos de accuracy 100 / 98,25 / 65 / 25 / −100 / −50, piso em 0%).
- **Render**: pista centralizada 4K/7K, downscroll, notas e LN heads/caudas, receptores com texturas nativas da skin ativa, background com dim, HUD nativo (score, rating, grade, accuracy, KPS, combo, julgamento, health bar, tempo decorrido/restante).
- **Hitsound**: som de acerto nativo (`Quaver.Resources/SFX/Gameplay/sound-hit.wav`) tocado bem baixo (ganho fixo de 0.08) a cada nota acertada; falhas e releases de LN não disparam o som.
- **Performance**: 60 FPS estáveis (testado a 1440×900 em DPR 1/2 e 1920×1080).

## Estrutura

```
quaver-web/
├── index.html              # app completo (HTML + CSS + JS embutidos)
├── dev-server.mjs          # servidor local estático + proxy Range /api/pack
├── cloudflare/
│   ├── worker.mjs          # Worker: assets estáticos + /api/pack em produção
│   └── deploy.mjs          # stage + `wrangler deploy`
├── .gitignore
└── README.md
```

Produção: https://quaver.lunai.monster (Worker `quaver-web`; fallback `quaver-web.gustavocluna81.workers.dev`).

## Créditos

Projeto fan-made, sem afiliação com a Quaver Team. Quaver é open-source (MPL-2.0). Mapas oficiais, skins oficiais, texturas, sons e ícones pertencem a [Quaver.Resources](https://github.com/Quaver/Quaver.Resources); mapas da comunidade pertencem aos seus criadores e são listados pela API pública do Quaver.

Community skins: [Quixotic](https://github.com/danatationn/Quixotic) por danatationn (WTFPL · [Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3119237347)); [Log-Skin](https://github.com/lowgain/log-skin) por lowgain; [mach2](https://github.com/prank855/mach2) por prank855 ([Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=2551597268)). Créditos e licenças pertencem aos respectivos autores.
