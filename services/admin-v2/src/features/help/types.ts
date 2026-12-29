/** «Довідка»: how PaperFox works and the AI answers. Mock contract, to be confirmed with the backend. */
export interface HelpSection {
  h: string
  items: string[]
}
/** a rule of the shop, written by the admin; the topics of the program are in content.ts */
export interface Process {
  id: string
  title: string
  sections: HelpSection[]
  /** a draft is seen only by the admin and is not used in the answers */
  published: boolean
  updatedAt: string
}
export type ProcessInput = Pick<Process, 'title' | 'sections' | 'published'> & {
  /** the question without an answer this process was written for: it leaves the list */
  questionId?: string
}
export interface AskSource {
  /** topic of /help/:topic */
  key: string
  title: string
  h: string
}
/** answer — only from the topics; none — the topics do not say it, the question goes to the admin; data — it asks for data the bot does not see */
export type AskAnswer = { kind: 'answer'; /** the lines are done one after another */ steps: boolean; lines: string[]; sources: AskSource[] } | { kind: 'none' } | { kind: 'data' }
export interface OpenQuestion {
  id: string
  text: string
  /** title of the topic of the page it was asked on */
  page: string
  author: string
  at: string
  count: number
}
