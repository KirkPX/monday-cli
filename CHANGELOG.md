# Changelog

## 2.1.2

- Update the library that keeps your sign-in in the system keychain.

## 2.1.1

- Install and update with one line, with no Git and no build. See the README.
- Error messages hide sign-in tokens and keys, as well as a password inside an address.
- `monday auth --login --api-key -` reads the key from standard input, so it stays out of shell history.

## 2.1.0

**Added**

- `monday users invite <email...>` invites people to the Monday account, as a member by default (`--role member|viewer|guest|admin`, `--product work_management|crm|...`). It first looks each address up and leaves out anyone already in the account. After the invite it reads each person back and reports their ID, status and role, and exits 1 if anyone was not invited. It asks before it sends, takes `--yes` and `--dry-run`, and refuses in read-only mode. The token needs the `users:write` scope: when it lacks it, the command says so and how to get a new token.

**Changed**

- `monday login --oauth` prints the client ID it uses when one is already saved, because it never asks for a saved ID again. When Monday refuses the sign-in (often only `invalid_request`), the message names that client ID, where it came from, and how to change it. Before, a wrong saved ID gave no clue.
- A service that asks for a wait of more than a minute no longer makes the command sit silent. It stops
  and says the service is limiting requests.

## 2.0.5

**Changed**

- `monday login --oauth` asks for the Monday app's client ID when none is saved, and saves it once the sign-in works. Before, it stopped and said to run `monday config set oauthClientId` first. In a pipe it still stops, and now says who to ask.
- The browser sign-in page, the README and `docs/auth.md` tell people what to do when their Monday account lets only admins create a personal API token: sign in through the company's Monday app with `monday login --oauth`. That sign-in acts as the person, with their own access.

## 2.0.4

**Fixed**

- `monday login`, `monday login --status` and `monday me` work again. They asked Monday for the User fields `photo_thumb_small`, `is_admin` and `is_guest`, which Monday removed in API version 2026-10, so the query failed. They now ask for `kind` and `photo_url`.
- The browser sign-in page shows its messages again. A refused token, or an empty field, used to grey the Connect button for a moment and show nothing.

**Changed**

- `monday me` prints `Role: …` in place of `Admin: Yes/No`. Its JSON gains `kind` and `photo_url` and drops `photo_thumb_small`. `is_admin` and `is_guest` stay, worked out from `kind`.

## 2.0.3

**Fixed**

- On Windows, the sign-in address given to the browser now escapes all five characters cmd treats as its own (`&`, `|`, `<`, `>` and `^`), not only `&`, so the browser always gets the whole address.
- The sign-in page answers "Could not read that request" to a body that is valid JSON but not a sign-in, such as `null`, a number or a list, and keeps waiting. Before, it said the page had expired.

## 2.0.2

**Fixed**

- `monday login --json` at a terminal now prints only JSON on standard output. The browser sign-in's status lines ("Opened …", "Open this page …" and "Waiting…") go to standard error, as the `--oauth` sign-in's lines already did.

## 2.0.1

**Fixed**

- An upgrade from an early version no longer stops every command with `Invalid settings: Unrecognized keys: "access_token", "client_secret"`. That version kept its sign-in in the file that now holds the settings. The CLI now reads those two keys as an old sign-in, so it keeps working, and the next `monday login` moves the token to the keychain and removes the keys. Your other settings in the file stay. Any other unknown key is still refused.

## 2.0.0

The CLI now follows one standard for output, safety, sign-in and installs.

**What changes for people using it**

- At a terminal, commands print readable text. In a pipe they print JSON, as before. `--json` forces JSON. The old `--pretty` flag still works.
- `update --json` is now `update --value-json`. `--json` selects the output format on every command. The old form is refused when the value looks like JSON, so an old script cannot store JSON as text.
- `archive`, `webhooks delete` and a `gql` mutation that removes something ask first. In a script, pass `--yes`.
- `docs` asks before it replaces a folder with files in it, and refuses the home folder.
- A command that changes data now reports `{ ok, dryRun, changed, summary }`. The `id` and `name` it used to report are still there.
- `MONDAY_API_KEY` now beats a saved sign-in. Before, the saved sign-in won.
- `activity --from` and `--to` take a day as YYYY-MM-DD, and `--to` includes that whole day.
- `MONDAY_API_URL` is now `MONDAY_BASE_URL`, without the `/v2`.
- The CLI no longer loads a `.env` file beside its install.
- Settings moved to `monday-cli/config.json` in your settings folder. Your token moves to the OS keychain at your next `monday login`. Until then the old file keeps working.

**Added**

- `monday doctor`, `monday logout`, `monday config path|show|set|unset`, and `monday auth`.
- `monday login` takes a personal API token through a local page or, with `--paste`, at the terminal. `--oauth` signs in through your own Monday app.
- `--read-only` and `--dry-run` on every command that changes data, including `gql` mutations.
- `--values`, `--value`, `--variables` and `--config` accept `@<file>` or `-`, because PowerShell breaks JSON typed on the command line.

**Fixed**

- An error from Monday no longer shows up as an empty list in `boards`, `items`, `search` and `activity`.
- `items` and `activity` report a board that does not exist.
- `items --column` without `--value` is refused. It used to return every item.
- `activity --limit` above 500 now returns that many entries.
- `items --status` works. Monday matches a status by its number and returned nothing for its text, so the CLI now converts the text and names the valid statuses when one does not exist.
- `move --to-board` no longer fails on a wrong variable type.
- A spent complexity budget waits the time Monday asks for, then retries.
- Values reach Monday as GraphQL variables, so a quote in a value cannot break a query.

## 1.0.0

First version.
