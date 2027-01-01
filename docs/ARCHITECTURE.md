# Arquitetura & Segurança — Vibe-Foco

## Visão Geral

O **Vibe-Foco** é um monolito TypeScript organizado em workspaces `pnpm` (`packages/shared`, `packages/server`, `packages/client`) empacotado em um único container Docker multi-arch (`node:22-alpine`, `linux/amd64` + `linux/arm64`, usuário `non-root`).

```mermaid
flowchart LR
    TV["TV Moderna (/tv) ou Antiga (/tv-ancient)"] -->|HTTPS / WSS| NGINX["Nginx Debian + Certbot"]
    PHONES["Celulares (/join, /play)"] -->|HTTPS / WSS| NGINX
    ADMIN["Admin (/admin)"] -->|HTTPS| NGINX
    NGINX -->|"auth_request"| AUTHELIA["Authelia (/admin)"]
    NGINX -->|"127.0.0.1:3000"| APP["Container Vibe-Foco"]
    subgraph APP_INNER["Fastify + Socket.IO + SQLite"]
        HTTP["REST + SPA + /tv-ancient + Redirect UA + Helmet/CORS"]
        WS["Socket.IO Gateway + RateLimiter"]
        ENG["GameRoomEngine (FSM + 2–4 Equipes + Triagem PT-BR + Votação + Prêmios)"]
        DB["SQLite WAL (/data/vibe-foco.db)"]
        IMG["ImageCatalog + ImageProcessor WebP (/data/images & /data/cache)"]
        AUD["AudioCatalog HTTP Range (/data/audio)"]
        FAC["ImageFactoryService + Gemini API (/data/factory)"]
        HTTP --> ENG
        WS --> ENG
        ENG --> DB
        HTTP --> IMG
        HTTP --> AUD
        HTTP --> FAC
        FAC --> IMG
    end
    APP --- APP_INNER
```

## Máquina de Estados da Sala (FSM)

Todas as transições acontecem exclusivamente em `packages/server/src/engine/gameEngine.ts` (funções puras e determinísticas), com apoio de `wordSimilarity.ts` (triagem PT-BR) e `awards.ts` (prêmios por rodada e partida), suportando dinamicamente de **2 a 4 equipes** (`activeTeamIds`, `RoomTeamsMap`):

```mermaid
stateDiagram-v2
    [*] --> LOBBY
    LOBBY --> ROUND_PREP : host:startMatch (>=1 por equipe ativa, >=1 imagem)
    ROUND_PREP --> COUNTDOWN : host:startCountdown
    COUNTDOWN --> PLAYING : fim do countdown (3s)
    PLAYING --> PAUSED : host:pauseRound
    PAUSED --> PLAYING : host:resumeRound
    PLAYING --> GRACE_PERIOD : fim do timer
    GRACE_PERIOD --> TRIAGE : fim dos 5s (se houver pares similares 1A/1B)
    GRACE_PERIOD --> REVIEW : fim dos 5s (se >=1 palavra pendente, sem triagem)
    GRACE_PERIOD --> FINAL_TOUCHES : fim dos 5s (se todas auto-confirmadas)
    GRACE_PERIOD --> INTER_ROUND : fim dos 5s (se 0 palavras)
    TRIAGE --> REVIEW : fim da triagem (se houver palavras pendentes)
    TRIAGE --> FINAL_TOUCHES : fim da triagem (se nenhuma pendente)
    REVIEW --> REVIEW : Modo Votação (VOTING <-> VERDICT / Pause)
    REVIEW --> FINAL_TOUCHES : última palavra apurada/votada
    FINAL_TOUCHES --> SCORING : host:startScoring
    SCORING --> INTER_ROUND : host:finishScoring
    INTER_ROUND --> ROUND_PREP : host:nextRound
    INTER_ROUND --> GAME_OVER : host:endMatch
    GAME_OVER --> LOBBY : host:restartRoom
```

### Modo Votação Coletiva (Sub-estados de `REVIEW`)

Quando `settings.votingModeEnabled` está ativo, a fase `REVIEW` opera sobre uma fila anônima embaralhada (`voting.queue`) sem expor equipe nem autor:
- **Subfases:** `VOTING` (votação ativa + apontamento ao vivo simultâneo na imagem) → `VERDICT` (resumo de aprovação/reprovação por ~2,2s) → próxima palavra ou `FINAL_TOUCHES`.
- **Lentes de Aumento 2,5× (`votingLens.ts` & `/tv-ancient`):** cada `vote:placePin` recebe um atraso aleatório anti-sincronia (`pin.revealAt = now + 1200..2500ms`) no servidor para impedir dedução de autoria por tempo de clique. Quando revelado na TV, o pin vira uma lente circular de aumento 2,5× (`18%` com aro dourado limpo para o autor; `14%` com aro preto compacto para chutes), com resolução de colisão sem sobreposição (prioridade: autor → ordem de chegada dos chutes via `placedAt`, descartado antes do broadcast). Se o pin do autor revelar com `<= 5s` restantes no relógio, o servidor concede um bônus único de `+10s`.
- **Pausa na Votação:** `host:pauseRound` / `host:resumeRound` também funcionam durante `VOTING` e `VERDICT`, salvando `voting.pausedAt` para deslocar prazos e `pin.revealAt` pendentes ao retomar, aplicando véu opaco na TV e nos celulares e pausando a trilha sonora.

## Escala TV, Layout Sem Cortes, Modo Performance & `/tv-ancient`

1. **Escala proporcional independente de DPI & Zero Scroll:**
   - Na TV moderna, `html.tv-scale-root` define `font-size: clamp(13px, min(1.25vw, 2.222vh), 48px)`, mantendo exatamente a mesma proporção visual em telas 720p, 1080p e 4K nativo, com todas as telas projetadas para caber integralmente em `100vh` sem rolagem nem cortes (validado pelo teste E2E `e2e/tv-viewport-fit.spec.ts`).
   - Em `TvReview` e `TvVotingView`, a cena fica em altura total à esquerda e as listas das 2 a 4 equipes ficam empilhadas verticalmente à direita (no modo clássico, a equipe em apuração expande e as demais contraem).
   - No `/tv-ancient`, o mesmo cálculo de escala e o mesmo layout empilhado + lentes 2,5× são aplicados em JavaScript ES5 + CSS3 puro.
2. **Modo Performance da TV:**
   - Auto-detectado em `useTvImagePreloader.ts` (`detectSmartTvBrowser`) para navegadores de Smart TV (Tizen, webOS, BRAVIA, VIDAA, Fire TV, Chromecast, Roku, Android TV, etc.) ou hardware com ≤ 2 núcleos / ≤ 2 GB RAM, enviado em `tv:attach` (`isSmartTv: true`) e sobrescrevível em 1 clique pelo Anfitrião na aba **Opções** (`settings.tvPerformanceMode`).
   - Desativa `backdrop-filter`, sombras pesadas, gradientes complexos e loops ociosos, simplifica reações flutuantes para `translate3d` puro em X/Y (máx. 8 simultâneos), pula a roleta rápida de letras e substitui o marquee de prêmios por paginação a cada ~5,5s.
   - O cronômetro em `TvPlaying.tsx` é isolado em `<RoundTimerDisplay />` memoizado para que cada tick não re-renderize a imagem 4K nem as listas de jogadores.
3. **Compatibilidade com Smart TVs Antigas (`/tv-ancient`):**
   - Navegadores antigos como **Samsung Tizen 5.0 (Chrome 63)** não suportam sintaxe ES2020+ (`?.`, `??`) nem Tailwind CSS v4 (`@layer`, `oklch()`, `color-mix()`).
   - O servidor Fastify (`utils/ancientBrowser.ts` + `app.ts`) redireciona automaticamente `GET /`, `GET /tv` e `GET /tv/:code` para `/tv-ancient` (ou `/tv-ancient/:code`) quando detecta navegadores incompatíveis (`Chrome < 111`, `Firefox < 113`, `Safari < 16.2` fora de iOS/Android Mobile em `/`, ou UAs legados de Smart TV).
   - Como rede de segurança contra cache, `packages/client/public/legacy-redirect.js` (ES5 puro, compatível com CSP) também testa `CSS.supports('color', 'oklch(0.5 0.1 0)')` e ES2020 no `<head>` de `index.html`.
   - `/tv-ancient` entrega HTML + CSS3 clássico + ES5 puro (validado por teste automatizado com parser ESLint ES5) conectado ao mesmo Socket.IO (`/socket.io/socket.io.min.js`) e QR Code SVG servido por `GET /api/rooms/:code/qr.svg`.
4. **Detecção de Versão Desatualizada:**
   - Tanto a SPA moderna quanto `/tv-ancient` comparam a versão embutida no bundle com o campo `version` retornado por `GET /health` (na carga e ao reconectar), exibindo um banner discreto de atualização caso o servidor esteja rodando uma release mais recente.

## Pipeline de Imagens & Preload Adaptativo

- **`ImageCatalog` (`/data/images`):** escaneia subpastas como coleções nomeadas (populando `Coleção-de-Demonstração` automaticamente se vazio) e agrupa arquivos soltos em `Imagens Avulsas`.
- **`ImageProcessor` (`/data/cache/images`):** usa `sharp` para gerar variantes WebP (ou JPEG por negociação `Accept`) com `ETag`: `thumb` (400px), `eco` (720p), `hd` (1080p) e `uhd` (4K), com fila de pré-aquecimento em segundo plano.
- **Resolução automática na TV:** no perfil `auto`, a variante é decidida **exclusivamente pela resolução do viewport da TV** (`<= 1366px` → `eco`, `<= 2200px` → `hd`, `> 2200px` → `uhd`). TVs 4K antigas continuam recebendo 4K, enquanto `lowMemoryMode` limita o pré-carregamento em segundo plano a no máximo 2 cenas à frente.

## Motor de Áudio da TV

- **SFX (`Web Audio API`):** os 11 arquivos `/audio/*.mp3` são baixados e decodificados uma única vez em `Map<SfxName, AudioBuffer>`, reproduzidos com latência < 5 ms e polifonia ilimitada (sem esgotar decoders HTML5).
- **BGM (`HTMLAudioElement` persistente):** um único elemento `<audio>` pré-autorizado no gesto inicial toca playlists embaralhadas servidas por `/api/audio/{lobby,round}` (com suporte a HTTP Range `206 Partial Content`), com fade suave entre cenas, pausa/retomada exata da mesma faixa (`pauseBgm()` em `PAUSED` tanto na rodada quanto na votação → retomada no mesmo segundo), recuperação de `stalled`/`error`/`AbortError` e aviso clicável temporário caso o navegador bloqueie autoplay após `F5`.

## Persistência & Recuperação Pós-Restart (SQLite)

- Banco `better-sqlite3` em modo `WAL` (`PRAGMA journal_mode = WAL; synchronous = NORMAL;`).
- Tabelas principais: `rooms` (snapshots JSON de cada sala ativa indexados por `code` e `updated_at`) e `app_settings` (Regras Padrão globais configuradas no `/admin`).
- Ao subir após um restart do container Docker (`SqliteRoomStore.loadAllRooms()`):
  - Salas expiradas (`now - updatedAt > roomTtlMs`) são descartadas.
  - Todos os sockets são marcados como `connected = false` (habilitando reconexão automática ou adoção órfã).
  - Salas que estavam em `PLAYING` são restauradas em `PAUSED` preservando `remainingMs`.

## Modelo de Segurança (Subdomínio Público sem Authelia no Jogo)

1. **Isolamento do Painel Admin:** tanto a SPA `/admin` quanto todas as APIs `/admin/api/*` (incluindo Regras Padrão, cache, coleções e Fábrica IA) vivem sob o prefixo `/admin`, permitindo proteção total por uma única regra `location ^~ /admin` no Nginx + Authelia. Se `ADMIN_PASSWORD` for definida, ativa-se também login interno por cookie `HttpOnly; Secure; SameSite=Strict` + rate-limit (5 tentativas/min).
2. **Projeção de Estado por Papel (`projectRoomSnapshot`):**
   - Em `PAUSED`, o servidor remove `imageUrl` da TV e envia listas de palavras vazias para **todos** os clientes (incluindo o anfitrião). Na pausa da Votação Coletiva, oculta também a palavra, votos e lentes em exibição.
   - Em `PLAYING`, celulares só recebem palavras da própria equipe (ou apenas as próprias palavras quando `votingModeEnabled` está ativo e `showTeamWordsInVotingMode` está desligado); a TV recebe apenas contagens numéricas.
   - Em `GRACE_PERIOD`, `imageUrl` já é removida da TV imediatamente.
   - Na Votação Coletiva, `wordsByTeam` é zerado para os clientes, autores nunca são vazados nos pins (`placedAt` e `deviceId` são removidos antes do broadcast) e pins só são revelados após `revealAt`.
3. **Autenticação de Sessão e Autorização no Servidor:** cada TV e aparelho recebe um token criptográfico de 256 bits (`crypto.randomBytes(32)`). Toda ação privilegiada (`host:*`) verifica `socket.data.deviceId === room.hostDeviceId` no servidor.
4. **Anti-Brute-Force e Anti-Abuso:**
   - Códigos de 6 caracteres alfanuméricos sem ambiguidade (`31^6 ≈ 887 milhões` de combinações).
   - Rate-limit por IP em `POST /api/rooms`, `GET /api/rooms/:code/preview` e eventos `player:join` / `player:adopt` / `tv:attach`.
   - Rate-limit por aparelho em `word:submit` e `review:emote`.
   - Teto global de salas (`MAX_CONCURRENT_ROOMS`), limite de dispositivos (`MAX_DEVICES_PER_ROOM`) e TTL automático (`ROOM_TTL_HOURS`).
5. **Hardening HTTP, Segredos & Container:** `@fastify/helmet` com CSP estrito (`scriptSrc: ["'self'"]`, `mediaSrc: ["'self'", "blob:", "data:"]`, `frameAncestors: ["'none'"]`), CORS restrito a `APP_ORIGIN`, limite de payload HTTP (128 KB) e WS (16 KB), proteção contra *path traversal* no `ImageCatalog` / `AudioCatalog` / `CollectionManager`, suporte a `GEMINI_API_KEY_FILE` / `env_file` fora do repositório, container rodando como `USER node` com `cap_drop: [ALL]` e `no-new-privileges:true`.
