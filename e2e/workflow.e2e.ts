import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

// design -> save -> reload -> collect -> training (start time, Posten-Block) -> print view -> export -> import (add)
test('coach workflow', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')

  // Draw a drill
  await page.getByRole('button', { name: 'Neue Übung' }).click()
  const rink = page.getByRole('application')
  const box = (await rink.boundingBox())!
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const

  await page.getByRole('button', { name: 'Offensivspieler/in', exact: true }).click()
  await rink.click({ position: { x: box.width * 0.3, y: box.height * 0.4 } })
  await page.getByRole('button', { name: 'Pass', exact: true }).click()
  await page.mouse.move(...at(0.32, 0.42))
  await page.mouse.down()
  await page.mouse.move(...at(0.5, 0.7), { steps: 8 })
  await page.mouse.up()
  // Hand-drawn skating line, nearly straight: one undo restores the freehand version, a second removes it.
  await page.getByRole('button', { name: 'Schlittschuhlaufen vorwärts ohne Puck' }).click()
  await page.mouse.move(...at(0.2, 0.2))
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(...at(0.2 + i * 0.04, 0.2 + (i % 2 ? 0.004 : 0)))
  await page.mouse.up()
  const routes = rink.locator('polygon') // one arrowhead per route
  await expect(routes).toHaveCount(2)
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(routes).toHaveCount(2)
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(routes).toHaveCount(1)
  await page.getByRole('button', { name: 'Wiederholen' }).click()

  // Form after drawing: filling it scrolls the page, which would invalidate the rink's measured position.
  await page.getByLabel('Titel', { exact: true }).fill('Give and Go Test')
  await page.getByLabel('Beschreibung (Aufbau und Ablauf)').fill('Zu zweit über die ganze Fläche')
  await page.getByLabel('Coaching-Punkt 1').fill('Sofort wieder anbieten')
  await page.getByLabel('Überzahlsituationen kreieren und erfolgreich nutzen').check()
  await page.getByLabel('Dauer-Vorschlag (Min.)').fill('12')
  await page.getByLabel('Spieler/innen').fill('4')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('status').filter({ hasText: /^Gespeichert$/ })).toBeVisible()
  await page.getByRole('button', { name: '← Zurück' }).click()

  // Survives a reload
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Give and Go Test' })).toBeVisible()

  // Collection
  await page.getByRole('button', { name: 'Sammlungen' }).click()
  await page.getByLabel('Name der neuen Sammlung').fill('Passen')
  await page.getByRole('button', { name: 'Sammlung erstellen' }).click()
  await page.getByLabel('Übung zu Passen hinzufügen').fill('give and go')
  await page.locator('.picker-list button', { hasText: 'Give and Go Test' }).click()
  await expect(page.getByRole('button', { name: 'Give and Go Test' })).toBeVisible()

  // Training with start time; the same drill twice, first in a row (2 min changeover), then as a Posten-Block
  await page.getByRole('button', { name: 'Trainings' }).click()
  await page.getByRole('button', { name: 'Neues Training' }).click()
  await page.getByLabel('Start', { exact: true }).fill('17:00')
  // Finder: pick the goal (Erscheinungsform), then add the suggestion twice without closing the dialog
  await page.getByRole('button', { name: '+ Übungen hinzufügen' }).first().click()
  const finder = page.getByRole('dialog', { name: 'Übungen hinzufügen' })
  await finder.getByRole('group', { name: 'Erscheinungsform' }).getByRole('button', { name: /EF07/ }).click()
  await finder.getByRole('button', { name: 'Hinzufügen: Give and Go Test' }).click()
  await finder.getByRole('button', { name: 'Hinzufügen: Give and Go Test' }).click()
  await expect(finder.getByText('2 hinzugefügt')).toBeVisible()
  await finder.getByRole('button', { name: 'Fertig' }).click()
  await expect(page.getByText('Total: 26 Min. · 17:00–17:26')).toBeVisible()
  await page.getByLabel('Parallel (Posten)').check()
  await expect(page.getByText('Total: 24 Min. · 17:00–17:24')).toBeVisible()
  // Rink mode: the Posten-Block runs once per rotation, 12 min each
  await page.getByRole('button', { name: 'Training starten' }).click()
  const run = page.getByRole('dialog', { name: 'Training läuft: Neues Training' })
  await expect(run.getByText('Rotation 1 von 2', { exact: false }).first()).toBeVisible()
  await expect(run.getByText('Danach: Wechsel, Rotation 2 von 2 (12 Min.)')).toBeVisible()
  await expect(run.getByRole('timer')).toHaveText(/^1[12]:\d\d$/)
  await run.getByRole('button', { name: 'Nächste Übung' }).click()
  await expect(run.getByText('Rotation 2 von 2')).toBeVisible()
  await run.getByRole('button', { name: 'Taktiktafel' }).click()
  await expect(run.getByRole('application')).toBeVisible()
  await run.getByRole('button', { name: '✕ Beenden' }).click()
  await expect(run).toHaveCount(0)
  // Attendance: record, mark one player absent
  await page.locator('summary', { hasText: 'Anwesenheit (AWK)' }).click()
  await page.getByRole('button', { name: 'Anwesenheit erfassen (alle anwesend)' }).click()
  await page.getByLabel('3 Spieler/in 3 (D)').uncheck()
  await expect(page.getByText('Anwesenheit (AWK): 19 von 20')).toBeVisible()
  await expect(page.getByText('Benötigt: 8 Spieler/innen').first()).toBeVisible() // the hidden sheet repeats it
  await page.getByRole('button', { name: 'Als definitiv markieren' }).click()

  // Print button: the training title becomes the page title, which the browser proposes as the PDF file name
  await page.evaluate(() => { window.print = () => { (window as unknown as { printed: string }).printed = document.title } })
  await page.getByRole('button', { name: 'Drucken / PDF' }).click()
  expect(await page.evaluate(() => (window as unknown as { printed: string }).printed)).toBe('Neues Training')

  // Print view shows the sheet with the block and the legend
  await page.getByLabel('Eishalle').fill('Eishalle Obersee')
  await page.getByLabel('Eishalle').blur()
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('heading', { name: 'Neues Training', level: 1 })).toBeVisible()
  await expect(page.locator('.sheet-head')).toContainText('Eishalle Obersee')
  const sheet = page.locator('.print-only')
  await expect(sheet.getByRole('heading', { name: '1. Posten-Block · 2 Posten 24 Min.' })).toBeVisible()
  await expect(sheet.getByRole('heading', { name: 'Coaching-Punkte' }).first()).toBeVisible()
  await expect(sheet).not.toContainText('Spieler/in 1 (G)') // no attendance list for the assistant coaches
  await expect(sheet.getByRole('list', { name: 'Legende' })).toHaveCount(0) // no symbol legend on the sheet
  await page.emulateMedia({ media: 'screen' })

  // Export, then import the same file with «Hinzufügen»: everything is already there
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Backup exportieren' }).click()])
  const file = await download.path()
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  expect([backup.drills.length, backup.collections.length, backup.sessions.length, backup.players.length]).toEqual([1, 1, 1, 20])
  await page.locator('input[type=file]').setInputFiles(file)
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  await expect(page.getByText('0 Übungen, 0 Sammlungen, 0 Trainings, 0 Spiele hinzugefügt; 23 bereits vorhanden.')).toBeVisible()

  // Team: attendance rate per player; sorting by attendance puts the absent player first
  await page.getByRole('navigation').getByRole('button', { name: 'Team' }).click()
  await page.getByLabel('Nach Anwesenheit sortieren').check()
  const first = page.locator('table.team tbody tr').first()
  await expect(first.getByLabel(/^Name /)).toHaveValue('Spieler/in 3')
  await expect(first).toContainText('0 / 1 · 0 %')
  await expect(page.locator('table.team tbody tr').nth(1)).toContainText('1 / 1 · 100 %')
})
