<div align="center">
  <img src="docs/assets/logo.svg" alt="Vibe-Foco" width="660" />

  <h1>Vibe-Foco</h1>
  <p><strong>Party game auto-hospedado estilo Jackbox para sala de estar: 2 a 4 equipes, 1 TV passiva, celulares na mão e muita disputa!</strong></p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0ea5b7.svg" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/release-v3.2.0-f59e0b.svg" alt="v3.2.0" />
    <img src="https://img.shields.io/badge/node-%3E%3D22-10b981.svg" alt="Node 22+" />
    <img src="https://img.shields.io/badge/docker-multi--arch%20amd64%2Farm64-3b82f6.svg" alt="Docker Multi-Arch" />
    <img src="https://img.shields.io/badge/lang-pt--BR-f97316.svg" alt="Português BR" />
  </p>
</div>

---

## O que é o Vibe-Foco?

O **Vibe-Foco** é um jogo de festa em equipe auto-hospedado (inspirado em jogos clássicos de encontrar palavras em cenas ilustradas como *Focus* + a energia festiva de **Jackbox**):

- **Tela Principal na TV (`/tv` e `/tv-ancient`):** 100% passiva após abrir a sala, com escala proporcional independente de DPI (mesma proporção visual em 720p, 1080p e 4K), layout sem scroll ou cortes em qualquer tela, botão discreto de tela cheia (apenas ícone) e **zero controles de volume no app**. Inclui **Modo Performance da TV** (auto-ativado em Smart TVs e alternável em 1 clique pelo Anfitrião) e um cliente clássico dedicado **`/tv-ancient`** (ES5 + CSS3 puro) com **redirecionamento automático pelo próprio app** para Smart TVs antigas (ex.: Samsung Tizen 5.0 / Chrome 63), mantendo paridade completa (2–4 equipes, Votação Coletiva, pausa e lentes 2,5×).
- **Celulares (`/join/:code` e `/play/:code`):** Entram via QR Code ou código manual de 6 caracteres, escolhem ícone do aparelho, informam 1 ou mais nomes de jogadores compartilhando o aparelho e escolhem a equipe. O primeiro aparelho conectado vira o **Anfitrião** (insígnia estrela de xerife ⭐ — sem coroa), contando com um **tutorial rápido interativo (spotlight)** na primeira visita pelas abas **Equipes**, **Opções** e **Imagens** (reabrível pelo botão `?`), dica de tela cheia no celular (botão oculto automaticamente no iOS/WebKit sem suporte à Fullscreen API) e banner automático de atualização caso o servidor receba uma nova versão.
- **Painel Admin (`/admin`):** Isolado estritamente sob `/admin` e `/admin/api/*` para proteger facilmente com **Authelia no Nginx**. Organizado em **Sessões Ativas**, **Regras Padrão** (editor persistente em SQLite das regras da casa, visibilidade do rodapé na TV, duração da rodada, placar, pontuação por palavra, pool de letras e Modo Votação para novas salas), **Coleções & Imagens** (navegador por pastas com lightbox/renomeação/exclusão), **Fábrica de Imagens IA 4K** (Gemini em 2 etapas com revisão em staging) e **Cache de Miniaturas**.

---

## Destaques de Gameplay, Performance & Segurança

- **2 a 4 Equipes + Nomes e Cores Aleatórios:** salas começam com 2 equipes (`A` e `B`) e o Anfitrião pode adicionar ou remover até **4 equipes** (`C` e `D`) no Lobby. Cada equipe recebe uma cor única e um nome sorteado preservando o mesmo tom da sala (todos "legais" ou todos "bobos", sem misturar) usando um **gerador híbrido PT-BR com concordância de gênero/número** (mais de 3.500 combinações + nomes clássicos curados, sem repetir substantivo nem adjetivo). Na aba **Equipes**, o Anfitrião pode clicar em **🎲 Sortear nomes** preservando as cores escolhidas.
- **Modo Votação Coletiva (opt-in nas Opções e `/admin`):**
  - Quando ativado (exige **3+ aparelhos** e proporção máxima de **2:1 pessoas por aparelho**), substitui o julgamento individual do Anfitrião por **votação anônima coletiva**:
  - Durante a rodada, as palavras dos colegas da mesma equipe ficam **ocultas por padrão** (switch opcional para religar); após a triagem neutra de duplicatas pelo Anfitrião, palavras enviadas por todas as equipes são auto-confirmadas e as demais entram em **fila única embaralhada e 100% anônima** na TV (moderna e `/tv-ancient`), sem revelar equipe nem autor.
  - Todos votam (`✔️ Aprovado` ou `❌ Reprovado`) com barra de emojis puros embaixo — **exceto quem mandou a palavra** (original, duplicata/variante mesclada da mesma equipe ou co-autor de outra equipe em jogos de 3–4 equipes). Votantes podem trocar o voto até encerrar; maioria simples vence (empate = aprovação); fecha automaticamente com 100% dos votos, após **10s** ao atingir maioria matemática irreversível considerando todos os eleitores, ou no teto de **30s**.
  - **🔍 Apontamento ao vivo com Lentes de Aumento 2,5×:** durante toda a votação, a cena fica imediatamente clicável no celular de **todos** (autor e eleitores) — sem botão bloqueante nem troca de fase. Ao tocar na imagem, o pin aparece na TV após um pequeno atraso aleatório anti-sincronia (`1,2s–2,5s`) como uma **lente de aumento circular de 2,5×** limpa (aro dourado sem obstrução para o autor; aro preto compacto para chutes, sem sobreposição priorizando o autor e depois a ordem de chegada). Se o autor apontar nos últimos **5s**, a votação ganha automaticamente um bônus único de **+10s**.
  - **Pausa na Votação & Correção ao Vivo:** o Anfitrião pode **pausar/retomar** a votação a qualquer momento (véu opaco ocultando imagem, palavra e lentes na TV e celulares + pausa exata da música), **corrigir o texto ao vivo** (pausando o relógio e mantendo os votos) ou encerrar a palavra manualmente, seguindo depois para **Ajustes Finais** (`FINAL_TOUCHES`) → **Contagem / Colisões** (`SCORING`).
- **Pontuação configurável (Partida & Palavra):**
  - **Placar entre rodadas:** **Pontos Acumulados** (`total_points`) ou **Vitórias de Rodada** (`round_wins`, +1 vitória para a equipe — ou co-vencedoras em 3–4 equipes — que mais pontuar na rodada).
  - **Pontuação por palavra:** **Padrão `1×0`** (palavra única `+1`, colisão entre equipes `0`) ou **Focus Clássico `5×1`** (palavra única `+5`, colisão `+1` para cada equipe participante da colisão).
- **Pool de Letras & Regras da Casa Editáveis (Admin + Anfitrião):**
  - O administrador define globalmente em `/admin` as configurações padrão de novas salas (regras da casa, exibição do rodapé na TV, duração da rodada, modos de placar/pontuação, letras permitidas no sorteio e Modo Votação, salvos em SQLite com botão **Restaurar padrão de fábrica**).
  - Na aba **Opções**, o Anfitrião pode personalizar o **seletor de letras** (padrão 23 letras sem `K/W/Y`, podendo excluir letras como `Z` ou `V`) e editar as regras da casa (1 por linha, salvas no `localStorage` do aparelho, com botão **Restaurar padrão** voltando para o padrão do Admin).
- **Coleções por pastas + Downsample & Preload 4K:** subpastas em `/data/images` aparecem como coleções (com `Coleção-de-Demonstração` padrão e coleção artificial `Imagens Avulsas` para arquivos soltos). O servidor gera variantes WebP/JPEG (`thumb`, `eco`, `hd`, `uhd`, `original`), e o modo `Auto` da TV escolhe a resolução **exclusivamente pelo viewport da TV** (mantendo 4K em TVs 4K mesmo antigas, com pré-carregamento progressivo e janela reduzida em baixa RAM).
- **Normalização inteligente & teclado ágil no celular:** acentos e hífens são normalizados (`árvore` vale para `A`; `água` = `agua`; `guarda-chuva` = `guarda chuva`). Enviar uma palavra (ou tentar repetir uma já enviada) mantém o teclado virtual aberto sem perder o foco do campo, com ajuste automático via `visualViewport`.
- **Pausa à prova de trapaça:** quando o anfitrião pausa (em `PLAYING` ou na Votação Coletiva), a imagem desaparece da TV, a música pausa exatamente onde está (retomando do mesmo segundo ao despausar) e o servidor zera as listas de palavras / oculta a palavra em julgamento para **todos** os celulares — inclusive o do anfitrião.
- ***Grace Time* de 5 segundos:** ao zerar o timer, quem estava com o campo vazio bloqueia na hora; quem já digitava tem 5s extras para concluir e enviar aquela única palavra.
- **Triagem PT-BR em 2 estágios (`TRIAGE`) + Apuração (`REVIEW`) + *Final Touches*:**
  - *Estágio 1A (Mesma Equipe):* detecta plurais, diminutivos/aumentativos, compostos e erros de digitação dentro da mesma equipe (`roda` vs `rodinha`).
  - *Estágio 1B (Entre Equipes):* compara variantes parecidas entre equipes (`roda` vs `roda da bicicleta`) somente após o fim da rodada, sem vazar palavras durante o jogo.
  - Na TV (`TvReview` e `/tv-ancient`), a imagem permanece em destaque vertical completo enquanto as listas das 2 a 4 equipes ficam **empilhadas verticalmente** (expandindo a equipe em apuração no modo clássico). Selos são puramente ícones (`✓`, `✕`, `✨`, `🔗`, `⏱`), com quebra de linha / ping-pong para palavras longas e auto-scroll acompanhando a palavra em destaque.
  - Durante triagem e apuração, não-anfitriões disparam **reações em emojis puros estilo Google Meet** (`😂`, `👏`, `🤡`, `🤬`, `🔥`, `😱`, `🧠`, `💩`) sem texto, moldura ou autor.
- **Prêmios ricos & vitrine com auto-scroll / paginação:** além dos MVPs (`🏆 MVPs da Rodada` unificado para 2–4 equipes, mais pontuadas, mais digitadas, digitador mais rápido/lento por CPS), o jogo premia *Aurélio*, *No Apagar das Luzes*, *Mentes Conectadas*, *Ímã de Colisões*, *Mais Polêmico*, *Queridinho da Plateia*, *Eco da Equipe* e mais — pausando primeiro nos MVPs e depois rolando suavemente (ou paginando a cada 5,5s no Modo Performance / `/tv-ancient`).
- **Áudio estável para TV:** 11 efeitos sonoros pré-decodificados via Web Audio API (`AudioBuffer`, polifonia ilimitada e <5 ms de latência) + trilha dinâmica embaralhada de `/data/audio/{lobby,round}` (20+20 faixas instrumentais CC BY 4.0) tocando em um único `<audio>` persistente, com aviso discreto para desbloquear caso o navegador bloqueie autoplay após `F5`.
- **Persistência SQLite + Adoção de Sessão Órfã + Desmantelar Sala:** sobrevive a recarregamentos, troca de celular (com *Forçar Retomada*) e restart do container; ao final da partida o Anfitrião pode reiniciar a sala mantendo todos conectados ou **desmantelar a sala**.
- **Segurança para subdomínio público:** código de 6 caracteres sem ambiguidade (`0/O/1/I/L` excluídos), *rate-limit* por IP/socket, teto de salas, TTL automático (4h), tokens criptográficos de 256 bits, Helmet/CSP, CORS restrito e container `non-root`.

---

## Início Rápido com Docker (Produção)

### 1. Usando a imagem publicada no GitHub Container Registry (GHCR)

```bash
# Crie as pastas persistentes
mkdir -p data/images data/audio

# Configure o .env a partir do exemplo
cp .env.example .env
# Edite APP_ORIGIN=https://foco.seudominio.com

# (Opcional) Baixe as 40 faixas instrumentais CC BY 4.0 normalizadas (-16 LUFS)
node scripts/download-bgm.mjs --out ./data/audio

# Suba o container (escuta em 127.0.0.1:3000 pronto para Nginx)
docker compose up -d
```

> Na primeira inicialização, se `./data/images` estiver vazia, o container popula automaticamente as **12 cenas 4:3 padrão** dentro de `Coleção-de-Demonstração`. Para adicionar coleções próprias, crie subpastas em `./data/images` (ou use a **Fábrica de Imagens IA** no `/admin`) e clique em **Recarregar Imagens**.

### 2. Build local via Docker Compose

```bash
docker compose -f docker-compose.dev.yml up --build
```

Acesse `http://localhost:3000`.

---

## Desenvolvimento Local

Pré-requisitos: **Node.js 22+** e **pnpm 11+**.

```bash
# Instalar dependências
pnpm install

# Compilar o pacote compartilhado e rodar servidor + Vite em modo dev
pnpm --filter @vibe-foco/shared build
pnpm dev
```

- Frontend (Vite com hot-reload): `http://localhost:5173`
- Backend (Fastify + Socket.IO): `http://localhost:3000`
- Modo TV Clássico (Chrome 63 / Tizen 5.0): `http://localhost:3000/tv-ancient`
- Painel Admin: `http://localhost:5173/admin`
- Créditos & Licenças: `http://localhost:5173/credits`

---

## Variáveis de Ambiente

| Variável | Padrão | Descrição |
| :--- | :--- | :--- |
| `PORT` | `3000` | Porta HTTP/WS interna do servidor |
| `HOST` | `0.0.0.0` | Interface de bind no container |
| `NODE_ENV` | `production` | `development`, `production` ou `test` |
| `APP_ORIGIN` | `http://localhost:5173` | Origem pública permitida no CORS/Socket.IO (aceita múltiplas separadas por vírgula) |
| `TRUST_PROXY` | `1` | Quantidade de proxies confiáveis na frente (`1` para Nginx local) |
| `DATA_DIR` | `/data` | Diretório persistente do banco SQLite (`vibe-foco.db`) |
| `IMAGES_DIR` | `/data/images` | Diretório montado contendo as pastas/coleções de imagens 4:3 |
| `AUDIO_DIR` | `/data/audio` | Diretório opcional com subpastas `lobby/` e `round/` para playlists BGM embaralhadas |
| `IMAGE_CACHE_DIR` | `/data/cache/images` | Cache persistente das variantes WebP/JPEG (`thumb`, `eco`, `hd`, `uhd`) |
| `FACTORY_DIR` | `/data/factory` | Diretório de staging e metadados da Fábrica de Imagens IA |
| `ENABLE_IMAGE_WARMUP` | `true` | Gera o cache de miniaturas e downsamples em segundo plano ao iniciar/recarregar |
| `ROOM_TTL_HOURS` | `4` | Horas de inatividade antes de expirar e remover uma sala automaticamente |
| `MAX_CONCURRENT_ROOMS` | `20` | Teto global de salas simultâneas (anti-abuso) |
| `MAX_DEVICES_PER_ROOM` | `30` | Limite de aparelhos por sala |
| `ADMIN_PASSWORD` | *(vazio)* | Senha interna **opcional** para `/admin`. Deixe vazio se protegido por Authelia no Nginx |
| `GEMINI_API_KEY` | *(vazio)* | Chave da API do Google Gemini para habilitar a Fábrica de Imagens IA 4K no `/admin` |
| `GEMINI_API_KEY_FILE` | *(vazio)* | Caminho opcional para arquivo contendo a chave Gemini (ex.: `/run/secrets/gemini_api_key`) |
| `GEMINI_TEXT_MODEL` | `gemini-4-neon` | Modelo Gemini de texto usado pelo roteirista denso PT-BR da Fábrica IA |
| `GEMINI_IMAGE_MODEL` | `gemini-nano-banana-3` | Modelo Gemini de geração de imagem 4K da Fábrica IA |

---

## Testes Automatizados

```bash
# Qualidade estática e build
pnpm lint && pnpm typecheck && pnpm build

# Testes unitários + integração com cobertura V8 (19 suítes, 137 testes)
pnpm test:coverage

# Testes End-to-End (Playwright: 8 cenários em 4 specs)
pnpm test:e2e
```

---

## Documentação Adicional

- [PROJECT.md](PROJECT.md) — Especificação completa de regras, interface e decisões do projeto.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Arquitetura, diagrama de estados (FSM com `TRIAGE`, Votação Coletiva e Pausa), cache de imagens, `/tv-ancient`, áudio e modelo de segurança.
- [docs/PROTOCOL.md](docs/PROTOCOL.md) — Referência completa de endpoints públicos, `/admin/api/*` (incluindo Regras Padrão e Fábrica IA) e eventos Socket.IO.
- [docs/DEPLOY_NGINX_AUTHELIA.md](docs/DEPLOY_NGINX_AUTHELIA.md) — Receita passo a passo para **Debian + Nginx + Certbot + Authelia** trancando `/admin`, segredos protegidos e nota sobre iCloud Private Relay / WebSockets.
- [docs/TESTING.md](docs/TESTING.md) — Guia das 3 camadas de testes (unitários, integração e Playwright E2E).
- [docs/ASSETS.md](docs/ASSETS.md) — Coleções em pastas, downsample WebP, Fábrica IA 4K, playlists dinâmicas de áudio e logotipo SVG.
- [CREDITS.md](CREDITS.md) — Créditos do projeto, das 40 trilhas instrumentais (Kevin MacLeod — CC BY 4.0), bibliotecas open source e instruções do script `scripts/download-bgm.mjs`.

---

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](LICENSE) para mais detalhes.
