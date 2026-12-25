# Week 9: Deployment and Monitoring

## Images

Use a multi-stage Dockerfile. The first stage installs the build tools and compiles the code. The
second stage copies only the result, so the final image is small. Copy `package-lock.json` and
install the packages before you copy the source code. Then a code change does not install every
package again.

Tag an image with the commit id, not only with `latest`. With `latest`, you cannot tell which
version runs, and you cannot go back to the version before it.

## Configuration

Read configuration from environment variables. The same image then runs in development and in
production. Do not copy an `.env` file into an image, because everyone who pulls the image can
read it.

## Health checks

- **Liveness**: is the process alive? If not, restart it.
- **Readiness**: can it serve requests now? If not, send no traffic to it.

A liveness check must not query the database. Otherwise a slow database restarts every web
process at the same time and makes the problem worse.

## Shutting down

On `SIGTERM`, stop accepting connections, finish the open requests, and then exit. Docker sends
`SIGKILL` after 10 seconds by default. A WebSocket server should close each socket with code 1001,
so that the clients know they can reconnect.

## Logs, metrics and alerts

Write logs as JSON, with one request id per request. Never log passwords or session ids. Measure
the request rate, the error rate and the response time. Use the 95th percentile, because an average
hides the slow requests. Alert on what users notice, not on processor load.

## Rolling back

Decide how you will roll back before you deploy. A code rollback is easy. A schema rollback is not,
so every migration must also work with the previous version of the code.
