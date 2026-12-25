# Week 8: Login, Sessions and Web Security

## Password storage

Never store a password, and never store a plain hash of one. Use a slow password hash such as
Argon2id or bcrypt. The salt is different for each user, so two users with the same password
have different hashes. bcrypt reads only the first 72 bytes of a password.

## Sessions and tokens

| | Server session | Signed token (JWT) |
|---|---|---|
| State | Stored on the server | Stored in the token |
| Log out | Delete the session row | Wait for the token to expire, or keep a deny list |
| Size | A short random id | Often more than 500 bytes |

The Chat Server uses server sessions, because a logout must take effect immediately.

## Cookie flags

- `HttpOnly`: scripts cannot read the cookie.
- `Secure`: the browser sends the cookie only over HTTPS.
- `SameSite=Lax`: the browser does not send the cookie with a POST from another site.

Do not keep a session id in `localStorage`. Any script on the page can read it.

## Common attacks

**Cross-site scripting (XSS).** An attacker stores a script in a message, and the page of another
user runs it. Escape output, use `textContent`, and set a Content Security Policy.

**SQL injection.** User input becomes part of a query. Always use query parameters. Do not build
SQL with string templates.

**Cross-site request forgery (CSRF).** Another site makes the browser send a request with your
cookie. `SameSite=Lax` stops most cases. A CSRF token stops the rest.

**Broken access control.** The server checks that you are logged in, but not that the room is
yours. Check access on every request. Hiding a button is not access control.

## CORS is not a defense for your server

CORS tells a browser which other origins may read a response. It does not stop `curl`, and it
does not replace a login check.
