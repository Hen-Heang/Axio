# Former project index

> **Moved out.** On 2026-11-30, with the user's explicit approval, the four trees
> described here were removed from this repository because the project no longer
> focuses on Spring. They were moved unchanged to a folder outside the repository and
> remain in git history (last present at commit `2d8b512`). The index below is kept
> as a historical record; its paths no longer exist in the working tree.

Recorded 2026-09-22 from the tracked manifests and configuration files at commit
`cd9c8c3`. This is an index of the Java projects that predate the Harness and are
preserved unchanged inside this repository. It exists so the trees can be
navigated and reasoned about without opening fifty build files.

Nothing listed here was built, started, or tested to produce this index. Versions
are what the manifests declare, not what has been verified to resolve or compile.
The "needs to run" column is inferred from declared dependencies and checked-in
configuration; treat it as a hint, not a validated prerequisite list.

## Preservation boundary

`projects/AuthHub/`, `projects/heang-api-center/`, `projects/heang-dev-lab/` and
`projects/spring-boot-lab/` are independent projects. Per `AGENTS.md` they are
not merged, deleted, or refactored as part of Harness work.

On 2026-09-22, with the user's explicit approval, the four trees were relocated
from the repository root into `projects/`. That was a container move and nothing
more: every file kept its name and contents, no build file, wrapper, or
configuration changed, and each project still builds exactly as it did before.
Git recorded it as 1,255 renames.

What that move deliberately did **not** do: it did not combine the four into one
build, and it did not reconcile the two divergent AuthHub copies. Neither is
possible without editing the projects themselves, and both remain separate
decisions that have not been taken. See
[the two AuthHub copies](#the-two-authhub-copies) and
[why there is no single build](#why-there-is-no-single-build).

Project-local instructions apply inside these trees:
`projects/AuthHub/CLAUDE.md` and `projects/heang-dev-lab/CLAUDE.md`.

## Inventory

| Tree | Tracked files | Build roots | Build system |
| --- | ---: | ---: | --- |
| `projects/spring-boot-lab/` | 805 | 38 Maven + 1 Gradle | Maven, plus the nested AuthHub |
| `projects/heang-dev-lab/` | 229 | 1 | Maven |
| `projects/AuthHub/` | 196 | 2 Gradle | Gradle |
| `projects/heang-api-center/` | 25 | 1 | Maven |
| **Total** | **1,255** | **43** | |

54 `pom.xml` files exist; 14 of them are modules of three aggregators, leaving 40
Maven build roots. Three Gradle roots complete the set. There is no
repository-wide reactor and no root pom in `projects/spring-boot-lab/`.

Combined on-disk size is roughly 14 MB. None of these trees is part of the npm
workspaces, the TypeScript project references, or any `npm run` script, so they
add no time to `npm run check` and are never typechecked, linted, or built by
Harness tooling.

## `projects/AuthHub/` — Gradle, Java 17, Spring Boot 3.5.15

Multi-module authentication monorepo, group `com.henheang`, PostgreSQL. The
Gradle wrapper is checked in, including `gradle-wrapper.jar`.

| Module | Role |
| --- | --- |
| `common-api` | Base library: shared utilities, MapStruct mapping, OpenAPI. No application of its own. |
| `security-api` | Authentication service: JWT with refresh and revocation, Google ID-token login, MFA (TOTP), password reset, audit logging, rate limiting. |
| `todoapi` | Sample business API built on the other two. |

Each module carries one generated `…ApplicationTests` context-load test. Needs
PostgreSQL to start.

### `projects/AuthHub/legacy/spring-jwt-auth` — Gradle, Java 17, Spring Boot 3.5.15

Separate archived single-project Gradle build, root project name
`JWT_Authentication`, group `com.example`. Not a module of the AuthHub build — it
has its own settings file and wrapper. JWT plus Spring Security plus JPA on
PostgreSQL.

## `projects/heang-api-center/` — Maven, Java 17, Spring Boot 4.0.3

Group `com.henheang`. WebFlux and API-gateway practice: actuator, Data JPA,
validation, PostgreSQL. One generated context-load test. Maven wrapper present as
`mvnw` plus `.mvn/wrapper/maven-wrapper.properties` — the jar is downloaded on
first run and is gitignored.

Note the drift: the README says Spring Boot 3, the pom declares 4.0.3.

## `projects/heang-dev-lab/` — Maven, Java 21, Spring Boot 4.0.3

Artifact `spring-mybatis-test`, group `com.heang`. Korean-enterprise-standard
stack practice: MyBatis, Spring Security, JWT (jjwt), MapStruct, ModelMapper,
Apache POI, mail, a Thymeleaf/jQuery front end, PostgreSQL. Four test sources —
the largest real test set in the preserved trees. Ships its own SQL setup scripts
(`setup.sql`, `setup_security_users.sql`, `db_ide_test.sql`) and six Markdown
guides.

Note the drift: the README badges say Java 17 and Spring Boot 4.0.0, the pom
declares Java 21 and 4.0.3. The pom is authoritative.

## `projects/spring-boot-lab/` — ~49 independent mini-projects

A teaching lab, not one application. Each numbered section is a self-contained
build root with its own Spring Boot and Java version. Versions span Boot 2.4.12
through 3.3.5 and Java 11 through 17, so no single parent POM or toolchain covers
the tree.

| Project | Boot | Java | Demonstrates | Needs to run |
| --- | --- | --- | --- | --- |
| `0. Spring Framework Tips/#4 spring-boot-rating-limit` | 3.3.5 | 17 | Bucket4j rate limiting, OpenAPI | H2 only |
| `0. Spring Framework Tips/#7 Cambodia-Address-Rest-API` | 2.6.4 | 11 | Data REST over a real dataset, POI export | PostgreSQL |
| `0. Spring Framework Tips/#8 multiple-file-upload` | 3.0.2 | 17 | Multipart upload handling | H2 only |
| `1. Introduction To Spring Boot/#1 spring-boot-3-getting-started` | 3.0.3 | 17 | First app, Thymeleaf, JPA | H2 only |
| `1. Introduction To Spring Boot/#2 spring-boot-3-first-view` | 3.0.4 | 17 | Minimal web app | — |
| `1. Introduction To Spring Boot/#3 spring-boot-ioc-and-di` | 3.3.5 | 17 | IoC container and injection | — |
| `1. Introduction To Spring Boot/#4 spring-boot-config-and-profiles` | 3.3.5 | 17 | Typed configuration and profiles | — |
| `1. Introduction To Spring Boot/#5 spring-aop-basics` | 3.3.5 | 17 | Aspect-oriented programming | — |
| `1. Introduction To Spring Boot/#6 spring-events-and-conditional` | 3.3.5 | 17 | Application events, conditional beans | — |
| `2. Web Application with Spring Boot/#1 spring-boot-3-bean-config` | 3.0.4 | 17 | Bean configuration styles | — |
| `2. Web Application with Spring Boot/#2 spring-boot-3-web-app` | 3.0.4 | 17 | MVC, XML/JSON content negotiation, OpenAPI | — |
| `2. Web Application with Spring Boot/#3 spring-boot-webflux` | 3.3.5 | 17 | Reactive WebFlux with R2DBC | H2 only |
| `3. Data Access with Spring/#2 spring-boot-3-jdbc` | 3.0.4 | 17 | Spring Data JDBC | H2 only |
| `3. Data Access with Spring/#3 spring-boot-3-data-jpa` | 3.0.4 | 17 | Spring Data JPA basics | H2 only |
| `3. Data Access with Spring/#4 spring-data-rest` | 2.7.6 | 11 | Spring Data REST | H2 only |
| `3. Data Access with Spring/#5 Spring Data JPA/#1 spring-data-jpa` | 2.4.12 | 11 | JPA fundamentals | PostgreSQL |
| `3. Data Access with Spring/#5 Spring Data JPA/#2 spring jpa one to one relationship` | 2.5.7 | 11 | One-to-one mapping | PostgreSQL |
| `3. Data Access with Spring/#5 Spring Data JPA/#3 spring-data-jpa-relationship` | 2.6.4 | 11 | Entity relationships | PostgreSQL |
| `3. Data Access with Spring/#6 Spring-Boot-Data-Redis` | 3.3.5 | 17 | Reactive Redis with Jedis | Redis |
| `3. Data Access with Spring/#7 spring-boot-redis-stack` | 3.3.5 | 17 | RedisJSON documents | Redis Stack |
| `3. Data Access with Spring/#8 spring-boot-data-redis-cache` | 3.3.5 | 17 | Redis as a cache over JPA | PostgreSQL + Redis |
| `3. Data Access with Spring/#9 spring-boot-elasticsearch` | 3.3.5 | 17 | Spring Data Elasticsearch | Elasticsearch |
| `3. Data Access with Spring/#10 spring-boot-graphql` | 3.3.5 | 17 | Spring for GraphQL | H2 only |
| `3. Data Access with Spring/#11 spring-batch` | 3.3.5 | 17 | Batch jobs and steps | H2 only |
| `3. Data Access with Spring/#12 spring-boot-mybatis-olv` | 3.3.5 | 17 | MyBatis mappers | H2 only |
| `4. Security with Spring Boot/#1 spring-boot-3-security` | 3.0.5 | 17 | Aggregator, 4 modules: default, in-memory, database and REST security configurations | one module needs a database |
| `4. Security with Spring Boot/#2 spring-security-jwt-authorization` | 3.3.5 | 17 | JWT authorization with jjwt | PostgreSQL |
| `4. Security with Spring Boot/#3 spring-security-olv-dual-chain` | 3.3.5 | 17 | Two independent security filter chains | — |
| `4. Security with Spring Boot/#4 todo-api-jwt` | 3.3.5 | 17 | JWT-secured CRUD API | PostgreSQL |
| `5. Messaging with Spring Boot/kafka-message-with-spring-boot-3` | 3.0.5 | 17 | Aggregator, 2 modules: producer and consumer services | Kafka |
| `5. Messaging with Spring Boot/rabbitmq-message-with-spring-boot-3` | 3.0.5 | 17 | AMQP messaging | RabbitMQ + PostgreSQL |
| `6. Testing with Spring Boot/#1 spring-boot-testing` | 3.3.5 | 17 | Testcontainers, slice and integration tests | Docker |
| `7. Spring Integration and Spring Cloud/#1 reload-spring-application` | 2.6.4 | 11 | WAR packaging, Spring Cloud context refresh | — |
| `7. Spring Integration and Spring Cloud/#2 spring-cloud-sleuth-zipkin` | 3.3.5 | 17 | Micrometer tracing exported to Zipkin | Zipkin collector |
| `7. Spring Integration and Spring Cloud/#3 spring-boot-actuator-prometheus` | 3.3.5 | 17 | Actuator metrics for Prometheus | Prometheus to scrape |
| `8. Spring AI/#1 spring-ai-getting-started` | 3.3.5 | 17 | Spring AI with the OpenAI model starter | OpenAI API key |
| `microservices with spring boot 3` | 3.0.5 | 17 | Aggregator, 8 modules: api-gateway, eureka-server, config-server, customer, fraud, notification, rabbitmq, clients | Eureka + Config Server + RabbitMQ + PostgreSQL |
| `microservices with spring boot 3/circuit-breaker-demo` | 3.3.5 | 17 | Resilience4j circuit breaking | — |

Fourteen of these roots have no `mvnw` and require a locally installed Maven:
`#4 spring-boot-config-and-profiles`, `#5 spring-aop-basics`,
`#6 spring-events-and-conditional`, `#3 spring-boot-webflux`, `#11 spring-batch`,
`#12 spring-boot-mybatis-olv`, `#1 spring-boot-3-security`,
`#3 spring-security-olv-dual-chain`, `kafka-message-with-spring-boot-3`,
`#1 spring-boot-testing`, `#3 spring-boot-actuator-prometheus`,
`#1 spring-ai-getting-started`, `circuit-breaker-demo`, and the
`microservices with spring boot 3` aggregator.

Apart from `#1 spring-boot-testing` (4 test sources) and
`#4 spring-boot-rating-limit` (2), every root carries only the single generated
context-load test.

## Why there is no single build

Sharing `projects/` is as far as consolidation goes. A single Maven reactor or
Gradle build over these 43 roots is not achievable without rewriting the projects:

- **The version spread has no common parent.** Spring Boot 2.4.12, 2.5.7, 2.6.4,
  2.7.6, 3.0.2, 3.0.3, 3.0.4, 3.0.5, 3.3.5, 3.5.15 and 4.0.3 across Java 11, 17
  and 21. One parent POM declares one Boot version and one toolchain, so
  unifying them would change what most of the lab projects demonstrate — a Boot
  2.4 JPA lesson rewritten onto Boot 3.3 is no longer that lesson.
- **Maven and Gradle cannot share a reactor.** Three roots are Gradle; a Maven
  aggregator cannot list them as modules.
- **Module paths are hostile.** 682 tracked paths contain a space or `#`, which
  Maven `<module>` entries handle badly, so a reactor would require renaming
  roughly 40 directories.
- **The projects are unrelated.** They share no code and no dependency edges.
  A reactor would only mean that building one builds all of them, including the
  ones that need PostgreSQL, Redis, Kafka, Elasticsearch, Zipkin, Docker or an
  OpenAI key.

A partial entry point is possible — a Gradle composite build over the three
Gradle roots, and an aggregator over the Boot 3.3.5 / Java 17 subset — covering
roughly 24 of 43 roots. It was considered and not built, because it would add
build files to trees that are otherwise untouched while still leaving 19 roots
standalone.

## The two AuthHub copies

`projects/AuthHub/` and `projects/spring-boot-lab/AuthHub/` share a name, a
group, a module layout, and an identical root `build.gradle`, but they are
**divergent forks, not a duplicate**. Measured at `cd9c8c3` across the shared
subtree:

- 113 paths exist in both. 92 are byte-identical; 21 differ.
- 19 files exist only in `projects/AuthHub/`; 16 only in
  `projects/spring-boot-lab/AuthHub/`.

The feature sets split cleanly:

| Only in `AuthHub/` | Only in `spring-boot-lab/AuthHub/` |
| --- | --- |
| Audit logging (`AuditController`, `AuditEvent`, `AuditLogService`) | OAuth2 login (`OAuth2UserService`, success and failure handlers, `OAuth2UserInfoFactory`) |
| MFA / TOTP (`MfaController`, `MfaService`, setup and verify payloads) | OTP (`OtpController`, `OtpService`, `Otp` domain, `OtpRepository`) |
| Token revocation (`RevokedToken`, `TokenBlacklistService`) | Cookie-based authorization-request storage (`CookieUtils`, `HttpCookieOAuth2AuthorizationRequestRepository`) |
| Rate limiting (`RateLimitingFilter`) | |
| Google ID-token verification (`GoogleTokenVerifier`, `GoogleLoginRequest`) | |
| `.claude/` agent and command definitions, `AI/`, `docs/` | |

Reconciling them is a real feature merge across conflicting security code, and it
could only be validated by building and running both — which Harness work does
not do. It stays out of scope until separately approved.

## Relevance to the Harness

These trees were the natural fixture corpus for the `java-spring` profile, which
was removed on 2026-12-14. They cover Maven and Gradle, wrapper and no wrapper,
single-module and multi-module, aggregator and leaf, Groovy Gradle multi-project,
Java 11/17/21, Boot 2.4 through 4.0, and paths containing spaces and `#`, which
would still make them useful for exercising core's build-system detection.

Using them that way means reading manifests only. Detecting a manifest is evidence
of a build system; it is not evidence that the project compiles, that the declared
JDK is installed, or that any gate would pass.

## Operating rules

- Do not run a recursive build, test run, database setup, or migration across
  these trees. Builds pull external dependencies and several need live
  infrastructure.
- Legacy configuration files contain credential-shaped settings: around 34 build
  roots have a `password`, `secret`, or API-key entry in a checked-in
  `application.*` file. None of these files may reach the public catalog; the
  console renders only the explicit allowlist.
- Do not modify legacy manifests, wrappers, or SQL to suit Harness work.
- Documentation inside these trees has drifted from the manifests in at least two
  projects. Inspect the manifest, not the README, when a version matters.
- The repository licence covers the Harness work only. It does not extend to these
  preserved projects; their licensing is unresolved.

See [the repository audit](repository-audit.md) for the 2026-09-11 baseline and
[HISTORY.md](../HISTORY.md) for the original dev-lab README.
