# Deploy

Push a `main` → `.github/workflows/deploy.yml` en el runner self-hosted de `wefaber` → `bun install --frozen-lockfile`,
`bun run verify`, `bun run build`, `deploy/mychecklist.sh <sha>`.

`mychecklist.sh` es blue/green. El slot ocioso (`/home/hermes/mychecklist/{blue,green}`, puertos 4161/4162) recibe el
release, arranca como `mychecklist@<slot>` y tiene que responder `/ready`; después Nginx apunta a él por
`/etc/nginx/snippets/mychecklist-active.conf` y el **dominio público** tiene que responder `/ready` y `/`. Si el dominio
falla, el script vuelve solo al slot anterior. El slot anterior sigue corriendo: `deploy/mychecklist.sh --rollback`
vuelve sin recompilar.

Cada slot levanta dos listeners en loopback (ADR 0001): público 4161/4162 y tailnet 4163/4164. El script exige que
`/ready` responda en los dos antes de cambiar de slot.

## Instalación única en el VPS (hecha 2026-10-23)

`mychecklist.sh` corre un preflight de solo lectura antes de tocar nada: lista lo que falte de la lista de abajo (los
números coinciden) y sale con 1, así un deploy en un VPS sin preparar falla con la lista y no con un error de
systemd.

1. Puertos libres: `ss -ltn | grep -E ':416[1-4]'`. **4151-4154 están tomados por Colectivo** en `167.114.2.210`,
   por eso MyChecklist usa 4161-4164.
2. `mkdir -p /home/hermes/mychecklist /home/hermes/data/mychecklist /home/hermes/deploy/state/mychecklist`
3. `~/deploy/env/mychecklist.env` (los secretos viven acá, nunca en el repo). Variables:

   | Variable                                   | Qué es                                                                                                  |
   | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
   | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Credenciales de la GitHub App (ADR 0003). Sin ellas el login queda desactivado, el resto anda.          |
   | `MYCHECKLIST_TOKEN_KEY`                    | Clave AES-256 de los tokens: `openssl rand -base64 32`. Sin clave el login falla cerrado.               |
   | `MYCHECKLIST_PUBLIC_URL`                   | `https://checklist.wefaber.net`. Arma el callback y activa cookies `Secure`.                            |
   | `MYCHECKLIST_TAILNET_URL`                  | `http://vps-660e4a8c.tail7f613b.ts.net` (vhost de la tailnet, paso 5).                                  |
   | `GITHUB_APP_ID`                            | Id de la GitHub App (Settings › Developer settings › GitHub Apps › _About_). Links a GitHub (ADR 0006). |
   | `GITHUB_APP_PRIVATE_KEY`                   | Clave privada de la App (`.pem`), con los saltos de línea como `\n` literales en una sola línea.        |
   | `WCM_GATEWAY_SECRET`                       | Clave HMAC compartida con el gateway de Code Mode (32+ caracteres, ADR 0013). Opcional.                 |
   | `WCM_GATEWAY_USER`                         | Cuenta del nodo para tokens del gateway no importados acá (id o login). Opcional.                       |
   | `WCM_GATEWAY_ORG`                          | Org de esa cuenta si no es la personal. Opcional.                                                       |

   `WCM_GATEWAY_SECRET` es la misma que usa el gateway (`openssl rand -hex 32`). Sin ella el producto rechaza toda llamada
   que venga firmada por el gateway y los tokens `mck_` siguen entrando directo. Alta del producto en el gateway, en el
   host que tiene su base (una vez, y tras cada cambio del spec):

   ```bash
   bun src/cli.ts catalog publish ./spec.json --url https://checklist.wefaber.net
   bun src/cli.ts token import --label <agente> --scopes checklist:write < token.txt  # uno por cada mck_ vigente
   ```

   El `spec.json` sale de `bun run gen` (`server/mcp/generated/spec.json`). Después se verifica contra el dominio real:
   un `execute` por el gateway debe crear y leer una lista. Un token nuevo para un agente del gateway se emite en el
   host que tiene la base con `bun scripts/create-agent-token.ts --user <login|id> --name <nombre>` (puerta `public`
   por defecto; imprime el secreto una sola vez) y se encadena a `token provision --ingress public` en el gateway
   (ADR 0013).

   `GITHUB_APP_ID` y `GITHUB_APP_PRIVATE_KEY` son opcionales y van juntas: con ellas el servidor firma un JWT de la App y
   consulta lo público con un token de instalación de solo lectura (permisos _Issues_ y _Pull requests_: _Read_). La App
   tiene que estar instalada en al menos una cuenta. Sin ellas los links a repos públicos igual se resuelven, con el
   token de quien mira. La clave privada es un secreto: si se filtra, se rota desde la configuración de la App. Para
   ponerla en una línea: `awk 'NF {printf "%s\\n", $0}' clave.pem`.

   En la GitHub App, los dos callbacks: `<MYCHECKLIST_PUBLIC_URL>/auth/github/callback` y
   `<MYCHECKLIST_TAILNET_URL>/auth/github/callback`.

   **Estado actual:** `MYCHECKLIST_PUBLIC_URL`, `MYCHECKLIST_TAILNET_URL` y `MYCHECKLIST_TOKEN_KEY` cargados;
   `GITHUB_CLIENT_ID` y `GITHUB_CLIENT_SECRET` vacíos, así que el login está desactivado (`loginAvailable: false`)
   hasta que se cree la GitHub App.

4. `sudo cp deploy/mychecklist@.service /etc/systemd/system/ && sudo systemctl daemon-reload`
   <<<<<<< HEAD
5. Nginx: `deploy/nginx/mychecklist.conf` en `sites-available` + symlink, DNS de `checklist.wefaber.net`
   (CNAME proxied al apex, `~/deploy/cf-add-subdomain.py`), TLS con `certbot certonly --dns-cloudflare`
   y un `snippets/mychecklist-active.conf` inicial (`set $mychecklist_port 4161;`,
   `set $mychecklist_tailnet_port 4163;` y `set $mychecklist_root /home/hermes/mychecklist/blue/dist/web;`).
   El vhost de la tailnet es `deploy/nginx/mychecklist-tailnet.conf`: escucha solo en `100.113.187.112:80` con
   `server_name checklist.tail7f613b.ts.net`, en HTTP (un cert de `ts.net` requiere `tailscale cert` con HTTPS
   habilitado en el tailnet).
6. sudoers del usuario del runner (`hermes` tiene `NOPASSWD: ALL` en este VPS, el paso queda cubierto).
7. Backup horario: `~/deploy/mychecklist-backup.sh` + `mychecklist-backup.{service,timer}`
   (`sqlite3` no está instalado; el script usa `python3` + `VACUUM INTO`, verifica `integrity_check` y rota a 7 días).
   Restauración: parar el slot, copiar el `.db` del backup sobre `~/data/mychecklist/mychecklist.db`, arrancar.
   \=======
8. Nginx: `deploy/nginx/mychecklist.conf` en `sites-available` + symlink, DNS de `checklist.wefaber.net`, TLS como los
   otros vhosts y un `snippets/mychecklist-active.conf` inicial (`set $mychecklist_port 4161;`,
   `set $mychecklist_tailnet_port 4163;` y `set $mychecklist_root /home/hermes/mychecklist/blue/dist/web;`).
   El vhost de la tailnet es `deploy/nginx/mychecklist-tailnet.conf`: es una plantilla, hay que completar la IP de
   Tailscale y el nombre antes de instalarla.
9. sudoers del usuario del runner, sin contraseña y limitado a: `systemctl start|stop|status|reload` sobre
   `mychecklist@*` y `nginx`, `nginx -t` y `tee /etc/nginx/snippets/mychecklist-active.conf`.
10. Backup horario: `sqlite3 /home/hermes/data/mychecklist/mychecklist.db "VACUUM INTO '/home/hermes/data/mychecklist/backups/$(date +%F-%H).db'"`
    (timer de systemd) y un simulacro de restauración antes de abrirlo.

> > > > > > > origin/main

## Pendientes conocidos

- Las migraciones corren al arrancar el slot mientras el anterior sigue sirviendo el mismo SQLite: tienen que ser
  compatibles hacia atrás (aditivas) por un release.
- Los scripts se escribieron sin acceso al VPS. Solo están verificados con `bash -n`.
