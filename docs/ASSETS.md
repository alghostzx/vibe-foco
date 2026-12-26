# Imagens, Logotipo e Áudios — Vibe-Foco

## 1. Substituindo as Imagens das Rodadas

O servidor lê todas as imagens presentes em `IMAGES_DIR` (padrão `/data/images` no container Docker, montado em `./data/images` no host).

- **Formatos aceitos:** `.jpg`, `.jpeg`, `.png`, `.webp`.
- **Proporção recomendada:** **4:3** (ex.: `1200×900` ou `1600×1200`). Imagens em outras proporções são renderizadas com `object-contain` sobre uma moldura temática escura para **nunca cortar detalhes importantes** da cena.
- **Nomenclatura amigável:** o nome do arquivo vira o rótulo exibido no seletor (ex.: `01-cozinha-baguncada.jpg` → *Cozinha Baguncada*).
- **Atualização sem restart:** adicione ou remova arquivos em `./data/images` e clique em **Recarregar Imagens** no Painel Admin (`/admin`).

O repositório já inclui **12 cenas 4:3 ricas** em `data/images/` prontas para jogar imediatamente.

## 2. Áudios (Trilhas Dinâmicas e SFX)

Os arquivos de áudio ficam em `packages/client/public/audio/`:

| Arquivo | Uso |
| :--- | :--- |
| `bgm-lobby.mp3` | Trilha festiva no Lobby, Preparação, Apuração e Entre Rodadas |
| `bgm-round.mp3` | Trilha tensa de relógio durante a rodada ativa |
| `countdown-tick.mp3` / `countdown-go.mp3` | Contagem regressiva `3, 2, 1...` |
| `round-end-buzzer.mp3` | Sinal sonoro alto ao zerar o timer |
| `word-approved.mp3` / `word-blocked.mp3` / `word-corrected.mp3` | Feedback da apuração |
| `antimatter-clash.mp3` | Colisão e aniquilação de palavras repetidas |
| `point-pop.mp3` | Soma animada `+1` no placar |
| `roulette-tick.mp3` | Giro da roleta de letras/imagens |
| `emote-pop.mp3` | Reações/emotes dos jogadores na TV |
| `victory-fanfare.mp3` | Fanfarra da tela de premiação final |

- **Licença dos áudios inclusos:** todos os arquivos `.mp3` inclusos foram sintetizados originalmente para este projeto e são distribuídos sob licença **CC0 / MIT** (sem restrições ou necessidade de atribuição).
- **Substituição:** você pode substituir qualquer `.mp3` mantendo o mesmo nome de arquivo antes de compilar sua própria imagem Docker.
- **Volume:** conforme especificação, não há controles de volume na interface — o áudio é 100% controlado pelo controle remoto da TV e desbloqueado automaticamente no clique inicial de *Modo Televisão*.

## 3. Identidade Visual & Logotipo (100% Vetorial SVG)

Os arquivos finais da marca **Vibe-Foco** (estilo *Kinetic Party Spotlight* com lupa e olho estilizado, em caminhos vetoriais puros sem dependência de fontes) estão em:
- `packages/client/public/brand/logo.svg` (lockup horizontal transparente escalável usado na interface)
- `docs/assets/logo.svg` (banner vetorial completo com holofote prismático usado no README)
- `packages/client/public/brand/icon.svg` e `packages/client/public/favicon.svg` (ícone quadrado / favicon vetorial)
- `packages/client/public/brand/icon-192.png` e `packages/client/public/favicon.png` (fallbacks PNG gerados do vetor para iOS `apple-touch-icon` e PWA)
