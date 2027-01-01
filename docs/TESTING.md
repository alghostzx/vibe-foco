# Guia de Testes Automatizados — Vibe-Foco

O projeto possui 3 camadas complementares de testes automatizados (**19 suítes Vitest / 137 testes** + **8 cenários Playwright E2E em 4 specs**), executadas localmente e no CI (`.github/workflows/ci-publish.yml`, que ignora alterações somente de documentação via `paths-ignore`).

## 1. Testes Unitários (`Vitest`)

### Pacote Compartilhado (`packages/shared`)
- **`packages/shared/src/word.test.ts`**: normalização NFD/acentos/hífens/espaços, validação da letra inicial, limite de 25 caracteres, rejeição de caracteres inválidos/XSS, códigos de sala alfanuméricos sem ambiguidade (`0/O/1/I/L`) e alfabeto padrão sem `K/W/Y`.
- **`packages/shared/src/shared.test.ts`**: esquemas Zod de payloads Socket.IO (incluindo `houseRulesText`, `wordScoringMode`, `allowedLetters`, `host:addTeam`/`host:removeTeam` e eventos do Modo Votação), `parseHouseRulesLines`, `sanitizeDefaultRoomSettings` (clamping e fallbacks defensivos), `validateVotingModeEligibility` (3+ aparelhos e ratio máximo 2:1), gerador híbrido PT-BR de nomes/cores iniciais para 2–4 equipes (`pickTeamNamePair` / `pickInitialTeamsConfig` / `inferTeamNameVibe` com concordância e zero sobreposição de componentes), agrupamento de imagens em coleções e helpers de variantes (`buildImageVariantUrl`).

### Servidor (`packages/server`)
- **`packages/server/src/engine/gameEngine.test.ts`**: máquina de estados completa (FSM), gestão de **2 a 4 equipes** (`addTeam`/`removeTeam`, ordem round-robin, colisões em subconjuntos), permissões de anfitrião, bloqueio de *late join*, adoção órfã + *Forçar Retomada*, preservação de timer na pausa, projeção segura de estado na pausa/rodada, deduplicação na mesma equipe, limite de 1 palavra no *grace time*, apuração alternada, remoção de duplicata pós-correção, *Final Touches*, colisões entre equipes, modos de placar (`total_points` vs `round_wins` incluindo co-vencedores) e de pontuação por palavra (`standard_1_0` vs `classic_5_1`), pool de letras customizado (`allowedLetters`), persistência de `tvPerformanceMode`, cálculo de CPS/MVPs e reinício preservando sessões.
- **`packages/server/src/engine/votingEngine.test.ts`**: motor completo do **Modo Votação Coletiva** — elegibilidade 3+ aparelhos & ratio 2:1, privacidade das palavras dos colegas em `PLAYING`, bloqueio de voto para autores originais, duplicatas/variantes mescladas e co-autores entre equipes (3–4 equipes), fila embaralhada anônima, maioria irreversível após 10s, empate = aprovado, troca de voto livre, teto 30s, **apontamento ao vivo durante `VOTING`** (separação `author` vs `guess`, atraso aleatório anti-sincronia `revealAt`, bônus único `+10s` quando autor revela nos últimos `5s`, múltiplos co-autores), **pausa/retomada durante `VOTING` e `VERDICT`** (deslocamento de deadlines e `revealAt`, mascaramento de snapshot), correção ao vivo pelo Anfitrião preservando votos (e merge de autores quando vira duplicata), saída de jogador durante votação e atribuição de emotes para prêmios.
- **`packages/server/src/engine/triageAndEdgeCases.test.ts`**: fluxo completo da triagem PT-BR em 2 estágios (`1A` mesma equipe → `1B` entre equipes → `REVIEW`/`FINAL_TOUCHES`), auto-confirmação de palavras consensuais e casos extremos.
- **`packages/server/src/engine/awards.test.ts`**: cálculo de prêmios de rodada e de partida para 2–4 equipes (`🏆 MVPs da Rodada` unificado sempre em primeiro, *Ímã de Colisões*, reações recebidas/polêmico, no apagar das luzes, maior palavra, mentes conectadas, eco da equipe).
- **`packages/server/src/services/wordSimilarity.test.ts`**: motor PT-BR de similaridade (plurais, diminutivos/aumentativos com bloqueio de falsos positivos, cabeças de compostos e erros fonéticos/typos).
- **`packages/server/src/services/imageCatalog.test.ts`**: escaneamento de pastas/coleções, coleção artificial `Imagens Avulsas`, geração de rótulos e proteção contra *path traversal*.
- **`packages/server/src/services/imageProcessor.test.ts`**: geração e cache de variantes WebP/JPEG (`thumb`, `eco`, `hd`, `uhd`), negociação de formato por `Accept`, limpeza de órfãos e fila de pré-aquecimento.
- **`packages/server/src/services/audioCatalog.test.ts`**: descoberta de faixas em `/data/audio/{lobby,round}` e validação de caminhos.
- **`packages/server/src/services/imageFactory/imageFactory.test.ts`**: pipeline da Fábrica de Imagens IA 4K (planejamento, geração em staging, publicação em coleção, limpeza automática de lotes vazios `0/0` e tratamento de erros).
- **`packages/server/src/storage/sqliteAndManager.test.ts`**: persistência SQLite WAL, recuperação pós-restart (rodadas em `PLAYING` restauradas em `PAUSED`), `app_settings` (Regras Padrão), limpeza por TTL e gerenciamento de salas.
- **`packages/server/src/utils/security.test.ts`**: gerador criptográfico de códigos, comparação *timing-safe* e *rate limiter* de janela deslizante.
- **`packages/server/src/utils/ancientBrowser.test.ts`**: detecção de navegadores legados (`Chrome < 111`, Tizen 5.0 TV e Desktop, isenção de celulares iOS/Android Mobile em `/`), redirecionamento `302` em `/`, `/tv`, `/tv/:code` sem afetar `/join`/`/play`/`/admin`, endpoint `/api/rooms/:code/qr.svg` e **verificação estrita de sintaxe ES5 via parser ESLint `Linter`** garantindo zero sintaxe ES2015+/Tailwind v4 nos arquivos de `/tv-ancient` e `legacy-redirect.js`.

### Cliente (`packages/client`)
- **`packages/client/src/components/client.test.tsx`**: `SheriffBadge`, `MobilePauseScreen` sem palavras, `MobileRoundPlay` (validação, foco persistente no input e *grace time*) e componentes base.
- **`packages/client/src/components/screens.test.tsx`**: `TvLobby`, `TvRoundPrep` (com barra de preload), `TvPlaying`, `TvReview` (layout empilhado para 2–4 equipes, selos em ícones, emojis puros e modo X/Y lite no Modo Performance), `TvVotingView` + `votingLens.ts` (lentes de aumento 2,5× sem sobreposição, prioridade autor → chegada, recorte de borda e pausa), `TvScoring`, `TvInterRound`, `TvGameOver`, `AwardsAutoScroller` (marquee + paginação no Modo Performance), `HostLobbyControls` + `HostLobbyTour` (adicionar/remover 2–4 equipes, aba `Opções`, `scoringMode`, `wordScoringMode`, seletor `allowedLetters`, switch `Modo Performance da TV` + badge `Auto: Smart TV`, tour spotlight 3 passos com persistência `localStorage` e botão `?`), `CreditsPage` e `FullscreenButton` (oculto no iOS/WebKit sem suporte).
- **`packages/client/src/components/triageAndPages.test.tsx`**: fluxos de triagem no celular do Anfitrião, `AdminPage` (Regras Padrão, cache, coleções, lightbox, fábrica IA) e miniaturas no seletor de imagens.
- **`packages/client/src/hooks/hooksAndLibs.test.tsx`**: `resolveTvImageProfile` (resolução automática exclusivamente pelo viewport + `lowMemoryMode`), `detectSmartTvBrowser`, `useTvImagePreloader`, `useViewportMetrics` (`visualViewport`/teclado virtual), `useWakeLock`, `localStorage` e `soundManager` (playlists embaralhadas, detecção de autoplay bloqueado e pausa/retomada `PLAYING → PAUSED → PLAYING`).

## 2. Testes de Integração (`Vitest + Fastify + Socket.IO + SQLite`)

- **`packages/server/src/app.integration.test.ts`**: sobe instância real do servidor HTTP + WebSocket + SQLite temporário e exercita partida completa multi-cliente, 2–4 equipes, deduplicação concorrente, pausa segura, *grace time*, reações, colisões, MVPs, reinício, *Forçar Retomada* (`session:replaced`), recuperação após reboot do servidor, endpoints públicos (`/health` com `version`, etc.) e `/admin/api/*` (com e sem `ADMIN_PASSWORD`).

## 3. Testes End-to-End (`Playwright` — 8 cenários em 4 specs)

- **`e2e/game-flow.spec.ts`** (3 cenários reais em Chromium):
  1. **Partida completa de sala de estar:** TV 1280×720 + Celular Anfitrião 390×844 + Celular Equipe B 390×844 + Painel Admin 1280×800 — cobrindo criação de sala, entrada, aba `Opções`, envio de palavras com foco persistente, pausa ocultando tudo, apuração com auto-confirmação e reações dentro do viewport, colisões, fim de jogo, reinício, navegador de coleções/lightbox no Admin e encerramento de sala.
  2. **Triagem PT-BR em 2 estágios + Preload + Coleções:** testa Estágio 1A (`roda` vs `rodinha`), Estágio 1B (`roda` vs `roda da bicicleta`), reações durante triagem, barra de pré-carregamento 100% na TV e no Anfitrião e colisão do par equivalente.
  3. **Redirecionamento automático & `/tv-ancient`:** abre `/` com o User-Agent real da **Samsung Tizen 5.0 (`Chrome/63.0.3239.84`)**, valida redirecionamento automático para `/tv-ancient`, criação de sala, badge `Auto: Smart TV` no celular do Anfitrião e transição ao vivo para `ROUND_PREP`.
- **`e2e/voting-mode.spec.ts`** (1 cenário completo):
  - **Modo Votação Coletiva na TV moderna:** valida bloqueio com 2 aparelhos, desbloqueio com 3 aparelhos, ocultação de palavras de colegas em `PLAYING`, tela de autor bloqueada com cena clicável para apontamento ao vivo, lentes de aumento 2,5× (chute + autor) na TV, correção ao vivo pelo Anfitrião, veredito e avanço para `FINAL_TOUCHES` → `SCORING`.
- **`e2e/admin-defaults-and-ancient-voting.spec.ts`** (3 cenários completos):
  1. **Regras Padrão no `/admin` + Ordem das 5 seções + Herança TV moderna e `/tv-ancient` + Reset do Anfitrião + 🎲 Sortear nomes:** verifica ordem das 5 seções em `/admin`, salva padrões globais (regras da casa, 60s, vitórias de rodada, Modo Votação), verifica herança em sala nova na TV moderna e no `/tv-ancient`, sorteia nomes mantendo cores e valida que **Restaurar padrão** no Anfitrião volta para o padrão do Admin.
  2. **`/tv-ancient` rodando Modo Votação Coletiva ao vivo:** abre com UA Samsung Tizen 5.0 (`Chrome/63`), valida bloqueio de proporção `3:1` (`2:1`), executa apontamento ao vivo com lentes `.pin-guess` e `.pin-author` em CSS3 puro e valida empate `1×1` aprovando na TV antiga.
  3. **Versão no rodapé, alerta de servidor atualizado & dica de tela cheia no celular:** verifica exibição da versão ao lado dos créditos/GitHub, banner de atualização quando `/health` retorna versão mais nova (TV moderna e `/tv-ancient`) e dica de tela cheia mobile.
- **`e2e/tv-viewport-fit.spec.ts`** (1 cenário abrangente):
  - **Zero cortes e zero scroll em todas as telas da TV:** valida 720p e 1080p em todas as fases da TV com poucas palavras, muitas palavras (32+ no total), regras da casa longas e múltiplos prêmios, garantindo que nada vaze ou exija rolagem.

## Comandos

```bash
# Qualidade estática e build
pnpm lint && pnpm typecheck && pnpm build

# Todos os testes unitários e de integração (19 suítes, 137 testes)
pnpm test

# Cobertura detalhada (gera relatório HTML em coverage/)
pnpm test:coverage

# Modo watch durante desenvolvimento
pnpm test:watch

# Testes End-to-End com Playwright (8 cenários, requer build prévio)
pnpm build && pnpm test:e2e
```
