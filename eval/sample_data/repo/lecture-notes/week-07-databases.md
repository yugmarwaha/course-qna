# Week 7: Databases

## Keys and relations

A primary key identifies one row. A foreign key points to a primary key in another table, and
the database rejects a value that does not exist there. Store each fact in one place. If the
room name is copied into every message, a rename must update thousands of rows.

## Indexes

An index lets the database find rows without reading the whole table. PostgreSQL creates an
index for each primary key and each unique constraint. It does not create one for a foreign
key, so add that index yourself.

The order of the columns in an index matters. An index on `(room_id, created_at)` helps a query
that filters by room and sorts by time. It does not help a query that filters only by time.

Every index makes writes slower and uses disk space. Run `EXPLAIN ANALYZE` first, and add an
index only for a query that needs it.

## Transactions

A transaction groups several statements. Either all of them take effect or none of them do.
PostgreSQL uses the isolation level Read Committed by default: each statement sees the rows that
were committed before that statement started.

Keep a transaction short. Do not call another service while a transaction is open, because the
locks stay until the transaction ends.

## The N+1 problem

The code loads 50 rooms with one query, and then runs one more query per room to load its last
message. That is 51 queries. Use a join, or load all messages with `WHERE room_id = ANY($1)`.

## Migrations

A migration is a script that changes the schema. Commit it together with the code that needs it.
Never edit a migration that was already merged, because other people have already run it. Write
a new one instead.

To rename a column with no downtime, use four steps:

1. Add the new column.
2. Write to both columns, and copy the old values.
3. Read from the new column.
4. Drop the old column in a later release.

## Pagination

`OFFSET 10000` reads and throws away 10,000 rows. Keyset pagination is faster: remember the last
id on the page and ask for `WHERE id < $1 ORDER BY id DESC LIMIT 50`.
