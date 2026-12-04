# Deploying GuessZA to AWS EC2

One EC2 instance runs three containers with `docker-compose.prod.yml`:

```
internet ──443/80──▶ caddy (HTTPS, Let's Encrypt) ──▶ guessza:8080 (Spring Boot) ──▶ postgres:5432
                     only container with open ports      internal Docker network only
```

The server never builds code. CI builds and tests every merge to `main`, then pushes
`ghcr.io/thembu/guessza:latest`. The server pulls that image.

## 1. AWS account safety (do this first)

1. Turn on **MFA for the root user** (account menu → Security credentials).
2. **Billing → Budgets → Create budget**: set up both templates:
   - **Zero spend budget**: emails you the first time anything costs real money (credits running out, or a paid service you didn't mean to use).
   - **Monthly cost budget** of $15, with alerts at 80% and 100%.

### What this costs

Rough on-demand prices in `us-east-1`/`eu-west-1`. Check the AWS pricing pages for current numbers:

| Item | ~USD / month |
|---|---|
| t3.micro, running 24/7 | 7.50–8.50 |
| Public IPv4 (Elastic IP), $0.005/hour | 3.65 |
| 12 GB gp3 disk | 1.00 |
| Data transfer (first 100 GB out free) | 0 |
| **Total** | **~12–13** |

New accounts get $100–200 in credits on a 6-month free plan, which covers this whole
period. The free plan **ends after 6 months**. Upgrade the account to paid before then
if you want to keep the site, or the account gets closed and its resources deleted.
After that, the cheapest ways to keep it running are a 1-year Compute Savings Plan
(about 30–40% off the instance) or moving the same compose stack to Lightsail (about $7/month for 1 GB with IPv4).

**Avoid these:** NAT Gateway (~$32/month), Load Balancer (~$16+/month), RDS for now, and
`af-south-1` (about 25% pricier). Unattached Elastic IPs are still charged, so release one
if you terminate the instance. Stopping the instance stops the compute charge only; the IP and disk still cost money.

## 2. Launch the instance

**EC2 → Launch instance** in `eu-west-1` (Ireland) or `us-east-1` (N. Virginia), the
cheapest regions. Cape Town would cut about 150 ms of latency, but GuessZA makes few API
calls per round, and the map tiles come from Google's own servers anyway.

| Setting | Value | Why |
|---|---|---|
| AMI | Ubuntu Server 24.04 LTS, **64-bit (x86)** | The CI image is built for x86 only, so don't pick Arm/Graviton |
| Instance type | `t3.micro` (1 GB) | Cheapest x86 option that runs everything, with the swap from step 5. Move to `t3.small` only if logs show OOM kills |
| Key pair | Create new → `guessza`, type ED25519, `.pem` | Download it and keep it safe. It's the only way to SSH in |
| Storage | 12 GiB gp3 | Ubuntu plus three images use about 5 GB. You pay per GB even when it's empty |
| Monitoring | Leave detailed monitoring **off** | It costs extra; basic monitoring is free |
| Security group | Create new, rules below | |

Security group inbound rules:

| Type | Port | Source |
|---|---|---|
| SSH | 22 | **My IP** (not 0.0.0.0/0) |
| HTTP | 80 | Anywhere |
| HTTPS | 443 | Anywhere |

Postgres (5432) and Spring (8080) are deliberately **not** opened.

## 3. Give it a fixed IP

**EC2 → Elastic IPs → Allocate**, then **Associate** it with the instance.
Without this the public IP changes on every stop/start and your domain breaks.

## 4. Point a domain at it

Caddy needs a domain name to get an HTTPS certificate. You can't get one for a bare IP.

- Free: [duckdns.org](https://www.duckdns.org). Sign in, create e.g. `guessza`, set its IP to your Elastic IP → `guessza.duckdns.org`.
- Or a cheap domain from any registrar, with an **A record** pointing to the Elastic IP.

Check it from PowerShell: `nslookup guessza.duckdns.org` should return your Elastic IP.

## 5. Connect and install Docker

From PowerShell on Windows, first lock down the key file (OpenSSH refuses keys other users can read):

```powershell
icacls .\guessza.pem /inheritance:r
icacls .\guessza.pem /grant:r "$($env:USERNAME):(R)"
ssh -i .\guessza.pem ubuntu@<ELASTIC_IP>
```

On the server:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y docker.io docker-compose-v2 git
sudo usermod -aG docker ubuntu     # run docker without sudo

# 2 GB swap: a safety net so a memory spike slows things down instead of crashing
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

exit   # reconnect so the docker group applies
```

## 6. Get the code and configure secrets

```bash
git clone https://github.com/thembu/GuessZA.git
cd GuessZA
cp .env.example .env
nano .env
```

Fill in `.env`. Generate the secrets on the server, and never reuse your local ones:

```bash
openssl rand -hex 24      # POSTGRES_PASSWORD
openssl rand -base64 48   # JWT_SECRET (must be base64, at least 32 bytes)
```

```
POSTGRES_DB=guessza
POSTGRES_USER=guessza
POSTGRES_PASSWORD=<generated>
GOOGLE_MAPS_API_KEY=<your key>
JWT_SECRET=<generated>
DOMAIN=guessza.duckdns.org
COMPOSE_FILE=docker-compose.prod.yml
```

`COMPOSE_FILE` makes plain `docker compose ...` use the prod file on this server, so you
can't accidentally start the dev stack with its public database port.

Then lock the file down: `chmod 600 .env`.

## 7. Let the server pull the image

GHCR packages start **private**. Pick one:

- **Make it public** (simplest; the image holds no secrets because they all come from `.env`):
  GitHub → your profile → Packages → `guessza` → Package settings → Change visibility → Public.
- **Or keep it private:** create a classic personal access token with only `read:packages`, then run
  `docker login ghcr.io -u thembu` on the server and paste the token as the password.

## 8. Allow the domain in the Google Maps key

Google Cloud Console → APIs & Services → Credentials → your key → Website restrictions → add
`https://guessza.duckdns.org/*`. Without this the map won't load, with a `RefererNotAllowedMapError` in the browser console.

## 9. Start it

```bash
docker compose pull
docker compose up -d
docker compose logs -f guessza     # wait for "Started GuesszaApplication" (Flyway migrates first)
docker compose logs caddy          # look for "certificate obtained successfully"
```

Open `https://<DOMAIN>`, register, and play a game.

## Updating after a merge to main

Wait for the CI **docker** job to finish on `main`, then on the server:

```bash
cd ~/GuessZA
git pull                 # picks up compose/Caddyfile changes
docker compose pull      # new app image
docker compose up -d     # recreates only containers whose image/config changed
docker image prune -f    # delete old images so the disk doesn't fill up
```

Flyway runs any new migrations when the app starts.

## Backups

The data lives in the `guessza_data` Docker volume on the instance's disk. If the instance
is terminated, the data goes with it. Take a manual dump:

```bash
docker exec guessza-db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > ~/guessza-$(date +%F).sql.gz
```

Copy it off the server with `scp -i .\guessza.pem ubuntu@<ELASTIC_IP>:~/guessza-*.sql.gz .` from PowerShell.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Caddy logs show certificate errors | DNS doesn't point at the Elastic IP yet, or port 80 isn't open in the security group |
| `502 Bad Gateway` | The app is still starting (give it ~30s), or it crashed: `docker compose logs guessza` |
| App keeps restarting | Missing or invalid `.env` value; the first exception in the logs names it |
| App restarted on its own | Check `docker inspect guessza --format '{{.State.OOMKilled}}'`; if `true`, raise `mem_limit` |
| `denied` when pulling the image | The package is private and the server isn't logged in (step 7) |
| Map doesn't load | The domain is missing from the Maps key restrictions (step 8) |
