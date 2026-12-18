FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .

# vite แทนค่า import.meta.env ตอน build ไม่ใช่ตอน run — ต้องส่งเข้ามาก่อนบิลด์
# prod ส่ง "/api" มาให้ (ดู docker-compose.prod.yml) จะได้ไม่ฝัง IP ลงไฟล์ JS
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
# config แยกเป็นชิ้น: ส่วนกลางของแอป + 2 โหมด (ปกติ/โดเมน) ตัวเลือกโหมดรันก่อน nginx เริ่ม (ดู nginx/40-bears-mode.sh)
COPY nginx/limits.conf /etc/nginx/conf.d/00-limits.conf
COPY nginx/app.conf nginx/mode-plain.conf nginx/mode-domain.conf.template nginx/probe.html.template /etc/nginx/bears/
COPY --chmod=755 nginx/40-bears-mode.sh /docker-entrypoint.d/40-bears-mode.sh
RUN cp /etc/nginx/bears/mode-plain.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
