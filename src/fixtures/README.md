# Fixtures

What the parsers and the providers are tested against. All **captured from
real servers** in Docker on 2026-11-29, nothing written by hand:

- **ntfy 2.38.3** (`binwiederhier/ntfy serve`, with a cache file, an
  attachment cache, `base-url` and an auth file with one user, one token and
  a `private*` topic denied to everyone else):
  - `ntfy-stream.ndjson`: `GET /kiosko-a,kiosko-b/json` while publishing a
    plain message, a high one with emoji tags, an urgent one with a click URL
    and two actions, a Chinese one, an external attachment, a Markdown one
    at priority 1, two updates of the same `X-Sequence-ID`, a `DELETE` of it
    (`message_delete`) and a `PUT …/clear` (`message_clear`). Starts with
    the `open` event.
  - `ntfy-poll-all.ndjson`: `GET /kiosko-a,kiosko-b/json?poll=1&since=all`
    afterwards (no `open`; messages by time; the uploaded picture last), plus
    the `message_delete` of `DELETE /kiosko-a/<message id>`.
  - `ntfy-attachment.ndjson`: a PNG uploaded with `curl -T cam.png -H
    "Filename: cam.png"` (type, size, expiry and URL of the file).
  - `ntfy-keepalive.ndjson`: a quiet stream for 50 s: `open`, then
    `keepalive` (the server's default is every 45 s).
  - `ntfy-401.json`, `ntfy-403.json`: the bodies of a wrong password and of
    a topic the user may not read.
- **Gotify 3.1.1** (`gotify/server`, one application `backup` and one
  client):
  - `gotify-stream.ndjson`: what `/stream?token=<client token>` sent, one
    message per line, for messages at priority 2, 8 (Markdown, with
    `client::notification` click URL and big image) and 0 (no title: Gotify
    fills in the application's name).
  - `gotify-messages.json`: `GET /message?limit=10` (newest first, with
    `paging`).
  - `gotify-applications.json`: `GET /application`.

`garden.png` (160×100) is the demo's camera picture, painted by
`demoPicture()`: the attachment uploaded in `src/servers.test.ts`.

Times in them are the server's clock when captured.
