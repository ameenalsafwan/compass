import assert from 'node:assert/strict'
import test from 'node:test'
import { Articles } from './Articles'
import { AuditEvents } from './AuditEvents'
import { Categories } from './Categories'
import { Media } from './Media'
import { StaffUsers } from './StaffUsers'

type Role = 'administrator' | 'editor' | 'reviewer' | 'publisher'
const roles: Role[] = ['administrator', 'editor', 'reviewer', 'publisher']
const user = (role: Role | null) => (role ? { id: role, role } : null)
const access = (handler: unknown, role: Role | null) =>
  (handler as (args: unknown) => unknown)({ req: { user: user(role) } })
const field = (collection: typeof Articles | typeof Media, name: string) =>
  collection.fields.find((item) => 'name' in item && item.name === name)

test('staff user collection access follows the administrator boundary', () => {
  for (const role of roles) {
    assert.equal(access(StaffUsers.access?.admin, role), true)
    assert.equal(access(StaffUsers.access?.read, role), true)
    assert.equal(access(StaffUsers.access?.create, role), role === 'administrator')
    assert.equal(access(StaffUsers.access?.update, role), role === 'administrator')
    assert.equal(access(StaffUsers.access?.delete, role), role === 'administrator')
  }

  assert.equal(access(StaffUsers.access?.read, null), false)
  assert.equal(access(StaffUsers.access?.admin, null), false)
})

test('article collection permissions separate authoring, review, and deletion', () => {
  for (const role of roles) {
    assert.equal(
      access(Articles.access?.create, role),
      ['administrator', 'editor', 'publisher'].includes(role),
    )
    assert.equal(access(Articles.access?.update, role), true)
    assert.equal(access(Articles.access?.delete, role), role === 'administrator')
    assert.equal(access(Articles.access?.read, role), true)
  }

  assert.deepEqual(access(Articles.access?.read, null), {
    _status: { equals: 'published' },
  })
  assert.equal(access(Articles.access?.create, null), false)
  assert.equal(access(Articles.access?.update, null), false)
  assert.equal(access(Articles.access?.delete, null), false)
})

test('article field permissions keep editorial decisions separate from content edits', () => {
  const reviewStatus = field(Articles, 'reviewStatus')
  const title = field(Articles, 'title')
  assert.ok(reviewStatus && 'access' in reviewStatus)
  assert.ok(title && 'access' in title)

  for (const role of roles) {
    assert.equal(
      access(reviewStatus.access?.update, role),
      role === 'administrator' || role === 'reviewer',
    )
    assert.equal(
      access(title.access?.update, role),
      role === 'administrator' || role === 'editor' || role === 'publisher',
    )
  }
})

test('media collection permissions restrict deletion and public reads', () => {
  for (const role of roles) {
    assert.equal(
      access(Media.access?.create, role),
      ['administrator', 'editor', 'publisher'].includes(role),
    )
    assert.equal(
      access(Media.access?.update, role),
      ['administrator', 'editor', 'publisher'].includes(role),
    )
    assert.equal(access(Media.access?.delete, role), role === 'administrator')
    assert.equal(access(Media.access?.read, role), true)
  }

  assert.deepEqual(access(Media.access?.read, null), {
    rightsVerified: { equals: true },
  })
  assert.equal(access(Media.access?.create, null), false)
  assert.equal(access(Media.access?.update, null), false)
  assert.equal(access(Media.access?.delete, null), false)
})

test('media rights verification fields are administrator and publisher only', () => {
  for (const name of ['rightsVerified', 'rightsReviewedAt']) {
    const rightsField = field(Media, name)
    assert.ok(rightsField && 'access' in rightsField)

    for (const role of roles) {
      assert.equal(
        access(rightsField.access?.create, role),
        role === 'administrator' || role === 'publisher',
      )
      assert.equal(
        access(rightsField.access?.update, role),
        role === 'administrator' || role === 'publisher',
      )
    }

    assert.equal(access(rightsField.access?.create, null), false)
    assert.equal(access(rightsField.access?.update, null), false)
  }
})

test('category management is limited to administrators and editors', () => {
  for (const role of roles) {
    assert.equal(access(Categories.access?.read, role), true)
    assert.equal(
      access(Categories.access?.create, role),
      role === 'administrator' || role === 'editor',
    )
    assert.equal(
      access(Categories.access?.update, role),
      role === 'administrator' || role === 'editor',
    )
    assert.equal(access(Categories.access?.delete, role), role === 'administrator')
  }

  assert.equal(access(Categories.access?.read, null), true)
  assert.equal(access(Categories.access?.create, null), false)
  assert.equal(access(Categories.access?.update, null), false)
  assert.equal(access(Categories.access?.delete, null), false)
})

test('audit events are readable only by administrators and never writable through access APIs', () => {
  for (const role of roles) {
    assert.equal(access(AuditEvents.access?.read, role), role === 'administrator')
    assert.equal(access(AuditEvents.access?.create, role), false)
    assert.equal(access(AuditEvents.access?.update, role), false)
    assert.equal(access(AuditEvents.access?.delete, role), false)
  }

  assert.equal(access(AuditEvents.access?.read, null), false)
  assert.equal(access(AuditEvents.access?.create, null), false)
  assert.equal(access(AuditEvents.access?.update, null), false)
  assert.equal(access(AuditEvents.access?.delete, null), false)
})
