import { defineConfig } from '@apps-in-toss/web-framework/config'
import { appName } from './src/aitConfig.ts'

export default defineConfig({
  appName,
  permissions: [],
  webBundleDir: 'dist-ait',
  navigationBar: { withBackButton: true, withTitle: true },
  webView: { bounces: false, pullToRefreshEnabled: false, overScrollMode: 'never' }
})
