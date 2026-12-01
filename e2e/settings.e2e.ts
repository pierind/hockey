import { expect, test } from '@playwright/test'

test('settings: team admin and games can be switched off, kept after reload', async ({ page }) => {
  await page.goto('/')
  const nav = page.getByRole('navigation')
  await nav.getByRole('button', { name: 'Einstellungen' }).click()
  await page.getByRole('button', { name: 'Nur Trainingsplanung' }).click()
  await expect(nav.getByRole('button', { name: 'Saisonplan' })).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /Sammlungen/ })).toBeChecked()
  await expect(nav.getByRole('button', { name: 'Team' })).toHaveCount(0)
  await expect(nav.getByRole('button', { name: 'Spiele' })).toHaveCount(0)
  // Teams for allocating trainings stay available without the team admin
  await page.getByRole('button', { name: '+ Neues Team' }).click()
  await page.getByLabel('Teamname').fill('U11')
  await page.getByLabel('Teamname').blur()
  await expect(page.getByLabel('Aktives Team').locator('option:checked')).toHaveText('U11')

  await page.reload()
  await expect(nav.getByRole('button', { name: 'Spiele' })).toHaveCount(0)
  await nav.getByRole('button', { name: 'Trainings' }).click()
  await page.getByRole('button', { name: 'Neues Training' }).click()
  await expect(page.locator('details.attendance')).toHaveCount(0)

  await nav.getByRole('button', { name: 'Einstellungen' }).click()
  await page.getByRole('checkbox', { name: /Team-Verwaltung/ }).check()
  await expect(nav.getByRole('button', { name: 'Team' })).toBeVisible()
  await page.getByRole('button', { name: 'Alles einschalten' }).click()
  await expect(nav.getByRole('button', { name: 'Spiele' })).toBeVisible()
  await expect(nav.getByRole('button', { name: 'Saisonplan' })).toBeVisible()
})
