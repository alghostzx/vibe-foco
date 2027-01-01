# Imagens, Coleções, Fábrica IA, Logotipo e Áudios — Vibe-Foco

## 1. Coleções de Imagens em Pastas (`/data/images`)

O servidor escaneia `IMAGES_DIR` (padrão `/data/images` no container Docker, montado em `./data/images` no host) refletindo a estrutura de subpastas:

- **Subpastas = Coleções:** cada pasta dentro de `/data/images` aparece como uma coleção separada no seletor do Anfitrião e no navegador do `/admin` (ex.: `Coleção-de-Demonstração`, `Coleção-Autoral-01`, `Coletânia-Onde-Está-Wally`). O nome da pasta é formatado automaticamente (`-` e `_` viram espaços).
- **Arquivos soltos = `Imagens Avulsas`:** imagens colocadas diretamente na raiz de `/data/images` são agrupadas na coleção artificial **Imagens Avulsas**.
- **Seed padrão:** se `/data/images` estiver vazia no boot do container, o entrypoint copia automaticamente as **12 cenas 4:3 padrão** para `Coleção-de-Demonstração`.
- **Formatos aceitos:** `.jpg`, `.jpeg`, `.png`, `.webp`.
- **Proporção recomendada:** **4:3** (renderizada com `object-contain` para nunca cortar detalhes importantes).
- **Como o jogo gera o título da imagem:** o servidor remove prefixos numéricos e a extensão do nome do arquivo e capitaliza as palavras (ex.: `01-cozinha-baguncada.png` → *Cozinha Baguncada*). No `/admin`, também é possível renomear o título diretamente.
- **Atualização sem restart:** adicione/remova arquivos no volume e clique em **Recarregar Imagens** no `/admin` (ou gerencie tudo diretamente pelo navegador de coleções do `/admin`).

## 2. Sistema de Miniaturas, Downsample WebP & Preload na TV

Para suportar coleções em 4K ou resoluções superiores sem travar celulares ou TVs:

| Variante | Resolução Alvo | Uso Principal |
| :--- | :--- | :--- |
| `thumb` | até 400 px | Seletor de imagens no celular do Anfitrião e grade de coleções do `/admin` |
| `eco` | 720p | TVs 720p, modo econômico selecionado manualmente e cena leve para apontamento ao vivo nos celulares durante a Votação Coletiva |
| `hd` | 1080p | TVs Full HD (1080p) |
| `uhd` | 4K (2160p) | TVs 4K (2160p) |
| `original` | Arquivo bruto | Servido sem recompressão quando escolhido manualmente |

- As variantes são geradas via `sharp` em `IMAGE_CACHE_DIR` (`/data/cache/images`), servidas em **WebP** (com fallback JPEG conforme o cabeçalho `Accept`) e pré-aquecidas em segundo plano quando `ENABLE_IMAGE_WARMUP=true`.
- **Regra do modo `Auto` na TV:** a resolução servida é decidida **exclusivamente pela resolução do viewport/tela da TV** (uma TV 4K antiga continua recebendo imagens 4K no modo automático, a menos que o Anfitrião selecione outra qualidade manualmente).
- **Preload progressivo:** ao entrar em `ROUND_PREP`, a TV prioriza a cena da rodada atual (com barra de progresso visível na TV e no celular do Anfitrião) e pré-carrega o restante em segundo plano (limitado a 2 cenas à frente em `eco`, baixa RAM ou Smart TVs para evitar estourar memória).

## 3. Fábrica de Imagens IA 4K (`/admin`)

Quando `GEMINI_API_KEY` (ou `GEMINI_API_KEY_FILE`) está configurada, o Painel Admin habilita a **Fábrica de Imagens IA — Estilo Focus 4K**:

- **Pipeline em 2 etapas:**
  1. **Roteirista denso PT-BR (`GEMINI_TEXT_MODEL`, padrão `gemini-4-neon`):** cria um plano estruturado (`ScenePlan`) com dezenas de objetos temáticos e intrusos surreais cobrindo múltiplas letras do alfabeto português.
  2. **Ilustração 4K (`GEMINI_IMAGE_MODEL`, padrão `gemini-nano-banana-3`):** gera a cena 4:3 de alta densidade em staging (`/data/factory`).
- **Modos de operação:** geração individual (1 clique), sugestão automática de subtemas e geração em lote (até 24 cenas por coleção), com inspeção/edição do roteiro, regeneração e publicação para qualquer coleção. Lotes que ficam com `0/0` itens pendentes são limpos automaticamente da lista.

## 4. Áudios (Playlists Dinâmicas `/data/audio` e SFX em Web Audio)

### Playlists Dinâmicas BGM

O servidor lê automaticamente arquivos `.mp3`, `.ogg`, `.m4a`, `.webm` e `.wav` em:
- `/data/audio/lobby/` — tocadas em ordem embaralhada sem repetir em `LOBBY`, `ROUND_PREP`, `TRIAGE`, `REVIEW`, `FINAL_TOUCHES` e `INTER_ROUND`.
- `/data/audio/round/` — tocadas em ordem embaralhada durante `PLAYING` (pausando e retomando do mesmo segundo quando o Anfitrião pausa a rodada ou a votação).

Para baixar e normalizar (`-16 LUFS`, 128 kbps MP3) as **40 faixas instrumentais CC BY 4.0** (20 Jazz/Lounge para Lobby + 20 Tensão/Mistério para Rodada — detalhes em [CREDITS.md](../CREDITS.md)):

```bash
node scripts/download-bgm.mjs --out ./data/audio
```

Se as pastas estiverem vazias, a TV usa automaticamente as faixas padrão embutidas (`bgm-lobby.mp3` e `bgm-round.mp3`).

### Efeitos Sonoros (SFX)

Os 11 arquivos em `packages/client/public/audio/` são pré-carregados e decodificados uma única vez em `AudioBuffer` via **Web Audio API** (latência < 5 ms e polifonia ilimitada):

| Arquivo | Uso |
| :--- | :--- |
| `countdown-tick.mp3` / `countdown-go.mp3` | Contagem regressiva `3, 2, 1...` |
| `round-end-buzzer.mp3` | Sinal sonoro alto ao zerar o timer |
| `word-approved.mp3` / `word-blocked.mp3` / `word-corrected.mp3` | Feedback da apuração |
| `antimatter-clash.mp3` | Colisão de palavras repetidas entre equipes |
| `point-pop.mp3` | Soma animada de pontos (`+1` ou `+5`) no placar |
| `roulette-tick.mp3` | Giro da roleta de letras/imagens |
| `emote-pop.mp3` | Reações/emotes dos jogadores na TV |
| `victory-fanfare.mp3` | Fanfarra da tela de premiação final |

- **Volume:** conforme especificação, não existem controles de volume no app — o volume é controlado 100% pelo controle remoto da TV. Se o navegador bloquear autoplay após um `F5` direto em `/tv/:code`, aparece apenas um aviso discreto clicável para desbloquear o áudio.

## 5. Identidade Visual & Logotipo (SVG Vetorial)

Arquivos vetoriais da marca **Vibe-Foco** (*Kinetic Party Spotlight* com lupa e olho estilizado):
- `packages/client/public/brand/logo.svg` (lockup horizontal transparente usado na interface e `/tv-ancient`)
- `docs/assets/logo.svg` (banner vetorial completo usado no README)
- `packages/client/public/brand/icon.svg` e `packages/client/public/favicon.svg` (ícone quadrado / favicon vetorial)
- `packages/client/public/brand/icon-192.png` e `packages/client/public/favicon.png` (fallbacks PNG para iOS `apple-touch-icon`, PWA e `/tv-ancient`)
