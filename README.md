# BabyOS

An AI-powered family companion that helps parents capture, organize, and retrieve their baby's everyday moments, activities, and important information.

BabyOS aims to make childcare tracking simpler by allowing parents to record information naturally instead of maintaining multiple disconnected lists and notes.

## Problem

Parents often rely on memory, scattered messages, and separate apps to track everyday childcare information. Finding something they recorded earlier can be difficult.

BabyOS brings these records together through natural-language capture, structured event tracking, and an AI-powered assistant.

## Target Users

Busy parents of babies and toddlers who want a simple way to:

- Record everyday childcare information.
- Track sleep, feeding, health, activities, and milestones.
- Manage childcare-related tasks.
- Retrieve previously recorded information.

## Core User Journey

1. Enter a natural-language note.
2. Let AI extract structured events.
3. Review and correct the proposed information.
4. Confirm and save the capture.
5. View saved events in the timeline.
6. Edit or delete events when needed.
7. Retrieve previously recorded information.

## Features

### 1. AI-Powered Quick Capture

- Capture childcare information using natural language.
- AI-powered event extraction using Google Gemini.
- Extract structured events from free-form notes.
- Interpret relative dates using the current date, time, and browser timezone.
- Review and edit extracted information before saving.
- Edit event dates, times, categories, quantities, units, durations, and media links.
- Confirm or discard extracted events.
- Preserve original notes alongside extracted events.
- Validate extracted information before confirmation.

### 2. Baby Timeline

- View saved events in chronological order.
- Filter events by category.
- Support Sleep, Feeding, Activity, Health, Milestone, and General categories.
- Edit existing events through a right-side drawer.
- Delete events with confirmation.
- Category-specific editing fields.
- Automatic duration calculation using start and end times.
- Paginated event retrieval.

### 3. Task Manager

- Create childcare-related tasks.
- Set due dates.
- Mark tasks as completed or reopen them.
- Edit and delete tasks.
- Filter tasks by status.

**Current persistence:** Supabase.

### 4. Sleep Tracker

- Integrated sleep-tracking interface.
- Sleep event loading and error handling.
- Retry support when initial event loading fails.
- Sleep action state management.

Sleep sessions are persisted in Supabase using the existing `baby_events` model. Further Sleep Tracker and Timeline integration is still being developed.

### 5. AskBabyOS

- Integrated assistant interface for interacting with BabyOS information.

The complete question-answering workflow and historical information retrieval are still under development.

### 6. Notifications

- Global notification system.
- Success, error, warning, and informational notifications.
- Automatic dismissal.
- Manual dismissal.
- Reusable notification components.

### 7. UI and Experience

- Responsive dashboard.
- Light and dark themes.
- Reusable UI components.
- Right-side drawer interactions.
- Consistent form styling and validation.
- Independent loading and error handling for major application sections.

## Backend and Data

BabyOS uses a Node.js backend and Supabase PostgreSQL to manage family and baby information.

### Implemented backend functionality

- Hono API server.
- Supabase PostgreSQL integration.
- Family and family-member data model.
- Baby profiles.
- Original family notes.
- Structured baby events.
- Atomic capture confirmation.
- Event retrieval, editing, and deletion.
- Request validation using Zod.
- Family- and baby-scoped development data.
- Gemini-powered Quick Capture extraction.

### Current persistence overview

| Feature         | Persistence                       |
| --------------- | --------------------------------- |
| Original notes  | Supabase                          |
| Timeline events | Supabase                          |
| Tasks           | Supabase                          |
| Sleep sessions  | Supabase (`baby_events`)          |

## Technology Stack

### Frontend

- React 19
- TypeScript
- Vite
- CSS
- React Hooks

### Backend

- Node.js
- Hono
- TypeScript
- Zod
- `@hono/node-server`

### Database

- Supabase
- PostgreSQL
- Supabase JavaScript Client

### AI

- Google Gemini
- `@google/genai`

### Testing and Development Tools

- Vitest
- React Testing Library
- ESLint
- TypeScript
- npm

## Getting Started

### Prerequisites

- Node.js
- npm
- A Supabase project
- A Google Gemini API key

### 1. Clone the repository

```bash
git clone <repository-url>
cd babyos
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root.

```env
# Supabase
SUPABASE_URL=your_supabase_project_url
SUPABASE_SECRET_KEY=your_supabase_secret_key

# Development family and baby IDs
BABYOS_DEV_FAMILY_ID=your_family_id
BABYOS_DEV_BABY_ID=your_baby_id

# Google Gemini
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_supported_gemini_model

# Backend
PORT=3000
```

Use the values from your own Supabase project and Google AI configuration. Keep this file private and never commit secrets to Git.

### 4. Set up the database

- Create a Supabase PostgreSQL project.
- Apply the SQL migration files in the repository's migration directory in their intended order.
- Configure the development family and baby IDs using records created in your database.
- Ensure the backend environment variables point to the correct Supabase project.

### 5. Start the backend

In one terminal:

```bash
npm run dev:server
```

The Hono backend runs on port `3000` by default.

### 6. Start the frontend

In another terminal:

```bash
npm run dev
```

Vite starts the frontend development server. API requests under `/api` are proxied to the local backend.

## Available Scripts

| Command              | Description                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------- |
| `npm run dev`        | Start the Vite development server                                                                     |
| `npm run dev:server` | Start the Hono backend in watch mode                                                                  |
| `npm test`           | Run the test suite                                                                                    |
| `npm run lint`       | Run ESLint                                                                                            |
| `npm run build`      | Run tests, lint, frontend TypeScript checking, backend TypeScript checking, and Vite production build |
| `npm run preview`    | Preview the production frontend build                                                                 |

The production build validates both frontend and backend TypeScript before generating the frontend bundle.

## Current Limitations

- Authentication is not yet implemented.
- Multi-user family collaboration is not yet available.
- Production-ready Row Level Security policies are pending.
- Sleep sessions persist in Supabase; full Sleep Tracker and Timeline integration remains in progress.
- AskBabyOS question-answering functionality requires further implementation and verification.
- Development family and baby IDs are configured through environment variables.
- Production deployment and security hardening are pending.

**Security note:** BabyOS currently uses development-oriented family and baby context. It should not be exposed publicly with real family data until authentication, authorization, and appropriate database access policies are implemented and verified.

## Roadmap

### Phase 1 — Core Application

- [x] Dashboard
- [x] AI Quick Capture
- [x] Event extraction and review
- [x] Supabase integration
- [x] Timeline
- [x] Event filtering
- [x] Event editing and deletion
- [x] Task Manager interface
- [x] Global notifications
- [x] Light and dark themes
- [x] Sleep Tracker interface
- [x] AskBabyOS interface
- [x] Frontend and backend TypeScript checks
- [x] Core input validation and error handling
- [x] Persist tasks in Supabase
- [x] Persist sleep sessions in Supabase

### Phase 2 — Data and Tracking

- [ ] Complete Sleep Tracker and Timeline integration
- [ ] Daily and weekly baby activity summaries
- [ ] Complete AskBabyOS question-answering workflow

### Phase 3 — Family and Authentication

- [ ] User authentication
- [ ] Family creation and invitations
- [ ] Multiple family members
- [ ] Role-based access
- [ ] Production-ready database security and RLS policies

### Phase 4 — Intelligence and Insights

- [ ] Better historical information retrieval
- [ ] AI-powered summaries
- [ ] Trends and insights
- [ ] Context-aware recommendations

## Current Status

BabyOS has moved beyond the initial prototype.

The application currently supports AI-assisted childcare capture, persistent event storage, timeline management, task management, notifications, and a sleep-tracking interface.

The focus is now on improving reliability, completing data integration, strengthening database security, and building out deeper AI-powered functionality.

---

**BabyOS — Making everyday parenting information easier to capture, organize, and understand.**
