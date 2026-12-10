#!/bin/sh
# Власний центр сертифікації (CA) для приватної зони .politechlinux.
# Запуск: sudo sh deploy/make-certs.sh /etc/nginx/certs
set -eu
OUT="${1:?вкажіть каталог для сертифікатів}"
SITE=vladyslav-tsiusmak.politechlinux
mkdir -p "$OUT"
cd "$OUT"
umask 077   # приватні ключі читає тільки власник

[ -f ca.key ] || openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
    -keyout ca.key -out ca.crt -subj "/CN=Tsiusmak Coursework CA" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign"

openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=api.$SITE"
cat > ext.cnf <<EXT
subjectAltName=DNS:$SITE,DNS:api.$SITE,DNS:api.tsiusmak.politechlinux
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
EXT
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
    -out server.crt -days 397 -extfile ext.cnf
rm server.csr ext.cnf
chmod 644 ca.crt server.crt
echo "Готово. Імпортуйте $OUT/ca.crt у браузер як довірений центр."
