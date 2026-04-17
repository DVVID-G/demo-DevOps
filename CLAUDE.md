# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

TravelSplit is a web platform for managing shared travel expenses in groups. Users register trips, invite participants, track expenses, and calculate debt settlements in COP or USD.

**Structure**: Monorepo with decoupled `Backend/` (NestJS) and `Frontend/` (React + Vite).

---

## Commands

### Full Stack (Docker)

```bash
# From root — first time or after Dockerfile changes
docker-compose up --build -d

# Subsequent runs
docker-compose up -d

# URLs: Frontend http://localhost:5173 | Backend API http://localhost:3000/api | Swagger http://localhost:3000/api/docs
```

### Backend (`cd Backend`)

```bash
npm run start:dev        # Dev server with watch (hot-reload)
npm run build            # Production build
npm run lint             # ESLint check + fix
npm run format           # Prettier format

# Tests
npm run test             # Unit tests
npm run test:watch       # Watch mode
npm run test:cov         # Coverage report
npm run test:e2e         # E2E tests (test/jest-e2e.json)
npm run test -- --testPathPattern=users.service  # Run single test file

# Migrations (requires DB running)
npm run migration:run    # Apply pending migrations
npm run migration:revert # Undo last migration
npm run migration:generate -- src/migrations/MigrationName  # Generate from entity changes
npm run migration:show   # Show migration status
```

### Frontend (`cd Frontend`)

```bash
npm run dev              # Vite dev server on :5173
npm run build            # tsc + Vite production build
npm run lint             # ESLint check only
npm run lint:fix         # ESLint check + fix
npm run format           # Prettier format
npm run format:check     # Prettier check without modifying
```

---

## Architecture

### Backend — NestJS (Layered + CSED Pattern)

Each feature lives in `Backend/src/modules/{feature}/` with exactly:
- `controllers/` — HTTP only, returns DTOs, uses `@UseGuards(JwtAuthGuard)`
- `services/` — business logic, throws NestJS exceptions (`NotFoundException`, `ConflictException`, etc.)
- `entities/` — TypeORM entities, no business logic
- `dto/` — class-validator + class-transformer, naming `{Action}{Resource}Dto`

**Critical layer rules:**
- Controllers never access repositories directly
- Services never access HTTP request/response objects
- Controllers return DTOs, never raw entities
- Always use constructor injection (`@InjectRepository`, `@Injectable`)

**Common layer** (`Backend/src/common/`):
- `BaseEntity` — UUID PK, `createdAt`, `updatedAt`, `deletedAt` (all entities extend this; soft delete is standard)
- `JwtAuthGuard` + `JwtStrategy` — auth
- `AllExceptionsFilter` — global error handling
- `UserMapper`, `TripMapper` — entity-to-DTO transformation

**Migrations**: `DB_SYNCHRONIZE=false` always. Never skip migrations in favor of synchronize.

**Swagger**: All controller routes must have `@ApiTags()`, `@ApiOperation()`, `@ApiResponse()` decorators.

### Frontend — React + Vite (Atomic Design + Hooks + Services)

**Data flow**: `Page` → `Hook` → `Service` → API. Components never make API calls directly.

**Component layers** (`Frontend/src/components/`):
- `atoms/` — basic primitives (Button, Input, Toast, Skeleton)
- `molecules/` — composed components (TripCard, ExpenseForm, FormField)
- `organisms/` — complex layouts (Header, BottomTabBar, JoinTripModal)

**Custom hooks** (`Frontend/src/hooks/`) encapsulate all business logic and server state via TanStack Query.

**Services** (`Frontend/src/services/`) handle all API communication. `apiClient` is the base HTTP client with JWT interceptor.

**State**:
- `AuthContext` — global session state
- TanStack Query (`useQuery`/`useMutation`) — server state with caching
- React Hook Form + Zod — local form state and validation

**Path aliases** (both projects use `@/` prefix — configured in `vite.config.ts` and `tsconfig.json`).

### Database

PostgreSQL 17. TypeORM with migrations. All entities soft-delete via `deletedAt`. Currencies: `COP` | `USD`.

**Data model**: `users` → `trip_participants` ← `trips` ← `expenses` → `expense_splits`; `expense_categories` referenced by `expenses`.

---

## Naming Conventions

| Element | Convention | Example |
|---|---|---|
| Variables, functions | `camelCase` | `getUserById` |
| Classes, interfaces, types | `PascalCase` | `UsersService`, `UserResponseDto` |
| Constants, env vars | `UPPER_SNAKE_CASE` | `JWT_SECRET`, `API_BASE_URL` |
| Backend file names | `kebab-case.ts` | `users.controller.ts` |
| React component files | `PascalCase.tsx` | `TripCard.tsx` |
| Test files (backend) | `*.spec.ts` | `users.service.spec.ts` |
| Test files (frontend) | `*.test.tsx` | `Button.test.tsx` |
| Booleans | `is/has/should/can/will` prefix | `isLoading`, `hasPermission` |
| Controllers | `{Resource}Controller` | `TripsController` |
| Services | `{Resource}Service` | `TripsService` |
| DTOs | `{Action}{Resource}Dto` | `CreateTripDto` |
| Hooks | `use{Name}` | `useTripDetail` |
| Zod schemas | `{action}{Resource}Schema` in `schemas/{resource}.schema.ts` | `createExpenseSchema` |

**Cross-layer field names must match exactly** — frontend form field names must equal backend DTO property names (no casing shifts).

---

## Testing Conventions

- Follow Arrange-Act-Assert pattern with clear separation
- Test names: `should [expected behavior] when [condition]`
- Always wrap tests in `describe` blocks (nested for methods/scenarios)
- Happy path first, then edge cases, then error cases
- Mock names: `mockRepository`, `mockService`, `mockUser`
- Backend unit tests: `Test.createTestingModule()` with mock repositories

---

## Environment Setup

Copy `.env.example` files before running locally:
```bash
cp Backend/.env.example Backend/.env
```

Key env vars (Backend):
- `DB_SYNCHRONIZE=false` — always
- `JWT_SECRET` — minimum 32 chars in production
- `JWT_EXPIRES_IN` — in seconds (e.g., `3600`)
- `CORS_ORIGINS` — comma-separated allowed origins

Key env vars (Frontend):
- `VITE_API_BASE_URL` — e.g., `http://localhost:3000/api`

---

## OpenSpec Workflow

Significant feature changes go through `openspec/` proposals before implementation. See `openspec/AGENTS.md` for the proposal→apply→archive workflow.
