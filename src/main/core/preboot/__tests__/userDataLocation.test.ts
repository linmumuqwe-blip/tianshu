import { join, resolve as resolvePath } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Tests for src/main/core/preboot/userDataLocation.ts
 *
 * Mocking strategy:
 *   - `@main/core/platform` exposes module-level booleans (isLinux/isWin/isPortable)
 *     computed at evaluation time. We use `vi.doMock` + `vi.resetModules()` and
 *     dynamically import the module-under-test in each test, so we can swap
 *     platform values per scenario.
 *   - The global `electron` mock from tests/main.setup.ts lacks `setPath` and
 *     pins `isPackaged: false`. We shadow it via `vi.doMock('electron', ...)`
 *     per test.
 *   - The global `node:fs` mock lacks `accessSync` and `cpSync`. We shadow it
 *     per test with a full mock that exposes both.
 *   - `@main/data/bootConfig` is not globally mocked. We mock it per test with
 *     vi.fn stubs for get/set/flush.
 *   - `@logger` is already globally mocked in tests/main.setup.ts; we leave it.
 */

interface PlatformFlags {
  isLinux: boolean
  isWin: boolean
  isPortable: boolean
}

interface ElectronStubOptions {
  isPackaged?: boolean
  exePath?: string
  userData?: string
  appData?: string
}

interface FsStubOptions {
  existsSyncImpl?: (p: string) => boolean
  accessSyncImpl?: (p: string, mode?: number) => void
  statSyncImpl?: (p: string) => { isDirectory: () => boolean; isFile: () => boolean }
  cpSyncImpl?: (src: string, dst: string, opts?: unknown) => void
}

type BootConfigStore = {
  'app.user_data_path'?: Record<string, string>
  'temp.user_data_relocation'?:
    | { status: 'pending'; taskId: string; from: string; to: string; copy: boolean }
    | {
        status: 'failed'
        taskId: string
        from: string
        to: string
        copy: boolean
        error: string
        failedAt: string
      }
    | null
}

const setPathMock = vi.fn()
const cpSyncMock = vi.fn()
const bootConfigGetMock = vi.fn()
const bootConfigSetMock = vi.fn()
const bootConfigPersistMock = vi.fn()
const TASK_ID = '11111111-1111-4111-8111-111111111111'

function stubElectron(opts: ElectronStubOptions = {}) {
  const {
    isPackaged = true,
    exePath = resolvePath('/mock/exe'),
    userData = resolvePath('/mock/userData'),
    appData = resolvePath('/mock/appData')
  } = opts
  const getPath = vi.fn((key: string) => {
    if (key === 'exe') return exePath
    if (key === 'userData') return userData
    if (key === 'appData') return appData
    return resolvePath('/mock/unknown')
  })
  vi.doMock('electron', () => ({
    __esModule: true,
    app: {
      isPackaged,
      getPath,
      setPath: setPathMock,
      // Consumed by core/paths/constants.ts (now in this module's import
      // graph via resolveDevUserDataSuffix) when isPackaged is false.
      setAppLogsPath: vi.fn()
    }
  }))
}

function stubConstants(flags: PlatformFlags) {
  vi.doMock('@main/core/platform', () => ({
    isLinux: flags.isLinux,
    isWin: flags.isWin,
    isPortable: flags.isPortable,
    isMac: !flags.isLinux && !flags.isWin,
    isDev: false
  }))
}

function stubBootConfig(store: BootConfigStore = {}) {
  // Mutable store so set() affects subsequent get() calls in the same test.
  const internal: BootConfigStore = { ...store }
  bootConfigGetMock.mockImplementation((key: string) => {
    return (internal as Record<string, unknown>)[key]
  })
  bootConfigSetMock.mockImplementation((key: string, value: unknown) => {
    ;(internal as Record<string, unknown>)[key] = value
  })
  bootConfigPersistMock.mockImplementation(() => {
    /* no-op for tests */
  })
  vi.doMock('@main/data/bootConfig', () => ({
    bootConfigService: {
      get: bootConfigGetMock,
      set: bootConfigSetMock,
      persist: bootConfigPersistMock
    }
  }))
  return internal
}

function stubFs(opts: FsStubOptions = {}) {
  const existsSync = vi.fn(opts.existsSyncImpl ?? (() => true))
  const accessSync = vi.fn(opts.accessSyncImpl ?? (() => undefined))
  const mkdirSync = vi.fn()
  // The parked-data recovery renames the folder the installer set aside back into the
  // installation, so the mock needs a rename to observe.
  const renameSync = vi.fn()
  // isUsableDataDir() gates on statSync().isDirectory(); default to a directory.
  const statSync = vi.fn(opts.statSyncImpl ?? (() => ({ isDirectory: () => true, isFile: () => false })))
  cpSyncMock.mockImplementation(opts.cpSyncImpl ?? (() => undefined))
  vi.doMock('node:fs', () => {
    const fsMock = {
      existsSync,
      accessSync,
      statSync,
      cpSync: cpSyncMock,
      constants: { R_OK: 4, W_OK: 2, X_OK: 1 },
      promises: {
        access: vi.fn(),
        readFile: vi.fn(),
        writeFile: vi.fn(),
        mkdir: vi.fn()
      },
      readFileSync: vi.fn(),
      writeFileSync: vi.fn(),
      mkdirSync,
      renameSync
    }
    return { ...fsMock, default: fsMock }
  })
  return { mkdirSync, renameSync }
}

async function loadModule() {
  return import('../userDataLocation')
}

beforeEach(() => {
  vi.resetModules()
  setPathMock.mockReset()
  cpSyncMock.mockReset()
  bootConfigGetMock.mockReset()
  bootConfigSetMock.mockReset()
  bootConfigPersistMock.mockReset()
})

afterEach(() => {
  // Intentionally NOT calling vi.doUnmock(...) here.
  //
  // vi.doUnmock is not a clean inverse of vi.doMock 鈥?combined with the
  // next test's beforeEach vi.resetModules(), it can create a race where
  // a dynamic import sees the real module before the next vi.doMock
  // takes effect, producing hard-to-debug cross-test leakage.
  //
  // The robust pattern is: resetModules() in beforeEach + fresh
  // vi.doMock() inside each test (via the stub* helpers below). The
  // previous test's vi.doMock registration is naturally overwritten by
  // the next test's, and resetModules() guarantees re-evaluation.
  vi.unstubAllEnvs()
})

describe('getNormalizedExecutablePath', () => {
  it('macOS: returns app.getPath("exe") verbatim', async () => {
    stubConstants({ isLinux: false, isWin: false, isPortable: false })
    stubElectron({ exePath: resolvePath('/Applications/Cherry Studio.app/Contents/MacOS/Cherry Studio') })
    stubBootConfig()
    stubFs()
    const { getNormalizedExecutablePath } = await loadModule()
    expect(getNormalizedExecutablePath()).toBe(
      resolvePath('/Applications/Cherry Studio.app/Contents/MacOS/Cherry Studio')
    )
  })

  it('Linux without APPIMAGE env: returns app.getPath("exe") verbatim', async () => {
    vi.stubEnv('APPIMAGE', '')
    stubConstants({ isLinux: true, isWin: false, isPortable: false })
    stubElectron({ exePath: resolvePath('/usr/bin/cherry-studio') })
    stubBootConfig()
    stubFs()
    const { getNormalizedExecutablePath } = await loadModule()
    expect(getNormalizedExecutablePath()).toBe(resolvePath('/usr/bin/cherry-studio'))
  })

  it('Linux with APPIMAGE env: returns normalized AppImage path', async () => {
    vi.stubEnv('APPIMAGE', resolvePath('/home/alice/Applications/CherryStudio-1.0.0.AppImage'))
    stubConstants({ isLinux: true, isWin: false, isPortable: false })
    stubElectron({ exePath: resolvePath('/tmp/.mount_xxxx/usr/bin/cherry-studio') })
    stubBootConfig()
    stubFs()
    const { getNormalizedExecutablePath } = await loadModule()
    // path.join is globally mocked to args.join('/'); path.dirname is real.
    expect(getNormalizedExecutablePath()).toBe(resolvePath('/home/alice/Applications/cherry-studio.appimage'))
  })

  it('Windows non-portable: returns app.getPath("exe") verbatim', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'C:\\Program Files\\Cherry Studio\\Cherry Studio.exe' })
    stubBootConfig()
    stubFs()
    const { getNormalizedExecutablePath } = await loadModule()
    expect(getNormalizedExecutablePath()).toBe('C:\\Program Files\\Cherry Studio\\Cherry Studio.exe')
  })

  it('Windows portable: returns PORTABLE_EXECUTABLE_DIR/cherry-studio-portable.exe', async () => {
    vi.stubEnv('PORTABLE_EXECUTABLE_DIR', 'D:\\PortableApps\\CherryStudio')
    stubConstants({ isLinux: false, isWin: true, isPortable: true })
    stubElectron({ exePath: 'D:\\PortableApps\\CherryStudio\\Cherry Studio.exe' })
    stubBootConfig()
    stubFs()
    const { getNormalizedExecutablePath } = await loadModule()
    expect(getNormalizedExecutablePath()).toBe(join('D:\\PortableApps\\CherryStudio', 'cherry-studio-portable.exe'))
  })
})

describe('install-directory data folder', () => {
  /**
   * Windows-only: the folder is `<install dir>\data`, and a POSIX path has no drive root,
   * so `installDataDir` correctly declines there.
   */
  const itWin = it.runIf(process.platform === 'win32')

  itWin('creates <install dir>\\data for a fresh installation', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\TianshuTest\\Tianshu.exe', appData: 'C:\\Users\\u\\AppData\\Roaming' })
    stubBootConfig({})
    // Nothing exists yet: no profile in %APPDATA%, no folder inside the installation.
    const { mkdirSync } = stubFs({
      existsSyncImpl: () => false,
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      }
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(setPathMock).toHaveBeenCalledWith('userData', join('D:\\TianshuTest', 'data'))
    expect(mkdirSync).toHaveBeenCalledWith(join('D:\\TianshuTest', 'data'), { recursive: true })
  })

  itWin('keeps a profile that already lives inside the installation', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\TianshuTest\\Tianshu.exe', appData: 'C:\\Users\\u\\AppData\\Roaming' })
    stubBootConfig({})
    // The second and every later launch: the folder is there and writable.
    const { mkdirSync } = stubFs({
      existsSyncImpl: (p) => !p.endsWith('tianshu.sqlite') && !p.endsWith('Preferences')
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(setPathMock).toHaveBeenCalledWith('userData', join('D:\\TianshuTest', 'data'))
    expect(mkdirSync).not.toHaveBeenCalled()
  })

  itWin('leaves an existing installation on its legacy per-user directory', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\TianshuTest\\Tianshu.exe', appData: 'C:\\Users\\u\\AppData\\Roaming' })
    stubBootConfig({})
    // A real profile: the database file is there. Re-pointing would look like data loss.
    const { mkdirSync } = stubFs({ existsSyncImpl: (p) => p.endsWith('tianshu.sqlite') })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(setPathMock).not.toHaveBeenCalled()
    expect(mkdirSync).not.toHaveBeenCalled()
  })

  itWin('ignores an empty legacy folder Electron created before this ran', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\TianshuTest\\Tianshu.exe', appData: 'C:\\Users\\u\\AppData\\Roaming' })
    stubBootConfig({})
    // Electron makes the default userData dir before this module runs, so existence alone
    // must not count as "this user already has a profile" — the folder exists, its markers do not.
    const { mkdirSync } = stubFs({
      existsSyncImpl: () => false,
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      }
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(setPathMock).toHaveBeenCalledWith('userData', join('D:\\TianshuTest', 'data'))
    expect(mkdirSync).toHaveBeenCalledWith(join('D:\\TianshuTest', 'data'), { recursive: true })
  })

  itWin('recovers the folder the installer parked beside the installation', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\TianshuTest\\Tianshu.exe', appData: 'C:\\Users\\u\\AppData\\Roaming' })
    stubBootConfig({})

    // An update was interrupted after the old version was removed: the profile sits in
    // D:\Tianshu-DataKeep and the installation has no data folder yet.
    let movedBack = false
    const parked = join('D:\\Tianshu-DataKeep')
    const dataDir = join('D:\\TianshuTest', 'data')
    const fsMock = stubFs({
      existsSyncImpl: () => false,
      statSyncImpl: (p: string) => {
        if (p === parked || (movedBack && p === dataDir)) return { isDirectory: () => true, isFile: () => false }
        throw new Error('ENOENT: no such file or directory')
      }
    })
    fsMock.renameSync.mockImplementation((from: string, to: string) => {
      if (from === parked && to === dataDir) movedBack = true
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(fsMock.renameSync).toHaveBeenCalledWith(parked, dataDir)
    expect(setPathMock).toHaveBeenCalledWith('userData', dataDir)
  })

  itWin('keeps reading the interim <drive>:\\TianshuData profile after an upgrade', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\TianshuTest\\Tianshu.exe', appData: 'C:\\Users\\u\\AppData\\Roaming' })
    stubBootConfig({})
    // Builds before this change kept the profile at D:\TianshuData; switching to an empty
    // D:\TianshuTest\data would hide every stored conversation.
    const interim = join('D:\\TianshuData')
    const { mkdirSync } = stubFs({
      existsSyncImpl: (p) => p === join(interim, 'Data', 'tianshu.sqlite'),
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      }
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(setPathMock).toHaveBeenCalledWith('userData', interim)
    expect(mkdirSync).not.toHaveBeenCalled()
  })

  itWin('falls back to the Electron default when the installation refuses the folder', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'C:\\Program Files\\Tianshu\\Tianshu.exe', appData: 'C:\\Users\\u\\AppData\\Roaming' })
    stubBootConfig({})
    stubFs({
      existsSyncImpl: () => false,
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      }
    })
    const fsMock = await import('node:fs')
    vi.mocked(fsMock.mkdirSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
    })

    const { resolveUserDataLocation } = await loadModule()
    expect(() => resolveUserDataLocation()).not.toThrow()
    expect(setPathMock).not.toHaveBeenCalled()
  })

  it('installDataDir and parkedInstallDataDir decline paths without a drive root', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron()
    stubBootConfig()
    stubFs()
    const { installDataDir, parkedInstallDataDir } = await import('../installDataLayout')
    expect(installDataDir('Tianshu.exe')).toBeNull()
    expect(installDataDir('\\server\\share\\Tianshu.exe')).toBeNull()
    expect(parkedInstallDataDir('Tianshu.exe')).toBeNull()
  })
})
describe('isUsableDataDir', () => {
  async function loadWithFs(opts: FsStubOptions = {}) {
    stubConstants({ isLinux: false, isWin: false, isPortable: false })
    stubElectron()
    stubBootConfig()
    stubFs(opts)
    return (await loadModule()).isUsableDataDir
  }

  it('returns true for a directory that is readable, writable and searchable', async () => {
    const isUsableDataDir = await loadWithFs() // default statSync 鈫?directory, accessSync 鈫?ok
    expect(isUsableDataDir(resolvePath('/some/dir'))).toBe(true)
  })

  it('requests read, write, and execute permission together', async () => {
    let requestedMode: number | undefined
    const isUsableDataDir = await loadWithFs({
      accessSyncImpl: (_p, mode) => {
        requestedMode = mode
      }
    })
    expect(isUsableDataDir(resolvePath('/some/dir'))).toBe(true)
    // R_OK(4) | W_OK(2) | X_OK(1) = 7
    expect(requestedMode).toBe(7)
  })

  it('returns false when the path is a file, not a directory', async () => {
    const isUsableDataDir = await loadWithFs({
      statSyncImpl: () => ({ isDirectory: () => false, isFile: () => true })
    })
    expect(isUsableDataDir(resolvePath('/some/file'))).toBe(false)
  })

  it('returns false when the directory is not read-writable (accessSync throws)', async () => {
    const isUsableDataDir = await loadWithFs({
      accessSyncImpl: () => {
        throw new Error('EACCES')
      }
    })
    expect(isUsableDataDir(resolvePath('/readonly/dir'))).toBe(false)
  })

  it('returns false when the directory lacks search (X_OK) permission', async () => {
    const isUsableDataDir = await loadWithFs({
      accessSyncImpl: (_p, mode) => {
        if (typeof mode === 'number' && mode & 1 /* X_OK */) throw new Error('EACCES')
      }
    })
    expect(isUsableDataDir(resolvePath('/no-exec/dir'))).toBe(false)
  })

  it('returns false when the path does not exist (statSync throws)', async () => {
    const isUsableDataDir = await loadWithFs({
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      }
    })
    expect(isUsableDataDir(resolvePath('/missing'))).toBe(false)
  })
})

describe('resolveUserDataLocation', () => {
  describe('normal resolution (no pending relocation)', () => {
    it('app.isPackaged=false: appends Dev suffix and ignores BootConfig', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ isPackaged: false, userData: resolvePath('/mock/userData') })
      // BootConfig is populated but should be ignored 鈥?the dev branch runs
      // before any BootConfig lookup, isolating dev data from production
      // config that might have been migrated by a packaged build of the app.
      stubBootConfig({ 'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/custom/data') } })
      stubFs()
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/mock/userDataDev'))
      expect(setPathMock).toHaveBeenCalledTimes(1)
    })

    it('app.isPackaged=false: appends configured dev suffix', async () => {
      vi.stubEnv('CS_DEV_USER_DATA_SUFFIX', 'DevQuito')
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ isPackaged: false, userData: resolvePath('/mock/userData') })
      stubBootConfig()
      stubFs()
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/mock/userDataDevQuito'))
      expect(setPathMock).toHaveBeenCalledTimes(1)
    })

    it('app.isPackaged=false: creates and selects the configured dev profile userData', async () => {
      vi.stubEnv('CS_DEV_PROFILE_ROOT', '/private/tmp/cherry-profile')
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ isPackaged: false, userData: '/mock/userData' })
      stubBootConfig({ 'app.user_data_path': { '/mock/exe': '/real/user/data' } })
      const { mkdirSync } = stubFs()

      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()

      expect(mkdirSync).toHaveBeenCalledWith(join('/private/tmp/cherry-profile', 'userData'), { recursive: true })
      // This fork keeps the dev profile's temporary directory inside the profile config instead of
      // redirecting app.getPath('temp'), so only userData is created here.
      expect(setPathMock).toHaveBeenCalledTimes(1)
      expect(setPathMock).toHaveBeenCalledWith('userData', join('/private/tmp/cherry-profile', 'userData'))
      expect(bootConfigGetMock).not.toHaveBeenCalled()
    })

    it('app.isPackaged=false: blank configured dev suffix falls back to Dev', async () => {
      vi.stubEnv('CS_DEV_USER_DATA_SUFFIX', '   ')
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ isPackaged: false, userData: resolvePath('/mock/userData') })
      stubBootConfig()
      stubFs()
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/mock/userDataDev'))
      expect(setPathMock).toHaveBeenCalledTimes(1)
    })

    it('BootConfig has matching exe with valid path: setPath called with that path', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({ 'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/custom/data') } })
      stubFs({ existsSyncImpl: () => true, accessSyncImpl: () => undefined })
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/custom/data'))
      expect(setPathMock).toHaveBeenCalledTimes(1)
    })

    it('BootConfig has matching exe but path is missing (statSync throws): falls through, no setPath', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({ 'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/custom/data') } })
      stubFs({
        statSyncImpl: () => {
          throw new Error('ENOENT: no such file or directory')
        }
      })
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).not.toHaveBeenCalled()
    })

    it('BootConfig has matching exe but path is a file, not a directory: falls through, no setPath', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({ 'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/custom/data') } })
      stubFs({ statSyncImpl: () => ({ isDirectory: () => false, isFile: () => true }) })
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).not.toHaveBeenCalled()
    })

    it('BootConfig has matching exe but path is not writable (accessSync throws): falls through, no setPath', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({ 'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/custom/data') } })
      stubFs({
        existsSyncImpl: () => true,
        accessSyncImpl: () => {
          throw new Error('EACCES')
        }
      })
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).not.toHaveBeenCalled()
    })

    it('BootConfig has no matching exe key: falls through, no setPath', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({ 'app.user_data_path': { [resolvePath('/other/exe')]: resolvePath('/custom/data') } })
      stubFs()
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).not.toHaveBeenCalled()
    })

    it('BootConfig empty + isPortable=true: setPath called with portableDir/data', async () => {
      vi.stubEnv('PORTABLE_EXECUTABLE_DIR', 'D:\\PortableApps\\CherryStudio')
      stubConstants({ isLinux: false, isWin: true, isPortable: true })
      stubElectron({ exePath: 'D:\\PortableApps\\CherryStudio\\Cherry Studio.exe' })
      stubBootConfig({ 'app.user_data_path': {} })
      stubFs()
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).toHaveBeenCalledWith('userData', join('D:\\PortableApps\\CherryStudio', 'data'))
      expect(setPathMock).toHaveBeenCalledTimes(1)
    })

    it('BootConfig empty + non-portable: no-op (falls through to Electron default)', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({ 'app.user_data_path': {} })
      stubFs()
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).not.toHaveBeenCalled()
    })

    it('AppImage normalized key matches in BootConfig: setPath called', async () => {
      vi.stubEnv('APPIMAGE', resolvePath('/home/alice/Apps/CherryStudio-1.0.0.AppImage'))
      stubConstants({ isLinux: true, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/tmp/.mount_abc/usr/bin/cherry-studio') })
      // Key matches the *normalized* path, not raw exe.
      stubBootConfig({
        'app.user_data_path': {
          [resolvePath('/home/alice/Apps/cherry-studio.appimage')]: resolvePath('/home/alice/cherry-data')
        }
      })
      stubFs({ existsSyncImpl: () => true, accessSyncImpl: () => undefined })
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/home/alice/cherry-data'))
    })

    it('Windows portable normalized key matches in BootConfig: setPath called', async () => {
      vi.stubEnv('PORTABLE_EXECUTABLE_DIR', 'D:\\PortableApps\\CherryStudio')
      stubConstants({ isLinux: false, isWin: true, isPortable: true })
      stubElectron({ exePath: 'D:\\PortableApps\\CherryStudio\\Cherry Studio.exe' })
      stubBootConfig({
        'app.user_data_path': {
          [join('D:\\PortableApps\\CherryStudio', 'cherry-studio-portable.exe')]: 'D:\\Data\\Cherry'
        }
      })
      stubFs({ existsSyncImpl: () => true, accessSyncImpl: () => undefined })
      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()
      expect(setPathMock).toHaveBeenCalledWith('userData', 'D:\\Data\\Cherry')
    })
  })

  // The BootConfig commit itself moved to services/userDataRelocation and is
  // covered there (execution.test.ts) through the full relocation flow.
  describe('relocation state handling', () => {
    it('resolveUserDataLocation does not execute a pending relocation', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      const store = stubBootConfig({
        'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/old/data') },
        'temp.user_data_relocation': {
          status: 'pending',
          taskId: TASK_ID,
          from: resolvePath('/old/data'),
          to: resolvePath('/new/data'),
          copy: true
        }
      })
      stubFs({ existsSyncImpl: () => true, accessSyncImpl: () => undefined })

      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()

      expect(cpSyncMock).not.toHaveBeenCalled()
      expect(store['temp.user_data_relocation']).toEqual({
        status: 'pending',
        taskId: TASK_ID,
        from: resolvePath('/old/data'),
        to: resolvePath('/new/data'),
        copy: true
      })
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/old/data'))
    })

    it('temp.user_data_relocation is null: no relocation attempted, normal resolution proceeds', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({
        'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/custom/data') },
        'temp.user_data_relocation': null
      })
      stubFs({ existsSyncImpl: () => true, accessSyncImpl: () => undefined })

      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()

      expect(cpSyncMock).not.toHaveBeenCalled()
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/custom/data'))
    })

    it('temp.user_data_relocation is in failed state: no auto-retry, normal resolution proceeds', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ exePath: resolvePath('/mock/exe') })
      stubBootConfig({
        'app.user_data_path': { [resolvePath('/mock/exe')]: resolvePath('/old/data') },
        'temp.user_data_relocation': {
          status: 'failed',
          taskId: TASK_ID,
          from: resolvePath('/old/data'),
          to: resolvePath('/new/data'),
          copy: true,
          error: 'EACCES',
          failedAt: '2026-04-07T00:00:00.000Z'
        }
      })
      stubFs({ existsSyncImpl: () => true, accessSyncImpl: () => undefined })

      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()

      // cpSync was NOT called 鈥?failed states are not auto-retried.
      expect(cpSyncMock).not.toHaveBeenCalled()
      // Normal resolution used the old path.
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/old/data'))
    })

    it('app.isPackaged=false: pending relocation is bypassed, dev suffix still applied', async () => {
      stubConstants({ isLinux: false, isWin: false, isPortable: false })
      stubElectron({ isPackaged: false, userData: resolvePath('/mock/userData') })
      stubBootConfig({
        'app.user_data_path': {},
        'temp.user_data_relocation': {
          status: 'pending',
          taskId: TASK_ID,
          from: resolvePath('/old/data'),
          to: resolvePath('/new/data'),
          copy: true
        }
      })
      stubFs({ existsSyncImpl: () => true })

      const { resolveUserDataLocation } = await loadModule()
      resolveUserDataLocation()

      // Regression guard: the dev branch must run BEFORE the relocation
      // logic, otherwise a stale pending relocation in BootConfig would
      // mutate the dev userData. cpSync should never run in dev mode.
      expect(cpSyncMock).not.toHaveBeenCalled()
      // setPath is still called 鈥?but with the Dev suffix, not the
      // relocation target.
      expect(setPathMock).toHaveBeenCalledWith('userData', resolvePath('/mock/userDataDev'))
      expect(setPathMock).toHaveBeenCalledTimes(1)
    })
  })
})

describe('orphan parked profile adoption', () => {
  const itWin = it.runIf(process.platform === 'win32')
  const APP_DATA = 'C:\\Users\\u\\AppData\\Roaming'

  itWin('adopts a profile parked on another drive when the install folder cannot hold data', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'C:\\Program Files\\Tianshu\\Tianshu.exe', appData: APP_DATA })
    stubBootConfig({})
    const legacyDir = join(APP_DATA, 'tianshu')
    const parkedRoot = 'D:\\Tianshu-DataKeep'
    const parkedDb = join(parkedRoot, 'Data', 'tianshu.sqlite')
    const adoptedDb = join(legacyDir, 'Data', 'tianshu.sqlite')
    let copied = false
    const { mkdirSync } = stubFs({
      existsSyncImpl: (p) => p === 'D:\\' || p === parkedDb || (copied && p === adoptedDb),
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      },
      cpSyncImpl: () => {
        copied = true
      }
    })
    // A per-machine install in Program Files: the folder cannot be created there.
    mkdirSync.mockImplementation(() => {
      throw new Error('EPERM: operation not permitted')
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(cpSyncMock).toHaveBeenCalledWith(parkedRoot, legacyDir, expect.objectContaining({ recursive: true }))
    expect(setPathMock).toHaveBeenCalledWith('userData', legacyDir)
  })

  itWin('adopts into the installation folder when that folder is writable', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\Tianshu\\Tianshu.exe', appData: APP_DATA })
    stubBootConfig({})
    const dataDir = join('D:\\Tianshu', 'data')
    const parkedRoot = 'E:\\Tianshu-DataKeep'
    const parkedDb = join(parkedRoot, 'Data', 'tianshu.sqlite')
    const adoptedDb = join(dataDir, 'Data', 'tianshu.sqlite')
    let copied = false
    stubFs({
      existsSyncImpl: (p) => p === 'D:\\' || p === 'E:\\' || p === parkedDb || (copied && p === adoptedDb),
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      },
      cpSyncImpl: () => {
        copied = true
      }
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(cpSyncMock).toHaveBeenCalledWith(parkedRoot, dataDir, expect.objectContaining({ recursive: true }))
    expect(setPathMock).toHaveBeenCalledWith('userData', dataDir)
  })

  itWin('never re-adopts a parked folder that still carries the adoption note', async () => {
    stubConstants({ isLinux: false, isWin: true, isPortable: false })
    stubElectron({ exePath: 'D:\\Tianshu\\Tianshu.exe', appData: APP_DATA })
    stubBootConfig({})
    const parkedRoot = 'E:\\Tianshu-DataKeep'
    stubFs({
      existsSyncImpl: (p) =>
        p === 'D:\\' || p === 'E:\\' || p === join(parkedRoot, 'Data', 'tianshu.sqlite') || p === join(parkedRoot, '.adopted-into.json'),
      statSyncImpl: () => {
        throw new Error('ENOENT: no such file or directory')
      }
    })

    const { resolveUserDataLocation } = await loadModule()
    resolveUserDataLocation()

    expect(cpSyncMock).not.toHaveBeenCalled()
    expect(setPathMock).toHaveBeenCalledWith('userData', join('D:\\Tianshu', 'data'))
  })
})
