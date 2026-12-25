# Chat Server FAQ

## Do we have to build a user interface?

Only a small one. A room list, a message list and an input field are enough. We score the server.

## Why do we need Redis if PostgreSQL already stores the messages?

One gateway process knows only its own sockets. Redis pub/sub carries a new message to the other
gateway processes. To see this, start two gateways and connect one client to each.

## Can we use Socket.IO?

No. Use the `ws` package. The assignment is about the protocol, and Socket.IO hides it.

## Messages arrive twice. What is wrong?

The gateway probably sends the message to its own clients directly and also receives it from Redis.
Send only from the Redis subscription handler.

## Do we need to support images or files?

No. Text messages are enough.

## How is the Chat Server tested?

We start two gateways, connect 50 clients, and restart one gateway during the test. No stored message
may be lost, and every client must reconnect within 10 seconds.
