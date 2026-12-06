import { Eye, MessageSquareText, PenLine, Send } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { connection } from "next/server"
import { Suspense } from "react"
import { StartDemoButton } from "@/components/demo/start-demo-button"
import { Logo } from "@/components/shared/logo"
import { ThemeToggle } from "@/components/shared/theme-toggle"
import { Button } from "@/components/ui/button"
import { features } from "@/lib/config/env"

const CAPABILITIES = [
  {
    icon: PenLine,
    title: "Describe it, don't configure it",
    body: "Write what you want in a sentence. Claude turns it into an automation you can read, edit and test before it runs.",
  },
  {
    icon: Send,
    title: "Comment-to-DM that understands people",
    body: "\"LINK\", \"where do I get this?\" and \"can you send it?\" all get the link privately. \"Love this!\" doesn't get a sales message.",
  },
  {
    icon: MessageSquareText,
    title: "A DM assistant that knows your business",
    body: "Answers from your own FAQs, prices and approved links, follows the conversation, and never invents an answer.",
  },
  {
    icon: Eye,
    title: "You stay in control",
    body: "Start in review mode, approve drafts from one inbox, take over any conversation, and pause everything with one switch.",
  },
]

const STEPS = [
  {
    title: "Connect your account",
    body: "Sign in with Instagram on Instagram's own screen. Business and Creator accounts are supported; access is handled by Composio and can be removed at any time.",
  },
  {
    title: "Tell it what to handle",
    body: "Describe an automation or pick a template, add the facts and links it may use, and try sample messages safely.",
  },
  {
    title: "Review, then let it run",
    body: "Approve replies yourself at first. Switch an automation to automatic once you trust it, and see everything it did in the activity log.",
  },
]

async function DemoEntry() {
  await connection()
  if (!features().demo) return null
  return <StartDemoButton variant="outline" size="lg" label="Explore the demo" />
}

export default function LandingPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 md:px-6">
        <Logo />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button asChild variant="ghost">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-4 pt-14 pb-10 md:px-6 md:pt-20">
          <p className="text-sm font-medium text-primary">Instagram automation, built with Claude and Composio</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight text-balance md:text-5xl">
            Your Instagram, on autopilot.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-muted-foreground text-pretty">
            Automatically answer comments, deliver links, and handle Instagram DMs with AI that understands your
            business.
          </p>
          <div className="mt-7 flex flex-wrap items-start gap-3">
            <Button asChild size="lg">
              <Link href="/sign-in">Get started</Link>
            </Button>
            <Suspense fallback={null}>
              <DemoEntry />
            </Suspense>
          </div>
        </section>

        <section aria-label="Product preview" className="mx-auto w-full max-w-6xl px-4 md:px-6">
          <div className="overflow-hidden rounded-xl border bg-muted shadow-sm">
            <Image
              src="/screenshots/inbox.png"
              alt="The unified inbox in demo mode: a comment asking for a template, the reply the assistant drafted, and the conversation context."
              width={1440}
              height={900}
              priority
              className="h-auto w-full dark:hidden"
            />
            <Image
              src="/screenshots/inbox-dark.png"
              alt="The unified inbox in demo mode: a comment asking for a template, the reply the assistant drafted, and the conversation context."
              width={1440}
              height={900}
              className="hidden h-auto w-full dark:block"
            />
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            A real screenshot of the app in demo mode, with a simulated Instagram account.
          </p>
        </section>

        <section aria-labelledby="capabilities" className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6">
          <h2 id="capabilities" className="text-2xl font-semibold tracking-tight">
            What it does
          </h2>
          <ul className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {CAPABILITIES.map((capability) => (
              <li key={capability.title} className="flex gap-4">
                <capability.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                <div>
                  <h3 className="font-medium">{capability.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{capability.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="builder-preview" className="border-y bg-muted/40">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 py-16 md:px-6 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2 id="builder-preview" className="text-2xl font-semibold tracking-tight">
                From a sentence to a working automation
              </h2>
              <p className="mt-3 text-sm text-muted-foreground">
                The builder shows exactly what will happen, asks for anything that&apos;s missing instead of guessing,
                and lets you test sample comments. Tests never send anything.
              </p>
            </div>
            <div className="overflow-hidden rounded-xl border bg-background shadow-sm">
              <Image
                src="/screenshots/builder.png"
                alt="The automation builder in demo mode showing a plain-language summary, editable settings and a test panel."
                width={1440}
                height={900}
                className="h-auto w-full dark:hidden"
              />
              <Image
                src="/screenshots/builder-dark.png"
                alt="The automation builder in demo mode showing a plain-language summary, editable settings and a test panel."
                width={1440}
                height={900}
                className="hidden h-auto w-full dark:block"
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="how-it-works" className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6">
          <h2 id="how-it-works" className="text-2xl font-semibold tracking-tight">
            How connecting Instagram works
          </h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="flex size-7 items-center justify-center rounded-full border text-sm font-medium">
                  {index + 1}
                </span>
                <h3 className="mt-3 font-medium">{step.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
          <p className="mt-10 max-w-3xl text-sm text-muted-foreground">
            Under the hood, every Instagram read and write goes through{" "}
            <a href="https://composio.dev" className="font-medium text-foreground underline underline-offset-4" rel="noreferrer">
              Composio
            </a>
            , and{" "}
            <a href="https://www.anthropic.com/claude" className="font-medium text-foreground underline underline-offset-4" rel="noreferrer">
              Claude
            </a>{" "}
            decides what a message means and drafts the reply. The app checks every proposed action against your rules
            and Instagram&apos;s messaging policies before anything is sent.
          </p>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground md:px-6">
          <p>Open source under the MIT license. Not affiliated with Instagram, Meta or ManyChat.</p>
          <p>Built with Claude and Composio.</p>
        </div>
      </footer>
    </div>
  )
}
