import fs from 'node:fs';

const base64 = (process.env.ANDROID_KEYSTORE_BASE64 || '').trim();
if (!base64) {
  console.log('ANDROID_KEYSTORE_BASE64 secret tanimli degil; varsayilan debug imza ile devam ediliyor.');
  process.exit(0);
}

const storePassword = process.env.ANDROID_KEYSTORE_PASSWORD || '';
const keyAlias = process.env.ANDROID_KEY_ALIAS || '';
const keyPassword = process.env.ANDROID_KEY_PASSWORD || '';

if (!storePassword || !keyAlias || !keyPassword) {
  console.error(
    'HATA: ANDROID_KEYSTORE_BASE64 tanimli ancak ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS veya ANDROID_KEY_PASSWORD eksik.'
  );
  process.exit(1);
}

const keystoreBytes = Buffer.from(base64.replace(/\s+/g, ''), 'base64');
fs.writeFileSync('android/app/sepetlerim-release.keystore', keystoreBytes);

const escapeProp = (v) =>
  String(v).replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const propsPath = 'android/gradle.properties';
const extraProps = [
  '',
  '# Permanent release signing (injected by CI)',
  'SEPETLERIM_UPLOAD_STORE_FILE=sepetlerim-release.keystore',
  `SEPETLERIM_UPLOAD_KEY_ALIAS=${escapeProp(keyAlias)}`,
  `SEPETLERIM_UPLOAD_STORE_PASSWORD=${escapeProp(storePassword)}`,
  `SEPETLERIM_UPLOAD_KEY_PASSWORD=${escapeProp(keyPassword)}`,
  '',
].join('\n');
fs.appendFileSync(propsPath, extraProps, 'utf8');

const gradlePath = 'android/app/build.gradle';
let gradle = fs.readFileSync(gradlePath, 'utf8');

if (!/signingConfigs\s*\{[\s\S]*?\brelease\s*\{/.test(gradle)) {
  const releaseSigningBlock = `
        release {
            if (project.hasProperty("SEPETLERIM_UPLOAD_STORE_FILE")) {
                storeFile file(SEPETLERIM_UPLOAD_STORE_FILE)
                storePassword SEPETLERIM_UPLOAD_STORE_PASSWORD
                keyAlias SEPETLERIM_UPLOAD_KEY_ALIAS
                keyPassword SEPETLERIM_UPLOAD_KEY_PASSWORD
            }
        }`;
  const updatedSigning = gradle.replace(
    /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\n\s*\})/,
    `$1${releaseSigningBlock}`
  );
  if (updatedSigning === gradle) {
    throw new Error('Could not patch signingConfigs in android/app/build.gradle');
  }
  gradle = updatedSigning;
}

const releaseBuildTypeRe =
  /(buildTypes\s*\{[\s\S]*?\brelease\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;
if (!releaseBuildTypeRe.test(gradle)) {
  throw new Error('Could not patch buildTypes.release.signingConfig in android/app/build.gradle');
}
gradle = gradle.replace(releaseBuildTypeRe, '$1signingConfig signingConfigs.release');
fs.writeFileSync(gradlePath, gradle, 'utf8');
console.log('Android release signing configured successfully.');
