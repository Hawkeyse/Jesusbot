# Top.gg Integration Setup

The bot posts its server count to the Top.gg v1 metrics API and accepts signed
vote webhooks. Verified voters receive a permanent `Top.gg Voter` role in the
official support server if they are already a member there. Each verified vote
is also announced in the configured support channel without pinging the voter.

## Configure environment variables

Add these values to the server's `JesusBot/api/.env`. The bot and API load the
Top.gg settings from this file; values already set in the project-root
`JesusBot/.env` take precedence. Do not commit the API token or webhook secret.

```env
TOPGG_API_TOKEN=your_topgg_v1_project_token
TOPGG_WEBHOOK_SECRET=whs_your_webhook_secret
TOPGG_VOTER_ROLE_ID=your_support_server_voter_role_id
```

The API token must be a Top.gg v1 project token. The bot sends it as a Bearer
token and posts the current server count at startup, after server joins/leaves,
and every 30 minutes.

## Configure the Top.gg webhook

1. In the Top.gg project dashboard, create a v1 webhook for the `vote.create`
   event. Enable `webhook.test` while setting it up.
2. Set its URL to `https://<your-public-api-host>/api/topgg/webhook`.
3. Copy the generated `whs_...` secret into `TOPGG_WEBHOOK_SECRET`.
4. Restart the API process after setting the environment variables.
5. Send a test event from the Top.gg dashboard. A valid test event receives
   HTTP 204 and does not assign a role.

The API host must be publicly reachable over HTTPS for Top.gg to deliver vote
events.

## Configure the voter role

Create a `Top.gg Voter` role in the official support server and set its ID as
`TOPGG_VOTER_ROLE_ID`. Ensure JesusBot has **Manage Roles** and its highest role
is above the voter role. Voters must already be members of the support server;
the webhook does not invite users. If a voter is not a member, the event is
acknowledged but no role is assigned.

The vote announcement channel is set by `TOPGG_VOTE_CHANNEL_ID` in
`config.js`. JesusBot needs **View Channel** and **Send Messages** there.
