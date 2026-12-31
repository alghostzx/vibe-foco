# Especificação do Jogo Vibe-Foco (Auto-hospedado)

## 1. Arquitetura Geral

* **Stack Técnico:** Monolito TypeScript (`packages/shared`, `packages/client`, `packages/server`) empacotado em **1 único container Docker** multi-arch (`linux/amd64` e `linux/arm64`, usuário `non-root`):
  * **Frontend Moderno:** React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Framer Motion (100% `pt-BR`).
  * **Frontend Clássico (`/tv-ancient`):** Cliente leve dedicado em **ES5 + CSS3 puro** (zero `@layer`, `oklch`, `flex gap`, `backdrop-filter` ou ES2020+), servido diretamente pelo app com redirecionamento automático para navegadores antigos de Smart TVs (ex.: Samsung Tizen 5.0 / Chrome 63).
  * **Backend:** Node.js 22 + Fastify + Socket.IO + Sharp (cache de miniaturas e downsamples WebP/JPEG) + Google Gemini API opcional (Fábrica de Imagens IA 4K no `/admin`).
  * **Persistência:** SQLite WAL em volume Docker (`/data/vibe-foco.db`) persistindo o estado das salas ativas (sobrevive a restart do container), com descarte automático ao encerrar a sala ou atingir o TTL de inatividade (**4 horas** por padrão, configurável).
* **Hospedagem e Segurança (Subdomínio público via Nginx + Certbot HTTPS):**
  * `TRUST_PROXY` habilitado para respeitar o IP real via Nginx.
  * Criação de sala aberta com **código alfanumérico de 6 caracteres** (alfabeto sem ambiguidade: `0/O/1/I/L` excluídos), *rate-limit* por IP, teto global de salas simultâneas e expiração automática (TTL).
  * Tokens criptográficos aleatórios de 256 bits por TV e por aparelho; toda ação de anfitrião é validada no servidor.
  * Headers de segurança (`Helmet`/CSP), CORS restrito a `APP_ORIGIN`, sanitização anti-XSS, proteção contra *path traversal* e *rate-limit* para entrada, envio de palavras e reações.
* **Tela Principal (TV):** Display 100% passivo após selecionar o modo televisão (apenas um botão discreto de **tela cheia somente com ícone**, escala proporcional independente de DPI para 720p/1080p/4K, redimensionamento adaptativo para espelhamento e `WakeLock`) e **zero controles de volume no app** (volume 100% no controle remoto da TV; apenas um aviso clicável temporário caso o navegador bloqueie autoplay após recarregar direto na sala).
  * **Modo Performance da TV:** ativado automaticamente quando detectado navegador de Smart TV ou hardware restrito, e alternável a qualquer momento pelo Anfitrião via switch único na aba **Opções**. Desativa `backdrop-filter`, sombras pesadas, gradientes complexos e loops ociosos, simplifica emojis flutuantes para movimento puro em X/Y, pula a roleta rápida de letras e troca o marquee de prêmios por blocos paginados.
  * **Reconexão da TV:** `localStorage` para reconexão automática caso recarregue ou perca a rede, além de recuperação manual por código de 6 caracteres.
* **Clientes (Celulares):** Acessam o mesmo endereço web com botão de **tela cheia apenas com ícone**, `WakeLock` e redimensionamento inteligente via `visualViewport` acompanhando o teclado virtual sem cortar o campo de texto.
* **Painel Admin (`/admin`):** Isolado estritamente sob `/admin` e `/admin/api/*` (protegido por **Authelia no Nginx**, com suporte opcional a `ADMIN_PASSWORD`). Permite listar/encerrar salas, inspecionar e reconstruir o cache de miniaturas/downsample, navegar/renomear/excluir coleções e imagens com lightbox, recarregar `/data/images` ao vivo e operar a **Fábrica de Imagens IA 4K**.

## 2. Entrada, Sala e Sessões

* **Código e QR Code:** Ao entrar no modo televisão, a TV exibe o código **alfanumérico de 6 caracteres** (ex.: `A7K9M2`) e um **QR Code** com a URL direta da sessão (gerado no cliente na TV moderna e via `GET /api/rooms/:code/qr.svg` no `/tv-ancient`).
* **Entrada manual:** Jogadores podem abrir o site e digitar o código de 6 caracteres.
* **Sem lista pública:** O servidor nunca expõe lista pública de salas ativas.
* **Anfitrião:** O primeiro cliente a se conectar torna-se o anfitrião. Ele **joga normalmente** em uma equipe e é identificado por uma **estrela de xerife ⭐** (sem coroa).
* **Fluxo de entrada do celular:**
  1. Escolher **1 ícone** (vinculado ao aparelho — 24 opções).
  2. Informar os **nomes dos jogadores** (1 a 8 pessoas) que respondem por aquele aparelho.
  3. Escolher em qual das duas equipes entrar.
* **Entrada tardia (*Late Join*):** **Bloqueada totalmente** para novos aparelhos após o início da partida (apenas reconexão automática ou adoção de aparelho existente até o reinício da sala).
* **Persistência, Reconexão e Adoção de Sessão Órfã:**
  * Sessões persistidas em SQLite com reconexão automática em `visibilitychange` / `pageshow` (mitigando suspensões em segundo plano no iOS Safari e Android).
  * Lista de aparelhos desconectados para adoção imediata + **"Forçar retomada"** para derrubar sessões travadas (`session:replaced`).
* **Saída voluntária:** permitida, deixando a equipe desfalcada sem redistribuição automática.

## 3. Equipes e Jogadores

* **Equipes:** Estritamente **2 equipes** com **cores e nomes iniciais sorteados aleatoriamente** em duplas temáticas coerentes (ambas de uma lista "legal" ou ambas de uma lista "boba", nunca misturadas).
* **Mínimo para iniciar:** pelo menos **1 pessoa em cada equipe** e pelo menos **1 imagem** selecionada no pool.
* **Estatísticas por aparelho:** cada aparelho (seja 1 jogador ou um grupo compartilhando o celular) conta sempre como **uma única entidade** para MVPs e prêmios.
* **Alteração de equipes:** exclusiva do anfitrião e permitida somente no pré-partida (`LOBBY`).

## 4. Atribuições e Controles do Anfitrião

Na primeira vez que um aparelho assume o papel de Anfitrião no `LOBBY`, um **tutorial rápido em spotlight** (salvo em `localStorage` e reabrível pelo ícone `?` no cabeçalho) apresenta em 3 passos as 3 abas de configuração:
1. **Equipes:** editar nomes e cores (sem duplicidade), sortear novas duplas de nomes coerentes (**🎲 Sortear nomes**, gerador híbrido PT-BR com > 3.500 combinações legais ou bobas preservando as cores), mover aparelhos entre equipes e transferir o papel de anfitrião.
2. **Opções:**
   * **Duração da rodada:** presets (`60s`, `90s`, `120s`, `180s`) + slider livre entre `30s` e `300s` (padrão `120s`).
   * **Placar entre rodadas:** **Pontos Acumulados** (`total_points`) ou **Vitórias de Rodada** (`round_wins`, +1 por vitória, 0 no empate).
   * **Regras da casa no lobby da TV:** liga/desliga + campo de texto editável (1 regra por linha, máx. 400 caracteres, pré-preenchido com o padrão, botões **Salvar regras** e **Restaurar padrão** e auto-aplicação via `localStorage` do celular em novas salas).
   * **Qualidade das imagens na TV:** `Auto` (escolhe `720p`, `1080p` ou `4K` **exclusivamente pela resolução do viewport da TV**), `720p`, `1080p`, `4K` ou `Original`.
   * **Modo Performance da TV:** switch único liga/desliga (mostrando badge `Auto: Smart TV` quando auto-ativado).
3. **Imagens:** seletor organizado por **coleções/pastas** de `/data/images` (com miniaturas leves `?variant=thumb`), permitindo selecionar imagens avulsas, misturar coleções ou usar uma coleção fechada com 1 clique (*Só esta* / *+ Todas*).

Durante a partida, o Anfitrião também controla:
* **Letra e cena da rodada:** sorteio automático (sem repetir e excluindo `K`, `W`, `Y` por padrão) ou seleção manual (`A–Z` e qualquer cena ainda não usada), acompanhando em tempo real o status de pré-carregamento da imagem na TV.
* **Pausar/retomar** o timer (sem botão de encerrar rodada antecipadamente).
* **Conduzir triagem (`TRIAGE`), apuração (`REVIEW`) e ajustes finais (`FINAL_TOUCHES`)** com acesso à lista completa de palavras de ambas as equipes.
* **Avançar rodadas, encerrar partida, reiniciar sala** (mantendo todos conectados) ou **desmantelar a sala**.

## 5. Coleções de Imagens, Preload e Fábrica IA 4K

* **Estrutura em `/data/images`:** cada subpasta vira uma coleção (com `Coleção-de-Demonstração` populada automaticamente com 12 cenas 4:3 quando a pasta está vazia); arquivos soltos na raiz aparecem na coleção artificial **`Imagens Avulsas`**.
* **Cache & Downsample (`ImageProcessor`):** gera sob demanda e em segundo plano variantes WebP/JPEG em `/data/cache/images`: `thumb` (400px), `eco` (720p), `hd` (1080p) e `uhd` (4K), além de `original`.
* **Pré-carregamento progressivo na TV:** prioriza o download + decode da cena da rodada atual logo em `ROUND_PREP` (exibindo barra de progresso na TV e no celular do Anfitrião) e pré-carrega o restante em segundo plano (limitado a 2 cenas à frente em `eco` / baixa RAM / Smart TVs).
* **Fábrica de Imagens IA 4K (`/admin`):** pipeline opcional via Google Gemini em 2 etapas (roteirista denso PT-BR + gerador de ilustração retrô 4K no estilo *hidden-object* sem contornos artificiais), suportando geração individual, sugestão de subtemas e geração em lote para coleções com revisão em staging antes de publicar (limpando automaticamente lotes vazios `0/0`).

## 6. Rodada Ativa, Pausa e *Grace Time*

* **Fluxo da rodada:** `ROUND_PREP` (placar + sorteio/preload) → `COUNTDOWN` (`3, 2, 1...`) → `PLAYING` → `GRACE_PERIOD` (5s).
* **Tela da TV:** quadro 4:3 em destaque à esquerda (`object-contain`) + painel lateral com letra, cronômetro isolado em componente memoizado (sem re-renderizar a imagem a cada tick), placar, contagem de palavras e jogadores.
* **Celulares:** tema claro na cor da equipe, validação em tempo real da letra inicial (normalização NFD + espaços/hífens), limite de 25 caracteres, deduplicação automática na mesma equipe e **foco/teclado mantidos abertos** ao enviar ou ao limpar palavra repetida.
* **Pausa:** esconde a imagem na TV, pausa a música exatamente onde está e envia listas vazias para **todos** os celulares (inclusive o Anfitrião).
* ***Grace Time* (5s):** dispara buzina na TV, oculta a imagem imediatamente, bloqueia quem estava com o campo vazio e permite até 1 envio para quem já estava digitando.

## 7. Pós-rodada: Triagem PT-BR, Apuração, Reações e Contagem

1. **Triagem Inteligente PT-BR (`TRIAGE`, 2 estágios):**
   * **Estágio 1A (Mesma Equipe):** agrupa potenciais duplicatas internas (plurais, diminutivos/aumentativos, compostos e erros de digitação — bloqueando falsos positivos comuns em PT-BR) para o Anfitrião manter uma ou ambas.
   * **Estágio 1B (Entre Equipes):** agrupa variantes parecidas entre Equipe A e Equipe B para o Anfitrião decidir se são a mesma coisa (anulam-se na antimatéria) ou coisas distintas.
2. **Apuração (`REVIEW`) e Ajustes Finais (`FINAL_TOUCHES`):**
   * Palavras idênticas entre equipes já chegam **auto-confirmadas** (`🔗`) e pulam a fila pendente.
   * Conferência palavra a palavra alternando a equipe inicial a cada rodada; selos na TV são puramente ícones (`✓`, `✕`, `✨`, `🔗`, `⏱`), com palavras exibidas por inteiro (quebra de linha + animação ping-pong para palavras longas) e auto-scroll centrado na palavra atual.
   * Ações do Anfitrião: **Aprovar**, **Bloquear** ou **Corrigir** (validando letra inicial e removendo automaticamente se virar duplicata da mesma equipe).
   * **Reações estilo Google Meet:** durante `TRIAGE`, `REVIEW` e `FINAL_TOUCHES`, jogadores não-anfitrião enviam emojis puros (`😂`, `👏`, `🤡`, `🤬`, `🔥`, `😱`, `🧠`, `💩`) que voam de forma independente na TV sem texto, moldura ou nome (em movimento puro X/Y no Modo Performance e `/tv-ancient`).
3. **Contagem Animada (`SCORING`):**
   * **Aniquilação de antimatéria:** pares equivalentes entre Equipe A e Equipe B se anulam (0 ponto).
   * Palavras únicas válidas somam **+1 ponto** cada; no modo *Vitórias de Rodada*, a equipe com mais pontos na rodada ganha `+1` vitória no placar geral.

## 8. Entre Rodadas, Prêmios & Fim de Jogo

* **Entre Rodadas (`INTER_ROUND`):** placar atualizado + **vitrine de Destaques da Rodada** (MVPs de cada equipe + prêmios temáticos como *Aurélio*, *No Apagar das Luzes*, *Mentes Conectadas*, *Mais Polêmico*, *Queridinho da Plateia*, *Eco da Equipe* etc.), pausando primeiro para celebrar o MVP e depois rolando suavemente (ou paginando no Modo Performance / `/tv-ancient`).
* **Fim de Jogo (`GAME_OVER`):** banner de vitória ou empate épico + placar final + **vitrine de Prêmios & MVPs da Partida** (mais pontuadas, mais digitadas, digitador mais rápido/lento por CPS com mínimo de 3 palavras e prêmios especiais acumulados).
* **Pós-partida:** Anfitrião pode **Reiniciar Sala** (mantendo todos conectados de volta ao `LOBBY`) ou **Desmantelar Sala**.

## 9. Áudio e Identidade Visual

* **Logotipo vetorial SVG** (*Kinetic Party Spotlight* com lupa e olho estilizado).
* **SFX via Web Audio API (`AudioBuffer`):** 11 efeitos sonoros pré-carregados e decodificados uma única vez em memória (< 5 ms de latência, polifonia ilimitada).
* **Trilhas Dinâmicas (`/data/audio/{lobby,round}`):** elemento `<audio>` único persistente pré-autorizado no gesto inicial, tocando playlists embaralhadas (40 faixas instrumentais CC BY 4.0 via `scripts/download-bgm.mjs` — 20 jazz/lounge no Lobby e 20 tensão/mistério nas Rodadas — com fallback embutido), pausa/retomada exata da mesma faixa em `PAUSED` e aviso discreto se o autoplay for bloqueado após `F5`.

## 10. Qualidade, CI/CD e Documentação

* **Testes Automatizados:** 18 suítes Vitest (91 testes unitários e de integração) + 3 suítes Playwright E2E (partida completa, triagem PT-BR 2 estágios + preload + coleções, e redirecionamento automático Tizen Chrome 63 → `/tv-ancient`).
* **CI/CD no GitHub Actions (`.github/workflows/ci-publish.yml`):** roda lint, typecheck, cobertura, E2E e publica imagem multi-arch nativa (`linux/amd64` + `linux/arm64`) em `ghcr.io/alghostzx/vibe-foco`, ignorando alterações exclusivamente de documentação ou arquivos que não influenciam a imagem do container (`paths-ignore`).
