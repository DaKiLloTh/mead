import type { SetupCheck, SetupReport } from '../lib/api'

function check(id: string, status: string, over: Partial<SetupCheck> = {}): SetupCheck {
  return { id, status, reason: '', items: [], shadows: [], commands: [], ...over }
}

/** A Mac with nothing to report. */
export const setupFine: SetupReport = {
  brew: '/opt/homebrew/bin/brew',
  pathBrew: '/opt/homebrew/bin/brew',
  prefix: '/opt/homebrew',
  user: 'sam',
  shell: '/bin/zsh',
  attention: 0,
  checks: [
    check('brew', 'ok', { items: ['/opt/homebrew/bin/brew'] }),
    check('admin', 'ok', { items: ['sam'] }),
    check('ownership', 'ok'),
    check('prefix', 'ok', { items: ['/opt/homebrew'] }),
    check('brews', 'ok'),
    check('shell', 'ok', { items: ['/Users/sam/.zprofile'] }),
    check('shadow', 'ok'),
    check('casks', 'ok'),
  ],
}

/** A standard account with a Homebrew in ~/homebrew, a bare shell and tools in the way. */
export const setupTroubled: SetupReport = {
  brew: '/Users/sam/homebrew/bin/brew',
  pathBrew: '/Users/sam/homebrew/bin/brew',
  prefix: '/Users/sam/homebrew',
  user: 'sam',
  shell: '/bin/zsh',
  attention: 7,
  checks: [
    check('brew', 'ok', { items: ['/Users/sam/homebrew/bin/brew'] }),
    check('admin', 'warning', {
      reason: 'noAppDir',
      items: ['sam'],
      commands: [{ kind: 'appdir', text: 'mkdir -p "$HOME/Applications"' }],
    }),
    check('ownership', 'problem', {
      reason: 'noAdmin',
      items: ['/Users/sam/homebrew', '/Users/sam/homebrew/Cellar'],
      commands: [{ kind: 'chown', text: 'sudo chown -R sam /Users/sam/homebrew' }],
    }),
    check('prefix', 'warning', { items: ['/Users/sam/homebrew', '/opt/homebrew'] }),
    check('brews', 'warning', {
      reason: 'differs',
      items: ['/opt/homebrew/bin/brew', '/Users/sam/homebrew/bin/brew'],
      commands: [{ kind: 'whichBrew', text: 'which -a brew' }],
    }),
    check('shell', 'warning', {
      items: ['~/.zprofile'],
      commands: [
        { kind: 'shellLine', text: 'eval "$(/Users/sam/homebrew/bin/brew shellenv)"' },
        { kind: 'shellAppend', text: `echo 'eval "$(/Users/sam/homebrew/bin/brew shellenv)"' >> ~/.zprofile` },
      ],
    }),
    check('shadow', 'warning', {
      shadows: [
        {
          dir: '/Users/sam/.pyenv/shims',
          source: 'pyenv',
          names: ['pip', 'python3'],
          formulae: ['python@3.13', 'python@3.13'],
          total: 2,
          fromProfile: true,
        },
        {
          dir: '/usr/bin',
          source: 'system',
          names: ['git', 'ruby'],
          formulae: ['git', 'ruby'],
          total: 30,
          fromProfile: false,
        },
      ],
      commands: [{ kind: 'whichAll', text: 'which -a git' }],
    }),
    check('casks', 'warning', {
      reason: 'noAdmin',
      items: ['microsoft-teams', 'zoom'],
      commands: [{ kind: 'upgradeCasks', text: 'brew upgrade --cask microsoft-teams zoom' }],
    }),
  ],
}

/** No Homebrew yet, on an account that isn't an administrator. */
export const setupNoBrew: SetupReport = {
  brew: '',
  pathBrew: '',
  prefix: '',
  user: 'sam',
  shell: '/bin/zsh',
  attention: 2,
  checks: [
    check('brew', 'problem', {
      reason: 'noAdmin',
      commands: [
        {
          kind: 'untar',
          text: 'mkdir -p "$HOME/homebrew" && curl -L https://github.com/Homebrew/brew/tarball/main | tar xz --strip-components 1 -C "$HOME/homebrew"',
        },
      ],
    }),
    check('admin', 'warning', {
      reason: 'noAppDir',
      items: ['sam'],
      commands: [{ kind: 'appdir', text: 'mkdir -p "$HOME/Applications"' }],
    }),
    check('ownership', 'skipped'),
    check('prefix', 'skipped'),
    check('brews', 'ok'),
    check('shell', 'skipped'),
    check('shadow', 'skipped'),
    check('casks', 'ok'),
  ],
}
