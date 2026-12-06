"use client"

import { RefreshCw } from "lucide-react"
import { useTransition } from "react"
import { toast } from "sonner"
import { connectDemoAccount, connectInstagram, disconnectInstagramAccount, requestSync } from "@/app/actions/workspace"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

export function ConnectionActions({
  connected,
  isDemo,
  canConnect,
  canSync,
  syncing,
  emphasizeReconnect,
}: {
  connected: boolean
  isDemo: boolean
  /** False when the deployment has no Composio key, so authorization can't start. */
  canConnect: boolean
  canSync: boolean
  syncing: boolean
  emphasizeReconnect: boolean
}) {
  const [pending, startTransition] = useTransition()
  const run = (work: () => Promise<{ ok: boolean; error?: string } | void>, success?: string) =>
    startTransition(async () => {
      const result = await work()
      if (result && !result.ok) toast.error(result.error ?? "That didn't work. Try again.")
      else if (success) toast.success(success)
    })

  return (
    <div className="flex flex-wrap gap-2">
      {canConnect ? (
        <Button
          variant={connected && !emphasizeReconnect ? "outline" : "default"}
          disabled={pending}
          onClick={() => run(isDemo ? connectDemoAccount : connectInstagram)}
        >
          {connected ? "Reconnect" : isDemo ? "Connect the demo account" : "Connect Instagram"}
        </Button>
      ) : null}
      {connected && canSync ? (
        <Button variant="outline" disabled={pending || syncing} onClick={() => run(requestSync, "Sync started. New activity appears shortly.")}>
          <RefreshCw className={syncing ? "animate-spin" : undefined} aria-hidden />
          {syncing ? "Syncing…" : "Sync now"}
        </Button>
      ) : null}
      {connected ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" disabled={pending}>
              Disconnect
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Disconnect Instagram?</AlertDialogTitle>
              <AlertDialogDescription>
                Automations stop immediately and nothing more is synced or sent. Access to your Instagram account is
                removed. The comments, messages and history already imported stay here until you delete them, and your
                automations and knowledge are kept.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Stay connected</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => run(disconnectInstagramAccount, "Instagram disconnected")}>
                Disconnect
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  )
}
