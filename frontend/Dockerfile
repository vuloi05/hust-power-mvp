FROM node:26.13.1-alpine3.24 AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/qr-encoder/package.json ./packages/qr-encoder/package.json
COPY packages/qr-decoder/package.json ./packages/qr-decoder/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci

COPY packages ./packages
COPY frontend ./frontend
RUN npm run build --workspace=@hust-power/qr-encoder --workspace=@hust-power/qr-decoder \
    && npm --workspace=frontend exec -- tsc --noEmit \
    && npm run lint --workspace=frontend \
    && npm run build --workspace=frontend

FROM nginx:1.30.8-alpine3.24 AS runtime
# Grant CAP_NET_BIND_SERVICE so non-root nginx user can bind standard container port 80.
RUN apk add --no-cache libcap \
    && setcap cap_net_bind_service=+ep /usr/sbin/nginx \
    && apk del libcap

COPY frontend/nginx.main.conf /etc/nginx/nginx.conf
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY frontend/nginx.security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=builder /app/frontend/dist /usr/share/nginx/html

RUN mkdir -p /etc/nginx/snippets /var/cache/nginx \
    && chown -R nginx:nginx /usr/share/nginx/html /var/cache/nginx /var/log/nginx /etc/nginx/conf.d /etc/nginx/snippets

USER nginx
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
