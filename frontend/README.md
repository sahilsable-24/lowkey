# LowKey frontend

Next.js app. From this folder:

- `pnpm install`: install packages
- `pnpm dev`: run locally at http://localhost:3000
- `pnpm lint`, `pnpm test` and `pnpm build`: check before committing
- `pnpm types:api`: refresh `lib/api/types.ts` after the backend's API changes (the backend must be running)

Requests to `/api/...` are passed on to the backend at `BACKEND_URL` (default `http://127.0.0.1:8000`).
