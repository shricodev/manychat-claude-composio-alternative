"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { signIn, signUp, type AuthFormState } from "@/lib/auth/actions"

function CredentialsForm({
  action,
  submitLabel,
  pendingLabel,
  passwordAutoComplete,
}: {
  action: (state: AuthFormState, formData: FormData) => Promise<AuthFormState>
  submitLabel: string
  pendingLabel: string
  passwordAutoComplete: "current-password" | "new-password"
}) {
  const [state, formAction, pending] = useActionState(action, {})
  const id = passwordAutoComplete
  return (
    <form action={formAction} className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-email`}>Email</Label>
        <Input id={`${id}-email`} name="email" type="email" autoComplete="email" required />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-password`}>Password</Label>
        <Input
          id={`${id}-password`}
          name="password"
          type="password"
          autoComplete={passwordAutoComplete}
          minLength={8}
          required
        />
      </div>
      <div aria-live="polite" className="text-sm empty:hidden">
        {state.error ? <p className="text-destructive">{state.error}</p> : null}
        {state.notice ? <p className="text-muted-foreground">{state.notice}</p> : null}
      </div>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? pendingLabel : submitLabel}
      </Button>
    </form>
  )
}

export function AuthForms() {
  return (
    <Tabs defaultValue="sign-in">
      <TabsList className="w-full">
        <TabsTrigger value="sign-in">Sign in</TabsTrigger>
        <TabsTrigger value="sign-up">Create account</TabsTrigger>
      </TabsList>
      <TabsContent value="sign-in" className="pt-4">
        <CredentialsForm action={signIn} submitLabel="Sign in" pendingLabel="Signing in…" passwordAutoComplete="current-password" />
      </TabsContent>
      <TabsContent value="sign-up" className="pt-4">
        <CredentialsForm action={signUp} submitLabel="Create account" pendingLabel="Creating account…" passwordAutoComplete="new-password" />
      </TabsContent>
    </Tabs>
  )
}
