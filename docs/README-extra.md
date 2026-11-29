## Set it up

1. Pick a topic name that is hard to guess (on ntfy.sh anyone who knows a
   topic can read it and write to it): `kiosko-7f3a9c`, say.
2. In Kiosko → **Settings → Data sources → Notifications (ntfy, Gotify)**,
   add it to **Topics**. Your own server: change **Server**; a protected
   topic: an **Access token** (`tk_…`, from `ntfy token add` or the web
   app's *Account → Access tokens*), or a user and password.
3. Drop **Latest notification**, **Notifications** or **Notification
   count** on a page, and send something:

```sh
curl -d "Backup finished: 12.4 GB in 3 min" ntfy.sh/kiosko-7f3a9c
```

Several servers or accounts (your own ntfy and ntfy.sh, a Gotify at home):
add a **profile** of the source for each, and pick one in each widget's
inspector.

**Gotify**: set **Server kind** to *Gotify*, **Server** to the address you
open in the browser, and **Access token** to a *client* token (Gotify →
*Clients* → *Create client*; an application's token can only send). Every
application is a "topic" here, by its name.

## Recipes

Anything that can make an HTTP request can send to the panel. ntfy's own
[publishing docs](https://docs.ntfy.sh/publish/) have the rest.

### From a script or cron

```sh
# A title, a priority (min, low, default, high, urgent or 1–5) and tags; emoji tag names show as icons.
curl -H "Title: Disk almost full" -H "Priority: high" -H "Tags: warning,floppy_disk" \
  -d "/dev/sda1 at 92 % on proxmox" ntfy.sh/kiosko-7f3a9c

# Urgent: a full-screen critical alert on the panel.
curl -H "Priority: urgent" -H "Tags: rotating_light" -d "nas.local is down" ntfy.sh/kiosko-7f3a9c

# A picture (the panel shows it as a thumbnail in «Latest»).
curl -T snapshot.jpg -H "Filename: garden.jpg" -H "Title: Motion in the garden" ntfy.sh/kiosko-7f3a9c

# Only if the backup fails.
restic backup /home || curl -H "Priority: high" -H "Tags: x" -d "restic failed on $(hostname)" ntfy.sh/kiosko-7f3a9c
```

Non-ASCII titles in a header: ntfy takes them as `=?UTF-8?B?…?=`, or send
JSON to the server's root (`curl -d '{"topic":"kiosko-7f3a9c","title":"备份完成","message":"…"}' ntfy.sh`).

### Home Assistant

Home Assistant has an [ntfy integration](https://www.home-assistant.io/integrations/ntfy/)
(Settings → Devices & services → Add integration → ntfy): add your topic, and
it creates a `notify.<topic>` entity. In an automation:

```yaml
action: notify.send_message
target:
  entity_id: notify.kiosko_7f3a9c
data:
  title: Front door opened
  message: Nobody is home
```

For priority and tags on any version, a REST notifier in
`configuration.yaml`:

```yaml
notify:
  - name: kiosko
    platform: rest
    method: POST_JSON
    resource: https://ntfy.sh
    data:
      topic: kiosko-7f3a9c
      priority: 5
      tags: [rotating_light]
    title_param_name: title
    message_param_name: message
```

### Uptime Kuma

*Settings → Notifications → Setup Notification*, type **ntfy**: server URL
`https://ntfy.sh` (or yours), your topic, priority 5 for "down". Each
monitor that goes down then raises a critical alert on the panel, and the
"up" again shows in the list.

### GitHub Actions

```yaml
- name: Tell the panel
  if: always()
  run: |
    curl -H "Title: ${{ github.repository }} · ${{ github.ref_name }}" \
         -H "Priority: ${{ job.status == 'success' && 'default' || 'high' }}" \
         -H "Tags: ${{ job.status == 'success' && 'white_check_mark' || 'x' }}" \
         -H "Click: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}" \
         -d "${{ github.workflow }}: ${{ job.status }}" \
         https://ntfy.sh/${{ secrets.NTFY_TOPIC }}
```

Keep the topic in a secret: anyone who knows it can read it.

### Grafana, Alertmanager, Proxmox, Synology and others

Grafana and Alertmanager send to ntfy through a webhook
([ntfy's integrations list](https://docs.ntfy.sh/integrations/)); Proxmox VE has
a *Gotify* notification target (8.1 and later) and a webhook one (8.3 and
later); Synology
DSM sends to a custom webhook (*Control Panel → Notification → Push Service →
Webhooks*, URL `https://ntfy.sh/kiosko-7f3a9c?title=Synology`).

### The ntfy app on your phone

Install ntfy ([Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy),
[F-Droid](https://f-droid.org/packages/io.heckel.ntfy/),
[iOS](https://apps.apple.com/app/ntfy/id1625396347)) and subscribe to the
same topic: the panel and the phone then get the same messages. To send
*from* the phone, tap the topic and write; or share text or a picture to
ntfy from any app. On Android, apps that do UnifiedPush can push through
ntfy too, and an automation app (Tasker, MacroDroid, Automate) can forward
the phone's own notifications (an incoming call, a parcel) with an HTTP
request to the topic.

## How it listens

- **ntfy**: one long-lived HTTP request to `/<topics>/json` (the subscribe
  API's JSON stream). When it drops (the Wi-Fi, a server restart), it is
  opened again after 1 s, doubling up to a minute, with
  `since=<last message id>`, so what was sent meanwhile still comes, once.
  Nothing for 2½ minutes (ntfy sends a keepalive every 45 s) and it is
  opened again. If a proxy on the way holds the stream back, it polls
  every minute instead (`?poll=1`) and tries streaming again every ten.
- **Gotify**: the applications and the last 50 messages over REST, then
  its `/stream` WebSocket; after a drop, the REST read again first.
- **Restarts**: the last 20 messages and the last id are kept in Kiosko's
  RAM cache folder (a tmpfs; never on disk, so a busy topic doesn't wear
  the SSD). After a restart they show at once and the stream resumes from
  there; after a reboot the folder is empty and it asks for the last 12 h
  (**On start, fetch the last**).
- **Updates, deletions, read**: a message sent with the `X-Sequence-ID` of
  an earlier one replaces it, `DELETE /<topic>/<id>` removes it, and
  `PUT /<topic>/<id>/clear` marks it read:
  dimmed, out of the unread count, and its alert ends.
- **What a message shows**: title, text (Markdown as plain text), topic,
  time, priority as a coloured bar (amber high, red urgent), tags (emoji
  names that mean a state, `warning`, `white_check_mark`, `x`,
  `rotating_light`…, as icons; other emoji names as words; the rest as
  `#tag`), the labels of its buttons (`[Open camera]`; the panel can't be
  pressed), and an attachment's name, or the picture itself in
  «Latest» (PNG, JPEG, GIF or WebP up to 2 MB, of the three newest
  messages, while the server still has it).
- **Gotify's priorities** (0–10) become ntfy's like the Gotify app treats
  them: 0 min, 1–3 low, 4–7 default, 8–9 high, 10 urgent.

## Alerts

Urgent messages (priority 5) raise a **critical** full-screen alert, and
high ones (4) a **warning**: **Critical alert from priority** and **Warning
from priority** change that (0 turns one off), **Topics that alert** limits
it to some topics, and an alert lasts **30 min** from the message
(**Alerts last**; 0 until you mark it seen). Each alert is named after its
message, so **Seen** and **Snooze** (in the editor, Home Assistant or the
API) keep it hidden; a new message is a new alert. Read or deleted messages
end theirs. **Quiet hours** let only critical alerts through, or none; the
screens have their own on top (Screens → Alerts). With **Watch for alerts
without a widget** on (Settings → Data sources), alerts come even with no
notification widget on any page.

## Privacy

Notifications can be private (a bank's code, a doctor's reminder) and the
panel is on a desk others walk past:

- **Hide the text of every message** (source): only the title, the topic
  and the time, everywhere, alerts included; no text, picture or buttons,
  not even in the RAM cache.
- **Private topics** (source): on these, not even the title: "New message",
  the topic and the time.
- **Hide the text** (each widget): the same for one widget, a panel in the
  living room while the one on your desk shows everything.

On ntfy.sh, anyone who knows a topic's name can read it: use a long random
name, or your own server with access control.

## Tests against real servers

`npm test` runs against fixtures captured from a real ntfy 2.38 and Gotify 3.1
(see `src/fixtures/README.md`). `npm run test:servers` starts both in Docker
on free local ports and runs `src/servers.test.ts` against them: the stream
with every priority, a picture attachment, a stream cut and resumed with
`since`, a restart from the RAM cache, updates and deletions, a protected
topic with a token or a password, and Gotify's WebSocket. The containers
are removed afterwards.
