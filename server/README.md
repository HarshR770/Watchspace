# Netflix Watchspace API

Backend starter for the Watchspace project. It uses Express, MongoDB/Mongoose, JWT authentication, and Socket.IO.

## Run locally

1. Install Node.js and MongoDB (or use a MongoDB connection string).
2. In this folder, copy `.env.example` to `.env` and set `MONGODB_URI` and a long, private `JWT_SECRET`.
3. Install dependencies with `npm install`.
4. Start development mode with `npm run dev`.
5. Open `http://localhost:5000/api/health` to check the API and database connection.

To load original sample data, run `npm run seed:demo`. To create or promote the admin account, set the `BOOTSTRAP_ADMIN_*` values in `.env` and run `npm run admin:create`. The admin command requires a password of at least 12 characters. If the account already exists, it only promotes it when the configured password matches that account.

Do not commit `.env`; `.gitignore` excludes it. `.env.example` is safe to commit because it contains placeholders.

## Implemented API

All API routes return JSON. Protected routes use `Authorization: Bearer <token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | API and MongoDB status |
| POST | `/api/v1/auth/register` | Create a viewer account and return a token |
| POST | `/api/v1/auth/login` | Sign in and return a token |
| POST | `/api/v1/auth/guest` | Create a temporary guest account and return a token |
| GET | `/api/v1/auth/me` | Return the signed-in user |
| GET | `/api/v1/auth/myprofile` | View the signed-in user's profile |
| PATCH | `/api/v1/auth/myprofile` | Change the signed-in user's name |
| GET | `/api/v1/titles` | List titles |
| GET | `/api/v1/titles/:titleId` | Get a title |
| GET | `/api/v1/titles/:titleId/timeline?from=0&to=300` | Read timeline events in seconds |
| POST | `/api/v1/titles` | Admin-only title and timeline upload |
| POST | `/api/v1/watch-spaces` | Create a room for a title |
| POST | `/api/v1/watch-spaces/join` | Join with `{ "inviteCode": "..." }` |
| GET | `/api/v1/watch-spaces/:id` | Get room details (members only) |
| GET | `/api/v1/watch-spaces/:id/messages` | Read recent room messages |
| POST | `/api/v1/watch-spaces/:id/ai/ask` | Retrieve verified notes for the room's exact video near `{ "currentTs": 100, "question": "..." }`; otherwise return an unavailable response |
| PATCH | `/api/v1/watch-spaces/:id/end` | End a room (host only) |
| GET | `/api/v1/watch-spaces/:id/analytics` | Read room duration, participants, chat count, and AI question count (host only) |
| POST | `/api/v1/watch-spaces/:id/variations/:eventId/open` | Open a variation vote (host only) |
| POST | `/api/v1/watch-spaces/:id/variations/:eventId/votes` | Vote with `{ "optionId": "..." }` |
| GET | `/api/v1/watch-spaces/:id/variations/:eventId/votes` | Read vote counts |
| POST | `/api/v1/watch-spaces/:id/variations/:eventId/close` | Close vote and announce the winner (host only) |
| PUT | `/api/v1/interactions/:titleId` | Save viewing progress, completion, or a 1–5 rating |
| GET | `/api/v1/interactions/mine` | Read your viewing history |
| GET | `/api/v1/recommendations` | Get recommendations from genre interests and community likes |

The demo seed creates an original ten-minute title named `Signal Lost` with sample scene, trivia, glossary, and variation metadata. These seed notes are unverified and are excluded from AI answers.

## Socket.IO

Connect with `auth: { token: "<JWT>" }`, then use these event names:

- `room:join` with `{ watchSpaceId }` (acknowledged; the API join must happen first)
- `room.playback.update` with `{ watchSpaceId, state, positionSeconds }` (host only)
- `room.chat.message` with `{ watchSpaceId, body, tsSeconds }`
- Server broadcasts `room.presence.update`, `room.playback.update`, and `room.chat.message`.

The AI route is a verified-note lookup, not an LLM. It only returns notes matching the room, title, selected media mode, exact video key, and nearby timestamp. Seed notes are unverified. WatchSpace does not inspect YouTube or Netflix playback; when verified context is unavailable, the route says so instead of guessing.

Recommendations use a small live score based on genre interests and community likes. Refresh tokens, room moderation, automatic vote timers, and a fuller test suite remain to be implemented.
