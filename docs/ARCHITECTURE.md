# Architecture

RailwayX is a modular Express monolith with a React frontend and PostgreSQL as the authority for reservations. Redis provides a search cache and shared rate limits. Nodemailer and PDFKit handle email and ticket output. The timetable supplies scheduled stops only.

```mermaid
flowchart LR
    Web[React] --> HTTP[Express API]
    HTTP --> Auth[Authentication and ownership]
    HTTP --> Domain[Reservation services]
    Auth --> PG[(PostgreSQL)]
    Domain --> PG
    HTTP --> Redis[(Optional Redis)]
    Domain --> PDF[PDFKit]
    PG --> Worker[Mail worker]
    Worker --> PDF
    Worker --> SMTP[SMTP or local mailbox]
```

## Reservation writes

Authentication resolves a public profile from a live PostgreSQL session before private handlers run. Reservation writes acquire a per-journey lock and then read or lock booking data. PostgreSQL rejects overlapping active ranges through a GiST exclusion constraint. Queue promotion, fare auditing and event insertion can happen before the same transaction commits.

```mermaid
sequenceDiagram
    participant User as Browser
    participant API as Express
    participant DB as PostgreSQL
    participant Mail as Mail worker
    User->>API: Confirm booking
    API->>DB: Lock journey and booking
    API->>DB: Validate holds and update allocations
    API->>DB: Insert outbox event and commit
    API-->>User: Current booking
    Mail->>DB: Claim outbox event with lease
    Mail->>Mail: Render PDF and send
    Mail->>DB: Record result
```

[Berth allocation](BERTH_ALLOCATION.md) · [Cancellation](BERTH_ALLOCATION.md#passenger-cancellation-and-simulated-refunds) · [Database schema](DATABASE_SCHEMA.md)

## Dependency boundaries

- PostgreSQL is required for authentication, ownership, bookings and mail state.
- Redis uses a separate cache namespace per demo or test. When Redis is unavailable, train search reaches PostgreSQL. Local auth rate counters remain active. Reservations and availability never depend on cached allocation data.
- SMTP is optional for serving and committing reservations. Newly registered users need email verification through an SMTP account or the local development mailbox. The booking outbox sends asynchronously and retries transient failures.
- The public setup uses synthetic fixtures. An optional local import retains the historical reference catalog and exposes a curated subset through visibility flags. See [data sources](DATA_SOURCES.md).

## Container and shutdown

Compose defines PostgreSQL, optional Redis, a migration job and the Express app. A separate demo profile adds synthetic fixtures. The app stops accepting new connections, drains HTTP and stops its expiry and outbox workers before closing the database pool. A shutdown deadline limits how long the process waits for dependency work. [Setup](SETUP.md#docker-quick-start)
