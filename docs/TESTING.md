# Guia de Testes Automatizados — Vibe-Foco

O projeto possui 3 camadas complementares de testes automatizados executadas tanto localmente quanto no CI (`.github/workflows/ci-publish.yml`):

## 1. Testes Unitários (`Vitest`)

- **`packages/shared/src/word.test.ts`**: normalização NFD/acentos/hífens/espaços, validação da letra inicial, limite de 25 caracteres, rejeição de caracteres inválidos/XSS, códigos de sala alfanuméricos sem ambiguidade (`0/O/1/I/L`) e alfabeto sem `K/W/Y`.
- **`packages/server/src/engine/gameEngine.test.ts`**: máquina de estados completa (FSM), permissões de anfitrião, bloqueio de *late join*, adoção órfã + *Forçar Retomada*, preservação de timer na pausa, projeção segura de estado na pausa/rodada, deduplicação na mesma equipe, limite de 1 palavra no *grace time*, apuração alternada, remoção de duplicata pós-correção, *Final Touches*, aniquilação de antimatéria, cálculo de CPS e MVPs (mínimo 3 palavras, grupo = 1 entidade) e reinício preservando sessões.
- **`packages/server/src/utils/security.test.ts`**: gerador criptográfico de códigos, comparação *timing-safe*, *rate limiter* de janela deslizante, proteção contra *path traversal* e reload ao vivo no `ImageCatalog`, e persistência/recuperação pós-restart no `SqliteRoomStore`.
- **`packages/client/src/components/client.test.tsx` & `screens.test.tsx`**: componentes React da TV e Celular (`SheriffBadge`, `MobilePauseScreen` sem palavras, `MobileRoundPlay` com validação/bloqueio de *grace time*, `TvLobby`, `TvPlaying`, `TvReview`, `TvScoring`, `TvGameOver`, `HostLobbyControls`, `MobileReviewHost`, `MobileReviewPlayer`).

## 2. Testes de Integração (`Vitest + Fastify + Socket.IO + SQLite`)

- **`packages/server/src/app.integration.test.ts`**: sobe instância real do servidor HTTP + WebSocket + SQLite temporário e exercita:
  - Partida completa multi-cliente (TV + Anfitrião + Jogador B) incluindo condição de corrida simultânea de deduplicação, pausa ocultando payloads WS em tempo real, *grace time*, emotes, pontuação com antimatéria, MVPs e reinício.
  - *Forçar Retomada* desconectando sessão antiga (`session:replaced`).
  - Recuperação completa após shutdown e reboot do servidor contra o mesmo arquivo SQLite.
  - Endpoints `/health`, `/api/rooms/:code/preview`, `/api/images/:id`, TTL *garbage collector* e rotas `/admin/api/*` (com e sem `ADMIN_PASSWORD`).

## 3. Testes End-to-End (`Playwright`)

- **`e2e/game-flow.spec.ts`**: abre simultaneamente 4 contextos reais de navegador Chromium (**TV 1280×720**, **Celular Anfitrião 390×844**, **Celular Time B 390×844** e **Painel Admin**) e valida a jornada completa ponta a ponta.

## Comandos

```bash
# Todos os testes unitários e de integração
pnpm test

# Cobertura detalhada (gera relatório HTML em coverage/)
pnpm test:coverage

# Modo watch durante desenvolvimento
pnpm test:watch

# Testes End-to-End com Playwright (requer build prévio)
pnpm build && pnpm test:e2e
```
