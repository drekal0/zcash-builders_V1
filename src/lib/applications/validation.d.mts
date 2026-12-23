export interface ValidApplication {
  name: string
  email: string
  github: string
  country: string
  background: string
  motivation: string
  cohortId: string
}

export type ApplicationValidation =
  | { ok: true; value: ValidApplication }
  | { ok: false; error: string }

export function validateApplication(body: unknown): ApplicationValidation
