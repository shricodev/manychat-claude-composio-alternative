"use client"

import { Check } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { clip } from "@/lib/format"
import { cn } from "@/lib/utils"
import { PostThumb } from "./post-thumb"
import type { BuilderPost } from "./types"

export function postLabel(post: BuilderPost): string {
  const caption = clip(post.caption, 40)
  return `${post.isReel ? "the reel" : "the post"}${caption ? ` "${caption}"` : ""}`
}

export function PostPicker({
  posts,
  selected,
  onChange,
  triggerLabel,
}: {
  posts: BuilderPost[]
  selected: string[]
  onChange: (ids: string[]) => void
  triggerLabel: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>(selected)

  function toggle(id: string) {
    setDraft((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]))
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(selected)
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Choose posts</DialogTitle>
          <DialogDescription>The automation only responds to comments on the posts you select.</DialogDescription>
        </DialogHeader>
        {posts.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No posts have been synced from Instagram yet.
          </p>
        ) : (
          <ul className="grid max-h-[50vh] grid-cols-1 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2">
            {posts.map((post) => {
              const checked = draft.includes(post.id)
              return (
                <li key={post.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggle(post.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg border p-2 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50",
                      checked && "border-primary bg-primary/5"
                    )}
                  >
                    <PostThumb src={post.thumbnailUrl} isReel={post.isReel} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-muted-foreground">
                        {post.isReel ? "Reel" : "Post"} · {new Date(post.publishedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </span>
                      <span className="line-clamp-2 text-sm">{post.caption || "No caption"}</span>
                    </span>
                    <span
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-sm border",
                        checked && "border-primary bg-primary text-primary-foreground"
                      )}
                      aria-hidden
                    >
                      {checked ? <Check className="size-3" /> : null}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        <DialogFooter>
          <Button
            type="button"
            disabled={draft.length === 0}
            onClick={() => {
              onChange(draft)
              setOpen(false)
            }}
          >
            Use {draft.length === 1 ? "this post" : `${draft.length} posts`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
