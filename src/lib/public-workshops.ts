// Loads what the public workshop pages show. Works without signing in.

import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { PublicWorkshop } from '@/lib/workshops'

/** Every listed workshop that has not ended, or only the one with this ID. Null if they cannot be loaded. */
export const fetchPublicWorkshops = cache(async (id?: string): Promise<PublicWorkshop[] | null> => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null
  const { data, error } = await (await createClient()).rpc('public_workshops', id ? { p_id: id } : {})
  return error ? null : (data as PublicWorkshop[])
})
