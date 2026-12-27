import { expect, it, vi } from 'vitest'
import { parseLinkCommand, parseSecurityCommand, resolveLinkTarget } from './deepLink'

it('reads what Go sends', () => {
  expect(parseLinkCommand('link:updates')).toEqual({ kind: 'updates' })
  expect(parseLinkCommand('link:search:')).toEqual({ kind: 'search', query: '' })
  expect(parseLinkCommand('link:search:a:b c')).toEqual({ kind: 'search', query: 'a:b c' })
  expect(parseLinkCommand('link:search:--repology')).toBeNull()
  expect(parseLinkCommand('link:search: -h')).toBeNull()
  expect(parseLinkCommand('link:search:a-b')).toEqual({ kind: 'search', query: 'a-b' })
  expect(parseLinkCommand('link:package::wget')).toEqual({ kind: 'package', name: 'wget', type: '' })
  expect(parseLinkCommand('link:install:cask:firefox')).toEqual({ kind: 'install', name: 'firefox', type: 'cask' })
  expect(parseLinkCommand('link:package:formula:node@22')).toEqual({
    kind: 'package',
    name: 'node@22',
    type: 'formula',
  })
})

it.each([
  '',
  'updates',
  'upgradeAll',
  'link:',
  'link:quit',
  'link:updates:now',
  'link:uninstall::jq',
  'link:package',
  'link:package:cask',
  'link:package::',
  'link:package:tap:jq',
  'link:package::-f',
  'link:package::--force',
  'link:package::..',
  'link:package::a/../b',
  'link:package::jq/',
  'link:package::someone/tap/thing',
  'link:install:cask:someone/homebrew-tap/thing',
  'link:package::someone%2Ftap%2Fthing',
  'link:package::a%252Fb',
  'link:package::a//b',
  'link:package::jq;rm',
  'link:install::$(id)',
  'link:install::jq\n',
])('refuses %j', (id) => {
  expect(parseLinkCommand(id)).toBeNull()
})

it('uses the type the link names, without asking brew', async () => {
  const lookup = vi.fn()
  expect(await resolveLinkTarget({ name: 'x', type: 'cask' }, [], lookup)).toEqual({ name: 'x', isCask: true })
  expect(await resolveLinkTarget({ name: 'x', type: 'formula' }, [{ name: 'x', isCask: true }], lookup)).toEqual({
    name: 'x',
    isCask: false,
  })
  expect(lookup).not.toHaveBeenCalled()
})

it('prefers what is installed, then a formula, then a cask', async () => {
  const lookup = vi.fn().mockRejectedValueOnce(new Error('no formula')).mockResolvedValueOnce({})
  expect(await resolveLinkTarget({ name: 'slack', type: '' }, [{ name: 'slack', isCask: true }], lookup)).toEqual({
    name: 'slack',
    isCask: true,
  })
  expect(lookup).not.toHaveBeenCalled()
  expect(await resolveLinkTarget({ name: 'firefox', type: '' }, [], lookup)).toEqual({ name: 'firefox', isCask: true })
  expect(await resolveLinkTarget({ name: 'wget', type: '' }, [], lookup)).toEqual({ name: 'wget', isCask: false })
  expect(lookup).toHaveBeenCalledWith('wget', false)
})

it('reads the command a vulnerability notification opens Security with', () => {
  expect(parseSecurityCommand('security:wget')).toBe('wget')
  expect(parseSecurityCommand('security:node@22')).toBe('node@22')
  expect(parseSecurityCommand('security:')).toBeNull()
  expect(parseSecurityCommand('security:user/tap/wget')).toBeNull()
  expect(parseSecurityCommand('security:-rf')).toBeNull()
  expect(parseSecurityCommand('security:a..b')).toBeNull()
  expect(parseSecurityCommand('go:security')).toBeNull()
})
