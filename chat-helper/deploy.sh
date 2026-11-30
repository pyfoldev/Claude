#!/bin/bash
# Развёртывание на сервере одной командой: ./deploy.sh
# Нужен Docker с Compose. Пересобирает bot.pyz (если есть python3), запускает бота и Caddy, показывает логи.
set -e
cd "$(dirname "$0")"
[ -f .env ] || { echo "Нет файла .env"; exit 1; }
if command -v python3 >/dev/null; then python3 -m zipapp source -o bot.pyz; fi
mkdir -p data
docker compose up -d --build
docker compose logs -f --tail=50 bot
