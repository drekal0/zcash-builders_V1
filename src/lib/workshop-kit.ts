// The workshop kit: what a host gets to run a hackathon after their workshop.
// The database and the private bucket decide who can open it.

import type { SupabaseClient } from '@supabase/supabase-js'

const BUCKET = 'workshop-kit'
/** The bucket refuses larger files. */
export const MAX_KIT_FILE_MB = 20

export interface KitItem {
  id: string
  title: string
  description: string | null
  link_url: string | null
  file_path: string | null
  file_name: string | null
  published: boolean
}

/** Admins get every material, hosts only the published ones. In the order they were added. */
export const fetchKit = (client: SupabaseClient) =>
  client.from('kit_items').select('id, title, description, link_url, file_path, file_name, published')
    .order('created_at').overrideTypes<KitItem[], { merge: false }>()

/** Downloads a file with a link that works for one minute. False if it could not. */
export async function downloadKitFile(client: SupabaseClient, item: KitItem) {
  const { data } = await client.storage.from(BUCKET).createSignedUrl(item.file_path!, 60, { download: item.file_name ?? true })
  if (data) window.location.assign(data.signedUrl)
  return !!data
}

/** Saves a new draft. Returns what went wrong, or null. */
export async function addKitItem(client: SupabaseClient, item: { title: string; description: string; link: string; file: File | null }) {
  // Storage only takes plain characters, so the readable name is kept with the material.
  const path = item.file && `${crypto.randomUUID()}/${item.file.name.replace(/[^\w.-]+/g, '-')}`
  if (item.file) {
    const { error } = await client.storage.from(BUCKET).upload(path!, item.file)
    if (error) return 'The file could not be uploaded. Nothing was added. Try again.'
  }
  const { error } = await client.from('kit_items').insert({
    title: item.title.trim(),
    description: item.description.trim() || null,
    ...(item.file ? { file_path: path, file_name: item.file.name } : { link_url: item.link.trim() }),
  })
  if (!error) return null
  if (path) await client.storage.from(BUCKET).remove([path])
  return error.code === '42501' ? 'You need the “Edit lessons” permission to do this.' : 'The material could not be added. Try again.'
}

export async function deleteKitItem(client: SupabaseClient, item: KitItem) {
  const { data, error } = await client.from('kit_items').delete().eq('id', item.id).select('id')
  if (error || !data.length) return false
  if (item.file_path) await client.storage.from(BUCKET).remove([item.file_path])
  return true
}
