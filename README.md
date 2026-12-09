# ManyChat <> Composio

AI-powered Instagram comment and DM automation, built with Claude and Composio.

Describe what you want handled in a sentence. Claude turns it into an automation, decides what each comment or message means, and writes the reply. Composio connects the Instagram account and carries out every read and send. You review, approve, take over or pause at any point.

![Unified inbox in demo mode](public/screenshots/inbox.png)

> Screenshots are taken from the running app in demo mode, which uses a simulated Instagram account.

## Preview

| Overview | Describe an automation |
| --- | --- |
| ![Overview dashboard](public/screenshots/overview.png) | ![Natural-language builder](public/screenshots/builder-start.png) |

| Review and test before it runs | Activity |
| --- | --- |
| ![Automation review and test panel](public/screenshots/builder.png) | ![Activity history](public/screenshots/activity.png) |

## Features

- **Plain-language automations.** Write an instruction; Claude produces a typed, declarative automation you can read, edit and test. Five templates cover the common cases.
- **Comment-to-DM.** People who ask for a link get it privately, and a public confirmation is posted only after the private message was delivered.
- **Meaning, not just keywords.** "LINK", "where do I get this?" and "can you send it?" match the same automation. "Love this!" does not. Exact keywords are honoured when you set them.
- **DM assistant.** Answers from your business profile, FAQs and approved links, follows the conversation, and hands complaints, refunds and unknown questions to you.
- **Unified inbox.** Comments and DMs in one place with drafts to approve, edit, regenerate or discard, manual replies, take over and resume.
- **Control.** Review-first by default, a global pause enforced on the server, hourly limits, and a test panel that never sends anything.
- **Transparency.** Every action that was drafted, sent, skipped or failed is recorded in plain language, with identifiers for tracing.
- **Demo mode.** The whole product with a simulated account, no credentials needed.

## How it works

1. A background job polls Instagram for new comments and messages (Composio has no Instagram triggers, so this is polling, not real time).
2. Composio retrieves the Instagram context: posts, comments, conversations and messages.
3. Deterministic checks run first in TypeScript: pause, connection health, human takeover, activation boundary, keywords, post targeting, priorities.
4. Claude evaluates the interaction and returns one structured decision: intent, matched automation, proposed actions and reply text. Claude has no tools and never sees credentials.
5. The application validates the decision: allowed action types, approved links only, recipients bound on the server, messaging windows, approval mode.
6. Composio executes the authorized Instagram action. Each action has a unique idempotency key in the database, so retries and overlapping automations cannot send twice.
7. The result is stored and shown in the inbox, activity log and dashboard.

```
lib/composio/      Composio client, pinned sessions and the Instagram gateway (all reads and writes)
lib/ai/            Claude prompts, schemas and the three structured calls
lib/automations/   schema, matcher, policies, validator, executor, sandbox
lib/instagram/     sync, ingestion, eligibility rules, connection health
lib/demo/          simulated gateway and seeded demo workspace
trigger/           Trigger.dev tasks (thin wrappers over lib/jobs)
```

Comment-to-DM uses Meta's private reply (`recipient.comment_id`). The Composio Instagram toolkit has no tool for it, so `lib/composio/instagram/private-replies.ts` calls that one endpoint through Composio's authenticated proxy. It is the only proxy call in the codebase.

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui · Vercel AI SDK with `@ai-sdk/anthropic`, Zod · `@composio/core` · PostgreSQL with Drizzle ORM, Supabase Auth · Trigger.dev · Vitest

## Getting started

```bash
git clone <repository-url>
cd manychat-claude-instagram
pnpm install
cp .env.example .env.local
```

**Try the demo first.** `.env.example` ships with `DEMO_MODE=true`, which needs nothing else:

```bash
pnpm dev
```

Open http://localhost:3000 and choose **Explore the demo**. It runs on an embedded database in `.data/`. Add `ANTHROPIC_API_KEY` to have Claude do the reasoning in the demo; without it a built-in, clearly labelled rule-based responder is used.

**Run it for real.** Fill in `.env.local`, then:

```bash
pnpm db:migrate        # apply migrations to DATABASE_URL
pnpm verify:instagram  # check the Instagram integration (read-only by default)
pnpm verify:claude     # run sample comments and DMs through Claude (sends nothing)
pnpm dev               # the app
pnpm trigger:dev       # background sync and automation jobs
```

| Variable | Needed for |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Sign-in |
| `DATABASE_URL` | Postgres (Supabase transaction pooler URL works) |
| `COMPOSIO_API_KEY` | Connecting and using Instagram |
| `COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID` | Optional: your own Meta app (see below) |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Claude (defaults to `claude-sonnet-5-5`) |
| `TRIGGER_SECRET_KEY`, `TRIGGER_PROJECT_REF` | Background jobs. The ref is the `proj_...` value from the Trigger.dev project settings, not the project name |
| `DEMO_SESSION_SECRET` | Demo mode in production |

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm trigger:deploy`.

Deploy the Next.js app (for example on Vercel) and the Trigger.dev tasks separately. Without the Trigger.dev tasks running, nothing syncs in the background; Settings says so and offers a manual sync.

## Instagram setup

- **Account type.** Instagram's API only serves Business and Creator accounts. Switching is free in the Instagram app. Personal accounts are detected and refused with an explanation.
- **Composio-managed login.** Works with no Meta setup. In our test it allowed reading, comment replies and private replies; permissions can differ per account, so check Settings after connecting.
- **Your own Meta app.** Create a Meta app with the Instagram product (Instagram Login), request `instagram_business_basic`, `instagram_business_manage_comments` and `instagram_business_manage_messages`, create an Instagram auth config in Composio with the app's ID and secret, and set its id as `COMPOSIO_INSTAGRAM_AUTH_CONFIG_ID`. In development mode this works for accounts added as testers of the app.
- **App Review.** Serving Instagram accounts you don't own requires Meta App Review and Advanced Access for those permissions. Deploying this repository does not grant them.
- **Capabilities are checked separately.** A connection existing doesn't mean sending works. Settings shows each capability as working, not confirmed yet, or missing. Comment-to-DM stays in review mode until one private reply has succeeded for the account.

Verify a connected account from the command line:

```bash
pnpm verify:instagram --connect                                   # print a connect link and wait
pnpm verify:instagram                                             # read checks
pnpm verify:instagram --write --reply-comment-id <id> --text "…"  # writes need --write and a target you choose
```

## Limitations

- **What has been verified live.** Against a real Creator account connected through Composio's managed Instagram login: reading the profile, posts, comments, conversations and messages, publishing a comment reply, sending a private reply to a commenter, and replying inside a DM thread. The Claude layer was run on the real model with `pnpm verify:claude`. The app itself was then run end to end with `pnpm dev` and `pnpm trigger:dev`: sign-in, connecting Instagram in the app, the scheduled sync picking up a new comment and DM, Claude drafting a comment-to-DM reply, approving it in the Inbox (private reply, then the public reply), a manual reply from the Inbox, and a DM the knowledge didn't cover being handed to the owner. Not exercised yet: a reply sent in automatic mode with no approval, and the jobs deployed with `pnpm trigger:deploy`.
- **DMs received before connecting can't be answered.** Instagram only opens the 24-hour reply window for messages that arrive after the account is subscribed to message delivery. The app subscribes when the account connects; older messages are kept as history.
- **Polling.** New activity is picked up every `INSTAGRAM_SYNC_INTERVAL_MINUTES` (default 5), so replies are not instant. Only recent posts and posts with automations are watched.
- **Meta webhooks are optional and unverified.** `/api/webhooks/meta` verifies signatures and triggers an early sync, but Meta only delivers to Live apps with Advanced Access.
- **Messaging windows.** DMs can only be answered within 24 hours of the person's last message. The app never uses message tags to get around this.
- **Private replies.** One per comment, within 7 days of the comment, and no follow-up until the person replies. Instagram Live comments are not supported.
- **Text only.** Attachments are shown as placeholders and are not sent.
- **One Instagram account per workspace**, one owner per workspace.

## License

[MIT](LICENSE)
