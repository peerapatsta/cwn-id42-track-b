# syntax=docker/dockerfile:1
# Next.js standalone build · ไม่ดึงอะไรจากเน็ตตอนรัน จึงขึ้นได้ภายใน 600 วินาทีตาม APP-SPEC ข้อ 1

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
# ใช้ npm ci ถ้ามี lockfile (เร็วและ deterministic) ไม่งั้น fallback เป็น install
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# standalone มี server.js + node_modules เท่าที่ใช้จริง
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
# เก็บ schema ไว้ให้ migrate ตอนบูต (initdb ของ postgres ทำงานเฉพาะตอน volume ว่าง)
COPY --from=builder /app/db ./db

RUN mkdir -p /app/logs

EXPOSE 3000
CMD ["node", "server.js"]
