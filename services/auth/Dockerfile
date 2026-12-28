FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
RUN mvn -B -ntp dependency:go-offline
COPY src src
RUN mvn -B -ntp package -DskipTests

FROM build AS verify
COPY checkstyle.xml .
RUN mvn -B -ntp checkstyle:check verify

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/target/auth-1.0.0.jar /app/auth.jar
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java","-jar","/app/auth.jar"]
