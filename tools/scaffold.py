"""Create the project's small Android resource/config files without platform shell quoting."""
from pathlib import Path
root = Path(__file__).resolve().parents[1]
files = {
'gradle.properties': 'org.gradle.jvmargs=-Xmx3g -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nkotlin.code.style=official\n',
'.gitignore': '.gradle/\n.kotlin/\n**/build/\nlocal.properties\n.env\n.dev.vars\n*.jks\n*.keystore\n*.p12\n*.pem\nnode_modules/\n.wrangler/\n.local-tools/\nsigning/\n__pycache__/\n',
'app/src/main/AndroidManifest.xml': '''<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <application android:name=".Text2KvApp" android:label="TEXT2KV" android:icon="@drawable/ic_launcher" android:theme="@style/AppTheme" android:allowBackup="false" android:usesCleartextTraffic="false" android:supportsRtl="true">
        <activity android:name=".MainActivity" android:exported="true" android:windowSoftInputMode="adjustResize">
            <intent-filter><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent-filter>
        </activity>
        <provider android:name="androidx.core.content.FileProvider" android:authorities="${applicationId}.files" android:exported="false" android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/file_paths" />
        </provider>
    </application>
</manifest>
''',
'app/src/main/res/xml/file_paths.xml': '<paths xmlns:android="http://schemas.android.com/apk/res/android"><cache-path name="exports" path="exports/" /><cache-path name="updates" path="updates/" /></paths>\n',
'app/src/main/res/values/styles.xml': '<resources><style name="AppTheme" parent="android:style/Theme.Material.Light.NoActionBar"><item name="android:fontFamily">sans</item><item name="android:windowLightStatusBar">true</item><item name="android:colorAccent">#1764C0</item></style></resources>\n',
'app/src/main/res/drawable/ic_launcher.xml': '<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp" android:viewportWidth="48" android:viewportHeight="48"><path android:fillColor="#1764C0" android:pathData="M0,0h48v48h-48z"/><path android:fillColor="#FFFFFF" android:pathData="M11,11h26v6h-10v20h-6v-20h-10z"/></vector>\n'
}
for name, content in files.items():
    path = root / name
    if path.exists():
        raise RuntimeError('Refusing to overwrite ' + name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding='utf-8')
print('Created', len(files), 'Android config/resource files')
