"use client"

import { FlaskConical } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { simulateIncoming } from "@/app/actions/demo"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { clip } from "@/lib/format"

export interface DemoPost {
  id: string
  caption: string | null
  isReel: boolean
}

const SAMPLES = {
  comment: ["Can you send me the template?", "Love this reel!", "The last template I downloaded didn't work."],
  dm: ["Is there a premium version?", "Do you ship to Canada?", "I want a refund."],
}

export function SimulateDialog({ posts }: { posts: DemoPost[] }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<"comment" | "dm">("comment")
  const [mediaId, setMediaId] = useState(posts[0]?.id ?? "")
  const [username, setUsername] = useState("alex.visitor")
  const [text, setText] = useState("")
  const [pending, startTransition] = useTransition()

  function submit(event: React.FormEvent) {
    event.preventDefault()
    startTransition(async () => {
      const result = await simulateIncoming(kind === "comment" ? { kind, mediaId, username, text } : { kind, username, text })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(result.data.message)
      setText("")
      setOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <FlaskConical aria-hidden />
          Simulate an interaction
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Simulate an incoming interaction</DialogTitle>
            <DialogDescription>
              Pretend a comment or message just arrived on the demo account. Your automations run for real; nothing
              is sent to Instagram.
            </DialogDescription>
          </DialogHeader>
          <Tabs value={kind} onValueChange={(value) => setKind(value as "comment" | "dm")}>
            <TabsList className="w-full">
              <TabsTrigger value="comment">Comment</TabsTrigger>
              <TabsTrigger value="dm">Direct message</TabsTrigger>
            </TabsList>
          </Tabs>
          {kind === "comment" ? (
            <div className="grid gap-1.5">
              <Label htmlFor="simulate-post">On which post</Label>
              <Select value={mediaId} onValueChange={setMediaId}>
                <SelectTrigger id="simulate-post" className="w-full">
                  <SelectValue placeholder="Choose a post" />
                </SelectTrigger>
                <SelectContent>
                  {posts.map((post) => (
                    <SelectItem key={post.id} value={post.id}>
                      {post.isReel ? "Reel" : "Post"}: {clip(post.caption, 48) || "No caption"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="simulate-username">From</Label>
            <Input
              id="simulate-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="username"
              autoComplete="off"
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="simulate-text">{kind === "comment" ? "Comment" : "Message"}</Label>
            <Textarea
              id="simulate-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={kind === "comment" ? "Can you send me the template?" : "Is there a premium version?"}
              rows={3}
              required
            />
            <div className="flex flex-wrap gap-1.5">
              {SAMPLES[kind].map((sample) => (
                <Button key={sample} type="button" variant="secondary" size="xs" onClick={() => setText(sample)}>
                  {sample}
                </Button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || !text.trim() || (kind === "comment" && !mediaId)}>
              {pending ? "Processing…" : "Send to the demo account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
