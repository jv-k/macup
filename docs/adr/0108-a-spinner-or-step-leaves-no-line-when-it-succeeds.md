# ADR 0108: A spinner or step leaves no line when it succeeds

> Status: accepted · Date: 2026-12-16 · Deciders: John Valai

## Context

ADR 0081 has the spinner settle to its done or failed line. A query such as
`macup outdated` or `macup brew list` then printed "Checking plugins done."
above its own report. The report under it says the same thing: the query ran
and these are its results. An install or update did the same for each package:
`◐ 1/2 Updating git` opened the step, `✔ 1/2 Updating git done.` closed it,
and the run's report under them said `git updated` a third time. The polish rounds on the Dashboard and the CLI set
the rule that one screen says each thing once.

## Decision

`withSpinner` in `apps/cli/src/commands/spinner.ts` clears the spinner's row
when the query succeeds and prints nothing in its place. The output that
follows is the sign that the query is done. A failure still settles to its
failed line, because nothing else on the screen says the query failed.

The spinner's `stop('')` clears the row without a newline. Any other line
still settles as ADR 0081 says.

`withUserActionSpinner` prints its activity header and the streamed output,
and prints a closing line only when the step fails. Every run that reaches a
step prints its report, which names each package's outcome.

## Alternatives

- **Keep the done line.** It says the same as the report under it.
- **Shorten it to "Done".** It still repeats the report, in fewer words.
- **Print the line only when the report is empty.** The empty report already
  has its own text, such as "Nothing tracked yet".

## Consequences

- A query's output starts on the row after the command line, as a piped run's
  output does.
- An install or update shows each step once, in its header, and each outcome
  once, in the report. A failed step still says so where it happened.
- A failure keeps its failed line, so ADR 0054's "failed." before the error
  still holds.
- ADR 0081's spinner settles to its failed line only, for a query. Its other
  rules hold.
