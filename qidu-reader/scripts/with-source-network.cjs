const fs = require('fs');
const path = require('path');
const {withInfoPlist, withAndroidManifest, withDangerousMod} = require('@expo/config-plugins');

module.exports = function withSourceNetwork(config) {
  config = withInfoPlist(config, mod => {
    const ats = mod.modResults.NSAppTransportSecurity || {};
    mod.modResults.NSAppTransportSecurity = {
      ...ats,
      NSAllowsArbitraryLoads: false,
      NSExceptionDomains: {
        ...(ats.NSExceptionDomains || {}),
        '219.154.201.122': {
          NSExceptionAllowsInsecureHTTPLoads: true,
          NSIncludesSubdomains: false
        }
      }
    };
    return mod;
  });

  config = withAndroidManifest(config, mod => {
    const manifest = mod.modResults.manifest;
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';

    const app = manifest.application[0];
    app.$ = app.$ || {};
    app.$['android:usesCleartextTraffic'] = 'false';
    app.$['android:networkSecurityConfig'] = '@xml/zhongyue_network_security_config';
    // Give Android OEMs (OnePlus ColorOS / MIUI / HyperOS) sufficient heap headroom for large fonts & book caches.
    app.$['android:largeHeap'] = 'true';

    // Remove expo-audio's unused microphone foreground service since RECORD_AUDIO is intentionally blocked.
    app.service = Array.isArray(app.service) ? app.service : [];
    const micServiceName = 'expo.modules.audio.service.AudioRecordingService';
    if (!app.service.some(s => s?.$?.['android:name'] === micServiceName)) {
      app.service.push({
        $: {
          'android:name': micServiceName,
          'tools:node': 'remove'
        }
      });
    }
    return mod;
  });

  return withDangerousMod(config, ['android', async mod => {
    const dir = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(
      path.join(dir, 'zhongyue_network_security_config.xml'),
      '<?xml version="1.0" encoding="utf-8"?><network-security-config><base-config cleartextTrafficPermitted="false"/><domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">219.154.201.122</domain><domain includeSubdomains="false">127.0.0.1</domain><domain includeSubdomains="false">localhost</domain></domain-config></network-security-config>'
    );
    return mod;
  }]);
};
