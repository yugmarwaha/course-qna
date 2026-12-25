# Weather Dashboard FAQ

## Can we use a component library?

Yes. You may use a component library for buttons, inputs and layout. You must write the forecast
chart yourself, because the chart is part of what we score.

## Do we need to support phones?

Yes. The page must work at a width of 360 pixels with no horizontal scrolling.

## Which browsers must work?

The current versions of Chrome and Firefox. We do not test Safari.

## How many tests do we need?

There is no fixed number. The minimum is one test for the cache bug, one for the loading state and
one for each error status of the proxy. The CI pipeline also fails below 70% line coverage.

## Can we deploy the dashboard?

Deployment is optional and gives no extra points. If you deploy it, never put the provider key in
the browser code.

## What goes into the assignment report?

One page at most. Describe one design decision, one bug that took you a long time, and how you used
AI tools. Save it as `REPORT.md` in the root of the repository.
