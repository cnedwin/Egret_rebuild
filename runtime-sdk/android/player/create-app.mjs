// SPDX-License-Identifier: Apache-2.0
import { copyFile, lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { writeAppResources } from './app-resources.mjs';
import { stageAndroidLibraries } from './channel-libraries.mjs';
import { installPlayerNetwork } from '../network/install.mjs';
import { exportProject } from './export-project.mjs';

const {values} = parseArgs({options: {
  ...Object.fromEntries(['project','aar','channel','network','esbuild','id','name','icon','version-code','version-name','layout','out']
    .map(name => [name, {type: 'string'}])),
  'verify-delivery-inputs': {type: 'boolean'}, 'capability-report': {type:'boolean'},
  sourcemap: {type: 'boolean', default: false}
}});
const {id, project, aar, esbuild, out, layout = 'standalone'} = values;
if (!out || !project || !aar || !esbuild || !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/.test(id ?? '')) {
  throw new Error('Supply --project, --aar, --esbuild, --id (Android application ID) and --out');
}
if (layout !== 'standalone' && layout !== 'embedded') throw new Error('Expected standalone or embedded layout');
const activity = layout === 'standalone' ? 'GameActivity' : 'LibraryActivity';
const sensePermissions = {
  vibrate: ['    <uses-permission android:name="android.permission.VIBRATE"/>'],
  location: [
    '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION"/>',
    '    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>',
    '    <uses-feature android:name="android.hardware.location" android:required="false"/>',
    '    <uses-feature android:name="android.hardware.location.gps" android:required="false"/>'
  ]
};
const destination = path.resolve(out);
try { await lstat(destination); throw new Error('Use a new destination'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(path.dirname(destination), {recursive:true});
const work = await mkdtemp(path.join(path.dirname(destination), 'egret-app-'));
try {
  const source = path.join(work, 'src/main');
  const java = path.join(source, 'java/org/egret/example');
  await mkdir(path.join(work, 'libs'), {recursive:true});
  await mkdir(java, {recursive:true});
  await copyFile(aar, path.join(work, 'libs/egret-player.aar'));
  await copyFile(new URL('./consumers/GameInsets.java', import.meta.url), path.join(java, 'GameInsets.java'));
  await copyFile(new URL('./consumers/' + activity + '.java', import.meta.url), path.join(java, activity + '.java'));
  for (const [flavor, template] of [['current', 'SystemBack.java'], ['legacy', 'LegacyBack.java']]) {
    const dest = path.join(work, 'src/egretBack', flavor, 'java/org/egret/example');
    await mkdir(dest, {recursive: true});
    await copyFile(new URL('./consumers/' + template, import.meta.url), path.join(dest, 'GameBack.java'));
  }
  await stageAndroidLibraries(work, values.channel);
  if (values.network !== undefined) await installPlayerNetwork(work, activity, values.network);
  await writeAppResources(work, values);
  const {orientation,nativeWindowControls,nativeSenses = []} = await exportProject(project, path.join(source, 'assets/game'), esbuild,
    {verifyDeliveryInputs: values['verify-delivery-inputs'], capabilityReport:values['capability-report'],
      networkEnabled:values.network !== undefined, sourcemap:values.sourcemap});
  if(nativeWindowControls&&layout!=='standalone')throw Error('nativeWindowControls requires a standalone app');
  const screenOrientation = orientation === 'landscape' ? 'sensorLandscape' : orientation;
  await copyFile(new URL('./consumers/settings.gradle', import.meta.url), path.join(work, 'settings.gradle'));
  for (const script of ['revision.gradle', 'device.gradle']) {
    await copyFile(new URL('./consumers/' + script, import.meta.url), path.join(work, script));
  }
  await copyFile(new URL('./consumers/build.gradle', import.meta.url), path.join(work, 'build.gradle'));
  await writeFile(path.join(source, 'AndroidManifest.xml'), [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
    ...(values.network === undefined ? [] : ['    <uses-permission android:name="android.permission.INTERNET"/>']),
    // Only what the game asks of the phone. A phone without it can still install the game.
    ...nativeSenses.flatMap(sense => sensePermissions[sense] ?? []),
    '    <application android:label="@string/egret_app_name"',
    // Android 16 applies explicit game orientations on large screens according to app category.
    ...(screenOrientation ? ['        android:appCategory="game"'] : []),
    ...(values.icon === undefined ? [] : ['        android:icon="@mipmap/egret_launcher"']),
    '        android:allowBackup="false" android:theme="@android:style/Theme.Material.NoActionBar">',
    '        <activity android:name="org.egret.example.' + activity + '" android:exported="true" android:windowSoftInputMode="adjustResize"' +
      // The game goes on in the changed window: a phone that is unfolded or turned, a split screen, a dark theme that
      // starts in the evening, a keyboard or gamepad that is connected. Otherwise Android would open the game anew.
      ' android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|density|colorMode|uiMode|' +
      'keyboard|keyboardHidden|navigation|touchscreen"' +
      (screenOrientation ? ' android:screenOrientation="' + screenOrientation + '"' : '') + '>',
    '            <intent-filter>', '                <action android:name="android.intent.action.MAIN"/>',
    '                <category android:name="android.intent.category.LAUNCHER"/>', '            </intent-filter>',
    '        </activity>', '    </application>', '</manifest>', ''
  ].join('\n'));
  await rename(work, destination);
} finally { await rm(work, {recursive:true,force:true}); }
