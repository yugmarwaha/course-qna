# WebSocket protocol

Every message is one JSON object with a `type` field. The largest message is 4 KB.

## Client to server

| `type` | Fields | Meaning |
|---|---|---|
| `join` | `room` | Enter a room. A client can be in at most 10 rooms. |
| `leave` | `room` | Leave a room |
| `send` | `room`, `text` | Send a message of 1 to 2,000 characters |
| `resume` | `room`, `lastMessageId` | Ask for the messages missed while offline |

## Server to client

| `type` | Fields | Meaning |
|---|---|---|
| `message` | `id`, `room`, `author`, `text`, `sentAt` | A new message |
| `presence` | `room`, `online` | The list of users who are online |
| `error` | `code`, `message` | The request failed; the socket stays open |

## Heartbeat

The server sends a ping every 30 seconds. It closes the socket when two pings in a row get no pong.
Presence in Redis expires after 75 seconds, so a user whose laptop sleeps goes offline without a
`leave` message.

## Close codes

| Code | Meaning | Should the client reconnect? |
|---|---|---|
| 1001 | The server is restarting | Yes, after a random delay of 1 to 5 seconds |
| 4001 | The session is not valid | No. Log in again. |
| 4008 | Too many messages: more than 20 in 10 seconds | Yes, after 30 seconds |

## Ordering

Messages in one room arrive in the order of their `id`. There is no order between rooms. A client
can receive the same message twice after a `resume`, so it must ignore an `id` that it already has.
