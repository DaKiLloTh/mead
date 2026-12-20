// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { Browser } from '@wailsio/runtime'
import { fireEvent, render } from '@testing-library/preact'
import ExternalLink from './ExternalLink'

it('opens the address in the system browser and leaves the window where it is', () => {
  const { getByText } = render(<ExternalLink href="https://brew.sh">Homebrew</ExternalLink>)
  const stayed = !fireEvent.click(getByText('Homebrew'))
  expect(Browser.OpenURL).toHaveBeenCalledWith('https://brew.sh')
  expect(stayed).toBe(true)
})
