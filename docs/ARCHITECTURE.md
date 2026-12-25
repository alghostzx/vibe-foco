# Arquitetura & Segurança — Vibe-Foco

## Visão Geral

O **Vibe-Foco** é um monolito TypeScript organizado em workspaces `pnpm` (`packages/shared`, `packages/server`, `packages/client`) empacotado em um único container Docker (`node:22-alpine`, usuário `non-root`).

```mermaid
flowchart LR
    TV["TV (16:9 Passiva)"] -->|HTTPS / WSS| NGINX["Nginx Debian + Certbot"]
    PHONES["Celulares (Anfitrião + Jogadores)"] -->|HTTPS / WSS| NGINX
    ADMIN["Admin (/admin)"] -->|HTTPS| NGINX
    NGINX -->|"auth_request"| AUTHELIA["Authelia (/admin)"]
    NGINX -->|"127.0.0.1:3000"| APP["Container Vibe-Foco"]
    subgraph APP_INNER["Fastify + Socket.IO + SQLite"]
        HTTP["REST + Static SPA + Helmet/CORS"]
        WS["Socket.IO Gateway + RateLimiter"]
        ENG["GameRoomEngine (FSM)"]
        DB["SQLite WAL (/data/vibe-foco.db)"]
        IMG["ImageCatalog (/data/images)"]
        HTTP --> ENG
        WS --> ENG
        ENG --> DB
        HTTP --> IMG
    end
    APP --- APP_INNER
```

## Máquina de Estados da Sala (FSM)

Todas as transições acontecem exclusivamente em `packages/server/src/engine/gameEngine.ts` (funções puras e determinísticas):

```mermaid
stateDiagram-v2
    [*] --> LOBBY
    LOBBY --> ROUND_PREP : host:startMatch (>=1 por equipe, >=1 imagem)
    ROUND_PREP --> COUNTDOWN : host:startCountdown
    COUNTDOWN --> PLAYING : fim do countdown (3s)
    PLAYING --> PAUSED : host:pauseRound
    PAUSED --> PLAYING : host:resumeRound
    PLAYING --> GRACE_PERIOD : fim do timer
    GRACE_PERIOD --> REVIEW : fim dos 5s (se >=1 palavra)
    GRACE_PERIOD --> INTER_ROUND : fim dos 5s (se 0 palavras)
    REVIEW --> FINAL_TOUCHES : última palavra apurada
    FINAL_TOUCHES --> SCORING : host:startScoring
    SCORING --> INTER_ROUND : host:finishScoring
    INTER_ROUND --> ROUND_PREP : host:nextRound
    INTER_ROUND --> GAME_OVER : host:endMatch
    GAME_OVER --> LOBBY : host:restartRoom
```

## Persistência & Recuperação Pós-Restart (SQLite)

- Banco `better-sqlite3` em modo `WAL` (`PRAGMA journal_mode = WAL; synchronous = NORMAL;`).
- Cada sala ativa é salva de forma atômica como snapshot JSON indexado por `code` e `updated_at`.
- Ao subir após um restart do container Docker (`SqliteRoomStore.loadAllRooms()`):
  - Salas expiradas (`now - updatedAt > roomTtlMs`) são descartadas.
  - Todos os sockets são marcados como `connected = false` (habilitando reconexão automática ou adoção órfã).
  - Salas que estavam em `PLAYING` são restauradas em `PAUSED` preservando `remainingMs`, para nenhuma equipe perder tempo durante um restart.

## Modelo de Segurança (Subdomínio Público sem Authelia no Jogo)

1. **Isolamento do Painel Admin:** tanto a SPA `/admin` quanto todas as APIs `/admin/api/*` vivem sob o prefixo `/admin`, permitindo que uma única regra `location /admin` no Nginx + Authelia proteja 100% da superfície administrativa. Se `ADMIN_PASSWORD` for definida, ativa-se também login interno por cookie `HttpOnly; Secure; SameSite=Strict` + rate-limit (5 tentativas/min).
2. **Projeção de Estado por Papel (`projectRoomSnapshot`):**
   - Em `PAUSED`, o servidor remove `imageUrl` da TV e envia `wordsA: []`, `wordsB: []` para **todos** os clientes (incluindo o anfitrião) — impossível ler palavras via DevTools/Network.
   - Em `PLAYING`, celulares só recebem palavras da própria equipe; a TV recebe apenas contagens numéricas.
3. **Autenticação de Sessão e Autorização no Servidor:** cada TV e aparelho recebe um token criptográfico de 256 bits (`crypto.randomBytes(32)`). Toda ação privilegiada (`host:*`) verifica `socket.data.deviceId === room.hostDeviceId` no servidor.
4. **Anti-Brute-Force e Anti-Abuso:**
   - Códigos de 6 caracteres alfanuméricos sem ambiguidade (`31^6 ≈ 887 milhões` de combinações).
   - Rate-limit por IP em `POST /api/rooms`, `GET /api/rooms/:code/preview` e eventos `player:join` / `player:adopt` / `tv:attach`.
   - Rate-limit por aparelho em `word:submit` e `review:emote`.
   - Teto global de salas (`MAX_CONCURRENT_ROOMS`), limite de dispositivos (`MAX_DEVICES_PER_ROOM`) e TTL automático (`ROOM_TTL_HOURS`).
5. **Hardening HTTP & Container:** `@fastify/helmet` com CSP estrito, CORS restrito a `APP_ORIGIN`, limite de payload HTTP (32 KB) e WS (16 KB), proteção contra *path traversal* no `ImageCatalog`, container rodando como `USER node` com `cap_drop: [ALL]` e `no-new-privileges:true`.
