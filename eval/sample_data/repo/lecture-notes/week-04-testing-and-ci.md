# Week 4: Testing and Continuous Integration

## Three kinds of tests

| Kind | What it covers | Speed | Use it for |
|---|---|---|---|
| Unit | One function or component, with no network | Milliseconds | Rules, parsing, edge cases |
| Integration | Several parts together, with a real database | Seconds | API routes and queries |
| End-to-end | The whole app in a browser | Tens of seconds | The two or three most important user paths |

Write many unit tests, fewer integration tests and very few end-to-end tests.

## What a good test looks like

A test has three parts: arrange, act and assert. It checks one behavior, and its name says
which one. A test must fail when the behavior breaks. To check this, break the code on
purpose, run the test, and confirm that it fails.

Do not test private details. If a refactor changes no behavior but breaks a test, that test
is tied to the implementation.

## Flaky tests

A flaky test passes and fails on the same code. The usual causes are:

- a fixed `sleep` instead of a wait for a condition;
- tests that share a database row;
- a test that depends on today's date;
- tests that pass only in one order.

Do not solve a flaky test with an automatic retry. The retry hides the cause.

## Mocks

Mock what you do not control, such as the weather API. Do not mock your own database code.
A mocked query cannot tell you that the SQL is wrong.

## The CI pipeline

Continuous integration runs the same checks on every push. A useful order is lint, type
check, unit tests, then integration tests, so the cheap checks fail first. Cache the npm
download folder, not `node_modules`. Install with `npm ci`, because it uses the exact versions
in `package-lock.json` and fails if that file does not match `package.json`.

Store keys as CI secrets. Never print them in a log. A pull request from a fork cannot read
the secrets of the main repository.
