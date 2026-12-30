// Email addresses are the team's own. An owner sees everyone's, and each person sees their own, but an editor or an agent gets names only, never the whole team's addresses.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openPeople } from '../apps/admin/src/people.ts'
import { openRemembering } from './install.ts'

test('an email address reaches only an owner or the person themselves', async (t) => {
  const { ask } = await openRemembering(t)
  const people = openPeople(ask)
  await ask`INSERT INTO people VALUES ('own', 'Olive', 'olive@example.com', NULL, true, '2026-01-01', NULL)`
  await ask`INSERT INTO people VALUES ('ed', 'Eddie', 'eddie@example.com', NULL, false, '2026-01-02', NULL)`
  const emailOf = (rows: { id: string; email?: string }[], id: string) => rows.find((row) => row.id === id)?.email
  const nameOf = (rows: { id: string; name: string }[], id: string) => rows.find((row) => row.id === id)?.name

  // An owner sees every address.
  const forOwner = await people.list({ owner: true })
  assert.equal(emailOf(forOwner, 'own'), 'olive@example.com')
  assert.equal(emailOf(forOwner, 'ed'), 'eddie@example.com')

  // An editor sees their own address, but not the owner's.
  const forEditor = await people.list({ owner: false, id: 'ed' })
  assert.equal(emailOf(forEditor, 'ed'), 'eddie@example.com')
  assert.equal(emailOf(forEditor, 'own'), undefined)
  // They still see everyone's name, so collaboration, badges and history read as before.
  assert.equal(nameOf(forEditor, 'own'), 'Olive')

  // An agent (no person, not an owner) sees no addresses at all.
  const forAgent = await people.list({ owner: false })
  assert.equal(emailOf(forAgent, 'own'), undefined)
  assert.equal(emailOf(forAgent, 'ed'), undefined)
  assert.equal(nameOf(forAgent, 'ed'), 'Eddie')

  // A trusted local caller with no viewer (such as the password-reset command) still sees all.
  const forCli = await people.list()
  assert.equal(emailOf(forCli, 'own'), 'olive@example.com')
  assert.equal(emailOf(forCli, 'ed'), 'eddie@example.com')
})
