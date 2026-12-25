# Troubleshooting

## The Chat Server cannot reach PostgreSQL

Read the exact error first, because three different problems look the same in the browser. If the error
is `ECONNREFUSED 127.0.0.1:5432` and the server runs in a container, the host name is wrong. Inside a
container, `localhost` means that container, not your computer and not the database container. Use the
service name from `docker-compose.yml`, which is `postgres`, and the internal port, which is always 5432,
even if you changed `POSTGRES_PORT` on your computer. If the error is `password authentication failed`,
the volume was created with an older password. PostgreSQL reads `POSTGRES_PASSWORD` only when it creates
an empty data directory, so a later change in `.env` has no effect. Change the password with `ALTER USER`,
or delete the volume with `docker compose down -v`. The second option deletes all local messages. If the
error is `the database system is starting up`, the server started too early. Add a health check that runs
`pg_isready` to the `postgres` service, and let the server wait for it with
`depends_on: condition: service_healthy`. A fixed delay of ten seconds is not a solution, because the first
start on a slow laptop can take longer than that. If none of these match, run
`docker compose logs postgres` and post the last 20 lines on the board.

## CI fails but the tests pass on my computer

- Run `npm ci` instead of `npm install`, and commit `package-lock.json`.
- Check the file names. Linux treats `Header.tsx` and `header.tsx` as two files, but macOS and Windows
  usually do not.
- Set `TZ=UTC` when you run the tests. The CI computer uses UTC.

## The browser shows a CORS error

The dashboard calls the provider directly, or the proxy does not run. Check that the request goes to
`/api/weather` on your own origin. Do not install a browser extension that turns CORS off.

## Docker uses too much disk space

Run `docker system df` to see the usage. `docker builder prune` removes only the build cache and is safe.
