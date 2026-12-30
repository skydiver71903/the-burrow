FROM oven/bun:1

WORKDIR /app

COPY package.json bun.lock* ./
# THE DÉISE: the dog-spotter's engine ships for every system; the box only needs its own.
RUN bun install --frozen-lockfile && rm -rf node_modules/onnxruntime-node/bin/napi-v6/win32 node_modules/onnxruntime-node/bin/napi-v6/darwin

COPY . .
RUN bun run build && mkdir -p /app/var && chown -R bun:bun /app && chmod 0777 /app/var

ENV NODE_ENV=production
ENV BURROW_PORT=7780
ENV BURROW_HOST=0.0.0.0

EXPOSE 7780

VOLUME ["/app/var"]

USER bun

CMD ["sh", "-c", "mkdir -p /app/var && if [ ! -f /app/var/burrow.sqlite ]; then bun run seed; fi && exec bun start"]
