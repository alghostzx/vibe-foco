# Protocolo HTTP & Socket.IO — Vibe-Foco

## Rotas HTML & Redirecionamento Automático

| Rota | Comportamento |
| :--- | :--- |
| `GET /`, `GET /tv`, `GET /tv/:code` | Serve a SPA moderna (`Vary: User-Agent`, `Cache-Control: no-cache`) ou redireciona (`302`, `Cache-Control: no-store`) para `/tv-ancient` / `/tv-ancient/:code` quando o `User-Agent` é incompatível com Tailwind v4 / ES2020+ (ex.: Samsung Tizen 5.0 / Chrome 63; celulares iOS/Android Mobile em `/` não são redirecionados). |
| `GET /tv-ancient`, `GET /tv-ancient/:code` | Serve o cliente leve dedicado em ES5 + CSS3 puro para Smart TVs antigas (paridade completa: 2–4 equipes, Votação Coletiva, pausa e lentes 2,5×). |
| `GET /join/:code`, `GET /play/:code`, `GET /admin`, `GET /credits` | Servem a SPA React sem redirecionamento para `/tv-ancient`. |

## Endpoints HTTP Públicos

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/health` | Healthcheck do container (`status`, `service`, `version`, `imagesLoaded`, `timestamp`). Também usado pelo cliente (moderno e `/tv-ancient`) para detectar versão desatualizada |
| `POST` | `/api/rooms` | Cria nova sala para a TV (rate-limit 10/min/IP). Retorna `{ code, tvToken }` |
| `GET` | `/api/rooms/:code/preview` | Consulta segura para entrada/adoção (rate-limit 15/min/IP). Nunca retorna palavras nem tokens |
| `GET` | `/api/rooms/:code/qr.svg` | Gera QR Code vetorial SVG (`image/svg+xml`) apontando para `/join/:code` (usado pelo `/tv-ancient`) |
| `GET` | `/api/images/:id?variant=...` | Serve imagem catalogada de `IMAGES_DIR` na variante solicitada (`thumb`, `eco`, `hd`, `uhd`, `original`) com negociação WebP/JPEG, `ETag` e proteção contra *path traversal* |
| `GET` | `/api/audio/tracks` | Lista as trilhas dinâmicas encontradas em `AUDIO_DIR/lobby` e `AUDIO_DIR/round` |
| `GET` | `/api/audio/credits` | Retorna `CREDITS.txt` de `AUDIO_DIR` e a lista de faixas ativas para a página `/credits` (CC BY 4.0) |
| `GET` | `/api/audio/:scene/:filename` | Faz streaming de faixa de áudio (`lobby` ou `round`) com suporte a HTTP Range (`206 Partial Content`) |

## Endpoints Admin (`/admin/api/*`)

Protegidos por Authelia no Nginx (e opcionalmente por cookie de sessão caso `ADMIN_PASSWORD` seja definido):

### Autenticação, Monitoramento & Salas

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/admin/api/auth-status` | Indica se senha interna está ativa, status de sessão e cabeçalho `Remote-User` |
| `POST` | `/admin/api/login` | Login interno opcional (`{ password }`, rate-limit 5/min) |
| `POST` | `/admin/api/logout` | Encerra sessão de cookie admin |
| `GET` | `/admin/api/status` | Métricas do servidor (salas ativas, imagens, coleções, detalhes de cache WebP, memória RSS, TTL, status Gemini) |
| `GET` | `/admin/api/rooms` | Lista todas as salas ativas/ociosas (somando jogadores de todas as 2–4 equipes) |
| `DELETE` | `/admin/api/rooms/:code` | Encerra sala imediatamente, notifica clientes (`room:closed`) e apaga do SQLite |

### Regras Padrão, Imagens, Coleções & Cache WebP

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/admin/api/defaults` | Retorna os padrões globais de nova sala (`houseRulesText`, `showRulesReminder`, `roundDurationSeconds`, `scoringMode`, `wordScoringMode`, `votingModeEnabled`, `showTeamWordsInVotingMode`, `allowedLetters`) e os padrões de fábrica |
| `PUT` | `/admin/api/defaults` | Atualiza e persiste em SQLite (`app_settings`) os padrões aplicados às novas salas criadas após salvar |
| `POST` | `/admin/api/defaults/reset` | Restaura os padrões globais de nova sala para o padrão de fábrica do Vibe-Foco |
| `POST` | `/admin/api/images/reload` | Re-escaneia `/data/images`, remove arquivos órfãos do cache e enfileira pré-aquecimento |
| `POST` | `/admin/api/cache/rebuild` | Limpa e reconstrói todas as variantes WebP/JPEG em `/data/cache/images` em segundo plano |
| `POST` | `/admin/api/collections` | Cria nova pasta de coleção em `/data/images` (`{ name }`) |
| `DELETE` | `/admin/api/collections/:collectionId` | Exclui uma coleção (e suas imagens) recarregando catálogo e cache |
| `PATCH` | `/admin/api/images/:imageId` | Renomeia o rótulo/arquivo de uma imagem (`{ label }`) |
| `DELETE` | `/admin/api/images/:imageId` | Remove uma imagem do disco e atualiza catálogo/cache |

### Fábrica de Imagens IA 4K (`/admin/api/factory/*`)

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/admin/api/factory/status` | Status de configuração Gemini, modelos ativos, fila de staging, lotes ativos e pastas de destino |
| `POST` | `/admin/api/factory/suggest` | Sugere de 1 a 24 subtemas PT-BR para um tema macro (`{ theme, count }`) |
| `POST` | `/admin/api/factory/generate` | Enfileira geração individual (Roteirista PT-BR → Ilustração 4K em staging) |
| `POST` | `/admin/api/factory/staging/:id/regenerate` | Regenera imagem em staging (com opção de editar `plan` ou regerar o roteiro) |
| `GET` | `/admin/api/factory/staging/:id/image` | Serve preview completo ou miniatura (`?variant=thumb`) da imagem em staging |
| `POST` | `/admin/api/factory/staging/:id/publish` | Publica imagem aprovada do staging para uma coleção em `/data/images` |
| `DELETE` | `/admin/api/factory/staging/:id` | Descarta item de staging (removendo automaticamente lotes que ficarem `0/0`) |
| `POST` | `/admin/api/factory/batches` | Inicia geração em lote de até 24 cenas para uma coleção (`{ name, targetCollection, themes }`) |
| `POST` | `/admin/api/factory/batches/:id/cancel` | Cancela um lote em andamento |
| `GET` | `/admin/api/factory/metadata/:imageId` | Consulta metadados e `ScenePlan` de uma imagem publicada pela Fábrica IA |

## Eventos Socket.IO

Todos os payloads são validados no servidor via schemas `Zod` definidos em `packages/shared/src/events.ts`.

### Cliente → Servidor (`ClientToServerEvents`)

| Evento | Papel | Descrição |
| :--- | :--- | :--- |
| `tv:attach` | TV | Conecta ou recupera a tela da TV (`code`, `tvToken` opcional, `isSmartTv` opcional para auto-ativar Modo Performance) |
| `tv:preloadStatus` | TV | Reporta progresso do pré-carregamento da cena ativa e quantidade em cache (`activeImageId`, `activePercent`, `activeReady`, `preloadedCount`, `totalSelectedCount`, `resolvedVariant`) |
| `player:join` | Jogador | Cadastra novo aparelho no `LOBBY` (`code`, `iconId`, `playerNames`, `teamId` entre `A`–`D`) |
| `player:reconnect` | Jogador | Reconexão automática via `deviceToken` salvo em `localStorage` |
| `player:adopt` | Jogador | Assume aparelho desconectado (`force: false`) ou força retomada (`force: true`) |
| `player:leave` | Jogador | Sai da sala voluntariamente (equipe fica desfalcada) |
| `host:updateTeam` | Anfitrião | Altera nome e cor de uma equipe ativa (`A`–`D`, somente `LOBBY`, cores únicas) |
| `host:addTeam` | Anfitrião | Adiciona uma nova equipe (`C` ou `D`, até 4 equipes) no `LOBBY` com cor única e nome aleatório preservando o tom da sala |
| `host:removeTeam` | Anfitrião | Remove a última equipe extra (`D` ou `C`, mínimo 2 equipes) no `LOBBY` |
| `host:updateSettings` | Anfitrião | Atualiza `roundDurationSeconds` (`30–300`), `selectedImageIds`, `showRulesReminder`, `houseRulesText` (até 400 chars, 1 regra por linha), `tvImageQuality` (`auto`/`eco`/`hd`/`uhd`/`original`), `scoringMode` (`total_points`/`round_wins`), `wordScoringMode` (`standard_1_0`/`classic_5_1`), `tvPerformanceMode` (`boolean`), `votingModeEnabled` (`boolean`), `showTeamWordsInVotingMode` (`boolean`), `allowedLetters` (`A–Z`, mín. 1 letra) no `LOBBY` (`whereIsThreshold` aceito apenas por retrocompatibilidade) |
| `host:moveDevice` | Anfitrião | Move um aparelho entre equipes ativas (`LOBBY`) |
| `host:transferHost` | Anfitrião | Transfere o papel de anfitrião para outro aparelho conectado |
| `host:startMatch` | Anfitrião | Inicia a partida (`LOBBY` → `ROUND_PREP`, exige ≥1 pessoa em cada equipe ativa e ≥1 imagem) |
| `host:pickLetter` | Anfitrião | Sorteia (respeitando `allowedLetters` e excluindo já usadas) ou escolhe manualmente (`A–Z`) |
| `host:pickImage` | Anfitrião | Sorteia ou escolhe manualmente uma imagem não usada do pool |
| `host:startCountdown` | Anfitrião | Trava letra/imagem e inicia contagem `3, 2, 1...` → `PLAYING` |
| `host:pauseRound` / `host:resumeRound` | Anfitrião | Pausa/retoma a rodada (`PLAYING` ↔ `PAUSED`, preservando `remainingMs`) ou a **Votação Coletiva** (`VOTING`/`VERDICT`, deslocando prazos e `revealAt` pendentes e ocultando TV e celulares) |
| `word:submit` | Jogador | Envia palavra + `typingDurationMs` (validada/deduplicada; 1 slot no *grace time*) |
| `host:resolveTriage` | Anfitrião | Resolve par da Triagem PT-BR (`pairId`, `action`: `keep_first`, `keep_second`, `keep_both`, `same`, `different`) |
| `host:reviewWord` | Anfitrião | Aprova, bloqueia ou corrige a palavra em destaque na apuração clássica |
| `host:finalTouchWord` | Anfitrião | Re-edita qualquer palavra na etapa `FINAL_TOUCHES` |
| `vote:cast` | Eleitor | Registra ou altera voto (`approve` ou `reject`) na palavra atual do Modo Votação (bloqueado para autores originais, duplicatas/variantes mescladas e co-autores de outras equipes) |
| `vote:placePin` | Jogador/Autor | Envia coordenada normalizada `(x, y)` em `[0, 1]` diretamente durante `VOTING` (apontamento ao vivo); servidor separa `author` vs `guess`, aplica atraso aleatório anti-sincronia (`1,2s–2,5s`) e concede bônus único de `+10s` se o autor revelar nos últimos `5s` |
| `host:votingSetEditing` | Anfitrião | Pausa/retoma o relógio de votação enquanto o Anfitrião edita o texto da palavra atual ao vivo |
| `host:votingCorrectWord` | Anfitrião | Corrige o texto da palavra atual ao vivo no Modo Votação mantendo os votos já registrados |
| `host:votingForceClose` | Anfitrião | Encerra antecipadamente a votação da palavra atual com os votos recebidos |
| `host:startScoring` | Anfitrião | Calcula colisões entre equipes + pontos (`1×0` ou `5×1`) / vitórias de rodada e inicia tela `SCORING` |
| `host:finishScoring` | Anfitrião | Avança `SCORING` → `INTER_ROUND` |
| `host:nextRound` | Anfitrião | Prepara próxima rodada (`INTER_ROUND` → `ROUND_PREP`) |
| `host:endMatch` | Anfitrião | Encerra partida e calcula MVPs e prêmios finais (`INTER_ROUND` → `GAME_OVER`) |
| `host:restartRoom` | Anfitrião | Reinicia sala de volta ao `LOBBY` mantendo todos os jogadores conectados |
| `host:disbandRoom` | Anfitrião | Desmantela a sala encerrando a sessão para TV e todos os celulares |
| `review:emote` | Jogador | Dispara reação em emoji puro na TV durante `TRIAGE` / `REVIEW` / `FINAL_TOUCHES` (cooldown 1.2s) |

### Servidor → Cliente (`ServerToClientEvents`)

- `room:state`: snapshot `ClientRoomSnapshot` projetado especificamente para o papel e fase atual (inclui `activeTeamIds`, `teams`, `tvAutoPerformanceMode`, `triagePair`, `voting`, `awards` e `mvpStats`).
- `room:closed`: notifica encerramento por TTL, desmantelamento pelo Anfitrião ou ação do `/admin`.
- `session:replaced`: notifica sessão antiga que foi assumida via *Forçar Retomada* ou recuperação de TV.
- `review:emoteBurst`: dispara animação flutuante de emoji na TV.
- `tv:preloadStatus`: retransmite o progresso de pré-carregamento da TV para o celular do Anfitrião.
- `sfx:cue`: sinaliza efeitos sonoros sincronizados para a TV (`round_end`, `countdown_tick`, `countdown_go`, `word_approved`, `word_blocked`, `word_corrected`, `word_duplicate_removed`, `roulette_spin`).
