# Deploy na VPS

Alvo: VPS Hostinger KVM 1 com Ubuntu 24.04 LTS (decisões em
[`docs/arquitetura/2026-09-13-backend-coleta-sob-demanda.md`](../docs/arquitetura/2026-09-13-backend-coleta-sob-demanda.md)).

## O que roda

| Peça | Como | Onde |
|---|---|---|
| `sonar-api` | systemd, usuário `sonar` | `127.0.0.1:8787`, banco em `/var/lib/sonar/sonar.db` |
| `sonar-worker` | systemd, usuário `sonar`, até 1,5 GB de RAM | fala com a API local |
| Caddy | HTTPS automático | `https://<SONAR_DOMAIN>` → API |
| Segredos | `/etc/sonar/sonar.env` (640, grupo `sonar`) | nunca no repositório |

## Primeira instalação / atualização

Com acesso SSH por chave (`~/.ssh/sonar_vps`):

```bash
ssh -i ~/.ssh/sonar_vps root@<ip> 'git -C /opt/sonar pull -q 2>/dev/null; BRANCH=main bash /opt/sonar/deploy/setup-vps.sh'
```

Se `/opt/sonar` ainda não existir, clone antes:
`git clone https://github.com/bdsromulo/Sonar-AJU.git /opt/sonar`.

O script é idempotente: instala Node 24, Caddy, dependências do Chromium, swap de 2 GB,
cria o usuário `sonar`, atualiza o código para a branch pedida, (re)instala os serviços,
configura o HTTPS, SSH só por chave e firewall (22/80/443). Os tokens são gerados só na
primeira vez.

## Operação

```bash
journalctl -u sonar-worker -f                 # acompanhar coletas
journalctl -u sonar-api -n 50                 # erros da API
curl -s http://127.0.0.1:8787/health          # fila e cota do dia
grep SONAR_API_TOKEN /etc/sonar/sonar.env     # token para a Configuração do site
systemctl restart sonar-api sonar-worker      # após mudar listings.json ou o .env
```

## Backup das observações

O SQLite é a fonte de verdade no servidor. Para versionar no git:

```bash
curl -s -H "Authorization: Bearer $TOKEN" https://<domínio>/api/export/observations > data/observations.json
```

## Worker em outra máquina (opção B)

Se o IP da VPS for bloqueado, pare o worker da VPS (`systemctl disable --now sonar-worker`)
e rode numa máquina com IP residencial:

```powershell
$env:SONAR_API_URL = "https://<domínio>"; $env:SONAR_WORKER_TOKEN = "<token do worker>"
npm run worker
```
