export interface Draft {
  title: string
  body: string
  tags: string[]
}

export function cloneDraft(draft: Draft): Draft {
  return structuredClone(draft)
}

export function isEmpty(draft: Draft): boolean {
  return draft.title.trim() === '' && draft.body.trim() === ''
}
