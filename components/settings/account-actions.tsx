"use client"

import { useTransition } from "react"
import { toast } from "sonner"
import { deleteAccount, deleteSyncedData } from "@/app/actions/workspace"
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
import { signOut } from "@/lib/auth/actions"

function Row({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 max-w-xl">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  )
}

export function AccountActions({ isDemo }: { isDemo: boolean }) {
  const [pending, startTransition] = useTransition()
  return (
    <div className="divide-y">
      <Row
        title={isDemo ? "Leave the demo" : "Sign out"}
        description={isDemo ? "Your demo workspace stays available in this browser for a while." : "You'll need to sign in again to manage your account."}
      >
        <Button variant="outline" disabled={pending} onClick={() => startTransition(() => signOut())}>
          {isDemo ? "Leave demo" : "Sign out"}
        </Button>
      </Row>
      <Row
        title="Delete synced data"
        description="Removes the comments, messages, posts and activity history imported from Instagram. Your automations, knowledge and connection are kept."
      >
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" disabled={pending}>
              Delete synced data
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete everything imported from Instagram?</AlertDialogTitle>
              <AlertDialogDescription>
                Comments, conversations, posts, drafts and the activity history are permanently removed from this app.
                Nothing is deleted on Instagram. If you stay connected, recent history is imported again at the next
                sync, without the assistant acting on it.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep my data</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() =>
                  startTransition(async () => {
                    const result = await deleteSyncedData()
                    if (result.ok) toast.success("Synced data deleted")
                    else toast.error(result.error)
                  })
                }
              >
                Delete synced data
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Row>
      <Row
        title={isDemo ? "Delete this demo workspace" : "Delete account"}
        description="Permanently deletes your workspace, automations, knowledge and all synced data, and removes access to Instagram."
      >
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" disabled={pending}>
              {isDemo ? "Delete demo workspace" : "Delete account"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete everything?</AlertDialogTitle>
              <AlertDialogDescription>
                This can&apos;t be undone. Your workspace and everything in it is deleted, Instagram is disconnected,
                and you are signed out.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => startTransition(() => deleteAccount())}>
                Delete everything
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Row>
    </div>
  )
}
