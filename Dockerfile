# TAKBIS Reader - üretim imajı (Dokploy uyumlu), iki aşamalı:
#
#   1) "test"   : tüm bağımlılıklarla `npm test` koşar (birim + sunucu +
#                 anonim test belgelerinin golden karşılaştırması).
#   2) üretim   : yalnızca üretim bağımlılıkları; test/fikstür/betik İÇERMEZ.
#
# Üretim aşaması test aşamasının ürettiği /app/.test-tamam dosyasını kopyalar.
# Bu bağımlılık yüzünden BuildKit test aşamasını ATLAYAMAZ: testlerden biri
# kırılırsa imaj oluşmaz ve Dokploy eski (çalışan) sürümde kalır.

# ---------------------------------------------------------------------------
# 1) Test aşaması
# ---------------------------------------------------------------------------
FROM node:22-alpine AS test
WORKDIR /app

# Önce bağımlılık manifestleri (katman önbelleği için); geliştirme
# bağımlılıkları dahil (pdf-lib: anonimleştirici testleri)
COPY package.json package-lock.json ./
RUN npm ci && npm cache clean --force

COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY test ./test

# Testler geçerse kanıt dosyası yazılır; geçmezse RUN hata verir, derleme durur
RUN npm test && date -u +%Y-%m-%dT%H:%M:%SZ > /app/.test-tamam

# ---------------------------------------------------------------------------
# 2) Üretim aşaması
# ---------------------------------------------------------------------------
FROM node:22-alpine

# su-exec: entrypoint'te root'tan 'node' kullanıcısına düşmek için
RUN apk add --no-cache su-exec

# Çalışma dizini
WORKDIR /app

# Önce bağımlılık manifestleri (katman önbelleği için)
COPY package.json package-lock.json ./

# Yalnızca üretim bağımlılıkları.
# `npm ci` kullanıyoruz: package-lock.json'a BİREBİR uyar, böylece build
# tekrarlanabilir olur (`npm install` kilit dosyasını güncelleyip sessizce
# farklı sürüm kurabiliyordu).
# @napi-rs/canvas'ın glibc ikilisi (~35 MB) de kuruluyor (kilit dosyasında libc
# alanı yok) ama Alpine (musl) tabanında hiç yüklenmez; pdf.js musl ikilisini
# kullanır. Silme YALNIZCA Alpine'de yapılır: taban glibc'ye dönerse gereken
# ikili korunur. (tesseract paketleri OCR için bilerek kurulu, dokunulmaz.)
RUN npm ci --omit=dev \
 && if [ -f /etc/alpine-release ]; then rm -rf node_modules/@napi-rs/canvas-linux-*-gnu*; fi \
 && npm cache clean --force

# Uygulama kaynakları (test belgeleri ve betikler imaja GİRMEZ)
COPY src ./src
COPY public ./public
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Test aşamasının geçtiğinin kanıtı — bu satır test aşamasını zorunlu kılar
COPY --from=test /app/.test-tamam /app/.test-tamam

# İstatistik/erişim kaydı dizini — volume bağlanmasa da var olsun
RUN mkdir -p /app/data && chown -R node:node /app/data

# Sunucu portu (server.js process.env.PORT || 3000 dinler)
ENV PORT=3000
ENV NODE_ENV=production
EXPOSE 3000

# Sağlık kontrolü — /healthz ziyaret istatistiklerine SAYILMAZ
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null 2>&1 || exit 1

# Entrypoint veri dizinini hazırlayıp root olmayan 'node' kullanıcısına düşer
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "src/server.js"]
