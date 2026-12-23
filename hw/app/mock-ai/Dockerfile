# syntax=docker/dockerfile:1
# ไม่มี dependency ภายนอก → build เสร็จในไม่กี่วินาที
FROM node:22-alpine
WORKDIR /app
COPY server.js ./
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --retries=10 \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
