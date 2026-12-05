const STOPWORDS = new Set(
  "a an and are as at be but by can do does for from has have how i if in is it its me my of on or our so that the their them there they this to was we what when where which who will with you your".split(
    " "
  )
)

function stem(word: string): string {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3)
  if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith("s")) return word.slice(0, -1)
  return word
}

export function keywordsOf(text: string): Set<string> {
  const words = text.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? []
  return new Set(words.filter((word) => word.length > 1 && !STOPWORDS.has(word)).map(stem))
}

export interface Scorable {
  question: string
  answer: string
}

/**
 * Picks the FAQ entries most related to the conversation by shared keywords. Small knowledge bases
 * are passed through whole; this only trims when there is more than fits comfortably in a prompt.
 * The signature is the seam for swapping in semantic search later.
 */
export function selectRelevantFaqs<T extends Scorable>(entries: T[], texts: string[], limit = 8): T[] {
  if (entries.length <= limit) return entries
  const query = keywordsOf(texts.join(" "))
  if (query.size === 0) return entries.slice(0, limit)
  return entries
    .map((entry, index) => {
      const questionWords = keywordsOf(entry.question)
      const answerWords = keywordsOf(entry.answer)
      let score = 0
      for (const word of query) {
        if (questionWords.has(word)) score += 2
        else if (answerWords.has(word)) score += 1
      }
      return { entry, score, index }
    })
    .filter((scored) => scored.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((scored) => scored.entry)
}
