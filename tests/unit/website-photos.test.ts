import { expect, it, vi } from 'vitest'
import { readTeamPhotos } from '@/lib/website/github'
import { slugify } from '@/lib/website/content'

it('lists team photos, skipping folders and other files, and matches on name', async () => {
  vi.stubGlobal('fetch', async () => Response.json([
    { name: 'sanket-vathare.webp', type: 'file' }, { name: 's-robin.webp', type: 'file' },
    { name: 'works', type: 'dir' }, { name: 'notes.txt', type: 'file' },
  ]))
  const photos = await readTeamPhotos()
  expect(photos.map((p) => p.name)).toEqual(['Sanket Vathare', 'S Robin'])
  expect(photos.find((p) => p.slug === slugify(' Sanket  Vathare'))?.url).toBe('https://esvwebsite.vercel.app/assets/team/sanket-vathare.webp')
  vi.unstubAllGlobals()
})
