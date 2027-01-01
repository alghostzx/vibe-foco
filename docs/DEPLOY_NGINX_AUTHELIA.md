# Deploy em Produção: Debian + Nginx + Certbot + Authelia

Este guia cobre a hospedagem do **Vibe-Foco** em um subdomínio público (ex.: `foco.seudominio.com`) com:
- O jogo acessível diretamente sem login para a TV (incluindo redirecionamento automático pelo app para `/tv-ancient` em Smart TVs antigas — sem precisar de regra extra no Nginx) e celulares;
- O painel **`/admin`** (incluindo `/admin/api/*`, cache, coleções e Fábrica IA) protegido pelo **Authelia** no Nginx;
- TLS via **Certbot**, suporte completo a **WebSockets (Socket.IO)** e streaming de áudio com **HTTP Range (`206`)**;
- Chave da API Gemini isolada em arquivo de segredos fora do repositório (`chmod 400`).

---

## 1. Subindo o Container Docker

No seu servidor Debian:

```bash
mkdir -p /opt/vibe-foco/data/images /opt/vibe-foco/data/audio /opt/vibe-foco/data/cache/images /opt/vibe-foco/data/factory
cd /opt/vibe-foco

# (Opcional) Baixe as 40 faixas instrumentais CC BY 4.0 normalizadas (-16 LUFS)
node scripts/download-bgm.mjs --out /opt/vibe-foco/data/audio

# (Opcional) Guarde a chave do Gemini em um arquivo de segredos restrito (fora do git)
mkdir -p ~/.secrets && chmod 700 ~/.secrets
echo 'GEMINI_API_KEY=sua_chave_aqui' > ~/.secrets/vibe-foco.env
chmod 400 ~/.secrets/vibe-foco.env
```

Crie seu `compose.yaml` (ou use o `docker-compose.yml` do repositório + `.env` / `env_file`):

```yaml
services:
  vibe-foco:
    image: ghcr.io/alghostzx/vibe-foco:latest
    container_name: vibe-foco
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
    env_file:
      - /home/seu-usuario/.secrets/vibe-foco.env # opcional (Fábrica IA)
    environment:
      NODE_ENV: production
      PORT: "3000"
      HOST: "0.0.0.0"
      APP_ORIGIN: "https://foco.seudominio.com"
      TRUST_PROXY: "1"
      DATA_DIR: "/data"
      IMAGES_DIR: "/data/images"
      AUDIO_DIR: "/data/audio"
      IMAGE_CACHE_DIR: "/data/cache/images"
      FACTORY_DIR: "/data/factory"
      ENABLE_IMAGE_WARMUP: "true"
      ROOM_TTL_HOURS: "4"
      MAX_CONCURRENT_ROOMS: "20"
      MAX_DEVICES_PER_ROOM: "30"
      ADMIN_PASSWORD: ""
      GEMINI_TEXT_MODEL: "gemini-4-neon"
      GEMINI_IMAGE_MODEL: "gemini-nano-banana-3"
    volumes:
      - /opt/vibe-foco/data:/data
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
```

Suba e valide o healthcheck:

```bash
docker compose pull && docker compose up -d
curl -fsS http://127.0.0.1:3000/health
# Resposta esperada: {"status":"ok","service":"vibe-foco","version":"3.2.0","imagesLoaded":...}
```

> **Dica de permissões:** o container roda como `USER node` (não-root). Certifique-se de que os diretórios de `/data/images`, `/data/audio` (leitura) e `/data`, `/data/cache/images`, `/data/factory` (escrita) estejam acessíveis pelo container.

---

## 2. Configuração do Nginx (Debian)

Crie `/etc/nginx/sites-available/vibe-foco.conf` (assumindo que você já possui os snippets padrão do Authelia, como `/etc/nginx/snippets/authelia-location.conf` e `/etc/nginx/snippets/authelia-authrequest.conf`):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name foco.seudominio.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name foco.seudominio.com;

    ssl_certificate /etc/letsencrypt/live/foco.seudominio.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/foco.seudominio.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    # Endpoint interno do Authelia
    include /etc/nginx/snippets/authelia-location.conf;

    # 1. Painel Admin e todas as APIs /admin/api/* protegidos pelo Authelia
    location ^~ /admin {
        include /etc/nginx/snippets/authelia-authrequest.conf;

        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }

    # 2. Socket.IO (WebSockets com upgrade e timeout longo)
    location /socket.io/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    # 3. Assets estáticos fingerprinted do Vite + mídia
    location /assets/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }

    # 4. Jogo público (TV moderna, /tv-ancient, celulares, imagens WebP e áudio Range)
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Ative o site e valide a sintaxe:

```bash
sudo ln -s /etc/nginx/sites-available/vibe-foco.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
# Se ainda não tiver o certificado:
# sudo certbot --nginx -d foco.seudominio.com
```

---

## 3. Regra de Acesso no Authelia (`configuration.yml`)

Garanta que o Authelia exija autenticação para `/admin`:

```yaml
access_control:
  rules:
    - domain: "foco.seudominio.com"
      resources:
        - "^/admin(/.*)?$"
      policy: two_factor # ou one_factor
```

## 4. Nota sobre Anti-Bot (Anubis) e iCloud Private Relay no `/socket.io/`

Se você utilizar middlewares anti-bot com `auth_request` no Nginx (como o **Anubis**) que amarram o cookie de verificação ao IP do cliente, **evite aplicar esse `auth_request` diretamente sobre `location /socket.io/`**:

- Dispositivos **iOS com iCloud Private Relay** (ou VPNs com rotação de saída) trocam frequentemente de endereço IP durante uma mesma partida.
- Quando o WebSocket tenta reconectar a partir de um novo IP de saída, um desafio `auth_request` amarrado a IP responde com HTML/redirecionamento em vez do handshake do Socket.IO, fazendo o celular ficar preso em *"Conectando à sala..."*.
- O próprio servidor do Vibe-Foco já protege o Socket.IO com tokens criptográficos de 256 bits, códigos de 6 caracteres sem ambiguidade, validação Zod e *rate-limit* por IP/socket, enquanto `location /` pode continuar protegido normalmente.

## 5. Atualizando o Container

```bash
cd /opt/vibe-foco
docker compose pull && docker compose up -d
```

As salas ativas salvas em `/opt/vibe-foco/data/vibe-foco.db`, as coleções de imagens, o cache WebP e as trilhas de áudio são preservados automaticamente, e qualquer rodada em andamento volta pausada com segurança.
