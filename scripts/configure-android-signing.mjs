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

function findBlock(source, keyword) {
  const match = new RegExp(`\\b${keyword}\\s*\\{`).exec(source);
  if (!match) return null;
  const openIndex = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { start: match.index, openIndex, endIndex: i };
      }
    }
  }
  return null;
}

const gradlePath = 'android/app/build.gradle';
let gradle = fs.readFileSync(gradlePath, 'utf8');

const signingBlock = findBlock(gradle, 'signingConfigs');
if (!signingBlock) {
  throw new Error('Could not find signingConfigs block in android/app/build.gradle');
}

const signingBody = gradle.slice(signingBlock.openIndex + 1, signingBlock.endIndex);
if (!/\brelease\s*\{/.test(signingBody)) {
  const releaseSigningBlock = `        release {
            if (project.hasProperty("SEPETLERIM_UPLOAD_STORE_FILE")) {
                storeFile file(SEPETLERIM_UPLOAD_STORE_FILE)
                storePassword SEPETLERIM_UPLOAD_STORE_PASSWORD
                keyAlias SEPETLERIM_UPLOAD_KEY_ALIAS
                keyPassword SEPETLERIM_UPLOAD_KEY_PASSWORD
            }
        }
    `;
  gradle =
    gradle.slice(0, signingBlock.endIndex) +
    releaseSigningBlock +
    gradle.slice(signingBlock.endIndex);
}

const buildTypesBlock = findBlock(gradle, 'buildTypes');
if (!buildTypesBlock) {
  throw new Error('Could not find buildTypes block in android/app/build.gradle');
}
const buildTypesBody = gradle.slice(buildTypesBlock.openIndex + 1, buildTypesBlock.endIndex);
const releaseBuildTypeRe = /(\brelease\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;
if (releaseBuildTypeRe.test(buildTypesBody)) {
  const updatedBuildTypesBody = buildTypesBody.replace(
    releaseBuildTypeRe,
    '$1signingConfig signingConfigs.release'
  );
  gradle =
    gradle.slice(0, buildTypesBlock.openIndex + 1) +
    updatedBuildTypesBody +
    gradle.slice(buildTypesBlock.endIndex);
} else if (!/\brelease\s*\{[\s\S]*?signingConfig\s+signingConfigs\.release/.test(buildTypesBody)) {
  throw new Error('Could not patch buildTypes.release.signingConfig in android/app/build.gradle');
}

fs.writeFileSync(gradlePath, gradle, 'utf8');
console.log('Android release signing configured successfully.');
