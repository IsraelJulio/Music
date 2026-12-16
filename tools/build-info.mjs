// Grava no app a versão que está sendo publicada. Roda no CI, com as variáveis
// definidas em .github/workflows/android.yml.
import { writeFileSync } from 'node:fs';

const env = name => {
  const value = process.env[name];
  if (!value) throw new Error(`Variável ${name} ausente.`);
  return value;
};

const info = {
  version: env('VERSION_NAME'),
  versionCode: Number(env('VERSION_CODE')),
  commit: env('COMMIT').slice(0, 7),
  builtAt: new Date().toISOString(),
  updateManifestUrl: `https://github.com/${env('RELEASES_REPO')}/releases/latest/download/latest.json`,
};
writeFileSync(
  new URL('../src/environments/build-info.ts', import.meta.url),
  `// Gerado por tools/build-info.mjs.\nexport const buildInfo = ${JSON.stringify(info, null, 2)};\n`,
);
console.log(info);
