#!/usr/bin/env bash
# Starts the identity providers of docker-compose.yml and Tassello on ROS 2
# Humble against them, at http://localhost:8080 (see README.md). Run from
# anywhere; needs Docker. Development only: fixed passwords.
set -euo pipefail

cd "$(dirname "$0")"
REPO=$(cd ../.. && pwd)
DOCKER=${DOCKER:-docker}

# OpenLDAP's own certificate has expired: a CA and a certificate for "ldap"
if [[ ! -f run/certs/openldap/ldap.crt ]]; then
  mkdir -p run/certs/openldap
  (
    cd run/certs/openldap
    openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Tassello dev LDAP CA" -keyout ca.key -out ca.crt 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -subj "/CN=ldap" -keyout ldap.key -out ldap.csr 2>/dev/null
    printf 'subjectAltName=DNS:ldap\nextendedKeyUsage=serverAuth\n' > ext.cnf
    openssl x509 -req -in ldap.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 365 -extfile ext.cnf -out ldap.crt 2>/dev/null
    chmod 644 ldap.key
  )
  cp run/certs/openldap/ca.crt run/certs/openldap-ca.pem
fi

$DOCKER compose up -d

echo "Waiting for the domain controller..."
until $DOCKER compose exec -T samba samba-tool user list >/dev/null 2>&1; do sleep 3; done
$DOCKER compose exec -T samba bash < samba/seed.sh
$DOCKER compose cp samba:/usr/local/samba/private/tls/ca.pem run/certs/samba-ca.pem

mkdir -p run/auth run/panels
chmod 700 run/auth
cp providers.json run/auth/providers.json
chmod 600 run/auth/providers.json

# Tassello's own modules, built for Humble, apart from the host's
$DOCKER build -q -t tassello-humble -f Dockerfile.humble . >/dev/null
RUN=($DOCKER run --rm -v "$REPO:/tassello" -v tassello-humble-modules:/tassello/node_modules tassello-humble)
"${RUN[@]}" bash -c "source /opt/ros/humble/setup.bash && npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null && chown -R $(id -u):$(id -g) dist"

$DOCKER rm -f tassello-humble-server >/dev/null 2>&1 || true
$DOCKER run -d --name tassello-humble-server --network host \
  --add-host ldap:127.0.0.1 --add-host dc1.corp.example:127.0.0.1 \
  -e TASSELLO_ADMIN_PASSWORD=Local-sign-in-pass-1 \
  -v "$REPO:/tassello" -v tassello-humble-modules:/tassello/node_modules tassello-humble \
  bash -c 'source /opt/ros/humble/setup.bash && exec node src/server/cli.ts --port 8080 --host 127.0.0.1 --auth-dir /tassello/dev/sso/run/auth --panels-dir /tassello/dev/sso/run/panels' >/dev/null

echo "Waiting for Tassello and Keycloak..."
until curl -sf -o /dev/null http://127.0.0.1:8080/api/auth/session; do sleep 1; done
until curl -sf -o /dev/null http://localhost:8180/realms/robots/.well-known/openid-configuration; do sleep 2; done
echo "Ready: http://localhost:8080 (node dev/sso/try.mjs to check the sign-ins)"
