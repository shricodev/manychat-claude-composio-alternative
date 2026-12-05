import { describe, expect, it } from "vitest"
import { appendResourceLink, extractUrls, stripUnapprovedLinks } from "@/lib/automations/links"

describe("extractUrls", () => {
  it("finds full urls, www urls and bare domains", () => {
    expect(extractUrls("see https://a.com/x, www.b.org and c.io/path.")).toEqual(
      expect.arrayContaining(["https://a.com/x", "www.b.org", "c.io/path"])
    )
  })

  it("ignores ordinary sentences", () => {
    expect(extractUrls("Thanks so much. It works great!")).toEqual([])
  })
})

describe("stripUnapprovedLinks", () => {
  const approved = ["https://shop.example.com/template"]

  it("keeps approved links regardless of scheme or trailing slash", () => {
    const result = stripUnapprovedLinks("Here: shop.example.com/template/", approved)
    expect(result.removed).toEqual([])
    expect(result.text).toContain("shop.example.com/template")
  })

  it("removes links that are not approved resources", () => {
    const result = stripUnapprovedLinks("Grab it at https://evil.example.net/free now!", approved)
    expect(result.removed).toEqual(["https://evil.example.net/free"])
    expect(result.text).not.toContain("evil.example.net")
  })
})

describe("appendResourceLink", () => {
  it("adds the link on its own line once", () => {
    const once = appendResourceLink("Here you go!", "https://a.com/x")
    expect(once).toBe("Here you go!\nhttps://a.com/x")
    expect(appendResourceLink(once, "https://a.com/x")).toBe(once)
  })
})
