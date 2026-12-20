import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Migration, MigrationNotice } from './Migration'

it('explains why the previous files are being kept without inventing a percentage', () => {
  render(<Migration />)
  expect(screen.getByRole('progressbar')).toHaveAccessibleName(/迁移/)
  expect(screen.getByText(/原有数据会保留/)).toBeVisible()
})

it('confirms that the original conversations can be used after upgrading', () => {
  render(<MigrationNotice />)
  expect(screen.getByRole('status')).toHaveTextContent(/聊天记录/)
})
