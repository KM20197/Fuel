import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ler = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const gradle = ler('app/build.gradle');
const versionName = gradle.match(/versionName\s+'([^']+)'/)[1];
const versionCode = gradle.match(/versionCode\s+(\d+)/)[1];
const cff = ler('CITATION.cff');
const zenodo = JSON.parse(ler('.zenodo.json'));
const versaoPublica = zenodo.version;

test('M1: versão pública igual em .zenodo.json, CITATION.cff e READMEs', () => {
  const versoesCff = [...cff.matchAll(/^\s*version: "([^"]+)"/gm)].map((m) => m[1]);
  assert.ok(versoesCff.length >= 1);
  versoesCff.forEach((v) => assert.equal(v, versaoPublica));
  assert.match(ler('README.md'), new RegExp(`\\| \\*\\*Versão\\*\\* \\| ${versaoPublica.replace(/\./g, '\\.')} `));
  assert.ok(ler('README.md').includes(`version = {${versaoPublica}}`));
  assert.ok(ler('README.en.md').includes(`version = {${versaoPublica}}`));
});

test('M2: versionCode e versionName do APK constam nos READMEs e no User-Agent', () => {
  const marca = `versionCode ${versionCode} / versionName ${versionName}`;
  assert.ok(ler('README.md').includes(marca));
  assert.ok(ler('README.en.md').includes(marca));
  const activity = ler('app/src/main/java/br/com/combustivel/hondacity/MainActivity.java');
  assert.ok(activity.includes('versaoApp()'), 'User-Agent deve ler a versão do pacote');
  assert.ok(!/CalculadoraCombustivelAPK\/\d/.test(activity), 'versão não pode estar fixa no código');
});

test('M3: licença MIT consistente e sem marcadores de modelo', () => {
  const lic = ler('LICENSE');
  assert.match(lic, /Copyright \(c\) 2026 Ricardo Coutinho Mello/);
  assert.ok(!/[<>]/.test(lic.split('\n')[0]));
  assert.equal(zenodo.license, 'MIT');
  assert.match(cff, /^license: MIT/m);
  assert.ok(!/Creative Commons|CC BY/i.test(zenodo.description));
  assert.ok(!/Creative Commons|CC BY/i.test(ler('README.md')));
});

test('M4: release.yml usa o Gradle Wrapper (compatível com o AGP) e executa testes', () => {
  const rel = ler('.github/workflows/release.yml');
  assert.ok(!/gradle-version/.test(rel));
  assert.ok(!/run:\s*gradle\s/.test(rel));
  assert.ok(rel.includes('./gradlew assembleRelease'));
  assert.ok(rel.includes('testDebugUnitTest'));
});

test('M5: build.yml declara permissions e ignora a assinatura sem Secrets em pull requests', () => {
  const b = ler('.github/workflows/build.yml');
  assert.match(b, /^permissions:\s*\n\s+contents: read/m);
  assert.ok(b.includes("steps.assinatura.outputs.disponivel == 'true'"));
});

test('M6: workflows são YAML válido (o release.yml anterior não era)', () => {
  const b = ler('.github/workflows/build.yml');
  assert.ok(b.includes('js-yaml@4.1.0'));
  assert.ok(ler('.github/workflows/release.yml').includes('run: |'));
});

test('M7: DOI conceitual idêntico em CITATION.cff, READMEs e bibtex', () => {
  const doi = cff.match(/value: "(10\.5281\/zenodo\.\d+)"/)[1];
  const ocorrencias = [ler('README.md'), ler('README.en.md'), cff]
    .flatMap((t) => [...t.matchAll(/10\.5281\/zenodo\.\d+/g)].map((m) => m[0]));
  assert.ok(ocorrencias.length >= 5);
  ocorrencias.forEach((d) => assert.equal(d, doi));
  assert.equal(cff.match(/doi: "(10[^"]+)"/)[1], doi);
});

test('M8: ícones maskable com área de segurança presentes na raiz e no APK e referenciados no manifesto', () => {
  const man = JSON.parse(ler('manifest.json'));
  const maskable = man.icons.filter((i) => i.purpose === 'maskable').map((i) => i.src);
  assert.deepEqual(maskable.sort(), ['icon-maskable-192.png', 'icon-maskable-512.png']);
  const gradle = ler('app/build.gradle');
  assert.ok(gradle.includes('syncWebAssets'), 'task syncWebAssets ausente em app/build.gradle');
  for (const f of maskable) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `ausente na raiz: ${f}`);
    assert.ok(gradle.includes(f), `ausente em syncWebAssets (app/build.gradle): ${f}`);
  }
  const sw = ler('service-worker.js');
  assert.ok(sw.includes("'./icon-maskable-512.png'"));
  assert.ok(sw.includes("'combustivel-v5'"));
});

test('M9: script CSP referencia o comando real (sem npm run)', () => {
  assert.ok(!ler('scripts/atualizar-csp.mjs').includes('npm run'));
});

test('M10: linha de DOI do README bem formatada (espaço antes do separador final)', () => {
  assert.match(ler('README.md'), /\| \*\*DOI\*\* \| 10\.5281\/zenodo\.\d+ \|/);
  assert.match(ler('README.en.md'), /\| \*\*DOI\*\* \| \*10\.5281\/zenodo\.\d+\* \|/);
});
