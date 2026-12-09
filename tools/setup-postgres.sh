#!/usr/bin/env bash
# Prepara o PostgreSQL local de desenvolvimento NESTA VM.
#
# Por que este script existe: a VM pode ser substituída e tudo fora de
# ~/workspace se perde (incluindo pacotes apt). Rodar este script
# restaura o ambiente: instala o PostgreSQL, sobe o serviço e cria
# papel/bancos com as credenciais do .env.example. É idempotente.
#
# Uso: bash tools/setup-postgres.sh
set -e

if ! command -v psql >/dev/null 2>&1; then
  echo "[setup] Instalando PostgreSQL via apt..."
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql
fi

# Sobe o serviço (systemd ou script de serviço, o que houver).
if command -v pg_lsclusters >/dev/null 2>&1; then
  pg_lsclusters | grep -q "online" || sudo pg_ctlcluster 16 main start || true
fi
service postgresql start 2>/dev/null || true
sleep 2

echo "[setup] Criando papel e bancos (idempotente)..."
sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='harcal'" | grep -q 1 \
  || sudo -u postgres psql -c "CREATE ROLE harcal LOGIN CREATEDB PASSWORD 'harcal_dev_local';"
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='harcal'" | grep -q 1 \
  || sudo -u postgres createdb -O harcal harcal
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='harcal_test'" | grep -q 1 \
  || sudo -u postgres createdb -O harcal harcal_test

PGPASSWORD=harcal_dev_local psql -h localhost -U harcal -d harcal -tAc "SELECT '[setup] PostgreSQL pronto: ' || version();"
