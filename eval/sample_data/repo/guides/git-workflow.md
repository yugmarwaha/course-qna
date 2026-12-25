# Git workflow

## Branches

`main` always works, and nobody pushes to it directly. Create one branch per task and name it
`type/short-description`, for example `fix/cache-key`. Delete the branch after the merge.

## Commits

Make one logical change per commit. Write the message as a command, such as "Add cache key test".
Commit with the email address of your GitHub account, because the peer review uses the history.

## Pull requests

- Keep a pull request under 400 changed lines.
- One group member who did not write the code must approve it.
- Say what changed, why it changed, and how you tested it.
- Use squash merge.

## Merge conflicts

Update your branch every day with `git fetch` and `git rebase origin/main`. After a rebase, push with
`git push --force-with-lease`. Never force-push to a branch that another person also uses.

## You committed a secret

Deleting the file is not enough, because the key stays in the history. First cancel the key at the
provider and create a new one. Then tell a teaching assistant. You lose no points if you report it
yourself.

## Submitting an assignment

Create a tag on `main`, `weather-final` or `chat-final`, and push it before the deadline. The time of
the push counts, not the time of the commit. We score the tagged commit. If there is no tag, we score
the last commit on `main` before the deadline.
