import assert from 'node:assert/strict'
import test from 'node:test'
import { allowFieldRoles, allowRoles, manageMediaRights, publishedOrStaff, roleOf, verifiedMediaOrStaff } from './roles'

test('recognizes only the four configured staff roles', () => {
  assert.equal(roleOf({ role: 'administrator' }), 'administrator')
  assert.equal(roleOf({ role: 'editor' }), 'editor')
  assert.equal(roleOf({ role: 'reviewer' }), 'reviewer')
  assert.equal(roleOf({ role: 'publisher' }), 'publisher')
  assert.equal(roleOf({ role: 'owner' }), undefined)
  assert.equal(roleOf(null), undefined)
  assert.equal(roleOf({}), undefined)
})

test('role access grants only explicitly allowed staff roles', () => {
  const administratorOnly = allowRoles('administrator')

  assert.equal(administratorOnly({ req: { user: { role: 'administrator' } } } as never), true)
  assert.equal(administratorOnly({ req: { user: { role: 'editor' } } } as never), false)
  assert.equal(administratorOnly({ req: { user: null } } as never), false)
  assert.equal(administratorOnly({ req: { user: { role: 'unknown' } } } as never), false)
})

test('public article reads are constrained to published documents', () => {
  assert.deepEqual(publishedOrStaff({ req: { user: null } } as never), {
    _status: { equals: 'published' },
  })
  assert.equal(publishedOrStaff({ req: { user: { role: 'reviewer' } } } as never), true)
  assert.deepEqual(publishedOrStaff({ req: { user: { role: 'unknown' } } } as never), {
    _status: { equals: 'published' },
  })
})

test('public media reads are constrained to rights-verified assets', () => {
  assert.deepEqual(verifiedMediaOrStaff({ req: { user: null } } as never), {
    rightsVerified: { equals: true },
  })
  assert.equal(verifiedMediaOrStaff({ req: { user: { role: 'publisher' } } } as never), true)
  assert.deepEqual(verifiedMediaOrStaff({ req: { user: { role: 'unknown' } } } as never), {
    rightsVerified: { equals: true },
  })
})


test('only administrators and publishers can verify media rights', () => {
  assert.equal(manageMediaRights({ req: { user: { role: 'administrator' } } } as never), true)
  assert.equal(manageMediaRights({ req: { user: { role: 'publisher' } } } as never), true)
  assert.equal(manageMediaRights({ req: { user: { role: 'editor' } } } as never), false)
  assert.equal(manageMediaRights({ req: { user: { role: 'reviewer' } } } as never), false)
  assert.equal(manageMediaRights({ req: { user: null } } as never), false)
})

test('field access grants only explicitly allowed staff roles', () => {
  const reviewFields = allowFieldRoles('administrator', 'reviewer')

  assert.equal(reviewFields({ req: { user: { role: 'administrator' } } } as never), true)
  assert.equal(reviewFields({ req: { user: { role: 'reviewer' } } } as never), true)
  assert.equal(reviewFields({ req: { user: { role: 'editor' } } } as never), false)
  assert.equal(reviewFields({ req: { user: null } } as never), false)
})
