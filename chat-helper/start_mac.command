#!/bin/bash
# Локальный запуск на macOS (режим polling, без домена). Двойной клик или ./start_mac.command
# Не запускайте одновременно с сервером: у одного токена должен быть один получатель обновлений.
set -e
cd "$(dirname "$0")/source"
command -v brew >/dev/null || { echo "Нет Homebrew: https://brew.sh"; exit 1; }
command -v python3.12 >/dev/null || brew install python@3.12
command -v ffmpeg >/dev/null || brew install ffmpeg
[ -d .venv ] || python3.12 -m venv .venv
source .venv/bin/activate
[ -f .venv/.deps_ok ] || { pip install -r ../requirements.lock && touch .venv/.deps_ok; }
mkdir -p data
sed -e 's#^DB_PATH=.*#DB_PATH=data/bot.db#' -e 's#^MODE=.*#MODE=polling#' -e 's#^PORT=.*#PORT=8090#' ../.env > .env
echo "Запускаю в режиме polling. Остановить: Ctrl+C"
python -m bot.main
