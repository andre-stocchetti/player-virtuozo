# Deployment Guide - Virtuozo Player

## DNS Configuration

Create an A record pointing to the Hostinger VPS:

```
player.virtuozo.io  →  A  →  <IP_SERVEUR_HOSTINGER>
```

Use the same IP as `carbon400.com`.

## Deploy

Push to the `deploy-production` branch to trigger automatic deployment:

```bash
git checkout -b deploy-production
git push -u origin deploy-production
```

## GitHub Secrets Required

Same secrets as carbon400/website:
- `SSH_HOST` - Hostinger VPS IP
- `SSH_USER` - SSH username
- `SSH_PRIVATE_KEY` - SSH private key

## Server Setup (first time)

```bash
ssh user@server
mkdir -p ~/player
```

The GitHub Action handles everything else (Docker image build, transfer, compose up).

## SSL

Handled automatically by Traefik + Let's Encrypt (same setup as carbon400).
