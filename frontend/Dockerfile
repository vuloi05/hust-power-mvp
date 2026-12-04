FROM node:26.13.1-alpine3.24 AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npx tsc --noEmit && npm run lint && npm run build

FROM nginx:1.30.8-alpine3.24 AS runtime
# Grant CAP_NET_BIND_SERVICE so non-root nginx user can bind standard container port 80.
RUN apk add --no-cache libcap \
    && setcap cap_net_bind_service=+ep /usr/sbin/nginx \
    && apk del libcap

COPY nginx.main.conf /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx.security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=builder /app/dist /usr/share/nginx/html

RUN mkdir -p /etc/nginx/snippets /var/cache/nginx \
    && chown -R nginx:nginx /usr/share/nginx/html /var/cache/nginx /var/log/nginx /etc/nginx/conf.d /etc/nginx/snippets

USER nginx
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
