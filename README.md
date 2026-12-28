# monday-cli

[![CI](https://github.com/KirkPX/monday-cli/actions/workflows/ci.yml/badge.svg)](https://github.com/KirkPX/monday-cli/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Query and manage Monday.com boards, items and activity from the terminal.

```bash
monday boards --search "Launch"                  # find a board
monday items 1234567890 --limit 20               # list its items
monday activity 1234567890 --from 2026-01-01     # who changed what, and when
monday gql '{ me { name } }'                     # any other GraphQL query
```

Runs on macOS, Windows and Linux. Output is readable at a terminal and JSON in a pipe,
every write can be previewed or blocked, and your token stays in the OS keychain.

Unofficial: this project is not affiliated with monday.com, and it is not the `monday-cli`
package on npm. Automated tests run on macOS, Windows and Linux, but nobody has tried it on a real Windows
computer yet.

## Install

You need **Node.js 22.18, 24.11 or newer**.

```bash
npm install -g https://github.com/KirkPX/monday-cli/releases/latest/download/monday-cli.tgz
monday login
```

To update, run the same install line again. `monday doctor` checks the install and prints the fix
for anything wrong.

On Windows, install Node with `winget install OpenJS.NodeJS.LTS`, then use a **new** PowerShell
window, because an open window keeps the old PATH. You need no compiler.

### Install from source

To read or change the code, clone it. This also needs Git (`winget install Git.Git` on Windows).

```bash
cd ~
git clone https://github.com/KirkPX/monday-cli.git
cd monday-cli
npm run setup
```

To update it, run `git pull` and `npm run setup` in that folder.

## Sign in

Monday gives programs two ways in. Most people want a personal API token: in Monday, open your
profile picture, then **Developers**, then **My access tokens**, and copy it.

```bash
monday login            # opens a local page in your browser, where you paste the token
monday login --paste    # no browser: SSH, a server, a locked-down desktop
monday login --oauth    # through a Monday app: for accounts where only admins can create tokens
monday logout
```

A personal token can do what you can do in Monday. To limit what the CLI can do, or to
give it scopes your token lacks, use your own app. [docs/auth.md](docs/auth.md) has the setup.

If Monday shows you no token to copy, your account may let only admins create one. Run
`monday login --oauth` and ask whoever runs your Monday account for the app's client ID and
secret. [docs/auth.md](docs/auth.md#when-only-admins-can-create-tokens) explains it.

Running `monday` with no arguments signs you in if you never have, and shows help
otherwise.

For CI and agents, where no keychain exists, set the token in the environment:

```bash
export MONDAY_API_KEY=<your-token>
```

```powershell
$env:MONDAY_API_KEY = "<your-token>"
```

## Configure

Highest wins:

1. Command flags
2. Environment variables (`MONDAY_API_KEY`, `MONDAY_BASE_URL`, `MONDAY_ACCOUNT`)
3. The settings file, and the keychain for the token
4. Built-in defaults (base URL `https://api.monday.com`)

```bash
monday config path    # where the settings file lives
monday config show    # check the file and print it
monday config set readOnly true    # change one setting
monday config unset readOnly       # remove it
```

See [docs/configuration.md](docs/configuration.md) and [examples/config.json](examples/config.json).

## First command

```bash
monday me                # human-readable in a terminal
monday me --json         # machine-readable
monday boards > boards.json   # JSON when redirected, with no flag
```

## Commands

| Command | What it does |
|---|---|
| `monday me` | Show who is signed in, with their role (`kind`: admin, member, guest or view only) |
| `monday complexity` | Show the API budget left this minute |
| `monday boards [--workspace ID] [--search TEXT]` | List boards |
| `monday inspect BOARD` | Show a board's columns, groups and views |
| `monday items BOARD [--limit N] [--status X] [--column ID --value X]` | List items |
| `monday search TEXT [--board-id ID] [--workspace ID] [--limit N]` | Find text across boards |
| `monday activity BOARD [--limit N] [--user ID] [--column ID] [--group ID] [--item ID] [--from DAY] [--to DAY]` | Read a board's activity log |
| `monday gql [QUERY] [--file PATH] [--variables JSON] [--api-version V]` | Run raw GraphQL |
| `monday docs [--output DIR]` | Save Monday docs as Markdown |
| `monday create BOARD NAME [--group ID] [--values JSON]` | Create an item |
| `monday update BOARD ITEM --col ID --value X [--value-json]` | Change a column |
| `monday move ITEM --to-group ID`, or `--to-board ID --group ID` | Move an item |
| `monday archive ITEM` | Archive an item |
| `monday webhooks list\|create\|delete` | Manage webhooks |
| `monday users invite EMAIL... [--role R] [--product P]` | Invite people to the account (needs the `users:write` scope) |

### Inviting people

```bash
monday users invite ann@example.com bob@example.com              # as members of work management
monday users invite guest@example.com --role guest --dry-run     # show who would be invited
monday users invite viewer@example.com --role viewer --product crm --yes
```

- `--role` is `member` (the default), `viewer`, `guest` or `admin`.
- `--product` is `work_management` (the default, the main monday product), `crm`, `dev`,
  `service`, `whiteboard`, `knowledge`, `forms` or `workflows`.
- Before it invites, the command looks each address up. Anyone already in the account, active or
  pending, is reported and not invited again. `--dry-run` stops after that check.
- An invitation sends an email and can take a paid seat, so the command asks first. In a script,
  pass `--yes`.
- After the invite, it reads each person back and prints their ID, status and role. It reports
  someone as invited only when Monday lists them. It exits 1 if anyone was not invited.
- If an invitation email does not arrive, resend it from **Admin**, then **Users**, in Monday.

The token needs the `users:write` scope, and the signed-in person must be allowed to invite in
Monday. A token from `monday login --oauth` has the scope only if the Monday app has it. After the
app adds it, run `monday login --oauth --force`. A personal API token has no scope list: an
admin's token can invite.

`gql` reaches everything else in Monday's API. [docs/api/public-api.md](docs/api/public-api.md) lists it.

An option that takes JSON also takes `@<file>`, or `-` for standard input. Use a file in
PowerShell, which strips the quotes inside JSON typed on the command line:

```powershell
'{"label":"Done"}' | Set-Content value.json
monday update 123 456 --col status --value "@value.json" --value-json
```

## Output

Every command prints **human-readable** output in a terminal and **JSON** when the output
is piped or redirected, or when you pass `--json`. A command that fails leaves stdout
empty and prints the reason on stderr.

## Safety

Commands that change data:

- refuse to run in read-only mode (`--read-only`, `MONDAY_READ_ONLY=1`, or `"readOnly": true` in the settings file)
- support `--dry-run` to preview without changing anything

Commands that remove something (`archive`, `webhooks delete`, a `gql` mutation that deletes),
and `users invite`, also ask for confirmation, or take `--yes` to skip the question. They never ask in `--json` or
non-interactive mode: pass `--yes`.

## Troubleshooting

```bash
monday doctor            # install, settings file, credential store, token
npm run doctor           # from source: the same check, when the command is not found
```

- **"Not signed in"**: run `monday login`, or set `MONDAY_API_KEY`.
- **"Monday refused the token"**: copy the token again, or run `monday login --force`.
- **"Invalid settings"**: the settings file has a typo or an unknown key. The message names it.
- **A list comes back empty, and you expected rows**: your token may lack the scope. An empty list from Monday does not prove nothing is there.
- **`monday on PATH: shadowed`**: another program of the same name comes first on your PATH.
- **"running scripts is disabled on this system"** (PowerShell): the execution policy blocks npm's `.ps1` launcher. Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## Uninstall

```bash
monday logout            # removes the stored token; run this first
npm uninstall -g monday-cli
```

If you installed from source, delete the `~/monday-cli` folder too. The settings file stays.
`monday config path` shows where it is, before you uninstall.

## Develop

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE). To report a security problem, see [SECURITY.md](SECURITY.md).
