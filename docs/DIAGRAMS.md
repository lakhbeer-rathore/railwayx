# RailwayX implementation diagrams

The following diagrams describe the implemented paths. The Docker Compose and Actions diagrams describe configured jobs whose runtime verification remains pending.

## 1. System architecture

```mermaid
flowchart LR
  Client[Postman or browser] --> HTTP[Express on Node.js]
  Client <--> Socket[Socket.IO on same HTTP server]
  HTTP --> Services[Catalog auth and reservation services]
  Services --> PG[(PostgreSQL)]
  Services -. search and limits .-> Redis[(Redis optional)]
  Socket --> Sim[In-memory journey simulator]
  Sim --> PG
  Sweep[Hold expiry worker] --> PG
```

## 2. REST request lifecycle

```mermaid
flowchart TD
  Request --> Trace[Request ID and completion logging]
  Trace --> Policy[Helmet CORS and JSON parser]
  Policy --> Router
  Router --> Gate[Auth and limits where required]
  Gate --> Controller[Validate and normalize]
  Controller --> Service[Run service and SQL]
  Service --> Result[JSON response]
  Policy -. errors .-> Handler[Correlated error handler]
  Gate -. errors .-> Handler
  Service -. errors .-> Handler
```

## 3. Database relationships

```mermaid
erDiagram
  USERS ||--o{ BOOKINGS : owns
  STATIONS ||--o{ TRAIN_STATIONS : names
  TRAINS ||--o{ TRAIN_STATIONS : defines
  TRAINS ||--o{ COACHES : contains
  COACHES ||--o{ SEATS : contains
  TRAINS ||--o{ TRAIN_JOURNEYS : runs
  TRAIN_JOURNEYS ||--o{ BOOKINGS : receives
  BOOKINGS ||--o{ BOOKING_PASSENGERS : groups
  TRAIN_JOURNEYS ||--o{ BOOKING_PASSENGERS : scopes
  SEATS o|--o{ BOOKING_PASSENGERS : assigned_seat
  SEATS o|--o{ BOOKING_PASSENGERS : requested_seat
```

## 4. Booking creation

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Express controller
  participant S as Booking service
  participant P as PostgreSQL
  C->>A: POST /api/bookings with JWT
  A->>S: Authorized user and validated request
  S->>P: BEGIN and lock scheduled journey
  S->>P: Resolve route and seat membership
  S->>P: Insert pending booking with unique PNR retry
  alt Hold selected seats
    S->>P: Insert HELD passengers with deadlines
  else Opt into queue
    S->>P: Insert WAITLISTED passengers then promote
  end
  alt All writes valid
    S->>P: Read details and COMMIT
    A-->>C: 201 booking and passengers
  else Constraint or validation failure
    S->>P: ROLLBACK
    A-->>C: Correlated error
```

## 5. Concurrent seat requests

```mermaid
sequenceDiagram
  participant A as Request A
  participant P as PostgreSQL
  participant B as Request B
  A->>P: Lock journey and insert active allocation
  B->>P: Attempt same journey lock and wait
  A->>P: Commit and unlock
  P-->>B: Journey lock acquired
  B->>P: Insert same berth on overlapping range
  P-->>B: GiST exclusion violation 23P01
  B->>P: Roll back booking and passengers
```

## 6. Station segments

```mermaid
flowchart LR
  A[Station A sequence 1] --> B[Station B sequence 2] --> C[Station C sequence 3]
  L[First rider range 1 inclusive to 2 exclusive] --> R[Second rider range 2 inclusive to 3 exclusive]
  R --> OK[Adjacent ranges can share one berth]
  Whole[Range 1 inclusive to 3 exclusive] --> Block[Overlaps both and conflicts for same berth and journey]
```

## 7. Booking and passenger states

```mermaid
flowchart LR
  subgraph Booking
    BP[PENDING] -->|confirm all| BC[CONFIRMED]
    BP -->|deadline sweep| BE[EXPIRED]
    BP -->|cancel| BX[CANCELLED]
    BQ[RAC WAITLISTED or PARTIAL] -->|queue recomputes summary| BC
    BQ -->|cancel| BX
    BC -->|cancel| BX
  end
  subgraph Passenger
    PH[HELD] -->|confirm| PC[CONFIRMED]
    PH -->|expiry or cancel| PR[RELEASED]
    PW[WAITLISTED] -->|standby slot| PA[RAC]
    PW -->|eligible berth| PC
    PA -->|eligible berth| PC
    PW -->|cancel| PR
    PA -->|cancel| PR
    PC -->|cancel| PR
  end
```

## 8. RAC and waiting-list promotion

```mermaid
flowchart TD
  Trigger[Opt-in create cancellation or expiry] --> Lock[Journey lock already held]
  Lock --> Pick[Choose eligible berth by matching class and free segment]
  Pick --> Tier[Prefer RAC then earlier passenger ID]
  Tier --> Assign[Confirm berth and clear RAC slot]
  Assign --> Pick
  Pick -->|no eligible pairs remain| Slots[Fill free RAC slots by earliest waiting passenger ID]
  Slots --> Summary[Recompute affected booking summaries]
```

## 9. Automatic hold expiry

```mermaid
flowchart TD
  Timer[Periodic worker] --> Lock[Select one overdue journey FOR UPDATE SKIP LOCKED]
  Lock --> Found{Journey claimed?}
  Found -->|yes| Expire[Expire pending groups and release passengers]
  Expire --> Promote[Promote eligible queued passengers]
  Promote --> Commit[Commit atomically and continue bounded sweep]
  Found -->|no| Wait[Return until next sweep]
  Commit --> Wait
```

## 10. Redis cache-aside

```mermaid
flowchart LR
  Search[Normalized station pair and origin date] --> Key[Namespaced versioned Redis key]
  Key -->|valid hit| Response[Return schedule results]
  Key -->|miss or invalid value| DB[(Query PostgreSQL)]
  Key -->|unavailable| DB
  DB --> Fill[Try Redis write with TTL]
  Fill --> Response
  Availability[Seat availability] --> DB
```

## 11. JWT authentication

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Auth service
  participant D as PostgreSQL
  C->>A: Email and password
  A->>D: Read enabled account and stored hash
  A->>A: Verify scrypt and issue expiring HS256 JWT
  A-->>C: Access token
  C->>A: Authorization Bearer token
  A->>A: Verify signature issuer audience and expiry
  A->>D: Read active user and current role
  D-->>A: Profile
  A->>D: Scope booking access by owner ID
```

## 12. Socket.IO tracking

```mermaid
sequenceDiagram
  participant C as Browser
  participant S as Socket.IO
  participant T as Tracker
  participant D as PostgreSQL
  C->>S: journey:subscribe with journeyId
  S->>T: Validate and request journey snapshot
  T->>D: Read ordered timetable and status
  T-->>C: tracking:snapshot
  S->>S: Join scoped journey room for active journey
  T-->>C: Position and movement events via room
  C->>S: Unsubscribe or disconnect
  T->>T: Prune unwatched or terminal journeys
```

## 13. Docker Compose topology

```mermaid
flowchart TD
  Host[Loopback client] --> App[Node app HTTP and Socket.IO]
  PG[(PostgreSQL 18)] -->|healthy| Migrate[One-shot migration]
  Migrate -->|success| App
  Migrate -->|demo profile and explicit run| Seed[Optional synthetic seed]
  App --> PG
  PG --- Volume[(Named persistent volume)]
  App -. optional .-> Redis[(Redis memory)]
  QA[Separate QA project] --> Tests[Host Node runner over separate loopback ports]
```

## 14. GitHub Actions CI

```mermaid
flowchart TD
  Event[Push pull request or manual dispatch] --> Integration
  Event --> Container
  Integration[Checkout and npm ci on Node 24] --> Services[Use disposable PostgreSQL 18 and Redis]
  Services --> Suite[Migrate syntax check test coverage and npm audit]
  Container[Compose build and smoke] --> Verify[Fresh migrations readiness Socket.IO seed Redis fallback persistence and shutdown]
  Verify --> Down[Compose down]
```

See [architecture notes](ARCHITECTURE.md), [schema constraints](DATABASE_SCHEMA.md) and [tracking events](TRACKING.md).
