# Keep-alive cron with a manual switch
Restores periodic database activity so the Supabase free-tier project stops pausing, and exposes a runtime switch to disable it during the off-season.

## Specs
- S1: “la bd supabase se pausó. antes esto no sucedia por el cron. sacamos el cron y pasó eso.”
- S2: “pongamos un cron y la posibilidad de desactivarlo”
- S3: “agreguemos cron semanal, no es necesario diario”
- S4: “luego desde el front pondré un button para desactivar el cron”
- S5: “primero backend, aca solo backend”

## Tasks
- T1 | S1-S2 | inline | status: done | commit: 450220f — Add the `app_settings` key/value model and its migration.
- T2 | S2, S4-S5 | inline | status: done | commit: 450220f — Add the `settings` module: keep-alive status read, toggle write, and `GET`/`PUT /settings/keep-alive` for DRIVER and ADMIN.
- T3 | S1-S3 | inline | status: done | commit: 450220f — Add the keep-alive scheduler, start it from `server.ts`, and make its schedule configurable.
- T4 | S1-S5 | inline | status: done | commit: 450220f — Cover the toggle, the run outcomes, and the role guard with unit tests.
- T5 | S4-S5 | inline | status: done | commit: 450220f — Document the switch and expose it in the OpenAPI spec.

## Log
- L1: “la bd supabase se pausó. antes esto no sucedia por el cron. sacamos el cron y pasó eso. quiero colocar un corte manual. asi que pongamos un cron y la posibilidad de desactivarlo. esto lo haremos porque se esta terminando la termpodada donde mis clientes fijos me llaman asi que el mes de enero, feb y parte de dic no estaré usando la app. por eso agreguemos cron semanal, no es necesario diario y luego desde el front pondré un button para desactivar el cron”
- L2: “primero backend, aca solo backend. mientras revivo el supabase que está pausado”
- L3: Root cause confirmed in `odd/tasks/deprecate-automatic-summaries.md` (L9-L10): retiring the daily `0 1 * * *` summary scheduler removed the only recurring database activity, so the free-tier project had nothing touching it.
- L4: Cadence decision: Supabase pauses a free project after 7 consecutive days without activity, so an exact weekly run has no margin — one missed tick (deploy, dyno restart, network) pauses it. Default is `0 3 * * 1,4` (Monday and Thursday, 03:00 UTC) and `KEEP_ALIVE_CRON` overrides it, including back to a strict weekly `0 3 * * 1`. The ping itself is `SELECT 1`, the same probe `/health` already uses.
- L5: The switch lives in the database (`app_settings` key `keep_alive.enabled`, default on) because the frontend button arrives later; the scheduler reads it on every tick, so disabling needs no redeploy and no restart. Re-enabling after a pause still requires unpausing the project from the Supabase dashboard first, since a paused project cannot serve the request.
- L6: Verification: `npx tsc --noEmit` clean, `npm run test:unit` 267/267 across 24 suites, `npm run build` clean. Work unit `450220f` pushed as `feat/keep-alive-cron`; `dev` was left untouched because it is 25 commits behind. Risk: item 1 (new migration) — additive table only, no existing column or row changed.
