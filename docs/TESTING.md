# Guia de Testes Automatizados — Vibe-Foco

O projeto possui 3 camadas complementares de testes automatizados (**18 suítes Vitest com 94 testes** + **3 suítes Playwright E2E**), executadas localmente e no CI (`.github/workflows/ci-publish.yml`, que ignora alterações somente de documentação via `paths-ignore`).

## 1. Testes Unitários (`Vitest`)

### Pacote Compartilhado (`packages/shared`)
- **`packages/shared/src/word.test.ts`**: normalização NFD/acentos/hífens/espaços, validação da letra inicial, limite de 25 caracteres, rejeição de caracteres inválidos/XSS, códigos de sala alfanuméricos sem ambiguidade (`0/O/1/I/L`) e alfabeto sem `K/W/Y`.
- **`packages/shared/src/shared.test.ts`**: esquemas Zod de payloads Socket.IO (incluindo `houseRulesText`), `parseHouseRulesLines`, gerador híbrido PT-BR de nomes/cores iniciais (`pickTeamNamePair` / `pickInitialTeamsConfig` com concordância e zero sobreposição de componentes), agrupamento de imagens em coleções e helpers de variantes (`buildImageVariantUrl`).

### Servidor (`packages/server`)
- **`packages/server/src/engine/gameEngine.test.ts`**: máquina de estados completa (FSM), permissões de anfitrião, bloqueio de *late join*, adoção órfã + *Forçar Retomada*, preservação de timer na pausa, projeção segura de estado na pausa/rodada, deduplicação na mesma equipe, limite de 1 palavra no *grace time*, apuração alternada, remoção de duplicata pós-correção, *Final Touches*, aniquilação de antimatéria, modos de placar (`total_points` vs `round_wins`), persistência de `tvPerformanceMode`, cálculo de CPS/MVPs e reinício preservando sessões.
- **`packages/server/src/engine/triageAndEdgeCases.test.ts`**: fluxo completo da triagem PT-BR em 2 estágios (`1A` mesma equipe → `1B` entre equipes → `REVIEW`/`FINAL_TOUCHES`), auto-confirmação de palavras idênticas e casos extremos.
- **`packages/server/src/engine/awards.test.ts`**: cálculo de prêmios de rodada e de partida (MVPs sempre em primeiro, reações recebidas/polêmico, no apagar das luzes, maior palavra, mentes conectadas, eco da equipe).
- **`packages/server/src/services/wordSimilarity.test.ts`**: motor PT-BR de similaridade (plurais, diminutivos/aumentativos com bloqueio de falsos positivos, cabeças de compostos e erros fonéticos/typos).
- **`packages/server/src/services/imageCatalog.test.ts`**: escaneamento de pastas/coleções, coleção artificial `Imagens Avulsas`, geração de rótulos e proteção contra *path traversal*.
- **`packages/server/src/services/imageProcessor.test.ts`**: geração e cache de variantes WebP/JPEG (`thumb`, `eco`, `hd`, `uhd`), negociação de formato por `Accept`, limpeza de órfãos e fila de pré-aquecimento.
- **`packages/server/src/services/audioCatalog.test.ts`**: descoberta de faixas em `/data/audio/{lobby,round}` e validação de caminhos.
- **`packages/server/src/services/imageFactory/imageFactory.test.ts`**: pipeline da Fábrica de Imagens IA 4K (planejamento, geração em staging, publicação em coleção, limpeza automática de lotes vazios `0/0` e tratamento de erros).
- **`packages/server/src/storage/sqliteAndManager.test.ts`**: persistência SQLite WAL, recuperação pós-restart (rodadas em `PLAYING` restauradas em `PAUSED`), limpeza por TTL e gerenciamento de salas.
- **`packages/server/src/utils/security.test.ts`**: gerador criptográfico de códigos, comparação *timing-safe* e *rate limiter* de janela deslizante.
- **`packages/server/src/utils/ancientBrowser.test.ts`**: detecção de navegadores legados (`Chrome < 111`, Tizen 5.0 TV e Desktop), redirecionamento `302` em `/`, `/tv`, `/tv/:code` sem afetar `/join`/`/play`/`/admin`, endpoint `/api/rooms/:code/qr.svg` e verificação estática garantindo zero sintaxe ES2020+/Tailwind v4 nos arquivos de `/tv-ancient` e `legacy-redirect.js`.

### Cliente (`packages/client`)
- **`packages/client/src/components/client.test.tsx`**: `SheriffBadge`, `MobilePauseScreen` sem palavras, `MobileRoundPlay` (validação, foco persistente no input e *grace time*) e componentes base.
- **`packages/client/src/components/screens.test.tsx`**: `TvLobby`, `TvRoundPrep` (com barra de preload), `TvPlaying`, `TvReview` (selos em ícones, emojis puros e modo X/Y lite no Modo Performance), `TvScoring`, `TvInterRound`, `TvGameOver`, `AwardsAutoScroller` (marquee + paginação no Modo Performance), `HostLobbyControls` + `HostLobbyTour` (aba `Opções`, `scoringMode`, switch `Modo Performance da TV` + badge `Auto: Smart TV`, tour spotlight 3 passos com persistência `localStorage` e botão `?`), `CreditsPage` e `FullscreenButton`.
- **`packages/client/src/components/triageAndPages.test.tsx`**: fluxos de triagem no celular do Anfitrião, `AdminPage` (cache, coleções, lightbox, fábrica IA) e miniaturas no seletor de imagens.
- **`packages/client/src/hooks/hooksAndLibs.test.tsx`**: `resolveTvImageProfile` (resolução automática exclusivamente pelo viewport + `lowMemoryMode`), `detectSmartTvBrowser`, `useTvImagePreloader`, `useViewportMetrics` (`visualViewport`/teclado virtual), `useWakeLock`, `localStorage` e `soundManager` (playlists embaralhadas, detecção de autoplay bloqueado e pausa/retomada `PLAYING → PAUSED → PLAYING`).

## 2. Testes de Integração (`Vitest + Fastify + Socket.IO + SQLite`)

- **`packages/server/src/app.integration.test.ts`**: sobe instância real do servidor HTTP + WebSocket + SQLite temporário e exercita partida completa multi-cliente, deduplicação concorrente, pausa segura, *grace time*, reações, antimatéria, MVPs, reinício, *Forçar Retomada* (`session:replaced`), recuperação após reboot do servidor, endpoints públicos e `/admin/api/*` (com e sem `ADMIN_PASSWORD`).

## 3. Testes End-to-End (`Playwright`)

- **`e2e/game-flow.spec.ts`** (3 suítes reais em Chromium):
  1. **Partida completa de sala de estar:** TV 1280×720 + Celular Anfitrião 390×844 + Celular Equipe B 390×844 + Painel Admin 1280×800 — cobrindo criação de sala, entrada, aba `Opções`, envio de palavras com foco persistente, pausa ocultando tudo, apuração com auto-confirmação e reações dentro do viewport, antimatéria, fim de jogo, reinício, navegador de coleções/lightbox no Admin e encerramento de sala.
  2. **Triagem PT-BR em 2 estágios + Preload + Coleções:** testa Estágio 1A (`roda` vs `rodinha`), Estágio 1B (`roda` vs `roda da bicicleta`), reações durante triagem, barra de pré-carregamento 100% na TV e no Anfitrião e aniquilação do par equivalente.
  3. **Redirecionamento automático & `/tv-ancient`:** abre `/` com o User-Agent real da **Samsung Tizen 5.0 (`Chrome/63.0.3239.84`)**, valida redirecionamento automático para `/tv-ancient`, criação de sala, badge `Auto: Smart TV` no celular do Anfitrião e transição ao vivo para `ROUND_PREP`.

## Comandos

```bash
# Qualidade estática e build
pnpm lint && pnpm typecheck && pnpm build

# Todos os testes unitários e de integração (91 testes)
pnpm test

# Cobertura detalhada (gera relatório HTML em coverage/)
pnpm test:coverage

# Modo watch durante desenvolvimento
pnpm test:watch

# Testes End-to-End com Playwright (3 suítes, requer build prévio)
pnpm build && pnpm test:e2e
```
