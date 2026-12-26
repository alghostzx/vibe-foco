<div align="center">
  <img src="docs/assets/logo.svg" alt="Vibe-Foco" width="660" />

  <h1>Vibe-Foco</h1>
  <p><strong>Party game auto-hospedado estilo Jackbox para sala de estar: 2 equipes, 1 TV passiva, celulares na mão e muita disputa!</strong></p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0ea5b7.svg" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/node-%3E%3D22-10b981.svg" alt="Node 22+" />
    <img src="https://img.shields.io/badge/docker-multi--arch%20amd64%2Farm64-3b82f6.svg" alt="Docker Multi-Arch" />
    <img src="https://img.shields.io/badge/lang-pt--BR-f97316.svg" alt="Português BR" />
  </p>
</div>

---

## O que é o Vibe-Foco?

O **Vibe-Foco** é um jogo de festa em equipe auto-hospedado (inspirado em jogos de encontrar palavras em cenas ilustradas + a energia festiva de **Jackbox**):

- **Tela Principal na TV (`/tv`):** 100% passiva após abrir a sala. Exibe código alfanumérico de 6 caracteres + QR Code, lobby ao vivo, cena 4:3 em destaque com painel lateral, contagem `3, 2, 1...`, apuração pública com emotes flutuantes, **aniquilação de antimatéria** para palavras repetidas entre equipes, resumo entre rodadas e painel de MVPs. Trilha sonora dinâmica + SFX com volume 100% no controle remoto da TV.
- **Celulares (`/join/:code`):** Entram via QR Code ou código manual, escolhem ícone do aparelho, informam 1 ou mais nomes de jogadores compartilhando o aparelho e entram em uma das 2 equipes. O primeiro aparelho conectado vira o **Anfitrião** (insígnia estrela de xerife ⭐ — sem coroa), jogando normalmente enquanto conduz configurações, pausas, letras e apuração.
- **Painel Admin (`/admin`):** Isolado estritamente sob `/admin` e `/admin/api/*` para proteger facilmente com **Authelia no Nginx**, permitindo encerrar salas zumbis e recarregar o volume de imagens sem reiniciar o container.

---

## Destaques de Gameplay & Segurança

- **Normalização inteligente:** acentos e hífens são normalizados automaticamente na validação de letra inicial, deduplicação na mesma equipe e aniquilação de antimatéria (`árvore` vale para `A`; `água` = `agua`; `guarda-chuva` = `guarda chuva`), preservando o texto original digitado na tela.
- **Pausa à prova de trapaça:** quando o anfitrião pausa, a imagem desaparece da TV e o servidor deixa de projetar qualquer palavra para **todos** os celulares — inclusive o do anfitrião.
- ***Grace Time* de 5 segundos:** ao zerar o timer, quem estava com o campo vazio é bloqueado na hora; quem já estava digitando tem 5s extras para terminar e enviar apenas aquela única palavra.
- **Apuração festiva + *Final Touches*:** conferência palavra a palavra (alternando equipe inicial a cada rodada) com selos *Aprovada*, *Bloqueada* e *Corrigida e Aprovada*, emotes animados dos jogadores na TV e revisão final antes da contagem.
- **Persistência SQLite + Adoção de Sessão Órfã:** sobrevive a recarregamentos, troca de celular e até restart do container Docker (com adoção direta de aparelhos desconectados e *Forçar Retomada* para aparelhos travados).
- **Pronto para subdomínio público sem Authelia no jogo:** código de 6 caracteres alfanuméricos sem ambiguidade (`0/O/1/I/L` excluídos), *rate-limit* por IP/socket, teto de salas, TTL automático (4h), tokens criptográficos de 256 bits, Helmet/CSP, CORS restrito e container `non-root`.

---

## Início Rápido com Docker (Produção)

### 1. Usando a imagem publicada no GitHub Container Registry (GHCR)

```bash
# Crie a pasta de dados/imagens
mkdir -p data/images

# Configure o .env a partir do exemplo
cp .env.example .env
# Edite APP_ORIGIN=https://foco.seudominio.com

# Suba o container (escuta em 127.0.0.1:3000 pronto para Nginx)
docker compose up -d
```

> Na primeira inicialização, se `./data/images` estiver vazia, o container popula automaticamente as **12 cenas 4:3 padrão** inclusas na imagem. Para usar suas próprias imagens, basta colocar arquivos `.jpg`, `.jpeg`, `.png` ou `.webp` em `./data/images` e clicar em **Recarregar Imagens** no `/admin`.

### 2. Build local via Docker Compose

```bash
docker compose -f docker-compose.dev.yml up --build
```

Acesse `http://localhost:3000`.

---

## Desenvolvimento Local

Pré-requisitos: **Node.js 22+** e **pnpm 9+**.

```bash
# Instalar dependências
pnpm install

# Compilar o pacote compartilhado e rodar servidor + Vite em modo dev
pnpm --filter @vibe-foco/shared build
pnpm dev
```

- Frontend (Vite com hot-reload): `http://localhost:5173`
- Backend (Fastify + Socket.IO): `http://localhost:3000`
- Painel Admin: `http://localhost:5173/admin`

---

## Variáveis de Ambiente

| Variável | Padrão | Descrição |
| :--- | :--- | :--- |
| `PORT` | `3000` | Porta HTTP/WS interna do servidor |
| `HOST` | `0.0.0.0` | Interface de bind no container |
| `NODE_ENV` | `production` | `development`, `production` ou `test` |
| `APP_ORIGIN` | `http://localhost:5173` | Origem pública permitida no CORS/Socket.IO (aceita múltiplas separadas por vírgula) |
| `TRUST_PROXY` | `1` | Quantidade de proxies confiáveis na frente (`1` para Nginx local no Debian) |
| `DATA_DIR` | `/data` | Diretório persistente do banco SQLite (`vibe-foco.db`) |
| `IMAGES_DIR` | `/data/images` | Diretório montado contendo as imagens 4:3 das rodadas |
| `AUDIO_DIR` | `/data/audio` | Diretório opcional com subpastas `lobby/` e `round/` para playlists BGM embaralhadas |
| `ROOM_TTL_HOURS` | `4` | Horas de inatividade antes de expirar e remover uma sala automaticamente |
| `MAX_CONCURRENT_ROOMS` | `20` | Teto global de salas simultâneas (anti-abuso) |
| `MAX_DEVICES_PER_ROOM` | `30` | Limite de aparelhos por sala |
| `ADMIN_PASSWORD` | *(vazio)* | Senha interna **opcional** para `/admin`. Deixe vazio se protegido por Authelia no Nginx |

---

## Testes Automatizados

```bash
# Qualidade estática e build
pnpm lint && pnpm typecheck && pnpm build

# Testes unitários + integração com cobertura V8
pnpm test:coverage

# Testes End-to-End (Playwright: TV + Anfitrião + Jogador B + Admin)
pnpm test:e2e
```

---

## Documentação Adicional

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Arquitetura, diagrama de estados (FSM), esquema SQLite e modelo de segurança.
- [CREDITS.md](CREDITS.md) — Créditos das 40 trilhas instrumentais (Kevin MacLeod — CC BY 4.0) e instruções para baixar a playlist via `node scripts/download-bgm.mjs`.
- [docs/PROTOCOL.md](docs/PROTOCOL.md) — Referência completa de eventos Socket.IO e endpoints REST/Admin.
- [docs/DEPLOY_NGINX_AUTHELIA.md](docs/DEPLOY_NGINX_AUTHELIA.md) — Receita passo a passo para **Debian + Nginx + Certbot + Authelia** trancando `/admin`.
- [docs/TESTING.md](docs/TESTING.md) — Guia das camadas de testes (unitários, integração e Playwright E2E).
- [docs/ASSETS.md](docs/ASSETS.md) — Padrão de imagens 4:3, substituição de áudios/SFX e licenças.

---

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](LICENSE) para mais detalhes.
