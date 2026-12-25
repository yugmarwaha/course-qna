# Week 2: JavaScript and the DOM

## The event loop

JavaScript in a browser tab runs on one thread. The event loop takes one task from the
queue, runs it to the end, and then takes the next task. A long calculation blocks the
queue, so the page cannot react to clicks until the calculation ends.

Promise callbacks go into the microtask queue. The browser empties the whole microtask
queue after each task and before the next paint. For this reason, a promise callback runs
before a `setTimeout` callback with a delay of 0.

## Promises and async functions

A promise is in one of three states: pending, fulfilled or rejected. It changes state only
once. An `async` function always returns a promise.

`await` pauses only the function that contains it. The rest of the page continues to run.
Two requests that do not depend on each other should start together:

```js
const [weather, forecast] = await Promise.all([getWeather(city), getForecast(city)]);
```

`Promise.all` rejects as soon as one promise rejects. Use `Promise.allSettled` when you want
every result, including the failures.

## fetch does not reject on HTTP errors

`fetch` rejects only when the network fails. A 404 or a 500 response still fulfills the
promise. Check `response.ok` before you read the body.

## Events and delegation

An event starts at the target element and then bubbles up through its parents. One listener
on a list can handle clicks for every item, including items that you add later. This is
event delegation. Read `event.target.closest("li")` to find the item.

## Safe updates

Use `textContent` for text that comes from a user. `innerHTML` parses the text as HTML, so an
attacker can insert a script. The week 8 notes explain this attack.
