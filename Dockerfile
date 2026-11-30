FROM node:24.22.3-bookworm-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src/ ./src/
RUN npm run build

FROM eclipse-temurin:21-jdk-jammy AS backend
WORKDIR /build/backend
COPY backend/pom.xml backend/mvnw ./
COPY backend/.mvn/ ./.mvn/
COPY backend/src/main/ ./src/main/
COPY --from=frontend /build/frontend/dist/ ./src/main/resources/static/
RUN sh ./mvnw -B -ntp package

FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
ENV SERVER_ADDRESS=0.0.0.0 \
    SERVER_PORT=8080 \
    RAG_APP_HOME=/var/lib/course-rag
RUN mkdir -p /var/lib/course-rag && chown 10001:10001 /var/lib/course-rag
COPY --from=backend /build/backend/target/course-rag-backend.jar ./course-rag-backend.jar
USER 10001:10001
ENTRYPOINT ["java", "-Djdk.httpclient.disableRetryConnect=true", "-Djdk.httpclient.enableAllMethodRetry=false", "-jar", "/app/course-rag-backend.jar"]
