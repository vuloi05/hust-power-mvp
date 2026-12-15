FROM maven:3.10.2-eclipse-temurin-25-alpine AS builder
WORKDIR /workspace

COPY .mvn ./.mvn
COPY pom.xml .
RUN --mount=type=cache,target=/root/.m2/repository,sharing=locked mvn -B dependency:go-offline

COPY src ./src
RUN --mount=type=cache,target=/root/.m2/repository,sharing=locked mvn -B clean package

FROM eclipse-temurin:25.0.5.1_2-jre-alpine-3.24 AS runtime
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
WORKDIR /app

COPY --from=builder /workspace/target/powerlink-backend-0.1.0-SNAPSHOT.jar /tmp/app.jar
RUN java -Djarmode=tools -jar /tmp/app.jar extract --destination /app \
    && rm -f /tmp/app.jar \
    && java -XX:+UseG1GC -XX:ArchiveClassesAtExit=/app/app.jsa \
        -Dspring.context.exit=onRefresh \
        -Dspring.flyway.enabled=false \
        -Dspring.jpa.hibernate.ddl-auto=none \
        -Dspring.jpa.properties.hibernate.boot.allow_jdbc_metadata_access=false \
        -Dspring.jpa.properties.hibernate.dialect=org.hibernate.dialect.PostgreSQLDialect \
        -Dspring.datasource.url=jdbc:postgresql://127.0.0.1:5432/dummy \
        -Dspring.datasource.username=dummy \
        -Dspring.datasource.password=dummy \
        -Dspring.datasource.hikari.initialization-fail-timeout=-1 \
        -jar /app/app.jar \
    && chmod a+r /app/app.jsa \
    && chown -R appuser:appgroup /app

USER appuser:appgroup
EXPOSE 8080

ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+UseG1GC"

ENTRYPOINT ["java", "-XX:SharedArchiveFile=/app/app.jsa", "-jar", "/app/app.jar"]
