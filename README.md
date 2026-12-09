<p align="center">
  <img src="docs/assets/hero.jpg" width="520" alt="Pencil sketch of a comment bubble with a paper plane flying out of it">
</p>

<h1 align="center">ManyChat &lt;&gt; Composio</h1>

<p align="center">
  <b>Instagram comment and DM automation you set up in plain English.</b><br>
  Someone comments <i>"where do I get this?"</i> → your link lands in their DMs.
</p>

<p align="center">
  <a href="https://composio.dev/toolkits/instagram"><img src="https://img.shields.io/badge/Instagram-via%20Composio-e4405f?logo=instagram&logoColor=white" alt="Instagram via Composio"></a>
  <a href="https://platform.claude.com/docs/"><img src="https://img.shields.io/badge/brain-Claude-d97757?logo=anthropic&logoColor=white" alt="Claude"></a>
  <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript strict">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2ea44f" alt="MIT license"></a>
</p>

<p align="center">
  <img src="public/screenshots/inbox.png" width="820" alt="The inbox with comments and DMs in one list and a drafted reply waiting for approval">
  <br><sub>The inbox in demo mode: comments and DMs in one place, with a drafted reply waiting for approval.</sub>
</p>

If you've ever posted "comment LINK and I'll send it to you", you know what comes next: an
evening of sending the same link to everyone. Tools like ManyChat fix that with flows,
triggers and keyword lists, and then ignore the person who typed "where do I get this?"
because it wasn't the keyword.

This is that kind of tool without the flow builder. You write one sentence about what you
want handled. Claude turns it into an automation, reads each new comment and DM for what
the person actually means, and writes the reply.
[Composio](https://composio.dev/toolkits/instagram) connects the Instagram account and
does every read and send, so there are no Meta tokens to look after. You can approve,
edit, take over or pause at any point.

```text
Whenever someone asks for my free template on my latest reel, send them the download
link privately and leave a friendly comment letting them know. Don't message people
who are just complimenting the reel.
```

That sentence is the whole setup for a comment-to-DM automation.

## What it does

- **Comment to DM.** People who ask for a link get it privately. The public "sent it to
  you" reply only goes up after the private message was delivered.
- **Meaning, not keywords.** "LINK", "where do I get this?" and "can you send it?" all match
  the same automation. "Love this!" doesn't. If you do set an exact keyword, it's respected.
- **DM replies.** Answers come from your business profile, FAQs and saved links, and it
  follows the conversation. It can't share a link or a price you didn't save.
- **Human handoff.** Refunds, complaints, "can I talk to a person" and anything your saved
  info doesn't cover are passed to you instead of answered.
- **One inbox.** Comments and DMs together. Approve, edit, regenerate or discard a draft,
  reply by hand, take over a chat and hand it back.
- **You stay in control.** New automations ask before sending, there's a global pause that
  the server enforces, hourly limits, and a test panel that never sends anything.
- **A record of everything.** Each reply that was drafted, sent, skipped or failed shows up
  in Activity with the reason.
- **Demo mode.** The whole app with a pretend Instagram account and no keys.

## Preview

| Overview | Describe an automation |
| --- | --- |
| ![Overview dashboard](public/screenshots/overview.png) | ![Natural-language builder](public/screenshots/builder-start.png) |

| Review and test before it runs | Activity |
| --- | --- |
| ![Automation review and test panel](public/screenshots/builder.png) | ![Activity history](public/screenshots/activity.png) |

Screenshots are from the running app in demo mode, which uses a simulated account.

## How it works

1. A background job checks Instagram for new comments and messages every 5 minutes.
   Composio has no Instagram triggers, so this is polling and not real time.
2. Composio fetches what's needed: posts, comments, conversations and messages.
3. Plain TypeScript checks run first: pause, connection health, human takeover, whether
   the message arrived after the automation was switched on, keywords, post targeting,
   priorities.
4. Claude looks at the comment or DM and returns one structured decision: what the person
   wants, which automation applies, what to do and the reply text. Claude gets no tools
   and never sees a credential.
5. The app checks that decision before anything happens: only allowed action types, only
   saved links, recipients set by the server, Instagram's messaging windows, and whether
   it needs your approval.
6. Composio sends the reply. Every action has a unique key in the database, so a retry or
   two overlapping automations can't send the same thing twice.
7. The result is saved and shows up in the inbox, Activity and the dashboard.

```text
lib/composio/      Composio client, sessions pinned to one account, the Instagram gateway
lib/ai/            Claude prompts, schemas and the three structured calls
lib/automations/   schema, matcher, policies, validator, executor, test sandbox
lib/instagram/     sync, ingestion, messaging rules, connection health
lib/demo/          simulated gateway and the seeded demo workspace
trigger/           Trigger.dev tasks (thin wrappers over lib/jobs)
```

One detail worth knowing: comment-to-DM uses Meta's private reply (`recipient.comment_id`),
and the Composio Instagram toolkit has no tool for it. So
`lib/composio/instagram/private-replies.ts` calls that single endpoint through Composio's
authenticated proxy. It's the only proxy call in the codebase.

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 and shadcn/ui for the app.
Vercel AI SDK with `@ai-sdk/anthropic` and Zod for Claude. `@composio/core` for Instagram.
PostgreSQL with Drizzle ORM and Supabase Auth. Trigger.dev for background jobs. Vitest for
tests.

## Getting started

You need Node.js 20 or newer and pnpm.

```bash
git clone https://github.com/shricodev/manychat-claude-composio-alternative
cd manychat-claude-composio-alternative
pnpm install
cp .env.example .env.local
```

### Try the demo first

`.env.example` ships with `DEMO_MODE=true`, and that's all the demo needs:

```bash
pnpm dev
```

Open http://localhost:3000 and choose **Explore the demo**. It runs on an embedded database
in `.data/`. Add `ANTHROPIC_API_KEY` if you want Claude doing the thinking in the demo.
Without it, a built-in rule-based responder is used, and the app labels it as such.

### Run it on a real account

Fill in `.env.local`, then:

```bash
pnpm db:migrate        # apply migrations to DATABASE_URL
pnpm verify:instagram  # check the Instagram integration (read-only by default)
pnpm verify:claude     # run sample comments and DMs through Claude (sends nothing)
pnpm dev               # the app
pnpm trigger:dev       # background sync and automation jobs, in a second terminal
```

| Variable | Needed for |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Sign-in |
| `DATABASE_URL` | Postgres (the Supabase transaction pooler URL works) |
| `COMPOSIO_API_KEY` | Connecting and using Instagram |
| `COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID` | Optional: your own Meta app (see below) |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Claude (defaults to `claude-sonnet-5-5`) |
| `TRIGGER_SECRET_KEY`, `TRIGGER_PROJECT_REF` | Background jobs. The ref is the `proj_...` value from the Trigger.dev project settings, not the project name |
| `DEMO_SESSION_SECRET` | Demo mode in production |

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm trigger:deploy`.

To deploy, put the Next.js app somewhere like Vercel and deploy the Trigger.dev tasks
separately. If the tasks aren't running, nothing syncs in the background. Settings tells
you so and gives you a manual sync button.

## Instagram setup

- **Account type.** Instagram's API only works with Business and Creator accounts.
  Switching is free in the Instagram app. Personal accounts are detected and refused with
  an explanation.
- **Composio's login.** Works with no Meta setup at all. On the test account it allowed
  reading, comment replies, private replies and DM replies. Permissions can differ per
  account, so look at Settings after connecting.
- **Messages toggle.** In Instagram settings, search for "connected tools" and turn on
  **Allow access to messages**, or DMs can't be read.
- **Your own Meta app.** Create a Meta app with the Instagram product (Instagram Login),
  request `instagram_business_basic`, `instagram_business_manage_comments` and
  `instagram_business_manage_messages`, create an Instagram auth config in Composio with
  the app's ID and secret, and set its id as `COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID`. In
  development mode this works for accounts added as testers of the app.
- **App Review.** Serving Instagram accounts you don't own needs Meta App Review and
  Advanced Access for those permissions. Deploying this repo doesn't grant them.
- **Each capability is checked on its own.** A connection existing doesn't mean sending
  works. Settings shows every capability as working, not confirmed yet, or missing.
  Comment-to-DM stays in review mode until one private reply has gone through for the
  account.

You can check a connected account from the command line:

```bash
pnpm verify:instagram --connect                                     # print a connect link and wait
pnpm verify:instagram                                               # read checks
pnpm verify:instagram --write --reply-comment-id <id> --text "..."  # writes need --write and a target you pick
```

## What's been tested for real

All of this ran against a real Creator account connected through Composio's login, with
`pnpm dev` and `pnpm trigger:dev` running:

- Reading the profile, posts, comments, conversations and messages.
- Sign-in and connecting Instagram inside the app.
- The scheduled sync picking up a new comment and a new DM.
- Claude drafting a comment-to-DM reply, and approving it in the inbox. The private
  message went out first, then the public reply.
- The same automation in automatic mode, answering a later comment with no approval.
- A manual reply from the inbox, plus take over and resume.
- A DM the saved info didn't cover being handed to the owner instead of answered.
- Ten sample comments and DMs through the real model with `pnpm verify:claude`, including
  a refund request and a prompt injection attempt.

Not tested yet: the jobs deployed with `pnpm trigger:deploy`, and Meta webhooks.

## Limitations

- **It's not instant.** New activity is picked up every `INSTAGRAM_SYNC_INTERVAL_MINUTES`
  (default 5). Only recent posts and posts with automations are watched.
- **DMs from before you connected can't be answered.** Instagram only opens the 24-hour
  reply window for messages that arrive after the account is subscribed to message
  delivery. I found this one the hard way (error 2534022). The app subscribes when the
  account connects and keeps older messages as history.
- **24-hour window.** A DM can only be answered within 24 hours of the person's last
  message. The app never uses message tags to get around that.
- **Private replies.** One per comment, within 7 days of the comment, and no follow-up
  until the person replies. Instagram Live comments aren't supported.
- **Meta webhooks are optional and unverified.** `/api/webhooks/meta` verifies signatures
  and triggers an early sync, but Meta only delivers to Live apps with Advanced Access.
- **Text only.** Attachments show up as placeholders and can't be sent.
- **One Instagram account per workspace**, and one owner per workspace.

## License

[MIT](LICENSE)
