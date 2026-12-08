#!/bin/bash
set -e

# Builds and (re)starts the stack. Frontend and server images are built from
# the pnpm workspace, so no separate `dist` step is needed.
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"

echo "Pulling latest code..."
git pull

echo "Building and starting services..."
$COMPOSE up -d --build

echo "Deploy done."
