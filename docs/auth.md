# Signing in

Monday gives a program two ways in: a personal API token, and an app you register (OAuth).
`monday login` handles both. Monday's own Google and email sign-in work only in its website.

## Personal API token

In Monday, open your profile picture, then **Developers**, then **My access tokens**, and copy it.

```bash
monday login            # opens a local page where you paste it
monday login --paste    # types it at the terminal, with no echo
```

The CLI checks the token with Monday before it saves it. A personal token has your own access.

## When only admins can create tokens

On many Monday plans, only admins can create a personal API token. Everyone else signs in
through a Monday app that an admin has installed in the account:

```bash
monday login --oauth
```

The CLI asks for the app's client ID and client secret, opens Monday in the browser, and you
click **Authorize**. Ask whoever runs your Monday account for the ID and secret. The CLI saves
both, so you enter them once.

The sign-in acts as you. It reaches only the boards and docs you can already reach in Monday,
and only within the scopes the app asks for. Nobody needs a new role or a bigger plan.

### Setting up the app (an admin, once)

1. Create the app and set its redirect URL and scopes, as in the next section.
2. In the app, open **Install app** and install it in your account. Until then, only the app's
   collaborators can sign in through it.
3. Give people the client ID and secret through your password manager.

## A Monday app (OAuth)

Use this to choose the token's scopes, for example write access to boards.

One-time setup in Monday, under **Developers**, then **My Apps**, then your app, then
**Features**, then **OAuth & Permissions**:

1. Add `http://localhost:19837/callback` to **Redirect URLs**.
2. Enable the scopes you need, such as `boards:write`, `docs:write`, `webhooks:write` and the
   `*:read` scopes. `monday users invite` needs `users:write`.

Then sign in. The CLI asks for the client ID at a terminal, or you can set it first:

```bash
monday config set oauthClientId <client-id>
monday login --oauth
```

The CLI asks once for the client secret and keeps it with your token. In CI, set
`MONDAY_CLIENT_SECRET` instead. If you registered a different port, run
`monday config set oauthPort <port>`.

Once a client ID is saved, the CLI does not ask for it again. It prints the ID it uses before it
opens the browser. If Monday answers `invalid_request`, the ID or the secret is wrong. Set the
right ID, then sign out and in again, which asks for the secret again:

```bash
monday config set oauthClientId <client-id>
monday logout
monday login --oauth
```

Monday grants whatever scopes are enabled on the app. After you change them, run
`monday login --force` to get a new token.

## Where the token lives

`monday login` saves to the OS keychain, or to a private file where the keychain is closed,
as over SSH on macOS. `monday doctor` shows which. `monday logout` removes it.

Highest first: `MONDAY_API_KEY`, then the saved token.

Versions before 2.0 kept the token in `~/.config/monday/config.json`. The CLI still reads that
file, last of all, so an update does not sign you out. `monday login` or `monday logout`
removes it.

## Checking what a token can do

An OAuth token is a JWT. The `per` claim in its payload lists the scopes. A token without a
scope often gets an empty list from Monday, not an error, so an empty result does not prove
that nothing is there.
