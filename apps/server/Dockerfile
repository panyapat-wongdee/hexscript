# syntax=docker/dockerfile:1
FROM eclipse-temurin:25-jdk-alpine@sha256:22edbb1021420ae6e248519d1af07577742314d67d4c60fcbb2e285b7e47fa78 AS builder
WORKDIR /workspace

COPY gradle gradle
COPY gradlew build.gradle settings.gradle gradle.lockfile ./
COPY src/main src/main
RUN --mount=type=cache,target=/root/.gradle \
    sed -i 's/\r$//' gradlew && chmod +x gradlew \
    && ./gradlew bootJar --no-daemon \
    && mkdir -p /app \
    && find build/libs -maxdepth 1 -type f -name '*.jar' ! -name '*-plain.jar' -exec cp {} /app/app.jar \; \
    && test -s /app/app.jar \
    && java -Djarmode=tools -jar /app/app.jar extract --destination /app/application

FROM eclipse-temurin:25-jre-alpine@sha256:69c2a26e9894016e274c880fa542956d005b3755f84db765145185e87405bd89 AS runtime
WORKDIR /app/application

# Changing this value (CI passes the workflow run id) invalidates the cached
# layer so Alpine security fixes are always pulled in.
ARG APK_UPGRADE_CACHE_BUST=local
RUN echo "apk upgrade cache bust: ${APK_UPGRADE_CACHE_BUST}" \
    && apk upgrade --no-cache && addgroup -S hexscript && adduser -S -G hexscript hexscript
COPY --from=builder --chown=root:hexscript --chmod=a-w,a+rX /app/application /app/application

RUN java -Xmx512m -XX:+UseCompressedOops -XX:+UseSerialGC -XX:TieredStopAtLevel=1 \
    -XX:ArchiveClassesAtExit=/tmp/app.jsa \
    -Dspring.context.exit=onRefresh \
    -jar /app/application/app.jar --server.port=0 \
    && mv /tmp/app.jsa /app/application/app.jsa \
    && chown root:hexscript /app/application/app.jsa \
    && chmod 0444 /app/application/app.jsa

USER hexscript

ENV PORT=8080
ENV JAVA_OPTS="-XX:+UseCompressedOops -XX:+UseSerialGC -XX:MaxRAMPercentage=50.0 -XX:MaxMetaspaceSize=96m -XX:ReservedCodeCacheSize=48m -XX:TieredStopAtLevel=1 -XX:+ExitOnOutOfMemoryError -Xss256k"
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
    CMD wget -q -O - "http://127.0.0.1:${PORT:-8080}/api/health" > /dev/null || exit 1

ENTRYPOINT ["sh", "-c", "exec java ${JAVA_OPTS:--XX:+UseCompressedOops -XX:+UseSerialGC -XX:MaxRAMPercentage=50.0 -XX:MaxMetaspaceSize=96m -XX:ReservedCodeCacheSize=48m -XX:TieredStopAtLevel=1 -XX:+ExitOnOutOfMemoryError -Xss256k} -XX:SharedArchiveFile=/app/application/app.jsa -jar /app/application/app.jar \"$@\"", "--"]
