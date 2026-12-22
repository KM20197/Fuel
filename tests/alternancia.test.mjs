import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');

function carregarMotor() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'Tag <script> não encontrada em index.html');
  const store = new Map();
  const makeEl = (id) => ({
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    elements: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() {},
  });
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  };
  const localStorage = {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };
  const ctx = vm.createContext({
    console,
    TextDecoder,
    setTimeout: () => 0,
    clearTimeout: () => {},
    location: { protocol: 'https:', hostname: 'example.com' },
    navigator: {},
    localStorage,
    document: {
      activeElement: null,
      body: { appendChild() {}, removeChild() {} },
      getElementById: (id) => getEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => makeEl('dyn'),
      addEventListener() {},
    },
    window: {
      localStorage,
      scrollTo() {},
      addEventListener() {},
    },
  });
  vm.runInContext(
    m[1] + '\n;globalThis.__altApi = { state, altCfgPadrao, normalizarAltCfg, contarSequenciaAlternancia, avaliarAlternancia, impactoAlternancia };',
    ctx
  );
  return ctx.__altApi;
}

function item(idx, combustivel, opts = {}) {
  const dia = String(idx).padStart(2, '0');
  return {
    id: `t${idx}`,
    data: `2026-10-${dia}`,
    hora: '10:00',
    combustivel,
    etanolPct: 0.32,
    preco: combustivel.startsWith('gasolina') ? 6.0 : 4.0,
    hodometro: 1000 + idx * 250,
    km: 250,
    litros: opts.tanqueCheio === false ? 15 : 30,
    tanqueCheio: opts.tanqueCheio !== undefined ? opts.tanqueCheio : true,
    incluir: opts.incluir !== undefined ? opts.incluir : 'Sim',
  };
}

test('ALT1: padrão inclui parciais e registros com incluir = Não na sequência', () => {
  const api = carregarMotor();
  const def = api.altCfgPadrao();
  assert.equal(def.ativo, false);
  assert.equal(def.limiteEtanol, 4);
  assert.equal(def.contarParciais, true);

  api.state.historico = [
    item(1, 'gasolina_comum'),
    item(2, 'etanol_comum'),
    item(3, 'etanol_comum', { tanqueCheio: false }),
    item(4, 'etanol_comum', { incluir: 'Não' }),
    item(5, 'etanol_aditivado'),
  ];

  const cfg = api.normalizarAltCfg({ ...def, ativo: true });
  const { seq, alerta } = api.avaliarAlternancia(cfg);
  assert.equal(seq.seguidosEtanol, 4);
  assert.equal(seq.etanolComum, 3);
  assert.equal(seq.etanolAditivado, 1);
  assert.ok(alerta, 'Alerta deveria ser acionado');
  assert.equal(alerta.sugKey, 'gasolina_aditivada');
});

test('ALT2: maioria, desempate pelo último e critério ultimo funcionam', () => {
  const api = carregarMotor();
  api.state.historico = [
    item(1, 'etanol_comum'),
    item(2, 'etanol_comum'),
    item(3, 'etanol_aditivado'),
    item(4, 'etanol_aditivado'),
  ];

  const empate = api.avaliarAlternancia(api.normalizarAltCfg({ ativo: true, limiteEtanol: 4, criterioEtanol: 'maioria' }));
  assert.equal(empate.alerta.refKey, 'etanol_aditivado');
  assert.equal(empate.alerta.sugKey, 'gasolina_comum');

  api.state.historico.push(item(5, 'etanol_comum'));
  const porUltimo = api.avaliarAlternancia(api.normalizarAltCfg({ ativo: true, limiteEtanol: 4, criterioEtanol: 'ultimo' }));
  assert.equal(porUltimo.alerta.refKey, 'etanol_comum');
  assert.equal(porUltimo.alerta.sugKey, 'gasolina_aditivada');
});

test('ALT3: com contarParciais = false, parcial de outro combustível ainda quebra a sequência', () => {
  const api = carregarMotor();
  api.state.historico = [
    item(1, 'etanol_comum'),
    item(2, 'etanol_comum'),
    item(3, 'gasolina_comum', { tanqueCheio: false }),
    item(4, 'etanol_comum'),
  ];

  const cfg = api.normalizarAltCfg({ ativo: true, limiteEtanol: 2, contarParciais: false });
  const res = api.avaliarAlternancia(cfg);
  assert.equal(res.seq.seguidosEtanol, 1);
  assert.equal(res.alerta, null);

  // Parcial do mesmo grupo não soma +1, mas não quebra a sequência de tanques cheios
  api.state.historico = [
    item(1, 'etanol_comum'),
    item(2, 'etanol_aditivado', { tanqueCheio: false }),
    item(3, 'etanol_comum'),
  ];
  const resMesmoGrupo = api.avaliarAlternancia(cfg);
  assert.equal(resMesmoGrupo.seq.seguidosEtanol, 2);
  assert.ok(resMesmoGrupo.alerta);
});

test('ALT4: regra inversa de Gasolina Comum e consistência do texto de impacto', () => {
  const api = carregarMotor();
  api.state.historico = [
    item(1, 'etanol_comum'),
    item(2, 'gasolina_comum'),
    item(3, 'gasolina_comum', { tanqueCheio: false }),
  ];

  const cfg = api.normalizarAltCfg({ ativo: true, limiteGasolinaComum: 2, alvoGasolinaComum: 'gasolina_aditivada' });
  const res = api.avaliarAlternancia(cfg);
  assert.equal(res.seq.seguidosGasComum, 2);
  assert.equal(res.alerta.gatilho, 'gasolina_comum');
  assert.equal(res.alerta.sugKey, 'gasolina_aditivada');

  api.state.cenario = 'baratao_pix';
  api.state.entradas.capacidadeTanque = 50;
  api.state.precos.pix.gasolina_comum = 6.0;
  api.state.precos.pix.gasolina_aditivada = 6.1;

  const txtIgual = api.impactoAlternancia('gasolina_comum', 'gasolina_aditivada', {
    gasolina_comum: { usado: 12.0 },
    gasolina_aditivada: { usado: 12.0 },
  });
  assert.match(txtIgual, /mesmo consumo/i);

  const txtDiferente = api.impactoAlternancia('gasolina_comum', 'gasolina_aditivada', {
    gasolina_comum: { usado: 12.0 },
    gasolina_aditivada: { usado: 12.5 },
  });
  assert.doesNotMatch(txtDiferente, /mesmo consumo/i);
  assert.match(txtDiferente, /Diferença equivalente/i);
});