import { expect, test } from '@playwright/test'

const drill = (id: string) => ({ id, title: `Übung ${id}`, description: '', keyPoints: [], categories: [], elements: [], offIce: false, draft: true, scene: { rink: 'full', items: [] }, updatedAt: '' })
const file = (name: string, ids: string[], sessions: unknown[] = [], teams?: unknown[]) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, drills: ids.map(drill), collections: [], sessions, teams })) })

test('several backup files import together; an id in two files is rejected', async ({ page }) => {
  await page.goto('/')
  const input = page.locator('input[type=file]')
  await input.setInputFiles([file('a.json', ['a1', 'a2'], [{ id: 's1', title: 'Altes Training', entries: [] }]), file('b.json', ['b1'])])
  await expect(page.getByText('Der Import enthält 3 Übungen')).toBeVisible()
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Übung b1' })).toBeVisible()
  // a backup from before teams: its training goes to the active team
  await page.getByRole('button', { name: 'Trainings' }).click()
  await expect(page.getByRole('button', { name: 'Altes Training' })).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: 'Bibliothek' }).click()

  await input.setInputFiles([file('a.json', ['a1']), file('a-kopie.json', ['a1'])])
  await expect(page.getByText(/Import abgelehnt, nichts geändert: Doppelte Übungs-IDs/)).toBeVisible()
})

test('several files keep their teams; a template without team stays visible as a training', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([
    file('a.json', ['a1'], [{ id: 's1', title: 'Training U11', teams: ['u11'], entries: [] }], [{ id: 'u11', name: 'U11', color: '#e2001a' }]),
    file('b.json', ['b1'], [{ id: 's2', title: 'Alte Vorlage', template: true, entries: [] }]),
  ])
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Trainings' }).click()
  await expect(page.getByRole('button', { name: 'Training U11' })).toHaveCount(0)
  await page.getByLabel('Aktives Team').selectOption({ label: 'U11' })
  await expect(page.getByRole('button', { name: 'Training U11' })).toBeVisible()
  await page.getByRole('button', { name: 'Alte Vorlage' }).click()
  await page.getByLabel('Vorlage', { exact: true }).uncheck()
  await page.getByRole('button', { name: '← Alle Trainings' }).click()
  await expect(page.getByRole('button', { name: 'Alte Vorlage' })).toBeVisible()
})

test('a second tab waits until the first is closed, so neither overwrites the other', async ({ context, page }) => {
  await page.goto('/')
  await page.getByRole('navigation').getByRole('button', { name: 'Sammlungen' }).click()
  const second = await context.newPage()
  await second.goto('/')
  await expect(second.getByText('schon in einem anderen Tab offen')).toBeVisible()
  await page.getByLabel('Name der neuen Sammlung').fill('Aus Tab 1')
  await page.getByRole('button', { name: 'Sammlung erstellen' }).click()
  await expect(page.getByText('Gespeichert.')).toBeVisible()
  await page.close()
  await second.getByRole('navigation').getByRole('button', { name: 'Sammlungen' }).click()
  await expect(second.getByText('Aus Tab 1 (0)')).toBeVisible()
})
