import { adoptSignal } from '../../src/context/AdoptSignal'
import { initialAdoptState } from '../../src/context/adoptCache'
import { appStoreSignal, loadAppStore } from '../../src/context/AppStoreSignal'
import { initialAppStoreState } from '../../src/context/appStoreCache'
import { refreshCapabilities } from '../../src/context/CapabilitiesSignal'
import { installedPackagesSignal, refreshInstalledPackages } from '../../src/context/InstalledPackagesSignal'
import { initialInstalledPackagesState } from '../../src/context/installedPackagesCache'
import { outdatedSignal, refreshOutdated } from '../../src/context/OutdatedSignal'
import { initialOutdatedState } from '../../src/context/outdatedCache'
import { loadServices, servicesSignal } from '../../src/context/ServicesSignal'
import { refreshSystemInfo, systemInfoSignal } from '../../src/context/SystemInfoSignal'
import { initialSystemInfoState } from '../../src/context/systemInfoCache'
import { tapsSignal } from '../../src/context/TapsSignal'
import { trustSignal } from '../../src/context/TrustSignal'
import { initialVulnScanState, vulnScanSignal } from '../../src/context/VulnScanSignal'
import { forgetInstallPreviews } from '../../src/context/InstallPreviewSignal'
import { installBackend } from './wails'
import { defaultGoMocks } from './wailsApi'

/**
 * Sets up a story that has a `backend` parameter: installs the fake backend
 * with that parameter's overrides, then empties and reloads the shared stores
 * App normally fills. The stores outlive a story and keep old data when a
 * load fails, so without this one story's data would show in the next.
 *
 * A parameter because Storybook runs a file's `beforeEach` as well as the
 * story's own, which would start two loads that race each other.
 */
export function setUpBackend(overrides: typeof defaultGoMocks) {
  installBackend({ ...defaultGoMocks, ...overrides })
  forgetInstallPreviews()
  tapsSignal.value = { taps: [], loading: true, error: null }
  trustSignal.value = { list: null, loading: true, error: null }
  adoptSignal.value = initialAdoptState
  appStoreSignal.value = initialAppStoreState
  installedPackagesSignal.value = initialInstalledPackagesState
  outdatedSignal.value = initialOutdatedState
  servicesSignal.value = { services: [], loading: true, error: null }
  systemInfoSignal.value = initialSystemInfoState
  vulnScanSignal.value = initialVulnScanState
  refreshCapabilities()
  refreshInstalledPackages()
  refreshOutdated()
  refreshSystemInfo()
  loadServices()
  loadAppStore()
}
