# Keep-alive de la base de datos

Supabase pausa un proyecto gratuito después de **7 días consecutivos sin actividad**.
Hasta hace poco la única actividad periódica era el cron de resúmenes automáticos
(`0 1 * * *`), que al retirarse dejó la base sin ningún toque y el proyecto se pausó.

Este módulo devuelve esa actividad mínima sin reintroducir lógica de negocio.

## Cómo funciona

- `src/modules/settings/scheduler.ts` registra un cron con `node-cron`.
- En cada tick ejecuta `SELECT 1` sobre la base (el mismo probe de `GET /health`).
- El cron vive en el proceso de la API y arranca desde `src/server.ts`.

Frecuencia por defecto: `0 3 * * 1,4` → **lunes y jueves a las 03:00 UTC**.

No se usa un cron diario porque no hace falta, y no se usa uno estrictamente semanal
porque correría exactamente en el límite de los 7 días: un tick perdido (deploy,
reinicio del dyno, corte de red) alcanza para que el proyecto se pause. Dos corridas
por semana dejan margen. Se puede cambiar sin tocar código:

```bash
KEEP_ALIVE_CRON="0 3 * * 1"   # estrictamente semanal, lunes 03:00 UTC
```

## El interruptor

El estado se guarda en la tabla `app_settings`, no en una variable de entorno: así el
frontend lo prende y apaga sin redeploy ni reinicio del proceso.

| key | valor | default |
| --- | --- | --- |
| `keep_alive.enabled` | `true` / `false` | `true` |
| `keep_alive.last_run_at` | ISO-8601 del último tick | — |
| `keep_alive.last_status` | `"up"` / `"down"` | — |

El scheduler lee `keep_alive.enabled` en cada tick. Si está en `false` no toca la base
y registra `skipped` en el log.

### Endpoints

Ambos requieren token y rol `DRIVER` o `ADMIN`.

- `GET /settings/keep-alive` → `{ enabled, lastRunAt, lastStatus }`
- `PUT /settings/keep-alive` → body `{ "enabled": false }`

```bash
curl -X PUT "$API/settings/keep-alive" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

## Apagarlo en temporada baja

1. `PUT /settings/keep-alive` con `{"enabled": false}`.
2. El proyecto se pausa solo tras 7 días sin actividad.

Para volver a usarlo hace falta **despausar el proyecto desde el dashboard de
Supabase** primero: con la base pausada la API no responde, así que el botón de
reactivar no puede funcionar por sí solo. Una vez despausado, se prende el switch
otra vez.

## Requisito de infraestructura

El cron corre dentro del proceso Node. Si el dyno duerme (Heroku Eco), el tick no se
ejecuta y la base se pausa igual. La API tiene que estar siempre arriba para que esto
funcione, igual que funcionaba el cron de resúmenes anterior.
