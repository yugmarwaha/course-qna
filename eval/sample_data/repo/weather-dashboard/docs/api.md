# Weather proxy API

The Express proxy listens on port 4000. The dashboard calls the proxy, and only the proxy calls
the weather provider.

## GET /api/weather

| Parameter | Required | Values |
|---|---|---|
| `city` | yes | 1 to 80 characters |
| `units` | no | `metric` (default) or `imperial` |

```json
{"city": "Paris", "units": "metric", "temperature": 18.4, "condition": "cloudy", "observedAt": "2026-09-14T10:00:00Z"}
```

## GET /api/forecast

It takes the same parameters and returns five days. Each day has `date`, `high`, `low` and
`condition`.

## Errors

| Status | `code` | When |
|---|---|---|
| 400 | `INVALID_CITY` | `city` is missing or too long |
| 404 | `CITY_NOT_FOUND` | The provider does not know the city |
| 429 | `RATE_LIMITED` | More than 30 requests in one minute from one address |
| 502 | `PROVIDER_ERROR` | The provider failed or took more than 5 seconds |

An error body has the form `{"code": "...", "message": "..."}`.

## Caching

The proxy keeps a forecast for 10 minutes and the current weather for 2 minutes. The cache is in
memory, so a restart clears it. The proxy never caches an error.

## The provider key

Set `WEATHER_API_KEY` in `.env`. The free plan allows 1,000 calls per day for each group. For local
work, set `WEATHER_MOCK=1`. The proxy then returns fixed data and makes no provider calls.
