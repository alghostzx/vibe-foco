# Deploy em Produção: Debian + Nginx + Certbot + Authelia

Este guia cobre a hospedagem do **Vibe-Foco** em um subdomínio público (ex.: `foco.seudominio.com`) com:
- O jogo acessível diretamente sem login para a TV e celulares;
- O painel **`/admin`** (incluindo `/admin/api/*`) protegido pelo **Authelia** no Nginx;
- TLS via **Certbot** e suporte completo a **WebSockets (Socket.IO)**.

---

## 1. Subindo o Container Docker

No seu servidor Debian:

```bash
mkdir -p /opt/vibe-foco/data/images
cd /opt/vibe-foco

# Baixe o docker-compose.yml e crie o .env
cat <<'EOF' > .env
APP_ORIGIN=https://foco.seudominio.com
ROOM_TTL_HOURS=4
MAX_CONCURRENT_ROOMS=20
MAX_DEVICES_PER_ROOM=30
ADMIN_PASSWORD=
EOF

docker compose pull
docker compose up -d
```

Verifique se o container responde localmente:

```bash
curl -fsS http://127.0.0.1:3000/health
```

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
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    # 3. Jogo público (TV, celulares e assets)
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

Ative o site e emita/valide o certificado com Certbot:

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

## 4. Atualizando o Container

```bash
cd /opt/vibe-foco
docker compose pull && docker compose up -d
```

As salas ativas salvas em `/opt/vibe-foco/data/vibe-foco.db` são preservadas automaticamente e qualquer rodada em andamento volta pausada com segurança.
