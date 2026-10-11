import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';

const source = readFileSync(new URL('../public/app-clone/services/storage-service.js', import.meta.url), 'utf8');

class Storage {
  constructor() { this.values = new Map(); }
  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] ?? null; }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(String(key), String(value)); }
  removeItem(key) { this.values.delete(key); }
}

function service(search = '') {
  const root = { localStorage: new Storage(), location: { search }, URLSearchParams };
  root.window = root;
  const context = createContext(root);
  new Script(source).runInContext(context);
  return { storage: root.localStorage, Service: root.RBStorageService };
}

const store = (name) => ({ profiles: [{ id: 'profile', name }], activeProfileId: 'profile', sharedData: { entries: [] } });

test('recupera o último backup e arquiva o valor corrompido sem apagá-lo', () => {
  const { storage, Service } = service('?tenant=local');
  const key = 'rb_gestao_financeira_profiles_v1_local';
  storage.setItem(key, '{dados interrompidos');
  storage.setItem(`${key}_pre_migration_1728000000000`, JSON.stringify(store('Backup')));

  const value = new Service(storage).load();

  assert.equal(value.profiles[0].name, 'Backup');
  assert.equal(JSON.parse(storage.getItem(key)).profiles[0].name, 'Backup');
  assert.ok([...storage.values.keys()].some((item) => item.startsWith(`${key}_corrupt_`)));
});

test('migra a chave antiga sem misturar dados de outro tenant', () => {
  const local = service('?tenant=local');
  local.storage.setItem('rb_gestao_financeira_profiles_v1', JSON.stringify(store('Base antiga')));
  assert.equal(new local.Service(local.storage).load().profiles[0].name, 'Base antiga');

  const other = service('?tenant=account-a');
  other.storage.setItem('rb_gestao_financeira_profiles_v1', JSON.stringify(store('Não pode carregar')));
  assert.equal(new other.Service(other.storage).load(), null);
});

test('recupera um rascunho de conflito preservado', () => {
  const { storage, Service } = service('?tenant=account-a');
  const key = 'rb_gestao_financeira_profiles_v1_account-a';
  storage.setItem(key, 'invalid');
  storage.setItem(`${key}_cloud_draft_preserved_1728000000000`, JSON.stringify({ profileStore: store('Conflito preservado') }));
  assert.equal(new Service(storage).load().profiles[0].name, 'Conflito preservado');
});

test('não aceita uma base vazia como válida quando existe um backup financeiro', () => {
  const { storage, Service } = service('?tenant=account-a');
  const key = 'rb_gestao_financeira_profiles_v1_account-a';
  storage.setItem(key, JSON.stringify({}));
  storage.setItem(`${key}_pre_recovery_1728000000000`, JSON.stringify(store('Dados preservados')));
  assert.equal(new Service(storage).load().profiles[0].name, 'Dados preservados');
});
